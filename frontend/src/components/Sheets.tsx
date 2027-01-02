import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { PALETTES, isHex } from '../palettes'
import { useFavourites } from '../favourites'
import { lowOnMap, useTheme } from '../theme'
import type { MapClass, Project, User } from '../types'

export function Sheet({ title, onClose, children, side = 'bottom', wide = false }: { title: string; onClose(): void; children: ReactNode; side?: 'bottom' | 'left'; wide?: boolean }) {
  return (
    <div className="scrim" onClick={onClose}>
      <section className={`sheet sheet-${side} ${wide ? 'sheet-wide' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  )
}

// ---- class editor -----------------------------------------------------
type ClassDraft = { class_name: string; colour_hex: string; description: string }

function ClassForm({ initial, startColour, used, onSave, onCancel }: { initial?: ClassDraft; startColour?: string; used: string[]; onSave(d: ClassDraft): Promise<void>; onCancel(): void }) {
  const firstFree = PALETTES[0].colours.find((c) => !used.includes(c)) ?? PALETTES[0].colours[0]
  const [d, setD] = useState<ClassDraft>(initial ?? { class_name: '', colour_hex: startColour ?? firstFree, description: '' })
  const startPalette = PALETTES.find((pl) => pl.colours.includes((initial?.colour_hex ?? startColour ?? '').toLowerCase()))?.name
  const [palette, setPalette] = useState(startPalette ?? PALETTES[0].name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fav = useFavourites()
  const FAV = 'Favourites'
  const [theme] = useTheme()
  const colours = palette === FAV ? fav.list : PALETTES.find((p) => p.name === palette)!.colours

  const submit = async () => {
    if (!d.class_name.trim()) return setError('Give the class a name')
    if (!isHex(d.colour_hex)) return setError('Colour must be a HEX value like #a1b2c3')
    setBusy(true)
    try {
      await onSave({ ...d, class_name: d.class_name.trim() })
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="class-form">
      <label className="field">
        <span>Name</span>
        <input autoFocus value={d.class_name} maxLength={60} placeholder="e.g. High flood exposure" onChange={(e) => setD({ ...d, class_name: e.target.value })} />
      </label>
      <div className="field">
        <span>Colour</span>
        <div className="chips" role="tablist">
          {fav.list.length > 0 && (
            <button role="tab" aria-selected={palette === FAV} className={`chip ${palette === FAV ? 'on' : ''}`} onClick={() => setPalette(FAV)}>★ {FAV}</button>
          )}
          {PALETTES.map((p) => (
            <button key={p.name} role="tab" aria-selected={p.name === palette} className={`chip ${p.name === palette ? 'on' : ''}`} onClick={() => setPalette(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
        <div className="swatches">
          {colours.map((c) => (
            <button key={c} className={`swatch ${d.colour_hex === c ? 'on' : ''} ${lowOnMap(c, theme) ? 'low' : ''}`} style={{ background: c }}
              aria-label={lowOnMap(c, theme) ? `${c} (hard to see on this map)` : c} title={lowOnMap(c, theme) ? 'Hard to see on this map' : c}
              onClick={() => setD({ ...d, colour_hex: c })} />
          ))}
          <label className="hex">
            <span className="dot" style={{ background: isHex(d.colour_hex) ? d.colour_hex : 'transparent' }} />
            <input value={d.colour_hex} maxLength={7} aria-label="Custom HEX colour" onChange={(e) => setD({ ...d, colour_hex: e.target.value.trim() })} />
          </label>
          {isHex(d.colour_hex) && (
            <button type="button" className={`star lg ${fav.has(d.colour_hex) ? 'on' : ''}`} aria-pressed={fav.has(d.colour_hex)}
              title={fav.has(d.colour_hex) ? 'Remove from favourites' : 'Add to favourites'}
              aria-label={fav.has(d.colour_hex) ? `Remove ${d.colour_hex} from favourites` : `Add ${d.colour_hex} to favourites`}
              onClick={() => fav.toggle(d.colour_hex)}>{fav.has(d.colour_hex) ? '★' : '☆'}</button>
          )}
        </div>
      </div>
      <label className="field">
        <span>Description (optional)</span>
        <textarea rows={2} maxLength={300} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
      </label>
      {lowOnMap(d.colour_hex, theme) && <p className="hint warn">This colour is hard to see on the {theme} map. Pick a lighter{theme === 'light' ? ' or darker' : ''} one, or keep it if you mostly use the other theme.</p>}
      {error && <p className="error">{error}</p>}
      <div className="row-end">
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={submit}>{initial ? 'Save class' : 'Create class'}</button>
      </div>
    </div>
  )
}

export function ClassSheet(props: {
  project: Project
  classes: MapClass[]
  counts: Map<string, number>
  activeClass: string | null
  startNew: boolean
  startColour?: string
  startEdit?: string
  onPick(id: string): void
  onCreated(c: MapClass): void
  onUpdated(c: MapClass): void
  onDeleted(id: string): void
  onClose(): void
}) {
  const [editing, setEditing] = useState<string | 'new' | null>(props.startEdit ?? (props.startNew || !props.classes.length ? 'new' : null))
  const used = props.classes.map((c) => c.colour_hex)

  if (editing === 'new') {
    return (
      <Sheet title="New class" onClose={props.onClose}>
        <ClassForm used={used} startColour={props.startColour} onCancel={() => (props.classes.length ? setEditing(null) : props.onClose())}
          onSave={async (d) => { const c = await api.createClass(props.project.project_id, d); props.onCreated(c); setEditing(null) }} />
      </Sheet>
    )
  }
  const current = props.classes.find((c) => c.class_id === editing)
  if (current) {
    return (
      <Sheet title="Edit class" onClose={props.onClose}>
        <ClassForm initial={current} used={used} onCancel={() => setEditing(null)}
          onSave={async (d) => { props.onUpdated(await api.updateClass(current.class_id, d)); setEditing(null) }} />
        <button className="btn danger block" onClick={async () => {
          const n = props.counts.get(current.class_id) ?? 0
          if (!confirm(`Delete “${current.class_name}”? ${n} area${n === 1 ? '' : 's'} will become unclassified. This cannot be undone.`)) return
          await api.deleteClass(current.class_id)
          props.onDeleted(current.class_id)
          setEditing(null)
        }}>Delete class</button>
      </Sheet>
    )
  }
  return (
    <Sheet title="Classes" onClose={props.onClose}>
      <ul className="class-list">
        {props.classes.map((c) => (
          <li key={c.class_id} className={c.class_id === props.activeClass ? 'on' : ''}>
            <button className="class-pick" onClick={() => props.onPick(c.class_id)}>
              <span className="dot lg" style={{ background: c.colour_hex }} />
              <span className="class-name">{c.class_name}{c.description && <small>{c.description}</small>}</span>
              <span className="count">{props.counts.get(c.class_id) ?? 0}</span>
            </button>
            <button className="icon-btn" aria-label={`Edit ${c.class_name}`} onClick={() => setEditing(c.class_id)}>✎</button>
          </li>
        ))}
      </ul>
      <button className="btn primary block" onClick={() => setEditing('new')}>+ New class</button>
    </Sheet>
  )
}

// ---- project drawer ---------------------------------------------------
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function ProjectDrawer(props: {
  user: User
  projects: Project[]
  project: Project
  onSwitch(p: Project): void
  onCreated(p: Project): void
  onRenamed(p: Project): void
  onLogout(): void
  onClose(): void
  footerHidden?: boolean
  onShowFooter?(): void
}) {
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState('')
  const create = async () => {
    if (!name.trim()) return
    try {
      props.onCreated(await api.createProject(name.trim()))
      setName('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const rename = async () => {
    const n = renaming?.trim()
    setRenaming(null)
    if (n && n !== props.project.project_name) props.onRenamed(await api.updateProject(props.project.project_id, { project_name: n }))
  }

  return (
    <Sheet title="Projects" side="left" onClose={props.onClose}>
      <section className="drawer-section">
        <h3 className="eyebrow">Your projects</h3>
        <ul className="project-list">
          {props.projects.map((p) => {
            const current = p.project_id === props.project.project_id
            if (current && renaming !== null) {
              return (
                <li key={p.project_id} className="on">
                  <form className="project-rename" onSubmit={(e) => { e.preventDefault(); rename() }}>
                    <input autoFocus value={renaming} maxLength={80} aria-label="Project name"
                      onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)} />
                    <button className="btn primary sm" type="submit">Save</button>
                  </form>
                </li>
              )
            }
            return (
              <li key={p.project_id} className={current ? 'on' : ''}>
                <button className="project-pick" onClick={() => props.onSwitch(p)} aria-current={current}>
                  <span className="project-name">{p.project_name}</span>
                  <small>{current ? 'Open now · ' : ''}Updated {fmtDate(p.updated_at)}</small>
                </button>
                {current && (
                  <button className="icon-btn sm" aria-label={`Rename ${p.project_name}`} title="Rename" onClick={() => setRenaming(p.project_name)}>✎</button>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="drawer-section">
        <h3 className="eyebrow">New project</h3>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); create() }}>
          <input value={name} maxLength={80} placeholder="Project name" aria-label="New project name" onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" type="submit" disabled={!name.trim()}>Add</button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>

      <section className="drawer-section">
        <h3 className="eyebrow">Export “{props.project.project_name}”</h3>
        <div className="export-row">
          {(['csv', 'geojson', 'json'] as const).map((f) => (
            <a key={f} className="export-btn" href={api.exportUrl(props.project.project_id, f)} download>
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M3 13.5h10" />
              </svg>
              {f.toUpperCase()}
            </a>
          ))}
        </div>
      </section>

      <footer className="drawer-foot">
        <span className="drawer-user">Signed in as<b>{props.user.email}</b></span>
        <div className="drawer-actions">
          <a className="link" href="/credits">Credits</a>
          {props.footerHidden && <button className="link" onClick={props.onShowFooter}>Show footer</button>}
          <button className="link" onClick={props.onLogout}>Sign out</button>
        </div>
      </footer>
    </Sheet>
  )
}
