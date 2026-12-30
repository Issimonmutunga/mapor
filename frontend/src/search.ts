import type { PlaceEntry } from './types'

/**
 * Place search using character n-gram embeddings.
 *
 * Every place name becomes a sparse vector of its letter bigrams and trigrams
 * (L2-normalised); a query is embedded the same way and ranked by cosine
 * similarity. This tolerates typos, missing letters and partial words
 * ("kasarni", "embaksi n") with no model download or network call, and is fast
 * enough to re-rank all ~1,800 Kenyan places on every keystroke.
 */

type Vec = Map<string, number>

export const normalise = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function embed(text: string): Vec {
  const v: Vec = new Map()
  for (const word of normalise(text).split(' ')) {
    if (!word) continue
    const w = ` ${word} `
    for (let i = 0; i < w.length - 1; i++) {
      const bi = w.slice(i, i + 2)
      v.set(bi, (v.get(bi) ?? 0) + 0.5)
      if (i < w.length - 2) {
        const tri = w.slice(i, i + 3)
        v.set(tri, (v.get(tri) ?? 0) + 1)
      }
    }
  }
  let norm = 0
  for (const x of v.values()) norm += x * x
  norm = Math.sqrt(norm) || 1
  for (const [k, x] of v) v.set(k, x / norm)
  return v
}

function cosine(a: Vec, b: Vec): number {
  const [small, large] = a.size < b.size ? [a, b] : [b, a]
  let dot = 0
  for (const [k, x] of small) {
    const y = large.get(k)
    if (y) dot += x * y
  }
  return dot
}

export type SearchHit = PlaceEntry & { score: number; context: string }

const LEVEL_WEIGHT = { county: 0.06, constituency: 0.04, ward: 0 } as const
const LEVEL_LABEL = { county: 'County', constituency: 'Constituency', ward: 'Ward' } as const

export class PlaceIndex {
  private items: { entry: PlaceEntry; vec: Vec; norm: string; context: string }[]

  constructor(entries: PlaceEntry[]) {
    const byId = new Map(entries.map((e) => [e.id, e]))
    this.items = entries.map((entry) => {
      const parent = byId.get(entry.parent_id)
      const grand = parent && byId.get(parent.parent_id)
      const where =
        entry.level === 'ward' ? [parent?.name, grand?.name].filter(Boolean).join(', ')
        : entry.level === 'constituency' ? `${parent?.name ?? ''} County`
        : entry.iso_code
      return { entry, vec: embed(entry.name), norm: normalise(entry.name), context: `${LEVEL_LABEL[entry.level]} · ${where}` }
    })
  }

  search(query: string, limit = 8): SearchHit[] {
    const q = normalise(query)
    if (!q) return []
    const qCode = query.trim().toUpperCase()
    const qVec = embed(q)
    const hits: SearchHit[] = []
    for (const it of this.items) {
      let score = q.length >= 3 ? cosine(qVec, it.vec) : 0
      if (it.norm.startsWith(q)) score += 0.6
      else if (it.norm.split(' ').some((w) => w.startsWith(q))) score += 0.35
      if (it.entry.code === qCode || it.entry.iso_code === qCode) score += 1.2
      if (score < 0.28) continue
      hits.push({ ...it.entry, score: score + LEVEL_WEIGHT[it.entry.level], context: it.context })
    }
    return hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit)
  }
}
