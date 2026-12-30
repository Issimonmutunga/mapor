/** Mapor's name or mark. Always links to the start of the site and reloads it. */
export function Brand({ mark = false, className = '' }: { mark?: boolean; className?: string }) {
  return (
    <a className={`brand ${mark ? 'brand-mark' : ''} ${className}`} href="/" aria-label="Mapor: back to the start" title="Mapor">
      {mark ? (
        <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
          <rect width="32" height="32" rx="6" fill="var(--accent)" />
          <path d="M8 23V10l8 7 8-7v13" fill="none" stroke="var(--on-accent)" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      ) : 'Mapor'}
    </a>
  )
}
