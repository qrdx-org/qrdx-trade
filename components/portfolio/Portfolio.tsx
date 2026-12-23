'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check, Copy, Eye } from 'lucide-react'
import { Welcome } from '@/components/chrome/Welcome'
import { PageHeader, Segment, Stats, WRAP } from '@/components/motion'
import { AccountPanel, BalancesTable, SpotOrdersTable } from '@/components/trade/AccountPanel'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { PerpOrdersTable, PositionsTable } from '@/components/trade/PerpTables'
import { collateralLabel } from '@/components/trade/PerpOrderForm'
import { useAccount } from '@/lib/hooks/useAccount'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { PnlChart, RANGES, RangeId, rangePoints } from '@/components/portfolio/PnlChart'
import { ExportMenu } from '@/components/portfolio/ExportMenu'
import { AccountTools } from '@/components/portfolio/AccountTools'
import { AccountAvatar } from '@/components/accounts/AccountBits'
import { useAccounts } from '@/components/accounts/AccountsContext'
import { accountName } from '@/lib/subaccounts'
import { OrderHistoryTable, TradeHistoryTable } from '@/components/portfolio/HistoryTables'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { compact, fixed, size as fmtSize, timeAgo, tone } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import type { AccountResponse, ApiAsset, IndexPrice, PnlMarket, PnlResponse } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

type Prices = { prices: Record<string, IndexPrice | null> }

const signedUsd = (v: number | string | null | undefined) => {
  if (v === null || v === undefined) return '—'
  const n = Number(v)
  return `${n > 0 ? '+' : ''}${compact(n, '$')}`
}

/** The segment the prices endpoint keys an asset by (native QRDX: its slug). */
const priceKey = (a: Pick<ApiAsset, 'segment'>) => a.segment.toLowerCase()

export function Portfolio() {
  const w = useWallet()
  const { apiBase } = useNet()
  // ?address= shows any account, read only; otherwise the connected wallet's.
  const param = useSearchParams().get('address')
  const watched = param && /^0x(PQ[0-9a-fA-F]{64}|(SUBA|UVLT)[0-9a-fA-F]{36})$/.test(param) && param !== w.tradingAccount ? param : null
  const address = watched ?? w.tradingAccount
  const own = useAccount()
  const other = useApi<AccountResponse>(watched ? `${apiBase}/accounts/${watched}` : null, 15_000)
  const account = watched ? other : own
  const a = account.data
  const pnl = useApi<PnlResponse>(address ? `${apiBase}/accounts/${address}/pnl` : null, 30_000)
  const [range, setRange] = useState<RangeId>('all')
  const features = useFeatures()
  const accounts = useAccounts()

  const held = useMemo(() => (a?.balances ?? []).filter((b) => Number(b.balance) > 0 || Number(b.inOrders) > 0), [a])
  const collateral = a?.perp?.collateral_token || null
  const priceAssets = useMemo(() => {
    const keys = new Set(held.map((b) => priceKey(b.asset)))
    if (collateral) keys.add(collateral.toUpperCase() === 'QRDX' ? 'qrdx' : collateral.toLowerCase())
    return [...keys].sort()
  }, [held, collateral])
  const prices = useApi<Prices>(priceAssets.length ? `${apiBase}/prices?assets=${priceAssets.join(',')}` : null, 30_000)

  const holdings = useMemo(() => {
    const p = prices.data?.prices ?? {}
    const rows = held.map((b) => {
      const amount = Number(b.balance) + Number(b.inOrders)
      const price = p[priceKey(b.asset)]
      return { b, amount, usd: price ? amount * Number(price.price) : null, change: price?.change24h ?? null }
    })
    const perp = a?.perp
    const collateralPrice = collateral ? p[collateral.toUpperCase() === 'QRDX' ? 'qrdx' : collateral.toLowerCase()] : null
    const perpUsd = perp && collateralPrice ? Number(perp.equity) * Number(collateralPrice.price) : null
    const spotUsd = rows.reduce((s, r) => s + (r.usd ?? 0), 0)
    const total = spotUsd + (perpUsd ?? 0)
    rows.sort((x, y) => (y.usd ?? -1) - (x.usd ?? -1))
    return { rows, perpUsd, spotUsd, total, priced: rows.some((r) => r.usd !== null) }
  }, [held, prices.data, a?.perp, collateral])

  if (!address) return <Disconnected />

  const t = pnl.data?.totals
  const decided = t ? t.wins + t.losses : 0
  const pts = pnl.data ? rangePoints(pnl.data, range) : null

  return (
    <main>
      <PageHeader
        eyebrow={
          watched ? (
            <span className="inline-flex items-center gap-1.5">
              <Eye className="h-3 w-3" /> Watching, read only
            </span>
          ) : !accounts.active || accounts.active.kind === 'main' ? (
            'Your account'
          ) : (
            <Link href="/accounts" className="inline-flex items-center gap-2 transition-colors hover:text-foreground" title="The account the trading screens use: change it in the top bar">
              <AccountAvatar account={accounts.active} size="sm" className="rounded-full" />
              {accountName(accounts.active)}
            </Link>
          )
        }
        title={[{ text: 'Portfolio' }]}
        text={
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="font-mono text-xs" title={address}>
              {address.slice(0, 12)}…{address.slice(-8)}
            </span>
            <CopyIcon value={address} />
            <ExplorerLink id={address} label="View in explorer" className="whitespace-nowrap text-xs" />
          </span>
        }
        actions={
          <div className="flex flex-col items-end gap-1">
            <ExportMenu address={address} pnl={pnl.data} />
            {account.error && !a && <p className="text-sm text-ask">{account.error.message}</p>}
          </div>
        }
      >
        <Stats
          items={[
            {
              label: 'Account value',
              value: a && prices.data ? compact(holdings.total, '$') : '—',
              sub: a ? `${held.length} asset${held.length === 1 ? '' : 's'}${a.perp && Number(a.perp.equity) > 0 ? `, perps ${fixed(a.perp.equity, 2)} ${collateralLabel(a)}` : ''}` : 'Loading…',
            },
            {
              label: 'Total PnL',
              value: t ? signedUsd(t.pnlUsd) : '—',
              tone: t ? tone(t.pnlUsd) : undefined,
              sub: t ? `${signedUsd(t.realizedUsd)} realized, ${signedUsd(t.unrealizedUsd)} open` : pnl.error ? 'unavailable' : 'Loading…',
            },
            { label: 'Win rate', value: t && decided ? `${((t.wins / decided) * 100).toFixed(0)}%` : '—', sub: t ? `${t.wins} winning, ${t.losses} losing closes` : 'Loading…' },
            { label: 'Volume traded', value: t ? compact(t.volumeUsd, '$') : '—', sub: t ? `${t.trades} fill${t.trades === 1 ? '' : 's'} on ${pnl.data!.markets.length} market${pnl.data!.markets.length === 1 ? '' : 's'}` : 'Loading…' },
          ]}
        />
      </PageHeader>
      <div className={WRAP}>
      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        <section className="flex flex-col rounded-xl border bg-card lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div>
              <h2 className="text-[15px] font-medium tracking-tight">Profit and loss</h2>
              <p className="text-xs text-muted-foreground">
                {pts ? (
                  <>
                    <span className={cn('num font-medium', tone(String(pts.change)))}>{signedUsd(pts.change)}</span> over{' '}
                    {range === 'all' ? 'all recorded trades' : `the last ${RANGES.find((r) => r.id === range)!.label}`}
                  </>
                ) : (
                  'Realized from your fills, plus open positions at the current price'
                )}
              </p>
            </div>
            <Segment size="xs" label="Range" value={range} onChange={(v) => setRange(v as RangeId)} options={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
          </div>
          <div className="relative h-[300px]">
            {pnl.data && (pnl.data.series.length || pnl.data.markets.length) ? (
              <PnlChart pnl={pnl.data} range={range} className="h-full" />
            ) : (
              <Placeholder>
                {pnl.error ? `PnL unavailable: ${pnl.error.message}` : !pnl.data ? 'Loading your trades…' : (
                  <>
                    No trades yet.{' '}
                    <Link href="/trade" className="text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
                      Find a market
                    </Link>
                  </>
                )}
              </Placeholder>
            )}
          </div>
          <p className="border-t px-4 py-2 text-[11px] leading-relaxed text-muted-foreground">
            Solid: PnL after each trade, realized plus spot positions marked at that trade&apos;s price; arrows mark your spot buys and sells. Dashed: now, every
            open position at today&apos;s price. Spot on an average cost per market (selling coins you held before counts against holding them); perps as the
            clearinghouse realized them. USD at today&apos;s prices (public index or pool route).
            {pnl.data?.window.truncated ? ' Older trades are beyond what is read here.' : ''}
            {pnl.data?.window.from ? ` First trade ${timeAgo(pnl.data.window.from)}.` : ''}
          </p>
        </section>

        <section className="flex flex-col rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-[15px] font-medium tracking-tight">Allocation</h2>
            <span className="text-xs text-muted-foreground">USD, reference</span>
          </div>
          {!a ? (
            <Placeholder>Loading balances…</Placeholder>
          ) : !held.length && !holdings.perpUsd ? (
            <Placeholder>This account holds nothing on this network yet.</Placeholder>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                {holdings.total > 0 &&
                  [...holdings.rows.filter((r) => r.usd), ...(holdings.perpUsd ? [{ b: null, usd: holdings.perpUsd }] : [])].map((r, i) => (
                    <div
                      key={r.b?.asset.segment ?? 'perps'}
                      title={r.b?.asset.symbol ?? 'Perps equity'}
                      style={{ width: `${(100 * r.usd!) / holdings.total}%`, background: `hsl(var(--foreground) / ${Math.max(0.85 - i * 0.17, 0.18)})` }}
                      className={cn('h-full', i > 0 && 'border-l border-card')}
                    />
                  ))}
              </div>
              <ul className="mt-3 max-h-[236px] space-y-0.5 overflow-y-auto pr-1">
                {holdings.rows.map((r) => (
                  <li key={r.b.asset.segment} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-foreground/[0.04]">
                    <TokenBadge asset={r.b.asset} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        {r.b.asset.symbol}
                        {r.b.asset.address && r.b.asset.address !== 'QRDX' && <ExplorerLink id={r.b.asset.address} />}
                      </div>
                      <div className="num truncate text-xs text-muted-foreground">{fmtSize(String(r.amount))}</div>
                    </div>
                    <div className="text-right">
                      <div className="num text-sm">{r.usd === null ? '—' : compact(r.usd, '$')}</div>
                      <div className="num text-[11px] text-muted-foreground">
                        {r.usd !== null && holdings.total > 0 ? `${((100 * r.usd) / holdings.total).toFixed(1)}%` : 'no USD price'}
                      </div>
                    </div>
                  </li>
                ))}
                {holdings.perpUsd !== null && a.perp && Number(a.perp.equity) > 0 && (
                  <li className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[10px] text-muted-foreground">P</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">Perps equity</div>
                      <div className="num text-xs text-muted-foreground">
                        {fixed(a.perp.equity, 2)} {collateralLabel(a)}
                      </div>
                    </div>
                    <div className="num text-sm">{compact(holdings.perpUsd, '$')}</div>
                  </li>
                )}
              </ul>
            </div>
          )}
        </section>
      </div>

      {pnl.data && pnl.data.markets.length > 0 && <MarketsPnl markets={pnl.data.markets} />}

      {!watched && <AccountTools />}

      <section className="mt-4 h-[460px] overflow-hidden rounded-xl border bg-card">
        <AccountPanel
          tabs={
            watched
              ? [
                  { id: 'balances', label: 'Balances', render: () => <BalancesTable account={a} />, public: true },
                  { id: 'lp', label: 'Liquidity', render: () => <LpTable account={a} />, public: true },
                  ...(features.history ? [{ id: 'trades', label: 'Trade history', render: () => <TradeHistoryTable address={address} />, public: true }] : []),
                ]
              : [
                  { id: 'balances', label: 'Balances', render: () => <BalancesTable account={a} /> },
                  { id: 'orders', label: 'Spot orders', count: a?.spotOrders.length || undefined, render: () => <SpotOrdersTable account={a} /> },
                  { id: 'lp', label: 'Liquidity', render: () => <LpTable account={a} /> },
                  { id: 'positions', label: 'Perp positions', render: () => <PositionsTable account={a} /> },
                  { id: 'porders', label: 'Perp orders', render: () => <PerpOrdersTable account={a} /> },
                  ...(features.history
                    ? [
                        { id: 'trades', label: 'Trade history', render: () => <TradeHistoryTable address={address} /> },
                        { id: 'ohist', label: 'Order history', render: () => <OrderHistoryTable address={address} /> },
                      ]
                    : []),
                ]
          }
        />
      </section>
      </div>
    </main>
  )
}

function MarketsPnl({ markets }: { markets: PnlMarket[] }) {
  return (
    <section className="mt-4 overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-[15px] font-medium tracking-tight">PnL by market</h2>
        <span className="text-xs text-muted-foreground">realized + open, in each market&apos;s quote</span>
      </div>
      <div className="overflow-x-auto">
        <table className="num w-full text-xs">
          <thead className="text-[11px] text-muted-foreground">
            <tr className="text-right">
              <th className="px-4 py-2 text-left font-medium">Market</th>
              <th className="px-3 py-2 font-medium">Fills</th>
              <th className="px-3 py-2 font-medium">Volume</th>
              <th className="px-3 py-2 font-medium">Realized</th>
              <th className="px-3 py-2 font-medium">Open PnL</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell">Position</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell" title="Spot: the average price of the open position (bought, or sold when negative); perps: entry">Avg price / entry</th>
              <th className="px-4 py-2 font-medium">Total (USD)</th>
            </tr>
          </thead>
          <tbody>
            {markets.map((m) => {
              const total = m.realizedUsd === null ? null : Number(m.realizedUsd) + Number(m.unrealizedUsd ?? 0)
              return (
                <tr key={`${m.kind}:${m.market}`} className="border-t text-right hover:bg-foreground/[0.04]">
                  <td className="px-4 py-2 text-left">
                    <Link href={m.path} className="font-medium hover:underline">
                      {m.market}
                    </Link>
                    <span className="ml-2 rounded border px-1 py-px text-[10px] uppercase text-muted-foreground">{m.kind}</span>
                  </td>
                  <td className="px-3 py-2">
                    {m.trades}
                    {m.wins + m.losses > 0 && <span className="ml-1 text-muted-foreground">({m.wins}W/{m.losses}L)</span>}
                  </td>
                  <td className="px-3 py-2">
                    {compact(m.volume)} <span className="text-muted-foreground">{m.unit}</span>
                  </td>
                  <td className={cn('px-3 py-2', tone(m.realized))}>{signed(m.realized)}</td>
                  <td className={cn('px-3 py-2', tone(m.unrealized))}>{signed(m.unrealized)}</td>
                  <td className="hidden px-3 py-2 md:table-cell">
                    {Number(m.position) === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span title={m.kind === 'spot' && Number(m.position) < 0 ? 'Sold more than bought here: measured against still holding it' : undefined}>
                        {Number(m.position) > 0 && m.kind === 'perp' ? '+' : ''}
                        {fmtSize(m.position)} <span className="text-muted-foreground">{m.positionSymbol}</span>
                        {m.kind === 'spot' && Number(m.position) < 0 && <span className="ml-1 text-[10px] text-muted-foreground">net sold</span>}
                      </span>
                    )}
                  </td>
                  <td className="hidden px-3 py-2 text-muted-foreground md:table-cell">{m.avgCost ? `${fmtSize(m.avgCost, 6)} ${m.unit}` : '—'}</td>
                  <td className={cn('px-4 py-2 font-medium', tone(total === null ? null : String(total)))}>{total === null ? 'no USD price' : signedUsd(total)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const signed = (v: string) => (Number(v) > 0 ? '+' : '') + compact(v)

function Placeholder({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-[200px] items-center justify-center p-6 text-center text-xs text-muted-foreground">{children}</div>
}

export function CopyIcon({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      aria-label="Copy address"
      className="text-muted-foreground hover:text-foreground"
      onClick={() => {
        navigator.clipboard?.writeText(value)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
    </button>
  )
}

function Disconnected() {
  return (
    <Welcome
      eyebrow="Your account"
      title={[{ text: 'Everything you hold, and how it’s' }, { text: 'done', serif: true }]}
      text="Connect the QRDX Wallet to see everything your account holds on this network, and how your trades have done, read straight from the chain."
      points={[
        ['Profit and loss', 'Realized and open profit over time, per market.'],
        ['Allocation', 'Every token the account holds, valued in USD.'],
        ['Orders', 'Open limit orders on any spot book, cancellable here.'],
        ['Perpetuals', 'Positions, margin and unrealized profit.'],
      ]}
    />
  )
}

function LpTable({ account }: { account: AccountResponse | null }) {
  if (!account) return <p className="p-6 text-center text-xs text-muted-foreground">Loading…</p>
  if (!account.lpPositions.length) return <p className="p-6 text-center text-xs text-muted-foreground">No liquidity positions.</p>
  return (
    <table className="num w-full text-xs">
      <thead className="text-muted-foreground">
        <tr className="text-right">
          <th className="px-3 py-1 text-left font-normal">Pool</th>
          <th className="px-3 py-1 font-normal">Amounts</th>
          <th className="px-3 py-1 font-normal">Uncollected fees</th>
          <th className="px-3 py-1 font-normal">Status</th>
        </tr>
      </thead>
      <tbody>
        {account.lpPositions.map((p) => (
          <tr key={p.position_id} className="border-t text-right">
            <td className="px-3 py-1.5 text-left">
              <Link href={`/pools/${p.pool_id}`} className="font-mono hover:underline">
                {p.pool_id}
              </Link>
            </td>
            <td className="px-3 py-1.5">
              {fmtSize(p.amount0)} / {fmtSize(p.amount1)}
            </td>
            <td className="px-3 py-1.5 text-bid">
              {fmtSize(p.fees0)} / {fmtSize(p.fees1)}
            </td>
            <td className={p.in_range ? 'px-3 py-1.5 text-bid' : 'px-3 py-1.5 text-warn'}>{p.in_range ? 'In range' : 'Out of range'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
