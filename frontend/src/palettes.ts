// A palette only offers colours. A class is a named object the user creates and assigns.
export const PALETTES: { name: string; colours: string[] }[] = [
  // Mapor's own palette, plus tints that stay visible on both the dark and light maps.
  { name: 'Leaf', colours: ['#daa112', '#809276', '#666e51', '#768886', '#e8c766', '#b5c2a8', '#c46f3c', '#10383a'] },
  { name: 'Earth', colours: ['#6f7d22', '#a8a03c', '#d3b26a', '#b5763a', '#8a5a34', '#5c4030', '#c7b9a3'] },
  { name: 'Ocean', colours: ['#d4f1f4', '#9ad9e0', '#5bb8c9', '#2f8fb0', '#1d6a8f', '#14476b', '#0b2a45'] },
  { name: 'Minimal', colours: ['#f4f4ef', '#d9d9d2', '#a8a8a0', '#76766f', '#4a4a45', '#1f1f1c'] },
  { name: 'Vibrant', colours: ['#ff5c5c', '#ffa62b', '#ffe14d', '#3ddc84', '#2fb7ff', '#8a5cff', '#ff4fd8'] },
  { name: 'Pastel', colours: ['#ffd6d6', '#ffe8c7', '#fff6bf', '#d6f5d6', '#cfeaff', '#e2d6ff', '#ffd6f2'] },
  { name: 'Sequential', colours: ['#f7fcb9', '#d9f0a3', '#addd8e', '#78c679', '#41ab5d', '#238443', '#005a32'] },
  { name: 'Diverging', colours: ['#b2182b', '#ef8a62', '#fddbc7', '#f7f7f7', '#d1e5f0', '#67a9cf', '#2166ac'] },
]

export const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v)
