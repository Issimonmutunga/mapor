import * as maplibregl from 'maplibre-gl'
import type { Map as MLMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson'
import { KENYA_BBOX } from '../geo'
import type { UnitCollection } from '../types'
import { MAP_THEMES, RELIEF, RELIEF_SHADE, type Theme } from '../theme'

// Open elevation tiles (Mapzen terrain, hosted on AWS Open Data). Terrarium-encoded RGB.
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const DEM_ATTRIBUTION = 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen / AWS Terrain Tiles</a>'

/** A world-sized polygon with Kenya cut out: paints everything outside the country as paper. */
function maskOutside(outline: UnitCollection): Feature<Polygon> {
  const world: Position[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]
  const holes: Position[][] = []
  for (const f of outline.features) {
    const g = f.geometry as Polygon | MultiPolygon
    if (g.type === 'Polygon') holes.push(g.coordinates[0])
    else for (const p of g.coordinates) holes.push(p[0])
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...holes] } }
}

export function ReliefMap({ outline, counties, theme }: { outline: UnitCollection | null; counties: UnitCollection | null; theme: Theme }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)

  useEffect(() => {
    if (!outline) return
    const t = theme
    const paper = MAP_THEMES[t].bg
    const shade = RELIEF_SHADE[t]
    const m = new maplibregl.Map({
      container: el.current!,
      bounds: KENYA_BBOX,
      fitBoundsOptions: { padding: { top: 12, bottom: 12, left: 8, right: 8 } },
      // North-up and only slightly tilted: the country reads upright, the relief still lifts.
      pitch: 18,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      scrollZoom: false,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 12, encoding: 'terrarium', attribution: DEM_ATTRIBUTION },
          terrain: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 11, encoding: 'terrarium' },
          mask: { type: 'geojson', data: maskOutside(outline) },
          counties: { type: 'geojson', data: counties ?? { type: 'FeatureCollection', features: [] } },
        },
        terrain: { source: 'terrain', exaggeration: 2.2 },
        layers: [
          { id: 'paper', type: 'background', paint: { 'background-color': paper } },
          {
            id: 'relief', type: 'color-relief', source: 'dem',
            paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...RELIEF[t].flat()] },
          },
          {
            id: 'shade', type: 'hillshade', source: 'dem',
            paint: {
              'hillshade-exaggeration': 0.7,
              'hillshade-shadow-color': shade.shadow,
              'hillshade-highlight-color': shade.highlight,
              'hillshade-accent-color': shade.accent,
              'hillshade-illumination-direction': 315,
            },
          },
          { id: 'county-line', type: 'line', source: 'counties', paint: { 'line-color': shade.county, 'line-opacity': 0.3, 'line-width': 0.6 } },
          { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': paper } },
        ],
      },
    })
    m.touchZoomRotate.disableRotation()
    map.current = m

    m.on('load', () => {
      el.current?.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')
    })
    // Keep the whole country in frame whenever the box changes size (layout, rotation, fonts).
    const fit = () => {
      m.resize()
      m.fitBounds(KENYA_BBOX, { padding: { top: 12, bottom: 12, left: 8, right: 8 }, pitch: 18, bearing: 0, animate: false })
    }
    const observer = new ResizeObserver(fit)
    observer.observe(el.current!)

    return () => { observer.disconnect(); m.remove(); map.current = null }
    // Rebuilt on theme change: layers draped on 3D terrain don't repaint reliably when recoloured in place.
  }, [outline, counties, theme])

  return <div ref={el} className="relief-canvas" role="img" aria-label="Three-dimensional relief map of Kenya" />
}
