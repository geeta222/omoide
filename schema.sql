-- =====================================================================
--  Omoide – Database Schema (Supabase / PostgreSQL)
-- =====================================================================
--  Login, email and passwords are handled by Supabase Auth (auth.users).
--  Diary content is end-to-end encrypted, so pages are stored only as
--  scrambled bytes. Mood and search data stay on the user's device.
--
--  Tables:
--    profiles            public info about each user (name, public key)
--    settings            private settings (reminders, night mode, key backup)
--    books               diary books
--    pages               pages inside a book
--    page_updates        live edits to a page (Yjs updates, encrypted)
--    shares              who can see a book or page, and their access
--    invites             invite links
--    stickers            encrypted sticker pictures and each user's tray
--    quotes              quotes for reminders
--    push_subscriptions  devices that get push notifications
-- =====================================================================


-- Helper functions live here. This schema is NOT exposed by the Supabase API.
create schema if not exists private;
grant usage on schema private to authenticated;

-- Access a friend can have: 'read' or 'write' ('write' ranks higher)
create type public.access_level as enum ('read', 'write');


-- ---------------------------------------------------------------------
-- 1. PROFILES: public info about a user (visible to logged-in users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text unique,
  display_name  text,
  avatar_url    text,
  public_key    text,                -- friends use this to share keys with you
  created_at    timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 2. SETTINGS: private, only the user can see their own row
-- ---------------------------------------------------------------------
create table public.settings (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  timezone       text not null default 'UTC',
  reminder_time  time,                      -- null = quote reminders off
  night_mode     boolean not null default false,
  calm_mode      boolean not null default false,
  backdrop       text not null default 'theme',    -- picture behind the book; 'own' = kept on that device only
  backdrop_soften integer not null default 25,     -- 0..80: blur + veil over the picture
  key_backup     text                       -- your private key, locked with your recovery key
);


-- ---------------------------------------------------------------------
-- 3. BOOKS
-- ---------------------------------------------------------------------
create table public.books (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  title       text not null default 'My Diary',
  theme       text not null default 'sakura',   -- sakura, autumn, rainy, winter, ocean, vintage
  cover       text not null default 'theme',    -- from the cover collection (frontend/src/lib/decor.ts)
  owner_key   text,                             -- book key, locked with owner's public key (Milestone 4)
  created_at  timestamptz not null default now()
);

create index on public.books (owner_id);


-- ---------------------------------------------------------------------
-- 4. PAGES
-- ---------------------------------------------------------------------
create table public.pages (
  id           uuid primary key default gen_random_uuid(),
  book_id      uuid not null references public.books(id) on delete cascade,
  position     int not null,                     -- page order in the book
  entry_date   date not null default current_date,
  font         text not null default 'caveat',
  ink_color    text not null default 'black',
  paper_style  text not null default 'lined',    -- lined, plain, dotted, grid, handmade, kraft, sakura-frame, scrapbook
  page_key     text,                             -- page key, locked with the book key (Milestone 4)
  snapshot     bytea,                            -- whole page (Yjs), encrypted
  snapshot_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now() -- set by the app on each save
);

create index on public.pages (book_id, position);


-- ---------------------------------------------------------------------
-- 5. PAGE UPDATES: small live edits, merged into the snapshot later
-- ---------------------------------------------------------------------
create table public.page_updates (
  id          bigint generated always as identity primary key,
  page_id     uuid not null references public.pages(id) on delete cascade,
  author_id   uuid references public.profiles(id) on delete set null,
  data        bytea not null,                    -- one Yjs update, encrypted
  created_at  timestamptz not null default now()
);

create index on public.page_updates (page_id, id);


-- ---------------------------------------------------------------------
-- 6. SHARES: a friend gets access to ONE book OR ONE page
-- ---------------------------------------------------------------------
create table public.shares (
  id           uuid primary key default gen_random_uuid(),
  book_id      uuid references public.books(id) on delete cascade,
  page_id      uuid references public.pages(id) on delete cascade,
  shared_with  uuid not null references public.profiles(id) on delete cascade,
  access       public.access_level not null default 'read',
  shared_key   text,                             -- book/page key, locked with the friend's public key
  created_at   timestamptz not null default now(),

  -- exactly one of book_id / page_id must be set
  check ((book_id is null) <> (page_id is null))
);

create unique index on public.shares (book_id, shared_with) where book_id is not null;
create unique index on public.shares (page_id, shared_with) where page_id is not null;
create index on public.shares (shared_with);


-- ---------------------------------------------------------------------
-- 7. INVITES: links you send to friends
--    (FastAPI checks the token and creates the share when a friend joins)
-- ---------------------------------------------------------------------
create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  token       uuid not null unique default gen_random_uuid(),
  book_id     uuid references public.books(id) on delete cascade,
  page_id     uuid references public.pages(id) on delete cascade,
  access      public.access_level not null default 'read',
  created_by  uuid not null references public.profiles(id) on delete cascade,
  expires_at  timestamptz not null default now() + interval '7 days',
  used_by     uuid references public.profiles(id) on delete set null,
  used_at     timestamptz,

  check ((book_id is null) <> (page_id is null))
);


-- ---------------------------------------------------------------------
-- 8. STICKERS: pictures people turned into stickers (Milestone 2)
--    Each picture is encrypted in the browser with its own random key.
--    The key travels inside the (encrypted) page where the sticker is used,
--    and in the uploader's tray, locked with a key only they can derive.
--    digest = HMAC of the picture with the uploader's own secret: the same
--    picture is stored once per person, and the server learns nothing from it.
-- ---------------------------------------------------------------------
create table public.stickers (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  digest      text not null,
  width       int  not null,
  height      int  not null,
  locked_key  text not null,                     -- the picture's key, locked for the owner's tray
  data        bytea,                             -- 0xE1 envelope; null until the upload finishes
  size        int  not null default 0,
  in_tray     boolean not null default true,     -- shown in "My stickers"
  created_at  timestamptz not null default now(),
  unique (owner_id, digest)
);


-- ---------------------------------------------------------------------
-- 9. QUOTES: real quotes, tagged by mood
-- ---------------------------------------------------------------------
create table public.quotes (
  id      bigint generated always as identity primary key,
  text    text not null,
  author  text,
  mood    text not null                          -- happy, sad, stressed, calm, ...
);


-- ---------------------------------------------------------------------
-- 10. PUSH SUBSCRIPTIONS: one row per device (Milestone 6)
-- ---------------------------------------------------------------------
create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

create index on public.push_subscriptions (user_id);


-- =====================================================================
--  AUTO-CREATE PROFILE + SETTINGS WHEN SOMEONE SIGNS UP
-- =====================================================================
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, new.raw_user_meta_data ->> 'display_name');

  insert into public.settings (user_id)
  values (new.id);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();


-- =====================================================================
--  ACCESS HELPERS
--  Return the current user's role: 'owner', 'write', 'read' or null (no access)
-- =====================================================================
create or replace function private.book_role(p_book_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.owner_id = auth.uid() then 'owner'
    else (
      select max(s.access)::text
      from public.shares s
      where s.book_id = b.id
        and s.shared_with = auth.uid()
    )
  end
  from public.books b
  where b.id = p_book_id;
$$;

create or replace function private.page_role(p_page_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.owner_id = auth.uid() then 'owner'
    else (
      -- shared directly, or the whole book is shared
      select max(s.access)::text
      from public.shares s
      where s.shared_with = auth.uid()
        and (s.page_id = p.id or s.book_id = p.book_id)
    )
  end
  from public.pages p
  join public.books b on b.id = p.book_id
  where p.id = p_page_id;
$$;


-- =====================================================================
--  ROW LEVEL SECURITY (who can see / change what)
-- =====================================================================
alter table public.profiles           enable row level security;
alter table public.settings           enable row level security;
alter table public.books              enable row level security;
alter table public.pages              enable row level security;
alter table public.page_updates       enable row level security;
alter table public.shares             enable row level security;
alter table public.invites            enable row level security;
alter table public.stickers           enable row level security;
alter table public.quotes             enable row level security;
alter table public.push_subscriptions enable row level security;


-- PROFILES: anyone logged in can see names and public keys; you edit only yours
create policy "profiles: read" on public.profiles
  for select to authenticated using (true);

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));


-- SETTINGS: only your own
create policy "settings: own" on public.settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));


-- BOOKS: owner + friends the whole book is shared with
create policy "books: read" on public.books
  for select to authenticated
  using (private.book_role(id) is not null);

create policy "books: create" on public.books
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "books: owner edits" on public.books
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "books: owner deletes" on public.books
  for delete to authenticated
  using (owner_id = (select auth.uid()));


-- PAGES: read if you have any access; write if owner or 'write' friend
create policy "pages: read" on public.pages
  for select to authenticated
  using (private.page_role(id) is not null);

create policy "pages: add to book" on public.pages
  for insert to authenticated
  with check (private.book_role(book_id) in ('owner', 'write'));

create policy "pages: edit" on public.pages
  for update to authenticated
  using (private.page_role(id) in ('owner', 'write'))
  with check (private.page_role(id) in ('owner', 'write'));

create policy "pages: owner deletes" on public.pages
  for delete to authenticated
  using (private.page_role(id) = 'owner');


-- PAGE UPDATES: same rules as the page
create policy "updates: read" on public.page_updates
  for select to authenticated
  using (private.page_role(page_id) is not null);

create policy "updates: write" on public.page_updates
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and private.page_role(page_id) in ('owner', 'write')
  );

create policy "updates: clean up after snapshot" on public.page_updates
  for delete to authenticated
  using (private.page_role(page_id) in ('owner', 'write'));


-- SHARES: the friend sees their own share; only the owner manages shares
create policy "shares: read" on public.shares
  for select to authenticated
  using (
    shared_with = (select auth.uid())
    or coalesce(private.book_role(book_id), private.page_role(page_id)) = 'owner'
  );

create policy "shares: owner manages" on public.shares
  for all to authenticated
  using (coalesce(private.book_role(book_id), private.page_role(page_id)) = 'owner')
  with check (coalesce(private.book_role(book_id), private.page_role(page_id)) = 'owner');


-- INVITES: only the owner creates and sees their invites
create policy "invites: owner manages" on public.invites
  for all to authenticated
  using (created_by = (select auth.uid()))
  with check (
    created_by = (select auth.uid())
    and coalesce(private.book_role(book_id), private.page_role(page_id)) = 'owner'
  );


-- STICKERS: your own tray; any signed-in person may read a picture by id
-- (it's encrypted; the key is only inside the pages that use it)
create policy "stickers: own" on public.stickers
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "stickers: read by id" on public.stickers
  for select to authenticated using (true);


-- QUOTES: everyone logged in can read (add quotes from the dashboard)
create policy "quotes: read" on public.quotes
  for select to authenticated using (true);


-- PUSH SUBSCRIPTIONS: only your own devices
create policy "push: own" on public.push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));


-- =====================================================================
--  STORAGE: bucket for sticker pictures (Milestone 6, when the bytes move
--  out of the database). Files are already encrypted, so they can be served
--  as they are. Uploads go through FastAPI (signed upload URLs).
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('stickers', 'stickers', false)
on conflict (id) do nothing;
