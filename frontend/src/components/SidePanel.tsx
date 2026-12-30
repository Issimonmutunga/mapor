import { useEffect, useRef, useState } from 'react'
import { PALETTES, isHex } from '../palettes'
import { useFavourites } from '../favourites'
import { SiteFooter } from './SiteFooter'
import type { MapClass } from '../types'

export type BoundaryStyle = { width: number; colour: string }
export const DEFAULT_BOUNDARY: BoundaryStyle = { width: 1.6, colour: '#2a241e' }
const BOUNDARY_COLOURS = ['#2a241e', '#6b4f35', '#b5763a', '#6f7d22', '#8d8774', '#ffffff']

type Props = {
  stats: { here: number; total: number; placeName: string; project: number; classes: number }
  classes: MapClass[]
  counts: Map<string, number>
  activeClass: string | null
  boundary: BoundaryStyle
  onPickClass(id: string): void
  onEditClass(id: string): void
  onNewClass(colour?: string): void
  onBoundary(b: BoundaryStyle): void
}

/** Always-visible pane: summary, classes, palette and boundary styling. */
export function SidePanel(p: Props) {
  const [palette, setPalette] = useState(PALETTES[0].name)
  const colours = PALETTES.find((x) => x.name === palette)!.colours
  const used = new Set(p.classes.map((c) => c.colour_hex.toLowerCase()))
  const fav = useFavourites()
  const [editingFavs, setEditingFavs] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  // Native "change" fires once when the picker closes (React's onChange fires while dragging).
  useEffect(() => {
    const el = picker.current
    if (!el) return
    const h = () => fav.add(el.value)
    el.addEventListener('change', h)
    return () => el.removeEventListener('change', h)
  })

  return (
    <aside className="side" aria-label="Classes, colours and map settings">
      <section className="stats" aria-label="Summary">
        <div><strong>{p.stats.here}<small>/{p.stats.total}</small></strong><span>wards classified in {p.stats.placeName}</span></div>
        <div><strong>{p.stats.project}</strong><span>areas classified across this project</span></div>
        <div><strong>{p.stats.classes}</strong><span>classes in this project</span></div>
      </section>

      <section className="side-block">
        <h3 className="eyebrow">Classes</h3>
        {p.classes.length === 0 && <p className="hint">Pick a colour below to start your first class.</p>}
        <ul className="side-classes">
          {p.classes.map((c) => (
            <li key={c.class_id} className={c.class_id === p.activeClass ? 'on' : ''}>
              <button className="side-class" onClick={() => p.onPickClass(c.class_id)} aria-pressed={c.class_id === p.activeClass}>
                <span className="dot" style={{ background: c.colour_hex }} />
                <span className="name">{c.class_name}</span>
                <b>{p.counts.get(c.class_id) ?? 0}</b>
              </button>
              <button className="icon-btn sm" aria-label={`Edit ${c.class_name}`} onClick={() => p.onEditClass(c.class_id)}>✎</button>
            </li>
          ))}
        </ul>
        <button className="link" onClick={() => p.onNewClass()}>+ New class</button>
      </section>

      <section className="side-block side-colours">
        <h3 className="eyebrow">Colours</h3>
        <div className="fav-head">
          <span className="sub">★ Favourites</span>
          {fav.list.length > 0 && (
            <button className="link sm" onClick={() => setEditingFavs((e) => !e)}>{editingFavs ? 'Done' : 'Edit'}</button>
          )}
        </div>
        <div className={`swatches side-swatches favs ${editingFavs ? 'editing' : ''}`}>
          {fav.list.map((c) => (
            <button key={c} className={`swatch ${used.has(c) ? 'used' : ''}`} style={{ background: c }}
              title={editingFavs ? `Remove ${c} from favourites` : `New class in ${c}`}
              aria-label={editingFavs ? `Remove ${c} from favourites` : `New class in ${c} (favourite)`}
              onClick={() => (editingFavs ? fav.remove(c) : p.onNewClass(c))}>
              {editingFavs && <span aria-hidden="true">×</span>}
            </button>
          ))}
          {!editingFavs && (
            <label className="swatch add-fav" title="Add a colour to favourites">
              <span aria-hidden="true">+</span>
              <input ref={picker} type="color" defaultValue="#8a5a34" aria-label="Add a colour to favourites" />
            </label>
          )}
        </div>
        {fav.list.length === 0 && <p className="hint">Tap ☆ on a colour below, or + to pick any colour.</p>}
        <span className="sub">Palettes</span>
        <div className="chips tight" role="tablist" aria-label="Palette">
          {PALETTES.map((x) => (
            <button key={x.name} role="tab" aria-selected={x.name === palette} className={`chip ${x.name === palette ? 'on' : ''}`} onClick={() => setPalette(x.name)}>{x.name}</button>
          ))}
        </div>
        <div className="swatches side-swatches">
          {colours.map((c) => (
            <span key={c} className="swatch-wrap">
              <button className={`swatch ${used.has(c.toLowerCase()) ? 'used' : ''}`} style={{ background: c }}
                title={`New class in ${c}`} aria-label={`New class in ${c}`} onClick={() => p.onNewClass(c)} />
              <button className={`star ${fav.has(c) ? 'on' : ''}`} aria-pressed={fav.has(c)}
                aria-label={fav.has(c) ? `Remove ${c} from favourites` : `Add ${c} to favourites`}
                title={fav.has(c) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => fav.toggle(c)}>
                {fav.has(c) ? '★' : '☆'}
              </button>
            </span>
          ))}
        </div>
        <p className="hint">Tap a colour to make a class with it, ☆ to keep it as a favourite.</p>
      </section>

      <section className="side-block">
        <h3 className="eyebrow">Boundary lines</h3>
        <label className="range">
          <span>Thickness</span>
          <input type="range" min={0} max={4} step={0.2} value={p.boundary.width}
            onChange={(e) => p.onBoundary({ ...p.boundary, width: Number(e.target.value) })} />
          <output>{p.boundary.width.toFixed(1)}</output>
        </label>
        <div className="swatches side-swatches">
          {BOUNDARY_COLOURS.map((c) => (
            <button key={c} className={`swatch sm ${p.boundary.colour === c ? 'on' : ''}`} style={{ background: c }}
              aria-label={`Boundary colour ${c}`} onClick={() => p.onBoundary({ ...p.boundary, colour: c })} />
          ))}
          <label className="swatch sm custom" title="Custom colour">
            <input type="color" value={isHex(p.boundary.colour) ? p.boundary.colour : '#000000'} aria-label="Custom boundary colour"
              onChange={(e) => p.onBoundary({ ...p.boundary, colour: e.target.value })} />
          </label>
        </div>
        <button className="link" onClick={() => p.onBoundary(DEFAULT_BOUNDARY)}>Reset</button>
      </section>
      <SiteFooter />
    </aside>
  )
}
