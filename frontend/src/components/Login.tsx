import { SiteFooter } from './SiteFooter'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { UnitCollection, User } from '../types'
import { ReliefMap } from './ReliefMap'
import { RELIEF, useTheme } from '../theme'
import { ThemeToggle } from './ThemeToggle'
import { AboutButton } from './About'
import { Brand } from './Brand'
import type { AuthConfig } from '../api'

declare global {
  interface Window {
    google?: {
      accounts: {
        id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void }
        oauth2: { initCodeClient(o: object): { requestCode(): void } }
      }
    }
  }
}

export function Login({ config, onLogin }: { config: AuthConfig; onLogin(u: User): void }) {
  const [theme, setTheme] = useTheme()
  const button = useRef<HTMLDivElement>(null)
  const [gsiReady, setGsiReady] = useState(false)
  const codeClient = useRef<{ requestCode(): void } | null>(null)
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
      if (config.google_custom) {
        codeClient.current = window.google?.accounts.oauth2.initCodeClient({
          client_id: config.google_client_id, scope: 'openid email profile', ux_mode: 'popup',
          callback: async ({ code, error }: { code?: string; error?: string }) => {
            if (!code) { if (error && error !== 'access_denied') setError('Google sign-in failed'); return }
            try { onLogin(await api.googleCode(code)) } catch (e) { setError((e as Error).message) }
          },
        }) ?? null
        setGsiReady(true)
        return
      }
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
  }, [config.google_client_id, config.google_custom])

  // Google's button can't be restyled freely; pick its closest look to Mapor and redraw it when the theme changes:
  // square corners like the rest of the UI, black on the dark theme, outlined on the light one, as wide as the email row.
  useEffect(() => {
    const el = button.current
    if (!gsiReady || !el || config.google_custom) return
    el.replaceChildren()
    window.google?.accounts.id.renderButton(el, {
      theme: theme === 'dark' ? 'filled_black' : 'outline',
      size: 'large', shape: 'rectangular', text: 'continue_with', logo_alignment: 'left',
      width: Math.min(400, Math.max(240, Math.round(el.parentElement?.clientWidth ?? 320))),
    })
  }, [gsiReady, theme, config.google_custom])

  const stops = RELIEF[theme]
  const top = stops[stops.length - 1][0]
  const ramp = `linear-gradient(to top, ${stops.map(([m, c]) => `${c} ${(m / top) * 100}%`).join(', ')})`

  return (
    <main className="landing">
      <nav className="landing-nav" aria-label="Site">
        <AboutButton />
        <ThemeToggle theme={theme} onChange={setTheme} />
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
        <Brand className="eyebrow brand-word" />
        <h1>Kenya</h1>
        <p className="tagline">Color your area.<br />Decide what it means</p>

        {config.google_custom ? (
          <button className="google-btn" disabled={!gsiReady} onClick={() => codeClient.current?.requestCode()}>
            <span className="g-mark" aria-hidden="true"><GoogleG /></span>
            <span>Continue with Google</span>
          </button>
        ) : (
          <div ref={button} className="gsi" />
        )}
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

/** Google's "G", kept in its own colours as Google's branding asks; Mapor frames it. */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.4 0 20.1 0 24s1 7.6 2.7 10.8l7.8-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.2-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
    </svg>
  )
}
