import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, type AuthConfig, ApiError, waitForServer, type AssignmentResult } from './api'
import { Login } from './components/Login'
import { MapView, type MapHandle, type UserLocation } from './components/MapView'
import { ClassSheet, ProjectDrawer } from './components/Sheets'
import { SearchBox } from './components/SearchBox'
import { LayersMenu } from './components/LayersMenu'
import { Brand } from './components/Brand'
import { MapDownload } from './components/MapDownload'
import { CreditsPage } from './components/CreditsPage'
import { SiteFooter, useFooterVisible } from './components/SiteFooter'
import { ThemeToggle } from './components/ThemeToggle'
import { AboutButton } from './components/About'
import { useTheme } from './theme'
import { DEFAULT_BOUNDARY, SidePanel, type BoundaryStyle } from './components/SidePanel'
import { KENYA_BBOX, collectionBBox, containsPoint } from './geo'
import { SyncQueue, loadPending, newOperationId } from './sync'
import type { MapClass, Mode, PlaceEntry, Project, SaveState, UnitCollection, User } from './types'

type SheetName = 'classes' | 'new-class' | 'projects' | 'download' | null
const LAST_PROJECT = 'mapor.project'
const LAST_PLACE = 'mapor.constituency'
const DEFAULT_PLACE = 'kasarani'
const BOUNDARY_KEY = 'mapor.boundary'
const PANES_KEY = 'mapor.panes'
type Panes = { left: number; right: number; map: number } // px, px, dvh
const DEFAULT_PANES: Panes = { left: 300, right: 280, map: 46 }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function stored<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }
  } catch {
    return fallback
  }
}

const SAVE_LABEL: Record<SaveState, string> = {
  idle: 'Saved', saving: 'Saving…', saved: 'Saved', delayed: 'Sync delayed', failed: 'Save failed',
}

export default function App() {
  const [config, setConfig] = useState<AuthConfig | null>(null)
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [fatal, setFatal] = useState('')
  const [waking, setWaking] = useState(false)

  useEffect(() => {
    let live = true
    waitForServer(() => live && setWaking(true)).then((up) => {
      if (!live) return
      if (!up) return setFatal('Cannot reach the Mapor server. Try again in a minute.')
      api.authConfig().then(setConfig).catch(() => setFatal('Cannot reach the Mapor server.'))
      api.me().then(setUser).catch(() => setUser(null))
    })
    return () => { live = false }
  }, [])

  if (fatal) return <main className="login"><div className="login-inner"><p className="eyebrow">Mapor</p><h1>Offline</h1><p className="lede">{fatal}</p></div></main>
  if (user === undefined || !config)
    return <div className="splash">MAPOR{waking && <small>Waking the server, this can take a minute…</small>}</div>
  if (!user) return <Login config={config} onLogin={setUser} />
  if (window.location.pathname.replace(/\/+$/, '') === '/credits') return <CreditsPage />
  return <Workspace user={user} onLogout={async () => { await api.logout(); setUser(null) }} />
}

function Workspace({ user, onLogout }: { user: User; onLogout(): void }) {
  // ---- geography ----------------------------------------------------
  const [counties, setCounties] = useState<UnitCollection | null>(null)
  const [constituencies, setConstituencies] = useState<UnitCollection | null>(null)
  const [geoError, setGeoError] = useState('')
  const [place, setPlace] = useState<string | null>(null)
  const [wards, setWards] = useState<UnitCollection | null>(null)
  const wardCache = useRef(new Map<string, UnitCollection>())
  const [places, setPlaces] = useState<PlaceEntry[] | null>(null)
  const [pendingWard, setPendingWard] = useState<string | null>(null)
  useEffect(() => { api.placeIndex().then(setPlaces).catch(() => setPlaces([])) }, [])

  // ---- project data -------------------------------------------------
  const [projects, setProjects] = useState<Project[]>([])
  const [project, setProject] = useState<Project | null>(null)
  const [classes, setClasses] = useState<MapClass[]>([])
  const [local, setLocal] = useState(new Map<string, string>()) // unit -> class_id, what the user sees
  const stamps = useRef(new Map<string, string>()) // unit -> server updated_at
  const queue = useRef<SyncQueue | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [pendingCount, setPendingCount] = useState(0)

  // ---- interaction --------------------------------------------------
  const [mode, setMode] = useState<Mode>('select')
  const [eraser, setEraser] = useState(false)
  const [selected, setSelected] = useState(new Set<string>())
  const [activeClass, setActiveClass] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [sheetColour, setSheetColour] = useState<string | undefined>(undefined)
  const [sheetEdit, setSheetEdit] = useState<string | undefined>(undefined)
  const openClassSheet = (kind: 'classes' | 'new-class', opts: { colour?: string; edit?: string } = {}) => {
    setSheetColour(opts.colour)
    setSheetEdit(opts.edit)
    setSheet(kind)
  }

  // Boundary line style and pane sizes are per-device preferences.
  const [boundary, setBoundary] = useState<BoundaryStyle>(() => {
    const b = stored(BOUNDARY_KEY, DEFAULT_BOUNDARY)
    // The old default ink colour now means "follow the theme".
    return b.colour === '#2a241e' ? { ...b, colour: 'auto' } : b
  })
  const [theme, setTheme] = useTheme()
  useEffect(() => { localStorage.setItem(BOUNDARY_KEY, JSON.stringify(boundary)) }, [boundary])
  const [panes, setPanes] = useState<Panes>(() => stored(PANES_KEY, DEFAULT_PANES))
  useEffect(() => { localStorage.setItem(PANES_KEY, JSON.stringify(panes)) }, [panes])

  /** Drag a pane edge. Left/right resize the side columns (desktop); "map" resizes the map height (mobile). */
  const startResize = (edge: 'left' | 'right' | 'map') => (e: React.PointerEvent) => {
    e.preventDefault()
    const start = { x: e.clientX, y: e.clientY, ...panes }
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      setPanes((p) => ({
        ...p,
        ...(edge === 'left' && { left: clamp(start.left + dx, 200, 480) }),
        ...(edge === 'right' && { right: clamp(start.right - dx, 220, 460) }),
        ...(edge === 'map' && { map: clamp(start.map + (dy / window.innerHeight) * 100, 28, 78) }),
      }))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const nudge = (edge: 'left' | 'right' | 'map') => (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    e.preventDefault()
    setPanes((p) => ({
      ...p,
      ...(edge === 'left' && { left: clamp(p.left + step * 16, 200, 480) }),
      ...(edge === 'right' && { right: clamp(p.right - step * 16, 220, 460) }),
      ...(edge === 'map' && { map: clamp(p.map + step * 3, 28, 78) }),
    }))
  }
  const [hover, setHover] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const mapRef = useRef<MapHandle>(null)
  const [footer, setFooter] = useFooterVisible()

  // ---- map layers ------------------------------------------------------
  const [streets, setStreets] = useState(() => localStorage.getItem('mapor.streets') === '1')
  useEffect(() => localStorage.setItem('mapor.streets', streets ? '1' : '0'), [streets])
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null)
  const [locating, setLocating] = useState(false)

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 4000)
  }, [])

  // Load the national layers once.
  useEffect(() => {
    Promise.all([api.counties(), api.constituencies()])
      .then(([c, k]) => {
        setCounties(c)
        setConstituencies(k)
        const saved = localStorage.getItem(LAST_PLACE)
        const known = (id: string | null) => id && k.features.some((f) => f.properties.unit_id === id)
        const kasarani = k.features.find((f) => f.properties.name.toLowerCase() === DEFAULT_PLACE)
        setPlace(known(saved) ? saved : kasarani?.properties.unit_id ?? k.features[0]?.properties.unit_id ?? null)
      })
      .catch((e) => setGeoError(e instanceof ApiError ? e.message : 'Could not load boundaries.'))
  }, [])

  // Lazy-load wards when entering a constituency.
  useEffect(() => {
    if (!place) return
    localStorage.setItem(LAST_PLACE, place)
    setSelected(new Set())
    const cached = wardCache.current.get(place)
    if (cached) return setWards(cached)
    api.wards(place)
      .then((w) => { wardCache.current.set(place, w); setWards(w) })
      .catch(() => { setWards(null); flash('No ward boundaries are available for this constituency yet.') })
  }, [place, flash])

  // Projects: pick the last used one, or create a first project.
  const projectsRequested = useRef(false)
  useEffect(() => {
    if (projectsRequested.current) return // StrictMode runs effects twice in dev
    projectsRequested.current = true
    api.projects().then(async (list) => {
      if (!list.length) list = [await api.createProject('My first project', 'Created automatically')]
      setProjects(list)
      const last = localStorage.getItem(LAST_PROJECT)
      setProject(list.find((p) => p.project_id === last) ?? list[0])
    })
  }, [])

  const onResult = useCallback((r: AssignmentResult) => {
    const server = new Map(r.assignments.map((a) => [a.geographic_unit_id, a]))
    for (const a of r.assignments) stamps.current.set(a.geographic_unit_id, a.updated_at)
    for (const u of r.removed) stamps.current.delete(u)
    const conflicted = r.results.flatMap((x) => x.conflicts)
    if (conflicted.length) {
      const stillPending = queue.current?.pendingUnits() ?? new Set()
      setLocal((prev) => {
        const next = new Map(prev)
        for (const u of conflicted) {
          if (stillPending.has(u)) continue
          const a = server.get(u)
          if (a) next.set(u, a.class_id)
          else next.delete(u)
        }
        return next
      })
      flash(`${conflicted.length} area${conflicted.length === 1 ? ' was' : 's were'} changed elsewhere — showing the latest version.`)
    }
  }, [flash])

  // Load a project's classes and assignments, then replay unsaved local changes.
  useEffect(() => {
    if (!project) return
    localStorage.setItem(LAST_PROJECT, project.project_id)
    let cancelled = false
    Promise.all([api.classes(project.project_id), api.assignments(project.project_id)]).then(([cls, asg]) => {
      if (cancelled) return
      const map = new Map(asg.map((a) => [a.geographic_unit_id, a.class_id]))
      stamps.current = new Map(asg.map((a) => [a.geographic_unit_id, a.updated_at]))
      for (const op of loadPending(project.project_id)) {
        for (const u of op.unit_ids) op.class_id ? map.set(u, op.class_id) : map.delete(u)
      }
      setClasses(cls)
      setLocal(map)
      setActiveClass(cls[0]?.class_id ?? null)
      queue.current = new SyncQueue(project.project_id, (s, n) => { setSaveState(s); setPendingCount(n) }, onResult)
    })
    return () => {
      cancelled = true
      queue.current?.dispose()
      queue.current = null
    }
  }, [project, onResult])

  // Big heading, but never broken mid-word: shrink only as far as the longest word needs.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const h = headingRef.current
    if (!h) return
    const fit = () => {
      h.style.fontSize = ''
      let size = parseFloat(getComputedStyle(h).fontSize)
      while (h.scrollWidth > h.clientWidth + 1 && size > 28) {
        size -= 2
        h.style.fontSize = `${size}px`
      }
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })

  // Keep the current constituency tab visible in the scrolling nav.
  useEffect(() => {
    document.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [place, constituencies])

  // Warn before closing with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (queue.current?.size) e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [])

  // ---- derived ------------------------------------------------------
  const classById = useMemo(() => new Map(classes.map((c) => [c.class_id, c])), [classes])
  const colourByUnit = useMemo(() => {
    const m = new Map<string, string>()
    for (const [u, c] of local) { const cls = classById.get(c); if (cls) m.set(u, cls.colour_hex) }
    return m
  }, [local, classById])
  const placeProps = constituencies?.features.find((f) => f.properties.unit_id === place)?.properties
  const countyProps = counties?.features.find((f) => f.properties.unit_id === placeProps?.parent_id)?.properties
  const siblings = useMemo(
    () => (constituencies?.features ?? []).map((f) => f.properties).filter((p) => p.parent_id === placeProps?.parent_id).sort((a, b) => a.name.localeCompare(b.name)),
    [constituencies, placeProps?.parent_id],
  )
  const wardIds = useMemo(() => (wards?.features ?? []).map((f) => f.properties.unit_id), [wards])
  const wardName = useMemo(() => new Map((wards?.features ?? []).map((f) => [f.properties.unit_id, f.properties.name])), [wards])
  const hereCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const id of wardIds) { const c = local.get(id); if (c && classById.has(c)) m.set(c, (m.get(c) ?? 0) + 1) }
    return m
  }, [wardIds, local, classById])
  const projectCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of local.values()) m.set(c, (m.get(c) ?? 0) + 1)
    return m
  }, [local])
  const classifiedHere = [...hereCounts.values()].reduce((a, b) => a + b, 0)
  const unclassifiedHere = wardIds.filter((id) => !classById.has(local.get(id) ?? ''))
  const active = activeClass ? classById.get(activeClass) ?? null : null

  // ---- actions ------------------------------------------------------
  const assign = useCallback((unitIds: string[], classId: string | null) => {
    if (!queue.current) return
    const ids = unitIds.filter((u) => (local.get(u) ?? null) !== classId)
    if (!ids.length) return
    const pending = queue.current.pendingUnits()
    const expected: Record<string, string> = {}
    for (const u of ids) if (!pending.has(u)) expected[u] = stamps.current.get(u) ?? ''
    setLocal((prev) => {
      const next = new Map(prev)
      for (const u of ids) classId ? next.set(u, classId) : next.delete(u)
      return next
    })
    queue.current.enqueue({ operation_id: newOperationId(), unit_ids: ids, class_id: classId, expected })
  }, [local])

  const onPaint = useCallback((ids: string[]) => {
    if (!eraser && !active) { openClassSheet('new-class'); return }
    assign(ids, eraser ? null : active!.class_id)
  }, [assign, eraser, active])

  const toggle = useCallback((id: string) => {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }, [])

  const applyToSelection = (classId: string | null) => {
    if (classId === undefined) return
    assign([...selected], classId)
    setSelected(new Set())
  }

  /**
   * Optional "find me": asks the browser for the position once (the browser asks the user first),
   * opens the constituency that contains it and centres the map there. The position stays in
   * this page; it is never sent to the server.
   */
  const locate = () => {
    if (userLocation) return setUserLocation(null)
    if (!('geolocation' in navigator)) return flash('This browser cannot share your location.')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false)
        const here: [number, number] = [coords.longitude, coords.latitude]
        setUserLocation({ lng: here[0], lat: here[1], accuracy: coords.accuracy })
        const home = constituencies?.features.find((f) => containsPoint(f.geometry, here))
        if (!home) {
          flash('You appear to be outside Kenya.')
          return mapRef.current?.flyTo(here, 11)
        }
        if (home.properties.unit_id !== place) setPlace(home.properties.unit_id)
        // Fly after the constituency's own fit has started, so the location wins.
        window.setTimeout(() => mapRef.current?.flyTo(here, 13), home.properties.unit_id !== place ? 900 : 0)
      },
      (err) => {
        setLocating(false)
        flash(err.code === err.PERMISSION_DENIED ? 'Location is off. You can allow it in your browser settings.' : 'Could not find your location. Try again.')
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    )
  }

  /** Jump to a searched place: counties zoom to fit, constituencies open, wards open and get selected. */
  const pickPlace = (p: PlaceEntry) => {
    if (p.level === 'county') {
      const f = counties?.features.find((x) => x.properties.unit_id === p.id)
      if (f) mapRef.current?.fit(collectionBBox({ type: 'FeatureCollection', features: [f] }))
    } else if (p.level === 'constituency') {
      setPlace(p.id)
    } else {
      setPlace(p.parent_id)
      setPendingWard(p.id)
    }
  }

  // Select a searched ward once its constituency's wards have loaded.
  useEffect(() => {
    if (!pendingWard || !wards?.features.some((f) => f.properties.unit_id === pendingWard)) return
    setMode('select')
    setSelected(new Set([pendingWard]))
    setPendingWard(null)
  }, [wards, pendingWard])

  const switchProject = (p: Project) => { setSheet(null); if (p.project_id !== project?.project_id) setProject(p) }

  // ---- render -------------------------------------------------------
  const title = placeProps?.name ?? (geoError ? 'Kenya' : '…')
  return (
    <div className={`shell ${footer ? 'has-footer' : ''}`} style={{ '--left-w': `${panes.left}px`, '--right-w': `${panes.right}px`, '--map-h': `${panes.map}dvh` } as React.CSSProperties}>
      <div className="gridlines" aria-hidden="true"><i /><i /><i /><i /></div>

      <header className="topbar">
        <div className="topbar-start">
          <Brand mark />
          <button className="burger" aria-label="Projects and settings" onClick={() => setSheet('projects')}><span /><span /></button>
        </div>
        <SearchBox places={places} onPick={pickPlace} />
        <nav className="tabs" aria-label="Places">
          <button className="tab" onClick={() => mapRef.current?.fit(KENYA_BBOX)}>Kenya</button>
          {siblings.map((s) => (
            <button key={s.unit_id} className={`tab ${s.unit_id === place ? 'on' : ''}`} aria-current={s.unit_id === place} onClick={() => setPlace(s.unit_id)}>{s.name}</button>
          ))}
        </nav>
        <button className={`save save-${saveState}`} onClick={() => saveState === 'failed' || saveState === 'delayed' ? queue.current?.retry() : undefined} title={pendingCount ? `${pendingCount} change(s) not yet saved` : saveState === 'idle' ? 'All changes saved' : undefined}>
          <i />{SAVE_LABEL[saveState]}
        </button>
        <div className="nav-tools">
          <LayersMenu streets={streets} onStreets={() => setStreets((v) => !v)}
            locating={locating} located={!!userLocation} onLocate={locate} />
          <AboutButton />
          <ThemeToggle theme={theme} onChange={setTheme} />
        </div>
      </header>

      <section className="intro">
        <p className="eyebrow">{countyProps ? `${countyProps.name} County` : 'Kenya'}</p>
        <h1 ref={headingRef}>{title}</h1>
        <div className="intro-meta">
          <span><b>{wardIds.length}</b> wards</span>
          {project && <span className="intro-project" title="Current project">{project.project_name}</span>}
        </div>
        <p className="lede">
          {geoError || (mode === 'select' ? 'Tap wards to select them, then apply a class.' : 'Drag across wards to paint. Use two fingers to move the map.')}
        </p>
        <button className="details" onClick={() => openClassSheet('classes')}>
          Classes <b>{classes.length}</b> <span aria-hidden>↗</span>
        </button>
      </section>

      <main className="stage">
        {place && project && (
          <button className="map-download" onClick={() => setSheet('download')} title="Download this map as a poster">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />
            </svg>
            <span>Download map</span>
          </button>
        )}
        <MapView
          ref={mapRef}
          counties={counties}
          constituencies={constituencies}
          wards={wards}
          currentConstituency={place}
          colourByUnit={colourByUnit}
          selected={selected}
          mode={mode}
          paintColour={eraser ? null : active?.colour_hex ?? null}
          onTapWard={toggle}
          onPaint={onPaint}
          onPickConstituency={setPlace}
          onHover={setHover}
          boundary={boundary}
          streets={streets}
          userLocation={userLocation}
          theme={theme}
        />
        {hover && <div className="hover-chip">{hover}</div>}
        {toast && <div className="toast" role="status">{toast}</div>}

        <div className="legend">
          {classes.map((c) => (
            <button key={c.class_id} className={c.class_id === activeClass ? 'on' : ''} onClick={() => setActiveClass(c.class_id)}>
              <span className="dot" style={{ background: c.colour_hex }} />{c.class_name}<b>{hereCounts.get(c.class_id) ?? 0}</b>
            </button>
          ))}
          <button onClick={() => { setMode('select'); setSelected(new Set(unclassifiedHere)) }} title="Select unclassified wards">
            <span className="dot hollow" />Unclassified<b>{unclassifiedHere.length}</b>
          </button>
        </div>

        <div className="resizer resizer-map" role="separator" aria-orientation="horizontal" aria-label="Resize map height" tabIndex={0}
          onPointerDown={startResize('map')} onKeyDown={nudge('map')}><i /></div>

        <div className="zoom">
          <button aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>+</button>
          <button aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>−</button>
        </div>
      </main>

      <div className="resizer resizer-left" role="separator" aria-orientation="vertical" aria-label="Resize left pane" tabIndex={0}
        onPointerDown={startResize('left')} onKeyDown={nudge('left')}><i /></div>
      <div className="resizer resizer-right" role="separator" aria-orientation="vertical" aria-label="Resize right pane" tabIndex={0}
        onPointerDown={startResize('right')} onKeyDown={nudge('right')}><i /></div>

      <SidePanel
        stats={{ here: classifiedHere, total: wardIds.length, placeName: placeProps?.name ?? 'this area', project: local.size, classes: classes.length }}
        classes={classes}
        counts={hereCounts}
        activeClass={activeClass}
        boundary={boundary}
        onPickClass={setActiveClass}
        onEditClass={(id) => openClassSheet('classes', { edit: id })}
        onNewClass={(colour) => openClassSheet('new-class', { colour })}
        onBoundary={setBoundary}
      />

      {footer && <SiteFooter className="in-shell" onHide={() => setFooter(false)} />}

      <footer className="toolbar">
        <div className="segmented" role="radiogroup" aria-label="Mode">
          <button role="radio" aria-checked={mode === 'select'} className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')}>Select</button>
          <button role="radio" aria-checked={mode === 'paint'} className={mode === 'paint' ? 'on' : ''} onClick={() => { setMode('paint'); setSelected(new Set()) }}>Paint</button>
        </div>

        <button className="class-btn" onClick={() => openClassSheet(classes.length ? 'classes' : 'new-class')}>
          {active ? <><span className="dot" style={{ background: active.colour_hex }} />{active.class_name}</> : '+ Create a class'}
          <span aria-hidden className="caret">▾</span>
        </button>

        {mode === 'paint' && (
          <button className={`chip ${eraser ? 'on' : ''}`} onClick={() => setEraser((e) => !e)} aria-pressed={eraser}>Eraser</button>
        )}

        {mode === 'select' && selected.size > 0 && (
          <div className="selection">
            <span className="sel-count" title={[...selected].map((id) => wardName.get(id)).join(', ')}>{selected.size} selected</span>
            <button className="btn primary" disabled={!active} onClick={() => active && applyToSelection(active.class_id)}>Apply</button>
            <button className="btn ghost" onClick={() => applyToSelection(null)}>Unclassify</button>
            <button className="icon-btn" aria-label="Clear selection" onClick={() => setSelected(new Set())}>✕</button>
          </div>
        )}
        {saveState === 'failed' && (
          <div className="selection">
            <span className="error">{pendingCount} change(s) could not be saved.</span>
            <button className="btn ghost" onClick={() => queue.current?.retry()}>Retry</button>
            <button className="btn ghost" onClick={() => { if (confirm('Discard the unsaved changes? They will be lost.')) { queue.current?.discard(); setProject((p) => (p ? { ...p } : p)) } }}>Discard</button>
          </div>
        )}
      </footer>

      {sheet === 'projects' && project && (
        <ProjectDrawer user={user} projects={projects} project={project} onClose={() => setSheet(null)} onSwitch={switchProject} onLogout={onLogout}
          footerHidden={!footer} onShowFooter={() => setFooter(true)}
          onCreated={(p) => { setProjects((ps) => [...ps, p]); switchProject(p) }}
          onRenamed={(p) => { setProjects((ps) => ps.map((x) => (x.project_id === p.project_id ? p : x))); setProject(p) }} />
      )}
      {sheet === 'download' && project && place && (
        <MapDownload project={project} placeId={place} placeName={title} theme={theme}
          unsaved={saveState !== 'idle' && saveState !== 'saved'} onClose={() => setSheet(null)} />
      )}
      {(sheet === 'classes' || sheet === 'new-class') && project && (
        <ClassSheet
          project={project} classes={classes} counts={projectCounts} activeClass={activeClass} startNew={sheet === 'new-class'}
          startColour={sheetColour} startEdit={sheetEdit}
          onClose={() => setSheet(null)}
          onPick={(id) => { setActiveClass(id); setSheet(null) }}
          onCreated={(c) => { setClasses((cs) => [...cs, c]); setActiveClass(c.class_id); setSheet(null) }}
          onUpdated={(c) => setClasses((cs) => cs.map((x) => (x.class_id === c.class_id ? c : x)))}
          onDeleted={(id) => {
            setClasses((cs) => cs.filter((x) => x.class_id !== id))
            setLocal((prev) => new Map([...prev].filter(([, c]) => c !== id)))
            if (activeClass === id) setActiveClass(null)
          }}
        />
      )}
    </div>
  )
}
