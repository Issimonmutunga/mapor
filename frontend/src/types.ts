import type { FeatureCollection, Geometry } from 'geojson'

export type UnitProps = {
  unit_id: string
  name: string
  level: 'county' | 'constituency' | 'ward'
  parent_id: string
  code?: string // Mapor 3-letter code
  iso_code?: string // ISO 3166-2:KE, counties only
  lx?: number // label point (inside the polygon)
  ly?: number
}
export type UnitCollection = FeatureCollection<Geometry, UnitProps>

export type User = { user_id: string; email: string; display_name: string }

export type Project = {
  project_id: string
  project_name: string
  description: string
  geographic_level: string
  status: string
  created_at: string
  updated_at: string
}

export type MapClass = {
  class_id: string
  project_id: string
  class_name: string
  colour_hex: string
  description: string
  created_at: string
}

export type Assignment = {
  assignment_id: string
  project_id: string
  geographic_unit_id: string
  class_id: string
  updated_at: string
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'delayed' | 'failed'
export type Mode = 'select' | 'paint'

/** One searchable place, from /geography/index. */
export type PlaceEntry = { id: string; name: string; level: UnitProps['level']; parent_id: string; code: string; iso_code: string }
