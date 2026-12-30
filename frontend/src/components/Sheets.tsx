import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { PALETTES, isHex } from '../palettes'
import type { MapClass, Project, UnitCollection, User } from '../types'

export function Sheet({ title, onClose, children, side = 'bottom' }: { title: string; onClose(): void; children: ReactNode; side?: 'bottom' | 'left' }) {
  return (
    <div className="scrim" onClick={onClose}>
      <section className={`sheet sheet-${side}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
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
  const colours = PALETTES.find((p) => p.name === palette)!.colours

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
          {PALETTES.map((p) => (
            <button key={p.name} role="tab" aria-selected={p.name === palette} className={`chip ${p.name === palette ? 'on' : ''}`} onClick={() => setPalette(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
        <div className="swatches">
          {colours.map((c) => (
            <button key={c} className={`swatch ${d.colour_hex === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setD({ ...d, colour_hex: c })} />
          ))}
          <label className="hex">
            <span className="dot" style={{ background: isHex(d.colour_hex) ? d.colour_hex : 'transparent' }} />
            <input value={d.colour_hex} maxLength={7} aria-label="Custom HEX colour" onChange={(e) => setD({ ...d, colour_hex: e.target.value.trim() })} />
          </label>
        </div>
      </div>
      <label className="field">
        <span>Description (optional)</span>
        <textarea rows={2} maxLength={300} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
      </label>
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
export function ProjectDrawer(props: {
  user: User
  projects: Project[]
  project: Project
  onSwitch(p: Project): void
  onCreated(p: Project): void
  onRenamed(p: Project): void
  onLogout(): void
  onClose(): void
}) {
  const [name, setName] = useState('')
  const create = async () => {
    if (!name.trim()) return
    props.onCreated(await api.createProject(name.trim()))
    setName('')
  }
  return (
    <Sheet title="Projects" side="left" onClose={props.onClose}>
      <ul className="project-list">
        {props.projects.map((p) => (
          <li key={p.project_id}>
            <button className={p.project_id === props.project.project_id ? 'on' : ''} onClick={() => props.onSwitch(p)}>
              {p.project_name}
              <small>Updated {new Date(p.updated_at).toLocaleDateString()}</small>
            </button>
          </li>
        ))}
      </ul>
      <div className="inline-form">
        <input value={name} maxLength={80} placeholder="New project name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button className="btn primary" onClick={create}>Add</button>
      </div>
      <button className="link" onClick={async () => {
        const n = prompt('Rename project', props.project.project_name)?.trim()
        if (n) props.onRenamed(await api.updateProject(props.project.project_id, { project_name: n }))
      }}>Rename “{props.project.project_name}”</button>

      <h3 className="eyebrow">Export this project</h3>
      <div className="chips">
        {(['csv', 'geojson', 'json'] as const).map((f) => (
          <a key={f} className="chip" href={api.exportUrl(props.project.project_id, f)} download>{f.toUpperCase()}</a>
        ))}
      </div>

      <div className="drawer-foot">
        <span>{props.user.email}</span>
        <button className="link" onClick={props.onLogout}>Sign out</button>
      </div>
    </Sheet>
  )
}

// ---- search -----------------------------------------------------------
export function SearchSheet({ counties, constituencies, onPick, onClose }: { counties: UnitCollection; constituencies: UnitCollection; onPick(id: string): void; onClose(): void }) {
  const [q, setQ] = useState('')
  const countyName = new Map(counties.features.map((f) => [f.properties.unit_id, f.properties.name]))
  const term = q.trim().toLowerCase()
  const hits = constituencies.features
    .map((f) => f.properties)
    .filter((p) => !term || p.name.toLowerCase().includes(term) || (countyName.get(p.parent_id) ?? '').toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 60)
  return (
    <Sheet title="Find a constituency" onClose={onClose}>
      <input className="search" autoFocus value={q} placeholder="Constituency or county" onChange={(e) => setQ(e.target.value)} />
      <ul className="search-list">
        {hits.map((p) => (
          <li key={p.unit_id}>
            <button onClick={() => onPick(p.unit_id)}>{p.name}<small>{countyName.get(p.parent_id)} County</small></button>
          </li>
        ))}
        {!hits.length && <li className="muted">No matches</li>}
      </ul>
    </Sheet>
  )
}
