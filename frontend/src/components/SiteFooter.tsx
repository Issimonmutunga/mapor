/** Tiny footer: product and year on the left, designer credit on the right. */
export function SiteFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`site-footer ${className}`}>
      <span>Mapor 2026</span>
      <a href="https://simonmapper.co.ke" target="_blank" rel="noopener noreferrer">
        designed by <span className="light">simon</span> <b>maps</b>
      </a>
    </footer>
  )
}
