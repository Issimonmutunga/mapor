import { useEffect, useState } from 'react'
import { api, type CreditPack, type Wallet } from '../api'
import { useTheme } from '../theme'
import { Brand } from './Brand'
import { SiteFooter } from './SiteFooter'
import { ThemeToggle } from './ThemeToggle'

const KES = (n: number) => `KES ${n.toLocaleString('en-KE')}`
const newRef = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24)

const TXN_LABEL: Record<string, string> = { test_topup: 'Test top-up', deposit: 'Deposit', spend: 'Map download' }

/** Deposits: buy credit packs, see the balance and recent credit activity. */
export function CreditsPage() {
  const [theme, setTheme] = useTheme()
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [flash, setFlash] = useState('')

  const load = () => api.wallet().then(setWallet).catch((e) => setError((e as Error).message))

  useEffect(() => {
    // Back from Paystack's checkout: /credits?reference=… (Paystack also adds trxref). Confirm it on the server.
    const q = new URLSearchParams(window.location.search)
    const ref = q.get('reference') || q.get('trxref')
    if (!ref) { load(); return }
    window.history.replaceState(null, '', '/credits')
    setBusy('verify')
    api.paystackVerify(ref)
      .then((r) => {
        if (r.status === 'success') setFlash(r.credits_added ? `Payment received. ${r.credits_added} credits added.` : 'Payment received. Credits already added.')
        else setError(r.status === 'abandoned' || r.status === 'failed' ? 'The payment was not completed. No money was taken.' : 'The payment is still processing. Your credits appear here once Paystack confirms it.')
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => { setBusy(''); load() })
  }, [])

  const buy = async (p: CreditPack) => {
    if (!wallet) return
    setBusy(p.pack_id)
    setError('')
    try {
      if (wallet.payments_enabled) {
        const { authorization_url } = await api.paystackStart(p.pack_id)
        window.location.assign(authorization_url)  // Paystack's checkout: card or M-Pesa
        return
      }
      if (!wallet.test_topups) return
      await api.testTopUp(p.pack_id, newRef())
      await load()
      setFlash(`${p.credits} credits added.`)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy('')
  }

  const cost = wallet?.map_download_cost ?? 1

  return (
    <div className="credits-page">
      <header className="credits-nav">
        <Brand mark />
        <a className="credits-back" href="/">← Back to the map</a>
        <ThemeToggle theme={theme} onChange={setTheme} />
      </header>

      <main className="credits-main">
        <p className="eyebrow">Deposits</p>
        <h1>Credits</h1>
        <p className="credits-lede">
          Credits pay for finished poster maps. One download costs {cost} credit{cost === 1 ? '' : 's'}; downloading the same map again is free.
          Colouring, saving and CSV/GeoJSON exports stay free.
        </p>

        <section className="credits-balance" aria-label="Balance">
          <span className="eyebrow">Your balance</span>
          <strong>{wallet ? wallet.balance : '–'}</strong>
          <span>credit{wallet?.balance === 1 ? '' : 's'} · {wallet ? Math.floor(wallet.balance / cost) : 0} map download{wallet && Math.floor(wallet.balance / cost) === 1 ? '' : 's'}</span>
        </section>

        {wallet && !wallet.payments_enabled && (
          <p className="hint warn">
            {wallet.test_topups
              ? 'Test mode: no payment is taken. Adding a pack gives its credits for free.'
              : 'Payments open soon. Buying credits is not available yet.'}
          </p>
        )}
        {busy === 'verify' && <p className="hint">Confirming your payment with Paystack…</p>}
        {flash && <p className="hint ok">{flash}</p>}
        {error && <p className="error">{error}</p>}

        <section className="packs" aria-label="Credit packs">
          {wallet?.packs.map((p, i) => (
            <article key={p.pack_id} className={`pack ${i === 1 ? 'featured' : ''}`}>
              {i === 1 && <span className="pack-tag">Best for most</span>}
              <h2>{p.name}</h2>
              <p className="pack-credits"><strong>{p.credits}</strong> credits</p>
              <p className="pack-price">{KES(p.price_kes)}</p>
              <p className="pack-each">{KES(Math.round(p.price_kes / (p.credits / cost)))} per map</p>
              <button className={`btn ${i === 1 ? 'primary' : ''}`} disabled={!wallet.payments_enabled && !wallet.test_topups || busy !== ''}
                onClick={() => buy(p)}>
                {busy === p.pack_id ? (wallet.payments_enabled ? 'Opening checkout…' : 'Adding…') : wallet.payments_enabled ? `Buy · ${KES(p.price_kes)}` : wallet.test_topups ? 'Add (test)' : 'Opening soon'}
              </button>
            </article>
          ))}
        </section>

        {wallet?.payments_enabled && (
          <p className="hint pay-note">Secure checkout by Paystack: pay by card or M-Pesa. Mapor never sees your card or M-Pesa PIN.</p>
        )}

        <section className="credits-history" aria-label="Recent activity">
          <h3 className="eyebrow">Recent activity</h3>
          {wallet && wallet.history.length === 0 && <p className="hint">No credit activity yet.</p>}
          <ul>
            {wallet?.history.map((t) => {
              const n = Number(t.amount)
              return (
                <li key={t.transaction_id}>
                  <span>{TXN_LABEL[t.transaction_type] ?? t.transaction_type}</span>
                  <time dateTime={t.created_at}>{new Date(t.created_at).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                  <b className={n < 0 ? 'neg' : 'pos'}>{n > 0 ? `+${n}` : n}</b>
                </li>
              )
            })}
          </ul>
        </section>
      </main>
      <SiteFooter className="on-credits" />
    </div>
  )
}
