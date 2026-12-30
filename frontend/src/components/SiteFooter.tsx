import { useEffect, useState } from 'react'

const KEY = 'mapor.footer'
const EVENT = 'mapor:footer'

/** Whether the workspace footer is shown; remembered in this browser and shared between components. */
export function useFooterVisible(): [boolean, (v: boolean) => void] {
  const read = () => localStorage.getItem(KEY) !== 'hidden'
  const [visible, setVisible] = useState(read)
  useEffect(() => {
    const sync = () => setVisible(read())
    window.addEventListener(EVENT, sync)
    return () => window.removeEventListener(EVENT, sync)
  }, [])
  const set = (v: boolean) => {
    localStorage.setItem(KEY, v ? 'shown' : 'hidden')
    window.dispatchEvent(new Event(EVENT))
  }
  return [visible, set]
}

/** Tiny full-width footer: product and year on the left, designer credit on the right. */
export function SiteFooter({ className = '', onHide }: { className?: string; onHide?(): void }) {
  return (
    <footer className={`site-footer ${className}`}>
      <span><a className="brand-link" href="/" title="Mapor: back to the start">Mapor</a> 2026</span>
      <span className="site-footer-end">
        <a href="https://simonmapper.co.ke" target="_blank" rel="noopener noreferrer">
          designed by <span className="light">simon</span> <b>maps</b>
        </a>
        {onHide && (
          <button className="footer-hide" onClick={onHide} title="Hide footer (show it again from the menu)">
            Hide footer <span aria-hidden="true">×</span>
          </button>
        )}
      </span>
    </footer>
  )
}
