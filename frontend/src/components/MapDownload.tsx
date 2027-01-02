import { useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, type MapExportOptions, type Wallet } from '../api'
import { fileName, savePng, saveSvg } from '../mapfile'
import type { Theme } from '../theme'
import type { Project } from '../types'
import { Sheet } from './Sheets'

const newId = () => `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`

type Props = {
  project: Project
  placeId: string
  placeName: string
  theme: Theme
  unsaved: boolean
  onClose(): void
}

/** Poster download: free watermarked preview, then one credit for the full-detail PNG and SVG. */
export function MapDownload({ project, placeId, placeName, theme, unsaved, onClose }: Props) {
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState(project.project_name)
  const [style, setStyle] = useState<'light' | 'dark'>(theme)
  const [labels, setLabels] = useState<'names' | 'codes'>('names')
  const [exportId, setExportId] = useState(newId)
  const [preview, setPreview] = useState('')
  const [loading, setLoading] = useState(true)
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [paid, setPaid] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)

  const opts: MapExportOptions = useMemo(
    () => ({ constituency_id: placeId, export_id: exportId, title, subtitle, style, labels }),
    [placeId, exportId, title, subtitle, style, labels],
  )

  useEffect(() => { api.wallet().then(setWallet).catch(() => setWallet(null)) }, [])

  // Any change to the map after paying makes it a new map (a new credit): drop the paid copy.
  useEffect(() => {
    if (paid) { setPaid(null); setExportId(newId()) }
  }, [title, subtitle, style, labels]) // eslint-disable-line react-hooks/exhaustive-deps

  // Preview follows the options, debounced while typing.
  useEffect(() => {
    const n = ++seq.current
    setLoading(true)
    const t = window.setTimeout(() => {
      api.mapPreview(project.project_id, { ...opts })
        .then((r) => { if (n === seq.current) { setPreview(r.svg); setError('') } })
        .catch((e) => { if (n === seq.current) setError((e as Error).message) })
        .finally(() => { if (n === seq.current) setLoading(false) })
    }, 350)
    return () => window.clearTimeout(t)
    // export_id does not change the picture
  }, [project.project_id, placeId, title, subtitle, style, labels]) // eslint-disable-line react-hooks/exhaustive-deps

  const cost = wallet?.map_download_cost ?? 1
  const balance = wallet?.balance ?? 0
  const name = fileName(placeName, project.project_name)

  const buy = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await api.mapDownload(project.project_id, opts)
      setPaid(r.svg)
      setWallet((w) => (w ? { ...w, balance: r.balance } : w))
      await savePng(r.svg, name)
    } catch (e) {
      if (e instanceof ApiError && e.status === 402) {
        setError('Not enough credits for this download.')
        api.wallet().then(setWallet).catch(() => {})
      } else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Download map" onClose={onClose} wide>
      <div className="mapdl">
        <figure className={`mapdl-preview ${loading ? 'loading' : ''}`}>
          {preview
            ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(paid ?? preview)}`} alt={`Map of ${placeName}`} />
            : <div className="mapdl-empty">Drawing the map…</div>}
          <figcaption>{paid ? 'Full detail. Yours to download again.' : 'Preview: rough edges and a watermark. The download is full detail.'}</figcaption>
        </figure>

        <div className="mapdl-side">
          <label className="field">
            <span className="eyebrow">Title</span>
            <input value={title} maxLength={60} placeholder={`${placeName}, with its county`} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span className="eyebrow">Subtitle</span>
            <input value={subtitle} maxLength={80} onChange={(e) => setSubtitle(e.target.value)} />
          </label>
          <div className="field">
            <span className="eyebrow">Style</span>
            <div className="segmented">
              <button className={style === 'light' ? 'on' : ''} onClick={() => setStyle('light')}>Light</button>
              <button className={style === 'dark' ? 'on' : ''} onClick={() => setStyle('dark')}>Dark</button>
            </div>
          </div>
          <div className="field">
            <span className="eyebrow">Ward labels</span>
            <div className="segmented">
              <button className={labels === 'names' ? 'on' : ''} onClick={() => setLabels('names')}>Names</button>
              <button className={labels === 'codes' ? 'on' : ''} onClick={() => setLabels('codes')}>Codes</button>
            </div>
          </div>
          {unsaved && <p className="hint warn">Some changes are still saving. The map shows what has been saved.</p>}

          <div className="mapdl-pay">
            <p className="mapdl-balance">
              <span>Balance</span>
              <b>{wallet ? balance : '–'}</b> credit{balance === 1 ? '' : 's'}
              <a href="/credits">Buy credits</a>
            </p>
            {paid ? (
              <div className="mapdl-files">
                <button className="btn primary" onClick={() => savePng(paid, name)}>PNG · print</button>
                <button className="btn" onClick={() => saveSvg(paid, name)}>SVG · editable</button>
              </div>
            ) : balance >= cost || !wallet ? (
              <button className="btn primary mapdl-buy" disabled={busy || loading || !wallet} onClick={buy}>
                {busy ? 'Preparing…' : `Download · ${cost} credit${cost === 1 ? '' : 's'}`}
              </button>
            ) : (
              <a className="btn primary mapdl-buy" href="/credits">Buy credits to download</a>
            )}
            <p className="hint">PNG at 4800 × 3600 for print, SVG for editing. Downloading this same map again is free.</p>
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    </Sheet>
  )
}
