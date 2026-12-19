import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

interface LocksState {
  /** Unlock tokens for diaries you typed the code for, by book id. */
  tokens: Record<string, string>
  /** The book that's open right now; its token rides along on page requests. */
  activeBookId: string | null
  setToken: (bookId: string, token: string) => void
  forget: (bookId: string) => void
  setActiveBook: (bookId: string | null) => void
}

// sessionStorage: a locked diary asks for its code again in a new tab or after the browser closes.
export const useLocks = create<LocksState>()(
  persist(
    (set) => ({
      tokens: {},
      activeBookId: null,
      setToken: (bookId, token) => set((s) => ({ tokens: { ...s.tokens, [bookId]: token } })),
      forget: (bookId) =>
        set((s) => {
          const tokens = { ...s.tokens }
          delete tokens[bookId]
          return { tokens }
        }),
      setActiveBook: (activeBookId) => set({ activeBookId }),
    }),
    {
      name: 'omoide-locks',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ tokens: s.tokens }),
    },
  ),
)
