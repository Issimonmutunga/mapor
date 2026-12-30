/** Small stack of map-layer buttons on the map's right edge, above the zoom buttons. */
type Props = {
  streets: boolean
  onStreets(): void
  locating: boolean
  located: boolean
  onLocate(): void
}

const Tick = () => (
  <span className="layer-tick" aria-hidden="true">
    <svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>
)

export function MapLayers(p: Props) {
  return (
    <div className="map-layers" role="group" aria-label="Map layers">
      <button className={`layer-btn ${p.streets ? 'on' : ''}`} aria-pressed={p.streets} onClick={p.onStreets}
        title={p.streets ? 'Hide streets' : 'Show streets under the boundaries'} aria-label="Streets">
        {/* crisscrossing street grid */}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
          <path d="M3 8h18M3 15.5h18M8 3v18M16 3v18" strokeWidth="1.6" />
          <path d="M4 20L20 4" strokeWidth="1" opacity="0.6" />
        </svg>
        {p.streets && <Tick />}
      </button>

      <button className="layer-btn" disabled aria-disabled="true" title="Population layer: coming soon" aria-label="Population (coming soon)">
        {/* people */}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5" />
          <circle cx="16.5" cy="9.5" r="2.3" /><path d="M15.5 14.2c2.6-.3 4.5 1.3 5 4.3" />
        </svg>
        <span className="soon">soon</span>
      </button>

      <button className={`layer-btn ${p.located ? 'on' : ''}`} aria-pressed={p.located} onClick={p.onLocate} disabled={p.locating}
        title={p.located ? 'Hide my location' : 'Show my location (optional)'} aria-label="My location">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
          className={p.locating ? 'spin' : ''}>
          <circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
        </svg>
        {p.located && <Tick />}
      </button>
    </div>
  )
}
