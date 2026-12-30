import { SiteFooter } from './SiteFooter'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { UnitCollection, User } from '../types'
import { ReliefMap } from './ReliefMap'
import { RELIEF, useTheme } from '../theme'
import { ThemeToggle } from './ThemeToggle'
import { AboutButton } from './About'
import { HomeLink } from './HomeLink'

declare global {
  interface Window {
    google?: { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void } } }
  }
}

export function Login({ config, onLogin }: { config: { google_client_id: string; dev_login: boolean }; onLogin(u: User): void }) {
  const [theme, setTheme] = useTheme()
  const button = useRef<HTMLDivElement>(null)
  const [gsiReady, setGsiReady] = useState(false)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [outline, setOutline] = useState<UnitCollection | null>(null)
  const [counties, setCounties] = useState<UnitCollection | null>(null)

  useEffect(() => {
    Promise.all([api.outline(), api.counties()])
      .then(([o, c]) => { setCounties(c); setOutline(o) })
      .catch(() => { /* the page still works without the relief map */ })
  }, [])

  useEffect(() => {
    if (!config.google_client_id) return
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => {
      window.google?.accounts.id.initialize({
        client_id: config.google_client_id,
        callback: async ({ credential }: { credential: string }) => {
          try {
            onLogin(await api.googleLogin(credential))
          } catch (e) {
            setError((e as Error).message)
          }
        },
      })
      setGsiReady(true)
    }
    document.head.appendChild(script)
    return () => script.remove()
  }, [config.google_client_id])

  // Google's button can't be restyled freely; pick its closest look to Mapor and redraw it when the theme changes:
  // square corners like the rest of the UI, black on the dark theme, outlined on the light one, as wide as the email row.
  useEffect(() => {
    const el = button.current
    if (!gsiReady || !el) return
    el.replaceChildren()
    window.google?.accounts.id.renderButton(el, {
      theme: theme === 'dark' ? 'filled_black' : 'outline',
      size: 'large', shape: 'rectangular', text: 'continue_with', logo_alignment: 'left',
      width: Math.min(400, Math.max(240, Math.round(el.parentElement?.clientWidth ?? 320))),
    })
  }, [gsiReady, theme])

  const stops = RELIEF[theme]
  const top = stops[stops.length - 1][0]
  const ramp = `linear-gradient(to top, ${stops.map(([m, c]) => `${c} ${(m / top) * 100}%`).join(', ')})`

  return (
    <main className="landing">
      <nav className="landing-nav" aria-label="Site">
        <AboutButton />
        <ThemeToggle theme={theme} onChange={setTheme} />
        <HomeLink />
      </nav>
      <div className="landing-map">
        <ReliefMap outline={outline} counties={counties} theme={theme} />
        <div className="elevation" aria-label="Elevation legend in metres">
          <span>{top.toLocaleString()} m</span>
          <i style={{ background: ramp }} />
          <span>0</span>
        </div>
      </div>

      <div className="landing-copy">
        <p className="eyebrow">Mapor</p>
        <h1>Kenya</h1>
        <p className="tagline">Color your area.<br />Decide what it means</p>

        <div ref={button} className="gsi" />
        {config.dev_login && (
          <form className="signin" onSubmit={async (e) => {
            e.preventDefault()
            try {
              onLogin(await api.devLogin(email))
            } catch (err) {
              setError((err as Error).message)
            }
          }}>
            <input type="email" required value={email} placeholder="you@example.org (dev sign-in)" aria-label="Email" onChange={(e) => setEmail(e.target.value)} />
            <button className="btn primary">Continue</button>
          </form>
        )}
        {!config.google_client_id && !config.dev_login && <p className="error">Sign-in is not configured on the server.</p>}
        {error && <p className="error">{error}</p>}
      </div>


      <SiteFooter className="on-landing" />
    </main>
  )
}
