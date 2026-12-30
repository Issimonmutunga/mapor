import { useEffect, useState } from 'react'

/**
 * Mapor's "Leaf" palette, in a dark theme (default) and a light one.
 * CSS colours live in styles.css under [data-theme]; map colours live here, because
 * MapLibre paints with values, not CSS variables.
 */
export type Theme = 'dark' | 'light'

export const LEAF = { gold: '#DAA112', sage: '#809276', olive: '#666E51', teal: '#10383A', slate: '#768886', pale: '#E8ECE2' }

const KEY = 'mapor.theme'
const EVENT = 'mapor:theme'

export type MapTheme = {
  bg: string
  osm: { opacity: number; invert: boolean }
  shade: { shadow: string; highlight: string; accent: string; exaggeration: number }
  line: string // default boundary colour ("auto")
  wardLine: string
  current: string // outline of the constituency being worked on
  selected: string
  wash: string // unclassified ward tint
  washOpacity: [number, number] // normal, hover
  dim: string // other constituencies
  label: string
  labelSoft: string
  halo: string
  streetCasing: string
  streetCasingOpacity: number
  street: string
  streetOpacity: number
  me: string
}

export const MAP_THEMES: Record<Theme, MapTheme> = {
  dark: {
    bg: LEAF.teal,
    osm: { opacity: 0.16, invert: true },
    shade: { shadow: '#031416', highlight: '#3d7472', accent: '#0a2a2c', exaggeration: 0.5 },
    line: '#b9c6bf',
    wardLine: LEAF.slate,
    current: LEAF.gold,
    selected: LEAF.pale,
    wash: LEAF.pale,
    washOpacity: [0.05, 0.16],
    dim: '#000000',
    label: LEAF.pale,
    labelSoft: '#b9c6bf',
    halo: LEAF.teal,
    streetCasing: '#021012',
    streetCasingOpacity: 0.5,
    street: '#c9d3cc',
    streetOpacity: 0.55,
    me: '#6fb8ff',
  },
  light: {
    bg: '#f3f1ea',
    osm: { opacity: 0.22, invert: false },
    shade: { shadow: '#3f5a52', highlight: '#ffffff', accent: '#5b6b55', exaggeration: 0.45 },
    line: LEAF.teal,
    wardLine: '#4a6461',
    current: '#b8860b',
    selected: LEAF.teal,
    wash: '#ffffff',
    washOpacity: [0.45, 0.7],
    dim: LEAF.teal,
    label: LEAF.teal,
    labelSoft: '#3b5a57',
    halo: '#f3f1ea',
    streetCasing: LEAF.teal,
    streetCasingOpacity: 0.4,
    street: '#ffffff',
    streetOpacity: 1,
    me: '#2f6fb0',
  },
}

/** Landing relief: elevation (m) → colour. Teal lowlands, sage and olive hills, gold peaks. */
export const RELIEF: Record<Theme, [number, string][]> = {
  dark: [
    [0, '#0f3c3d'], [400, '#1c4d49'], [900, '#365f52'], [1500, '#5c6a4f'],
    [2100, '#7f7f43'], [2900, '#a98f2a'], [4000, LEAF.gold], [5200, '#f4e3a6'],
  ],
  light: [
    [0, '#e8ede4'], [400, '#d3dccd'], [900, '#b3c1a8'], [1500, LEAF.sage],
    [2100, LEAF.olive], [2900, '#9a8a3a'], [4000, LEAF.gold], [5200, '#fbf3d6'],
  ],
}

export const RELIEF_SHADE: Record<Theme, { shadow: string; highlight: string; accent: string; county: string }> = {
  dark: { shadow: '#021214', highlight: '#4f8784', accent: '#0a2a2c', county: LEAF.pale },
  light: { shadow: '#3f5a52', highlight: '#ffffff', accent: '#5b6b55', county: '#ffffff' },
}

export function readTheme(): Theme {
  return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
}

/** Put the theme on <html> and the browser chrome. Also called from index.html before React loads. */
export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', MAP_THEMES[t].bg)
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState(readTheme)
  useEffect(() => {
    const sync = () => setThemeState(readTheme())
    window.addEventListener(EVENT, sync)
    return () => window.removeEventListener(EVENT, sync)
  }, [])
  const setTheme = (t: Theme) => {
    localStorage.setItem(KEY, t)
    applyTheme(t)
    window.dispatchEvent(new Event(EVENT))
  }
  return [theme, setTheme]
}

/** WCAG relative-luminance contrast between two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** True when a class colour would be hard to see on the map in this theme. */
export const lowOnMap = (colour: string, t: Theme) => /^#[0-9a-f]{6}$/i.test(colour) && contrast(colour, MAP_THEMES[t].bg) < 1.5
