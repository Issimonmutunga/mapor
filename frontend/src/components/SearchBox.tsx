import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { PlaceIndex, type SearchHit } from '../search'
import type { PlaceEntry } from '../types'

/** Autocomplete for counties, constituencies and wards. Collapses to an icon on phones. */
export function SearchBox({ places, onPick }: { places: PlaceEntry[] | null; onPick(p: PlaceEntry): void }) {
  const index = useMemo(() => (places ? new PlaceIndex(places) : null), [places])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false) // dropdown
  const [expanded, setExpanded] = useState(false) // phone: input shown
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const hits: SearchHit[] = useMemo(() => (index ? index.search(q) : []), [index, q])

  useEffect(() => setCursor(0), [q])
  useEffect(() => { if (expanded) input.current?.focus() }, [expanded])

  // "/" focuses search from anywhere, like most map apps.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== '/' || (e.target as HTMLElement).closest('input, textarea')) return
      e.preventDefault()
      setExpanded(true)
      input.current?.focus()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const choose = (hit: SearchHit) => {
    onPick(hit)
    setQ('')
    setOpen(false)
    setExpanded(false)
    input.current?.blur()
  }

  return (
    <div className={`searchbox ${expanded ? 'expanded' : ''}`}>
      <button className="search-toggle" aria-label="Search places" onClick={() => setExpanded(true)}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M13 13l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
      <div className="search-field">
        <input
          ref={input}
          value={q}
          placeholder={places ? 'Search a place or code…' : 'Loading places…'}
          disabled={!places}
          role="combobox"
          aria-expanded={open && hits.length > 0}
          aria-controls={listId}
          aria-activedescendant={hits[cursor] ? `${listId}-${cursor}` : undefined}
          aria-autocomplete="list"
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => { setOpen(false); if (!q) setExpanded(false) }, 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)) }
            else if (e.key === 'Enter' && hits[cursor]) { e.preventDefault(); choose(hits[cursor]) }
            else if (e.key === 'Escape') { setQ(''); setOpen(false); setExpanded(false); input.current?.blur() }
          }}
        />
        {open && q && (
          <ul className="search-results" id={listId} role="listbox">
            {hits.map((h, i) => (
              <li key={h.id} id={`${listId}-${i}`} role="option" aria-selected={i === cursor}
                onMouseDown={(e) => { e.preventDefault(); choose(h) }} onMouseEnter={() => setCursor(i)}>
                <span className="code">{h.code}</span>
                <span className="what">{h.name}<small>{h.context}</small></span>
              </li>
            ))}
            {!hits.length && <li className="none">No matching place</li>}
          </ul>
        )}
      </div>
    </div>
  )
}
