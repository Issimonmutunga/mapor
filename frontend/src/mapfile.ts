// Turn the server's poster SVG into downloadable files. The title font is embedded so the SVG and
// the PNG look the same on any machine; labels use system sans fonts, which images can always reach.
import fellUrl from '@fontsource/im-fell-english/files/im-fell-english-latin-400-normal.woff2?url'

let fontCss: Promise<string> | null = null

function embeddedFont(): Promise<string> {
  fontCss ??= fetch(fellUrl)
    .then((r) => r.blob())
    .then((b) => new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(`@font-face{font-family:'IM Fell English';src:url(${reader.result}) format('woff2');}`)
      reader.readAsDataURL(b)
    }))
    .catch(() => '')
  return fontCss
}

export async function withFont(svg: string): Promise<string> {
  const css = await embeddedFont()
  return css ? svg.replace(/(<svg[^>]*>)/, `$1<style>${css}</style>`) : svg
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function saveSvg(svg: string, name: string) {
  save(new Blob([await withFont(svg)], { type: 'image/svg+xml' }), `${name}.svg`)
}

/** Rasterise at `scale` × the poster's 1600×1200 size (3 → 4800×3600, print quality). */
export async function savePng(svg: string, name: string, scale = 3) {
  const url = URL.createObjectURL(new Blob([await withFont(svg)], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Could not draw the map')); img.src = url })
    await document.fonts?.ready
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600 * scale, height: 1200 * scale })
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    if (!blob) throw new Error('Could not create the PNG')
    save(blob, `${name}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function fileName(place: string, project: string) {
  return `mapor-${place}-${project}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
}
