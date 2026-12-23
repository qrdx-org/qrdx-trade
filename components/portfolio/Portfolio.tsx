'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeftRight, Eye, EyeOff } from 'lucide-react'
import { AccountAvatar } from '@/components/accounts/AccountBits'
import { useAccounts } from '@/components/accounts/AccountsContext'
import { Welcome } from '@/components/chrome/Welcome'
import { LineTabs, Pill, RollingNumber, Shimmer, WRAP } from '@/components/motion'
import { AccountTools } from '@/components/portfolio/AccountTools'
import { ActivityView } from '@/components/portfolio/Activity'
import { CopyIcon } from '@/components/portfolio/bits'
import { HoldingsView } from '@/components/portfolio/Holdings'
import { openCount, OpenView } from '@/components/portfolio/Open'
import { Overview } from '@/components/portfolio/Overview'
import { PerformanceView } from '@/components/portfolio/Performance'
import { usePortfolio } from '@/components/portfolio/usePortfolio'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { useAccountControl } from '@/components/trade/TradingAccount'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { dollars, pnlSentence } from '@/lib/portfolio'
import { accountName } from '@/lib/subaccounts'
import type { AccountResponse } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const VIEWS = ['overview', 'holdings', 'open', 'performance', 'activity', 'account'] as const
export type View = (typeof VIEWS)[number]
const ACCOUNT = /^0x(PQ[0-9a-fA-F]{64}|(SUBA|UVLT)[0-9a-fA-F]{36})$/
const HIDE = 'qrdx-trade:hide-amounts'

/** Change the page's query in place: the view is part of the address, so it can be linked to and gone back from. */
function setQuery(change: Record<string, string | null>) {
  const q = new URLSearchParams(window.location.search)
  for (const [k, v] of Object.entries(change)) {
    if (v === null) q.delete(k)
    else q.set(k, v)
  }
  const s = q.toString()
  window.history.pushState(null, '', s ? `?${s}` : window.location.pathname)
}

/** Whether amounts are blurred, remembered in this browser. */
function useHidden(): [boolean, () => void] {
  const [hidden, setHidden] = useState(false)
  useEffect(() => setHidden(localStorage.getItem(HIDE) === '1'), [])
  return [
    hidden,
    () => {
      localStorage.setItem(HIDE, hidden ? '0' : '1')
      setHidden(!hidden)
    },
  ]
}

/**
 * An account's portfolio: what it is worth and how it has done in a sentence, then one thing at a
 * time. `?address=` shows any account, read only; otherwise the one the trading screens act for.
 */
export function Portfolio() {
  const w = useWallet()
  const { apiBase } = useNet()
  const params = useSearchParams()
  const param = params.get('address')
  const watched = param && ACCOUNT.test(param) && param !== w.tradingAccount ? param : null
  const address = watched ?? w.tradingAccount
  const own = useAccount()
  const other = useApi<AccountResponse>(watched ? `${apiBase}/accounts/${watched}` : null, 15_000)
  const account = watched ? other : own
  const a = account.data
  const data = usePortfolio(address, a)
  const features = useFeatures()
  const control = useAccountControl()
  const [hidden, toggleHidden] = useHidden()
  const { accounts, active, openTransfer } = useAccounts()
  const tabs = useRef<HTMLDivElement>(null)

  // Shown from the start on a node that has them, so a link to the view does not land on another first.
  const tools = !watched && (features.trading || !features.known) && !(control.error && !control.data)
  const allowed = (v: string | null): v is View => VIEWS.includes(v as View) && (v !== 'account' || tools) && (v !== 'activity' || features.history || !features.known)
  const asked = params.get('view')
  const view: View = allowed(asked) ? asked : 'overview'
  const day = view === 'activity' && /^\d{4}-\d\d-\d\d$/.test(params.get('day') ?? '') ? params.get('day') : null

  const go = useCallback((v: View, d: string | null = null) => {
    setQuery({ view: v === 'overview' ? null : v, day: d })
    // From further down the last view, back to where this one starts.
    const [bar, page] = [tabs.current, document.getElementById('main')]
    if (bar && page && page.scrollTop > bar.offsetTop) page.scrollTo({ top: bar.offsetTop })
  }, [])

  if (!address) return <Disconnected />

  const { pnl, value } = data
  const open = a ? openCount(a) : null
  const mine = !watched
  return (
    <main className={hidden ? 'hide-money' : undefined}>
      <header className="hero-glow">
        <div className={cn(WRAP, 'pb-9 pt-10 sm:pb-12 sm:pt-16')}>
          <div className="rise-in flex items-center justify-between gap-x-4">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              <span className="h-px w-6 shrink-0 bg-signal" />
              <h1 className="contents">
                {watched ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="h-3 w-3" /> Watching, read only
                  </span>
                ) : !active || active.kind === 'main' ? (
                  'Your portfolio'
                ) : (
                  <Link href="/accounts" className="inline-flex items-center gap-2 transition-colors hover:text-foreground" title="The account the trading screens use: change it in the top bar">
                    <AccountAvatar account={active} size="sm" className="rounded-full" />
                    {accountName(active)}
                  </Link>
                )}
              </h1>
              <span className="flex items-center gap-2.5 normal-case tracking-normal" title={address}>
                {address.slice(0, 8)}…{address.slice(-6)} <CopyIcon value={address} /> <ExplorerLink id={address} />
              </span>
            </div>
            <button type="button" aria-pressed={hidden} onClick={toggleHidden} className="press -mr-3 inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-[13px] text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">
              {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} <span className="max-sm:sr-only">{hidden ? 'Show amounts' : 'Hide amounts'}</span>
            </button>
          </div>

          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-8 sm:mt-10">
            <div className="min-w-0 max-w-2xl">
              <p className="rise-in text-sm text-muted-foreground" style={{ '--d': '80ms' } as React.CSSProperties}>
                {mine ? 'You have' : 'It holds'}
              </p>
              <div className="rise-in mt-1 text-[2.75rem] font-medium leading-[1.05] tracking-[-0.05em] sm:text-[4.5rem]" style={{ '--d': '140ms' } as React.CSSProperties}>
                {value.ready ? <span className="money inline-block"><RollingNumber value={dollars(value.total)} className="tracking-[-0.05em]" /></span> : account.error ? '—' : <Shimmer className="h-[1.05em] w-[5.5em] rounded-xl" />}
              </div>
              <div className="rise-in mt-4 text-pretty text-[15px] leading-relaxed text-muted-foreground" style={{ '--d': '220ms' } as React.CSSProperties}>
                {account.error && !a ? <span className="text-ask">{account.error.message}</span> : pnl.data ? <span className="money">{pnlSentence(pnl.data, mine)}</span> : pnl.error ? 'The trades could not be read just now.' : <Shimmer className="h-5 w-72 rounded" />}
              </div>
              {value.ready && value.unpriced > 0 && <p className="mt-1.5 text-[13px] text-muted-foreground">{value.unpriced === 1 ? 'One holding has' : `${value.unpriced} holdings have`} no dollar price and {value.unpriced === 1 ? 'is' : 'are'} not counted.</p>}
            </div>
            <div className="rise-in flex flex-wrap items-center gap-2.5" style={{ '--d': '300ms' } as React.CSSProperties}>
              {mine ? (
                <>
                  <Pill href="/trade" arrow>
                    Trade
                  </Pill>
                  <Pill href="/swap" variant="outline">
                    Swap
                  </Pill>
                  {accounts.length > 1 && (
                    <Pill variant="outline" icon={<ArrowLeftRight />} onClick={() => openTransfer()}>
                      Move funds
                    </Pill>
                  )}
                </>
              ) : (
                w.trader && (
                  <Pill href="/portfolio" variant="outline">
                    Back to yours
                  </Pill>
                )
              )}
            </div>
          </div>
        </div>
      </header>

      <div ref={tabs} className="sticky top-0 z-20 border-b bg-background">
        <div className={cn(WRAP, 'h-14')}>
          <LineTabs
            label="Portfolio"
            className="-mx-3"
            tabClassName="text-sm"
            value={view}
            onChange={(v) => go(v)}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'holdings', label: 'Holdings' },
              { id: 'open', label: 'Open', count: open ? open.positions.length + open.orders : undefined },
              { id: 'performance', label: 'Performance' },
              ...(features.history || !features.known ? [{ id: 'activity' as const, label: 'Activity' }] : []),
              ...(tools ? [{ id: 'account' as const, label: 'Account' }] : []),
            ]}
          />
        </div>
      </div>

      <div key={view} className={cn(WRAP, 'swap-in min-h-[60vh] pb-24')}>
        {view === 'overview' && <Overview address={address} account={a} data={data} own={mine} history={features.history} go={go} />}
        {view === 'holdings' && <HoldingsView address={address} data={data} own={mine} />}
        {view === 'open' && <OpenView account={a} pnl={pnl.data} own={mine} />}
        {view === 'performance' && <PerformanceView pnl={pnl.data} error={pnl.error?.message ?? null} own={mine} onDay={(d) => (features.history ? go('activity', d) : undefined)} />}
        {view === 'activity' && <ActivityView address={address} pnl={pnl.data} own={mine} day={day} onDay={(d) => go('activity', d)} />}
        {view === 'account' && (control.data ? <AccountTools /> : <Shimmer className="mt-12 h-80 w-full rounded-2xl sm:mt-16" />)}
      </div>
    </main>
  )
}

function Disconnected() {
  return (
    <Welcome
      eyebrow="Your portfolio"
      title={[{ text: 'Everything you hold, and how it’s' }, { text: 'done', serif: true }]}
      text="Connect the QRDX Wallet to see everything your account holds on this network, and how your trades have gone, read straight from the chain."
      points={[
        ['What you own', 'Tokens, liquidity, stake and margin on one map.'],
        ['How you’ve done', 'Profit and loss over time, by day and by market.'],
        ['What’s open', 'Positions against the prices that matter to them, and every waiting order.'],
        ['What you did', 'Each trade and order, day by day.'],
      ]}
    />
  )
}
