import { useEffect, useState } from 'react'
import { isHex } from './palettes'

/** Favourite colours, kept in this browser. Shared live between every component using the hook. */
const KEY = 'mapor.favourites'
const EVENT = 'mapor:favourites'
export const MAX_FAVOURITES = 16

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && isHex(c)).slice(0, MAX_FAVOURITES) : []
  } catch {
    return []
  }
}

function write(list: string[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
  window.dispatchEvent(new Event(EVENT))
}

export function useFavourites() {
  const [list, setList] = useState(read)
  useEffect(() => {
    const sync = () => setList(read())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync) // other tabs
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const has = (c: string) => list.includes(c.toLowerCase())
  const add = (c: string) => {
    const hex = c.toLowerCase()
    if (!isHex(hex) || has(hex)) return
    write([...list, hex].slice(-MAX_FAVOURITES))
  }
  const remove = (c: string) => write(list.filter((x) => x !== c.toLowerCase()))
  const toggle = (c: string) => (has(c) ? remove(c) : add(c))
  return { list, has, add, remove, toggle }
}
