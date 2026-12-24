import Link from 'next/link'
import { Wordmark } from '@/components/chrome/Logo'
import { WRAP } from '@/components/motion/text'
import { docs } from '@/lib/links'
import { PRIVACY_URL, TERMS_URL } from '@/lib/terms'
import { cn } from '@/lib/utils'

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Trade',
    links: [
      { label: 'Spot markets', href: '/trade' },
      { label: 'Perpetuals', href: '/perps' },
      { label: 'Swap', href: '/swap' },
      { label: 'Portfolio', href: '/portfolio' },
      { label: 'Leaderboard', href: '/leaderboard' },
    ],
  },
  {
    title: 'Earn and create',
    links: [
      { label: 'Liquidity pools', href: '/pools' },
      { label: 'Vaults', href: '/vaults' },
      { label: 'Stake', href: '/stake' },
      { label: 'Launch a coin', href: '/launch' },
      { label: 'NFTs', href: '/nfts' },
    ],
  },
  {
    title: 'Developers',
    links: [
      { label: 'Documentation', href: docs.home },
      { label: 'QRDX Script', href: docs.script },
      { label: 'API reference', href: docs.api },
      { label: 'API, mainnet', href: '/api/v1' },
      { label: 'API, testnet', href: '/api/v1-test' },
      { label: 'Source', href: 'https://github.com/qrdx-org/qrdx-trade' },
    ],
  },
  {
    title: 'QRDX',
    links: [
      { label: 'qrdx.org', href: 'https://qrdx.org' },
      { label: 'Wallet', href: 'https://wallet.qrdx.org' },
      { label: 'Explorer', href: 'https://explorer.qrdx.org' },
      { label: 'Whitepaper', href: 'https://qrdx.org/whitepaper' },
    ],
  },
]
const SOCIAL = [
  { href: 'https://x.com/qrdx_org', label: 'X' },
  { href: 'https://t.me/qrdx_official', label: 'Telegram' },
  { href: 'https://github.com/qrdx-org', label: 'GitHub' },
]
const LINK = 'text-sm text-muted-foreground transition-colors hover:text-foreground'

/** Footer of the content pages (markets, pools, launch, portfolio), as qrdx.org's. The terminal has the status bar instead. */
export function SiteFooter() {
  return (
    <footer className="relative mt-24 overflow-hidden border-t">
      <div className={cn(WRAP, 'grid gap-12 py-16 sm:grid-cols-2 md:grid-cols-[1.5fr_repeat(4,1fr)]')}>
        <div className="sm:col-span-2 md:col-span-1">
          <Wordmark />
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">The exchange built into the QRDX chain. Every order is signed with a post-quantum key and settled on chain.</p>
          <p className="mt-5 flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <span className="h-px w-5 bg-signal" />
            ML-DSA-65 · NIST FIPS 204
          </p>
          <div className="mt-6 flex gap-4 text-sm">
            {SOCIAL.map((s) => (
              <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="text-muted-foreground underline decoration-foreground/20 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground">
                {s.label}
              </a>
            ))}
          </div>
        </div>
        {COLUMNS.map((c) => (
          <div key={c.title}>
            <h3 className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{c.title}</h3>
            <ul className="mt-5 space-y-3">
              {c.links.map((l) => (
                <li key={l.href}>
                  {l.href.startsWith('/') && !l.href.startsWith('/api') ? (
                    <Link href={l.href} className={LINK}>
                      {l.label}
                    </Link>
                  ) : (
                    <a href={l.href} target="_blank" rel="noopener noreferrer" className={LINK}>
                      {l.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {/* The name, cut off by the page's edge: a sign-off, not a logo. */}
      <div aria-hidden className={cn(WRAP, 'pointer-events-none -mb-[0.2em] select-none text-[27vw] font-semibold leading-[0.8] tracking-[-0.07em] text-foreground/[0.045] lg:text-[19rem]')}>
        QRDX
      </div>
      <div className="relative border-t bg-background">
        <div className={cn(WRAP, 'flex flex-col gap-2 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between')}>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span>© {new Date().getFullYear()} QRDX Foundation</span>
            <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
              Terms
            </a>
            <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
              Privacy
            </a>
          </span>
          <span>Markets, books and fills come from the QRDX chain. USD index prices are labelled reference data.</span>
        </div>
      </div>
    </footer>
  )
}
