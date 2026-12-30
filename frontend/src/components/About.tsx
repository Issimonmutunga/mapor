import { useState } from 'react'
import { Sheet } from './Sheets'

/** "i" button that opens a short About panel: what Mapor is, data sources, privacy, credit. */
export function AboutButton({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={`nav-icon ${className}`} onClick={() => setOpen(true)} aria-label="About Mapor" title="About Mapor">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <Sheet title="About" onClose={() => setOpen(false)}>
          <div className="about">
            <p className="about-lede">Color your area. Decide what it means.</p>
            <p>
              Mapor lets anyone classify Kenya’s counties, constituencies and wards without GIS skills: pick a place,
              make a class, and colour the wards it covers. Your work saves as you go and exports as CSV, GeoJSON or JSON.
            </p>

            <h3 className="eyebrow">Data</h3>
            <ul className="about-list">
              <li><b>Boundaries</b>geoBoundaries (counties, constituencies, wards), open licences</li>
              <li><b>Elevation</b>Mapzen / AWS Terrain Tiles</li>
              <li><b>Streets</b>OpenFreeMap · OpenMapTiles · © OpenStreetMap contributors</li>
              <li><b>Codes</b>Counties use ISO 3166-2:KE. Three-letter codes are Mapor’s own.</li>
            </ul>

            <h3 className="eyebrow">Privacy</h3>
            <p>
              Your projects are stored privately on Mapor’s server. If you use “My location”, your position stays in your
              browser and is never sent anywhere.
            </p>

            <p className="about-credit">
              Mapor 2026 · designed by{' '}
              <a href="https://simonmapper.co.ke" target="_blank" rel="noopener noreferrer"><span className="light">simon</span> <b>maps</b></a>
            </p>
          </div>
        </Sheet>
      )}
    </>
  )
}
