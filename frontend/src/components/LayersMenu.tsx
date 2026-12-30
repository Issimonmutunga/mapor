import { useEffect, useRef, useState } from 'react'

/** Nav button that opens a small menu of map layers: streets, population (soon), my location. */
type Props = {
  streets: boolean
  onStreets(): void
  locating: boolean
  located: boolean
  onLocate(): void
}

const Check = ({ on }: { on: boolean }) => (
  <span className={`layer-check ${on ? 'on' : ''}`} aria-hidden="true">
    {on && <svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
  </span>
)

export function LayersMenu(p: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const active = p.streets || p.located

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div className="layers-menu" ref={box}>
      <button className={`nav-icon ${open ? 'open' : ''}`} aria-label="Map layers" title="Map layers" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {/* stacked sheets */}
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
          <path d="M12 4l8.5 4.5L12 13 3.5 8.5z" /><path d="M3.5 12.5L12 17l8.5-4.5" /><path d="M3.5 16.5L12 21l8.5-4.5" opacity="0.55" />
        </svg>
        {active && <i className="nav-badge" />}
      </button>

      {open && (
        <div className="layers-pop" role="group" aria-label="Map layers">
          <p className="eyebrow">Map layers</p>
          <button className="layer-row" aria-pressed={p.streets} onClick={p.onStreets} aria-label="Streets">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
              <path d="M3 8h18M3 15.5h18M8 3v18M16 3v18" strokeWidth="1.6" /><path d="M4 20L20 4" strokeWidth="1" opacity="0.6" />
            </svg>
            <span>Streets<small>Under the boundaries, for guidance</small></span>
            <Check on={p.streets} />
          </button>
          <button className="layer-row" aria-pressed={p.located} onClick={p.onLocate} disabled={p.locating} aria-label="My location">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={p.locating ? 'spin' : ''}>
              <circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
            </svg>
            <span>My location<small>{p.locating ? 'Finding you…' : 'Stays on this device'}</small></span>
            <Check on={p.located} />
          </button>
          <button className="layer-row" disabled aria-label="Population (coming soon)">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="16.5" cy="9.5" r="2.3" /><path d="M15.5 14.2c2.6-.3 4.5 1.3 5 4.3" />
            </svg>
            <span>Population<small>Coming soon</small></span>
            <span className="soon">Soon</span>
          </button>
        </div>
      )}
    </div>
  )
}
