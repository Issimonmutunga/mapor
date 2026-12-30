import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap, MapMouseEvent, MapTouchEvent, SymbolLayerSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { KENYA_BBOX, collectionBBox, type BBox } from '../geo'
import type { Mode, UnitCollection } from '../types'
import type { BoundaryStyle } from './SidePanel'
import { MAP_THEMES, readTheme, type Theme } from '../theme'

const BG = MAP_THEMES[readTheme()].bg
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const EMPTY: UnitCollection = { type: 'FeatureCollection', features: [] }
const STREET_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']
/** Line width by road class and zoom; `k` thickens the casing. */
const streetWidth = (k: number): maplibregl.ExpressionSpecification => [
  'interpolate', ['exponential', 1.5], ['zoom'],
  9, ['*', k, ['match', ['get', 'class'], ['motorway', 'trunk'], 1.4, ['primary', 'secondary'], 1, 0.3]],
  13, ['*', k, ['match', ['get', 'class'], ['motorway', 'trunk'], 3.5, ['primary', 'secondary'], 2.6, 'tertiary', 2, 1.2]],
  16, ['*', k, ['match', ['get', 'class'], ['motorway', 'trunk'], 9, ['primary', 'secondary'], 7, 'tertiary', 6, 'service', 2.5, 4]],
]
const GLYPHS = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf'
const LABEL_FONT = ['Open Sans Semibold']

/** Points at each polygon's precomputed label position, carrying its code and name. */
function labelPoints(fc: UnitCollection | null): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: (fc?.features ?? [])
      .filter((f) => f.properties.lx != null && f.properties.code)
      .map((f) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [f.properties.lx!, f.properties.ly!] },
        properties: { unit_id: f.properties.unit_id, code: f.properties.code, name: f.properties.name },
      })),
  }
}

const labelLayout = (size: number): SymbolLayerSpecification['layout'] => ({
  'text-field': ['get', 'code'],
  'text-font': LABEL_FONT,
  'text-size': size,
  'text-letter-spacing': 0.08,
  'text-allow-overlap': false,
  'text-padding': 2,
})
const labelPaint = { 'text-color': '#2a241e', 'text-halo-color': '#fbf4f1', 'text-halo-width': 1.6, 'text-halo-blur': 0.4 }

export type MapHandle = { zoomIn(): void; zoomOut(): void; fit(box: BBox | null): void; flyTo(lngLat: [number, number], zoom?: number): void }
export type UserLocation = { lng: number; lat: number; accuracy: number }

type Props = {
  counties: UnitCollection | null
  constituencies: UnitCollection | null
  wards: UnitCollection | null
  currentConstituency: string | null
  colourByUnit: Map<string, string>
  selected: Set<string>
  mode: Mode
  paintColour: string | null
  onTapWard(id: string): void
  onPaint(ids: string[]): void
  onPickConstituency(id: string): void
  onHover(name: string | null): void
  boundary: BoundaryStyle
  streets: boolean
  userLocation: UserLocation | null
  theme: Theme
}

export const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const ready = useRef(false)
  // Bumped when the style finishes loading, so data and colour effects re-run then.
  const [loaded, setLoaded] = useState(false)
  const latest = useRef(props)
  latest.current = props

  useImperativeHandle(ref, () => ({
    zoomIn: () => map.current?.zoomIn(),
    zoomOut: () => map.current?.zoomOut(),
    fit: (box) => box && map.current?.fitBounds(box, { padding: 32, duration: 700 }),
    flyTo: (center, zoom = 13) => map.current?.flyTo({ center, zoom, duration: 900 }),
  }))

  // ---- create map once ----------------------------------------------
  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      bounds: KENYA_BBOX,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      style: {
        version: 8,
        glyphs: GLYPHS,
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          },
          dem: {
            type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 12, encoding: 'terrarium',
            attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen / AWS Terrain Tiles</a>',
          },
          // Street network (OpenMapTiles schema), free and keyless from OpenFreeMap.
          streets: {
            type: 'vector', url: 'https://tiles.openfreemap.org/planet',
            attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>',
          },
          me: { type: 'geojson', data: EMPTY },
          counties: { type: 'geojson', data: EMPTY, promoteId: 'unit_id' },
          constituencies: { type: 'geojson', data: EMPTY, promoteId: 'unit_id' },
          wards: { type: 'geojson', data: EMPTY, promoteId: 'unit_id' },
          'county-labels': { type: 'geojson', data: EMPTY },
          'constituency-labels': { type: 'geojson', data: EMPTY },
          'ward-labels': { type: 'geojson', data: EMPTY },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': BG } },
          // Basemap is desaturated and faint so classification colours carry the map.
          { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -1, 'raster-opacity': 0.22, 'raster-contrast': -0.1 } },
          {
            id: 'shade', type: 'hillshade', source: 'dem',
            paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#6b4f35', 'hillshade-highlight-color': '#fffaf2', 'hillshade-accent-color': '#8a6a4a' },
          },
          // Streets sit under every boundary, as guidance. Hidden until switched on.
          {
            id: 'streets-casing', type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: 9,
            filter: ['match', ['get', 'class'], STREET_CLASSES, true, false],
            layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#2a241e', 'line-opacity': 0.45, 'line-width': streetWidth(1.8) },
          },
          {
            id: 'streets', type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: 9,
            filter: ['match', ['get', 'class'], STREET_CLASSES, true, false],
            layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#fffaf5', 'line-width': streetWidth(1) },
          },
          {
            id: 'constituency-fill', type: 'fill', source: 'constituencies',
            paint: { 'fill-color': '#1f1a15', 'fill-opacity': ['case', ['boolean', ['feature-state', 'current'], false], 0, 0.03] },
          },
          // Boundaries are clearly visible by default; width and colour follow the user's settings.
          { id: 'constituency-line', type: 'line', source: 'constituencies', layout: { 'line-join': 'round' }, paint: { 'line-color': '#2a241e', 'line-opacity': 0.75, 'line-width': 1.6 } },
          { id: 'county-line', type: 'line', source: 'counties', layout: { 'line-join': 'round' }, paint: { 'line-color': '#2a241e', 'line-opacity': 0.9, 'line-width': 2.4 } },
          {
            id: 'ward-fill', type: 'fill', source: 'wards',
            paint: {
              // Unclassified wards are a faint wash so class colours carry the map.
              'fill-color': ['coalesce', ['feature-state', 'colour'], '#fffaf5'],
              'fill-opacity': [
                'case',
                ['==', ['feature-state', 'colour'], null], ['case', ['boolean', ['feature-state', 'hover'], false], 0.7, 0.45],
                ['boolean', ['feature-state', 'hover'], false], 0.75, 0.92,
              ],
            },
          },
          { id: 'ward-line', type: 'line', source: 'wards', paint: { 'line-color': '#5a4a3c', 'line-opacity': 0.55, 'line-width': 0.9, 'line-dasharray': [3, 2] } },
          // Outline of the constituency being worked on, drawn above the wards.
          {
            id: 'constituency-current', type: 'line', source: 'constituencies', layout: { 'line-join': 'round' },
            filter: ['==', ['get', 'unit_id'], ''],
            paint: { 'line-color': '#2a241e', 'line-opacity': 0.9, 'line-width': 2.2 },
          },
          // Short codes inside polygons: counties when zoomed out, constituencies in between,
          // wards of the current constituency up close. Hover still shows the full name.
          { id: 'county-label', type: 'symbol', source: 'county-labels', maxzoom: 8, layout: labelLayout(13), paint: labelPaint },
          {
            id: 'constituency-label', type: 'symbol', source: 'constituency-labels', minzoom: 7.5,
            filter: ['!=', ['get', 'unit_id'], ''], layout: labelLayout(11.5), paint: { ...labelPaint, 'text-color': '#4a3f34' },
          },
          { id: 'ward-label', type: 'symbol', source: 'ward-labels', minzoom: 9.5, layout: labelLayout(11), paint: labelPaint },
          {
            id: 'ward-selected', type: 'line', source: 'wards',
            filter: ['==', ['get', 'unit_id'], ''],
            paint: { 'line-color': '#1f1a15', 'line-width': 3 },
          },
          // The user's position (only if they asked for it): accuracy halo and a dot.
          { id: 'me-accuracy', type: 'circle', source: 'me', filter: ['==', ['get', 'kind'], 'accuracy'],
            paint: { 'circle-color': '#3a6ea5', 'circle-opacity': 0.12, 'circle-stroke-color': '#3a6ea5', 'circle-stroke-opacity': 0.35, 'circle-stroke-width': 1,
              'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, 0, 22, ['/', ['get', 'metres'], 0.0187]] } },
          { id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['get', 'kind'], 'dot'],
            paint: { 'circle-color': '#3a6ea5', 'circle-radius': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } },
        ],
      },
    })
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    m.touchZoomRotate.disableRotation()
    map.current = m
    if (import.meta.env.DEV) (window as unknown as { __maporMap: MLMap }).__maporMap = m

    let painting = false
    let stroke = new Set<string>()
    let hovered: string | null = null

    const wardsAt = (point: maplibregl.Point, radius: number) =>
      m.queryRenderedFeatures(
        [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]],
        { layers: ['ward-fill'] },
      )

    const paintAt = (point: maplibregl.Point) => {
      const colour = latest.current.paintColour
      for (const f of wardsAt(point, 6)) {
        const id = f.properties.unit_id as string
        if (!stroke.has(id)) {
          stroke.add(id)
          m.setFeatureState({ source: 'wards', id }, { colour: colour ?? null })
        }
      }
    }

    const start = (e: MapMouseEvent | MapTouchEvent) => {
      if (latest.current.mode !== 'paint') return
      if ('touches' in e.originalEvent && e.originalEvent.touches.length > 1) return
      painting = true
      stroke = new Set()
      paintAt(e.point)
    }
    const move = (e: MapMouseEvent | MapTouchEvent) => {
      if (painting) {
        if ('touches' in e.originalEvent && e.originalEvent.touches.length > 1) {
          painting = false // second finger: the user is zooming, not painting
          return
        }
        paintAt(e.point)
      }
    }
    const end = () => {
      if (!painting) return
      painting = false
      if (stroke.size) latest.current.onPaint([...stroke])
    }

    m.on('mousedown', start)
    m.on('touchstart', start)
    m.on('mousemove', move)
    m.on('touchmove', move)
    m.on('mouseup', end)
    m.on('touchend', end)
    m.on('touchcancel', end)

    m.on('click', (e: MapMouseEvent) => {
      if (latest.current.mode === 'paint') return
      const ward = wardsAt(e.point, 0)[0]
      if (ward) return latest.current.onTapWard(ward.properties.unit_id as string)
      const c = m.queryRenderedFeatures(e.point, { layers: ['constituency-fill'] })[0]
      if (c) latest.current.onPickConstituency(c.properties.unit_id as string)
    })

    m.on('mousemove', (e: MapMouseEvent) => {
      const f = wardsAt(e.point, 0)[0] ?? m.queryRenderedFeatures(e.point, { layers: ['constituency-fill'] })[0]
      const id = (f?.properties.unit_id as string) ?? null
      m.getCanvas().style.cursor = f ? (latest.current.mode === 'paint' ? 'crosshair' : 'pointer') : ''
      if (id === hovered) return
      if (hovered) m.setFeatureState({ source: 'wards', id: hovered }, { hover: false })
      hovered = f?.source === 'wards' ? id : null
      if (hovered) m.setFeatureState({ source: 'wards', id: hovered }, { hover: true })
      latest.current.onHover(f ? (f.properties.name as string) : null)
    })
    m.on('mouseout', () => latest.current.onHover(null))

    m.on('load', () => {
      // Credits start collapsed behind the (i) button so they never cover controls.
      el.current?.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')
      ready.current = true
      sync()
      setLoaded(true)
    })
    return () => {
      ready.current = false
      m.remove()
    }
  }, [])

  // ---- data + state sync -------------------------------------------
  const sync = () => {
    const m = map.current
    if (!m || !ready.current) return
    const p = latest.current
    ;(m.getSource('counties') as GeoJSONSource).setData(p.counties ?? EMPTY)
    ;(m.getSource('constituencies') as GeoJSONSource).setData(p.constituencies ?? EMPTY)
    ;(m.getSource('wards') as GeoJSONSource).setData(p.wards ?? EMPTY)
    ;(m.getSource('county-labels') as GeoJSONSource).setData(labelPoints(p.counties))
    ;(m.getSource('constituency-labels') as GeoJSONSource).setData(labelPoints(p.constituencies))
    ;(m.getSource('ward-labels') as GeoJSONSource).setData(labelPoints(p.wards))
  }

  const prevData = useRef<unknown[]>([])
  useEffect(() => {
    const deps = [props.counties, props.constituencies, props.wards]
    if (!ready.current || deps.every((d, i) => d === prevData.current[i])) return
    prevData.current = deps
    sync()
    if (props.wards && props.wards.features.length) {
      map.current?.fitBounds(collectionBBox(props.wards)!, { padding: 32, duration: 700 })
    }
  }, [props.counties, props.constituencies, props.wards, loaded])

  useEffect(() => {
    const m = map.current
    if (!m || !ready.current) return
    const apply = () => {
      for (const f of props.wards?.features ?? []) {
        const id = f.properties.unit_id
        m.setFeatureState({ source: 'wards', id }, { colour: props.colourByUnit.get(id) ?? null })
      }
      m.setFilter('ward-selected', ['in', ['get', 'unit_id'], ['literal', [...props.selected]]])
      for (const f of props.constituencies?.features ?? []) {
        m.setFeatureState({ source: 'constituencies', id: f.properties.unit_id }, { current: f.properties.unit_id === props.currentConstituency })
      }
    }
    // Feature state needs the source to have parsed the new data.
    if (m.isSourceLoaded('wards')) apply()
    else m.once('idle', apply)
  }, [props.wards, props.constituencies, props.colourByUnit, props.selected, props.currentConstituency, loaded])

  // Boundary styling (width 0 hides the lines).
  useEffect(() => {
    const m = map.current
    if (!m || !ready.current) return
    const { width } = props.boundary
    const t = MAP_THEMES[props.theme]
    const colour = props.boundary.colour === 'auto' ? t.line : props.boundary.colour
    m.setPaintProperty('constituency-line', 'line-width', width)
    m.setPaintProperty('constituency-line', 'line-color', colour)
    m.setPaintProperty('county-line', 'line-width', width * 1.5)
    m.setPaintProperty('county-line', 'line-color', colour)
    m.setPaintProperty('constituency-current', 'line-width', width === 0 ? 0 : width + 0.8)
    m.setPaintProperty('constituency-current', 'line-color', t.current)
    m.setFilter('constituency-current', ['==', ['get', 'unit_id'], props.currentConstituency ?? ''])
    // The current constituency shows its wards' codes instead of its own.
    m.setFilter('constituency-label', ['!=', ['get', 'unit_id'], props.currentConstituency ?? ''])
  }, [props.boundary, props.currentConstituency, props.theme, loaded])

  // Theme and streets: every painted colour follows the theme. Streets show under the boundaries;
  // while they're on, ward colours turn translucent and the raster basemap fades out.
  useEffect(() => {
    const m = map.current
    if (!m || !ready.current) return
    const t = MAP_THEMES[props.theme]
    const on = props.streets
    const paint = (layer: string, prop: Parameters<MLMap['setPaintProperty']>[1], value: Parameters<MLMap['setPaintProperty']>[2]) => m.setPaintProperty(layer, prop, value)
    paint('bg', 'background-color', t.bg)
    paint('osm', 'raster-opacity', on ? t.osm.opacity * 0.4 : t.osm.opacity)
    paint('osm', 'raster-brightness-min', t.osm.invert ? 1 : 0)
    paint('osm', 'raster-brightness-max', t.osm.invert ? 0 : 1)
    paint('shade', 'hillshade-shadow-color', t.shade.shadow)
    paint('shade', 'hillshade-highlight-color', t.shade.highlight)
    paint('shade', 'hillshade-accent-color', t.shade.accent)
    paint('shade', 'hillshade-exaggeration', t.shade.exaggeration)
    m.setLayoutProperty('streets-casing', 'visibility', on ? 'visible' : 'none')
    m.setLayoutProperty('streets', 'visibility', on ? 'visible' : 'none')
    paint('streets-casing', 'line-color', t.streetCasing)
    paint('streets-casing', 'line-opacity', t.streetCasingOpacity)
    paint('streets', 'line-color', t.street)
    paint('streets', 'line-opacity', t.streetOpacity)
    paint('constituency-fill', 'fill-color', t.dim)
    paint('ward-line', 'line-color', t.wardLine)
    paint('ward-selected', 'line-color', t.selected)
    paint('ward-fill', 'fill-color', ['coalesce', ['feature-state', 'colour'], t.wash])
    const [washed, washedHover] = on ? t.washOpacity.map((x) => x * 0.4) : t.washOpacity
    const [filled, filledHover] = on ? [0.62, 0.5] : [0.92, 0.75]
    paint('ward-fill', 'fill-opacity', [
      'case',
      ['==', ['feature-state', 'colour'], null], ['case', ['boolean', ['feature-state', 'hover'], false], washedHover, washed],
      ['boolean', ['feature-state', 'hover'], false], filledHover, filled,
    ])
    for (const id of ['county-label', 'ward-label']) paint(id, 'text-color', t.label)
    paint('constituency-label', 'text-color', t.labelSoft)
    for (const id of ['county-label', 'constituency-label', 'ward-label']) paint(id, 'text-halo-color', t.halo)
    paint('me-accuracy', 'circle-color', t.me)
    paint('me-accuracy', 'circle-stroke-color', t.me)
    paint('me-dot', 'circle-color', t.me)
    paint('me-dot', 'circle-stroke-color', t.bg)
  }, [props.streets, props.theme, loaded])

  // User location marker.
  useEffect(() => {
    const m = map.current
    if (!m || !ready.current) return
    const loc = props.userLocation
    const pt = (kind: string, extra = {}) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [loc!.lng, loc!.lat] }, properties: { kind, ...extra } })
    ;(m.getSource('me') as GeoJSONSource).setData(
      loc ? { type: 'FeatureCollection', features: [pt('accuracy', { metres: loc.accuracy / Math.cos((loc.lat * Math.PI) / 180) }), pt('dot')] } : EMPTY,
    )
  }, [props.userLocation, loaded])

  useEffect(() => {
    const m = map.current
    if (!m) return
    if (props.mode === 'paint') m.dragPan.disable()
    else m.dragPan.enable()
  }, [props.mode])

  return <div ref={el} className="map-canvas" aria-label="Map of Kenya" role="application" />
})
