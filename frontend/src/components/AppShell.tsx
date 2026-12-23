import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { startAi, stopAi } from '../lib/ai/client'
import { forgetIndex, loadIndex, startIndexing } from '../lib/ai/moodIndex'
import { useMe } from '../lib/hooks'
import { setLocalUser } from '../lib/pageDocs'
import { usePrefs } from '../store/prefs'
import { QuoteReminder } from './QuoteCard'
import { SettingsMenu } from './SettingsMenu'

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe()
  const settings = me.data?.settings

  // Your name and colour on your cursor and your writing, as friends see them.
  useEffect(() => {
    if (me.data) setLocalUser({ id: me.data.id, name: me.data.display_name || me.data.email.split('@')[0] })
  }, [me.data])

  // The server's copy of night/calm mode wins once it arrives (e.g. set on another device).
  useEffect(() => {
    if (!settings) return
    usePrefs.setState({
      nightMode: settings.night_mode,
      calmMode: settings.calm_mode,
      backdrop: settings.backdrop ?? 'theme',
      backdropSoften: settings.backdrop_soften ?? 25,
    })
  }, [settings])

  // The part of the screen the on-screen keyboard leaves free, for menus on phones (index.css).
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement.style
    const clear = () => {
      root.removeProperty('--vv-top')
      root.removeProperty('--vv-height')
    }
    const measure = () => {
      if (vv.scale > 1.05) return clear() // zoomed in by hand, not a keyboard
      root.setProperty('--vv-top', `${vv.offsetTop}px`)
      root.setProperty('--vv-height', `${vv.height}px`)
    }
    measure()
    vv.addEventListener('resize', measure)
    vv.addEventListener('scroll', measure)
    return () => {
      vv.removeEventListener('resize', measure)
      vv.removeEventListener('scroll', measure)
      clear()
    }
  }, [])

  // Mood & smart search: start the models and read pages as you write, once switched on.
  // Switching it off stops the models and forgets everything it read on this device.
  const aiOn = usePrefs((s) => s.aiOn)
  const signedIn = !!me.data
  useEffect(() => {
    if (!signedIn) return
    if (aiOn) {
      void loadIndex()
      void startAi()
      startIndexing()
    } else {
      stopAi()
      void forgetIndex()
    }
  }, [aiOn, signedIn])

  return (
    <div className="relative z-10 min-h-dvh">
      <header className="app-header mx-auto flex max-w-[1400px] items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex items-baseline gap-2" aria-label="Omoide home">
            <span className="font-heading text-2xl text-accent">omoide</span>
            <span className="text-xs tracking-[0.3em] text-muted">思い出</span>
          </Link>
        </div>
        <SettingsMenu />
      </header>
      <main>{children}</main>
      <QuoteReminder />
    </div>
  )
}
