import type { Geometry } from 'geojson'
import type { UnitCollection } from './types'

export type BBox = [number, number, number, number]

function walk(coords: unknown, box: BBox) {
  if (typeof (coords as number[])[0] === 'number') {
    const [x, y] = coords as number[]
    if (x < box[0]) box[0] = x
    if (y < box[1]) box[1] = y
    if (x > box[2]) box[2] = x
    if (y > box[3]) box[3] = y
    return
  }
  for (const c of coords as unknown[]) walk(c, box)
}

export function bbox(geoms: Geometry[]): BBox | null {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity]
  for (const g of geoms) if ('coordinates' in g) walk(g.coordinates, box)
  return box[0] === Infinity ? null : box
}

export const collectionBBox = (fc: UnitCollection) => bbox(fc.features.map((f) => f.geometry))

export const KENYA_BBOX: BBox = [33.9, -4.7, 41.9, 5.0]

/** Ray-casting point-in-polygon for Polygon / MultiPolygon geometries (holes respected). */
export function containsPoint(g: Geometry, [x, y]: [number, number]): boolean {
  const inRing = (ring: number[][]) => {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
    return inside
  }
  const inPoly = (rings: number[][][]) => inRing(rings[0]) && !rings.slice(1).some(inRing)
  if (g.type === 'Polygon') return inPoly(g.coordinates)
  if (g.type === 'MultiPolygon') return g.coordinates.some(inPoly)
  return false
}
