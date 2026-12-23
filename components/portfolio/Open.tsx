'use client'

import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Nothing, Pill } from '@/components/motion'
import { Fact, PriceRail, Section, toneOf, type RailMark } from '@/components/portfolio/bits'
import { SpotOrdersTable } from '@/components/trade/AccountPanel'
import { collateralLabel } from '@/components/trade/PerpOrderForm'
import { ClosePosition, PerpOrdersTable, perpPath, PositionTpSl } from '@/components/trade/PerpTables'
import { Cell, rowButton, Table } from '@/components/trade/table'
import { TriggersTable, TwapsTable } from '@/components/trade/TriggerTables'
import { moveAt, signedMoney, signedPercent } from '@/lib/chart/levels'
import { dec, div, mul, str } from '@/lib/decimal'
import { fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { useFeatures } from '@/lib/hooks/useFeatures'
import type { AccountResponse, AccountTrigger, PnlHeld, PnlMarket, PnlResponse } from '@/lib/types'
import { cn } from '@/lib/utils'

type Position = NonNullable<AccountResponse['perp']>['positions'][string]

const TILE = 'rounded-2xl border bg-card p-5 sm:p-6'

/** The account's perps positions, and how many orders wait on any market (limits, stops, targets, TWAPs). */
export function openCount(a: AccountResponse): { positions: [string, Position][]; orders: number } {
  return {
    positions: Object.entries(a.perp?.positions ?? {}).filter(([, p]) => dec(p.size) !== 0n),
    orders: a.spotOrders.length + (a.perp?.orders.length ?? 0) + (a.triggers?.length ?? 0) + (a.twaps?.length ?? 0),
  }
}

/** What was bought on spot markets and is still held. */
export const spotHeld = (pnl: PnlResponse | null): HeldMarket[] => (pnl?.markets ?? []).filter((m): m is HeldMarket => !!m.held && !!m.last)
type HeldMarket = PnlMarket & { held: PnlHeld; last: string }

/** The stop and target waiting on a market, as marks for a rail. */
function legs(triggers: AccountTrigger[]): RailMark[] {
  const out: RailMark[] = []
  const add = (price: string | null, tp: boolean) => {
    if (price) out.push({ price: Number(price), label: tp ? 'Take profit' : 'Stop loss', value: fmtPrice(price), tone: tp ? 'bid' : 'ask' })
  }
  for (const t of triggers) {
    if (t.kind === 'oco') add(t.tpPrice, true)
    add(t.triggerPrice, t.kind === 'tp')
  }
  return out.slice(0, 3)
}

function Head({ href, name, sub, long, pnl, percent, unit }: { href: string; name: string; sub: React.ReactNode; long: boolean | null; pnl: string; percent: string | null; unit: string }) {
  const n = Number(pnl)
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <Link href={href} className="group inline-flex items-center gap-1 text-lg font-medium tracking-tight">
          {name}
          <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {long !== null && <span className={long ? 'text-bid' : 'text-ask'}>{long ? 'Long' : 'Short'} </span>}
          {sub}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn('num money text-xl font-medium tracking-[-0.02em]', toneOf(n))}>{signedMoney(pnl, unit)}</p>
        {percent && <p className={cn('num mt-0.5 text-[13px]', toneOf(n))}>{percent}</p>}
      </div>
    </div>
  )
}

/** A perps position: what it has made, and the prices that matter to it on one line. */
export function PerpCard({ id, account, readOnly, unit = collateralLabel(account) }: { id: string; account: AccountResponse; readOnly: boolean; unit?: string }) {
  const { trading } = useFeatures()
  const p = account.perp!.positions[id]
  const long = dec(p.size) > 0n
  const size = p.size.replace('-', '')
  const margin = dec(p.leverage) > 0n ? div(mul(dec(p.entry_price), dec(size)), dec(p.leverage)) : 0n
  const waiting = (account.triggers ?? []).filter((t) => t.kindOf === 'perp' && t.market === id && t.size === 'position')
  return (
    <article className={TILE}>
      <Head href={perpPath(id)} name={id} long={long} sub={`${fixed(p.leverage, 1)}× ${p.isolated ? 'isolated' : 'cross'}`} pnl={p.unrealized_pnl} unit={unit} percent={margin > 0n ? `${signedPercent(str(div(dec(p.unrealized_pnl) * 100n, margin)))} on margin` : null} />
      <PriceRail
        good={!p.unrealized_pnl.startsWith('-')}
        from={{ price: Number(p.entry_price), label: 'Opened at', value: fmtPrice(p.entry_price) }}
        now={{ price: Number(p.mark_price), label: 'Now', value: fmtPrice(p.mark_price) }}
        ends={[{ price: p.liquidation_price ? Number(p.liquidation_price) : null, label: 'Liquidation', value: fmtPrice(p.liquidation_price), tone: 'warn' }, ...legs(waiting)]}
      />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/[0.07] pt-5">
        <dl className="flex gap-7">
          <Fact k="Size">
            <span className="money">{fmtSize(size)}</span> {id.split('-')[0]}
          </Fact>
          <Fact k="Worth">
            <span className="money">{fixed(p.notional || str(mul(dec(size), dec(p.mark_price))), 2)}</span> {unit}
          </Fact>
        </dl>
        {!readOnly && (
          <div className="flex items-center gap-2">
            {trading && <PositionTpSl account={account} marketId={id} size={p.size} mark={p.mark_price} entry={p.entry_price} label="TP / SL" plain />}
            <ClosePosition marketId={id} size={p.size} mark={p.mark_price} entry={p.entry_price} />
          </div>
        )}
      </div>
    </article>
  )
}

/** Coins bought on a spot market and still held, against what was paid for them. */
export function SpotCard({ m, account }: { m: HeldMarket; account: AccountResponse }) {
  const { held } = m
  const waiting = (account.triggers ?? []).filter((t) => t.kindOf === 'spot' && t.path === m.path)
  return (
    <article className={TILE}>
      <Head href={m.path} name={m.market} long={null} sub="Bought and held" pnl={held.unrealized} unit={m.unit} percent={signedPercent(moveAt(m.last, held.avgCost, true))} />
      <PriceRail
        good={!held.unrealized.startsWith('-')}
        from={{ price: Number(held.avgCost), label: 'Paid on average', value: fmtPrice(held.avgCost) }}
        now={{ price: Number(m.last), label: 'Now', value: fmtPrice(m.last) }}
        ends={legs(waiting)}
      />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-foreground/[0.07] pt-5">
        <dl className="flex gap-7">
          <Fact k="Holding">
            <span className="money">{fmtSize(held.size)}</span> {m.positionSymbol}
          </Fact>
          <Fact k="Worth">
            <span className="money">{fixed(str(mul(dec(held.size), dec(m.last))), 2)}</span> {m.unit}
          </Fact>
        </dl>
        <Link href={m.path} className={rowButton}>
          Open chart
        </Link>
      </div>
    </article>
  )
}

/** The perps account as a gauge: how much of its equity keeping the positions open takes. */
function Margin({ account }: { account: AccountResponse }) {
  const perp = account.perp
  if (!perp || dec(perp.equity) <= 0n) return null
  const unit = collateralLabel(account)
  const used = Math.min(100, Math.max(0, (Number(perp.maintenance_margin) / Number(perp.equity)) * 100))
  const [bar, word] = used > 80 ? ['bg-ask', 'Close to liquidation'] : used > 50 ? ['bg-warn', 'Getting tight'] : ['bg-foreground', 'Comfortable']
  return (
    <div className={cn(TILE, 'mb-5')}>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div>
          <p className="text-[13px] text-muted-foreground">Margin in use</p>
          <p className="mt-1 text-xl font-medium tracking-[-0.02em]">
            <span className="num">{used.toFixed(1)}%</span> <span className="text-[15px] font-normal text-muted-foreground">{word}</span>
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          <Fact k="Equity">
            <span className="money">{fixed(perp.equity, 2)}</span> {unit}
          </Fact>
          <Fact k="Free to withdraw">
            <span className="money">{fixed(perp.withdrawable, 2)}</span> {unit}
          </Fact>
          <Fact k="Held by orders">
            <span className="money">{fixed(perp.open_order_margin, 2)}</span> {unit}
          </Fact>
        </dl>
      </div>
      <div className="mt-5 h-2 overflow-hidden rounded-full bg-foreground/10" role="meter" aria-valuenow={Math.round(used)} aria-valuemin={0} aria-valuemax={100} aria-label="Margin in use">
        <span className={cn('block h-full rounded-full transition-[width] duration-700 ease-out-expo', bar)} style={{ width: `${Math.max(used, 0.5)}%` }} />
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">The least your positions need, as a share of what the account is worth. At 100% they are closed for you.</p>
    </div>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (!count) return null
  return (
    <div>
      <h3 className="mb-3 flex items-center gap-2 text-[15px] font-medium tracking-tight">
        {title} <span className="num rounded-full bg-foreground/[0.07] px-2 text-xs leading-5 text-muted-foreground">{count}</span>
      </h3>
      <div className="overflow-x-auto rounded-2xl border bg-card [&_tbody>tr:last-child]:border-0">{children}</div>
    </div>
  )
}

/** Everything still running: positions as cards, then every order that waits. */
export function OpenView({ account, pnl, own }: { account: AccountResponse | null; pnl: PnlResponse | null; own: boolean }) {
  if (!account) return null
  const { positions, orders } = openCount(account)
  const held = spotHeld(pnl)
  const triggers = account.triggers ?? []
  const twaps = account.twaps ?? []
  if (!positions.length && !held.length && !orders)
    return (
      <div className="mt-12 rounded-2xl border border-dashed sm:mt-16">
        <Nothing className="py-20" title="Nothing open" action={own && <Pill href="/trade" arrow>Find a market</Pill>}>
          {own ? 'Positions you hold and orders that wait for a price show up here, where you can change or close them.' : 'This account has no positions and no waiting orders.'}
        </Nothing>
      </div>
    )
  return (
    <>
      {(positions.length > 0 || held.length > 0) && (
        <Section className="mt-12 sm:mt-16" title="Positions" text="The bar runs from the price you came in at to the price now: green when that is in your favour.">
          <Margin account={account} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {positions.map(([id]) => (
              <PerpCard key={id} id={id} account={account} readOnly={!own} />
            ))}
            {held.map((m) => (
              <SpotCard key={m.path} m={m} account={account} />
            ))}
          </div>
        </Section>
      )}
      {orders > 0 && (
        <Section title="Waiting orders" text={own ? 'These act on their own when the price gets there. Edit or cancel any of them here, or drag its line on the chart.' : 'These act on their own when the price gets there.'}>
          <div className="space-y-10">
            <Group title="Spot limits" count={account.spotOrders.length}>
              {own ? <SpotOrdersTable account={account} /> : <ReadOnly rows={account.spotOrders.map((o) => ({ id: o.orderId, market: o.market ?? '—', path: o.path, buy: o.side === 'buy', price: o.price, size: `${fmtSize(o.remaining)} ${o.base.symbol}` }))} />}
            </Group>
            <Group title="Perps limits" count={account.perp?.orders.length ?? 0}>
              {own ? <PerpOrdersTable account={account} /> : <ReadOnly rows={(account.perp?.orders ?? []).map((o) => ({ id: o.order_id, market: o.market_id, path: perpPath(o.market_id), buy: o.side === 'buy', price: o.price, size: fmtSize(o.remaining) }))} />}
            </Group>
            {(['spot', 'perp'] as const).map((k) => {
              const rows = triggers.filter((t) => t.kindOf === k)
              return (
                <Group key={k} title={k === 'spot' ? 'Spot take profits and stops' : 'Perps take profits and stops'} count={rows.length}>
                  {own ? <TriggersTable account={account} kindOf={k} /> : <ReadOnly rows={rows.map((t) => ({ id: t.orderId, market: t.market, path: t.path, buy: t.side === 'buy', price: t.triggerPrice, size: t.size === 'position' ? 'All of it' : fmtSize(t.size) }))} />}
                </Group>
              )
            })}
            {own && (
              <>
                <Group title="Spot TWAPs" count={twaps.filter((t) => !t.perp).length}>
                  <TwapsTable account={account} perp={false} />
                </Group>
                <Group title="Perps TWAPs" count={twaps.filter((t) => t.perp).length}>
                  <TwapsTable account={account} perp />
                </Group>
              </>
            )}
          </div>
        </Section>
      )}
    </>
  )
}

/** Another account's orders: what they are, with nothing to press. */
function ReadOnly({ rows }: { rows: { id: string; market: string; path: string | null; buy: boolean; price: string; size: string }[] }) {
  return (
    <Table minWidth={420} head={[{ label: 'Market', left: true }, { label: 'Side', left: true }, { label: 'Price' }, { label: 'Size' }]}>
      {rows.map((r) => (
        <tr key={r.id}>
          <Cell left className="font-medium">
            {r.path ? (
              <Link href={r.path} className="hover:underline">
                {r.market}
              </Link>
            ) : (
              r.market
            )}
          </Cell>
          <Cell left className={r.buy ? 'text-bid' : 'text-ask'}>
            {r.buy ? 'Buy' : 'Sell'}
          </Cell>
          <Cell>{fmtPrice(r.price)}</Cell>
          <Cell>{r.size}</Cell>
        </tr>
      ))}
    </Table>
  )
}
