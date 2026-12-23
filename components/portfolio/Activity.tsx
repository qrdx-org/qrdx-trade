'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight, Check, Loader2, Pencil, Plus, X, Zap } from 'lucide-react'
import { Nothing, Segment, Shimmer } from '@/components/motion'
import { Section, toneOf } from '@/components/portfolio/bits'
import { ExportMenu } from '@/components/portfolio/ExportMenu'
import { Transactions } from '@/components/trade/AccountPanel'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { perpPath } from '@/components/trade/PerpTables'
import { dec, div, mul, str } from '@/lib/decimal'
import { fixed, price as fmtPrice, size as fmtSize, timeAgo } from '@/lib/format'
import { apiGet } from '@/lib/hooks/useApi'
import { dailyPnl, dayKey, dollars } from '@/lib/portfolio'
import type { ApiAsset, PnlResponse } from '@/lib/types'
import { usePendingTxs } from '@/lib/wallet/pending'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

/** The pair a spot row is on, as the site shows it; null on a perps market, which is its own name. */
interface Pair {
  base: ApiAsset
  quote: ApiAsset
  path: string
  inverted: boolean
}
export interface TradeRow {
  block_time: number
  market: string
  kind: string
  price: string
  amount: string
  side: 'buy' | 'sell'
  account_side?: string
  fee?: string | null
  account_realized?: string | null
  tx_hash: string | null
  cursor: string
  shown?: (Pair & { side: 'buy' | 'sell'; price: string; amount: string }) | null
}
interface OrderRow {
  block_time: number
  market: string
  order_id: string
  event: string
  detail: Record<string, unknown> | null
  tx_hash: string | null
  cursor: string
  shown?: Pair | null
}

/** Pages of /accounts/{address}/history (the node's trading history), newest first. */
function useHistory<T extends { block_time: number }>(address: string, kind: 'trades' | 'orders', limit: number) {
  const { apiBase } = useNet()
  const [rows, setRows] = useState<T[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const source = `${apiBase}/accounts/${address}/history?kind=${kind}&limit=${limit}`
  const current = useRef(source)
  const load = useCallback(
    async (cursor: string | null) => {
      setBusy(true)
      try {
        const { data } = await apiGet<{ items: T[]; nextCursor: string | null }>(`${source}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
        if (current.current !== source) return
        setRows((r) => (cursor ? [...(r ?? []), ...data.items] : data.items))
        setNext(data.nextCursor)
        setError(null)
      } catch (e) {
        if (current.current === source) setError((e as Error).message)
      } finally {
        if (current.current === source) setBusy(false)
      }
    },
    [source]
  )
  useEffect(() => {
    current.current = source
    setRows(null)
    setNext(null)
    setError(null)
    void load(null)
  }, [source, load])
  return { rows, error, busy, more: next ? () => void load(next) : null }
}

export const useTrades = (address: string, limit: number) => useHistory<TradeRow>(address, 'trades', limit)

/** The trade as a person would say it, whichever way the node keeps its pair. */
function read(t: TradeRow) {
  const s = t.shown
  const side = s?.side ?? (t.account_side === 'buy' || t.account_side === 'sell' ? t.account_side : t.side)
  const [price, amount] = [s?.price ?? t.price, s?.amount ?? t.amount]
  return {
    buy: side === 'buy',
    price,
    amount,
    base: s?.base.symbol ?? t.market.split('-')[0],
    quote: s?.quote.symbol ?? '',
    name: s ? `${s.base.symbol}/${s.quote.symbol}` : t.market,
    path: s?.path ?? perpPath(t.market),
    total: str(mul(dec(price), dec(amount))),
  }
}

function Line({ icon, tone, title, text, right, sub, tx }: { icon: ReactNode; tone?: string; title: ReactNode; text: ReactNode; right?: ReactNode; sub: ReactNode; tx: string | null }) {
  return (
    <li className="group flex items-center gap-4 px-1 py-4 transition-colors hover:bg-foreground/[0.02] sm:px-3">
      <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground/[0.06] [&_svg]:h-4 [&_svg]:w-4', tone)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium tracking-tight">{title}</p>
        <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{text}</p>
      </div>
      <div className="shrink-0 text-right">
        {right && <p className="text-[15px] font-medium">{right}</p>}
        <p className="num mt-0.5 flex items-center justify-end gap-2 text-[13px] text-muted-foreground">
          {sub}
          {tx && <ExplorerLink kind="tx" id={tx} />}
        </p>
      </div>
    </li>
  )
}

const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export function TradeLine({ t, ago = false }: { t: TradeRow; ago?: boolean }) {
  const r = read(t)
  const realized = t.account_realized && dec(t.account_realized) !== 0n ? t.account_realized : null
  return (
    <Line
      icon={r.buy ? <ArrowDownLeft /> : <ArrowUpRight />}
      tone={r.buy ? 'text-bid' : 'text-ask'}
      title={
        <>
          {r.buy ? 'Bought' : 'Sold'} <span className="num money">{fmtSize(r.amount)}</span> {r.base}
          {t.kind && t.kind !== 'trade' && <span className="ml-2 text-[13px] font-normal text-warn">{t.kind.replace(/_/g, ' ')}</span>}
        </>
      }
      text={
        <>
          at <span className="num">{fmtPrice(r.price)}</span>
          {r.quote && ` ${r.quote}`}, on{' '}
          <Link href={r.path} className="transition-colors hover:text-foreground hover:underline">
            {r.name}
          </Link>
        </>
      }
      right={
        realized ? (
          <span className={cn('num money', toneOf(Number(realized)))}>
            {Number(realized) > 0 ? '+' : ''}
            {fixed(realized, 2)}
          </span>
        ) : (
          <span className="num money">
            {r.buy ? '-' : '+'}
            {fixed(r.total, 2)} {r.quote}
          </span>
        )
      }
      sub={<span title={new Date(t.block_time * 1000).toLocaleString()}>{ago ? timeAgo(t.block_time) : clock(t.block_time)}</span>}
      tx={t.tx_hash}
    />
  )
}

const EVENTS: Record<string, [string, ReactNode]> = {
  placed: ['Placed', <Plus key="i" />],
  modified: ['Changed', <Pencil key="i" />],
  cancelled: ['Cancelled', <X key="i" />],
  cancel_all: ['Cancelled all', <X key="i" />],
  rejected: ['Refused', <X key="i" />],
  triggered: ['Triggered', <Zap key="i" />],
  waiting: ['Triggered, waiting for a match', <Zap key="i" />],
  finished: ['Finished', <Check key="i" />],
  liquidated: ['Liquidated', <Zap key="i" />],
}
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null)

function OrderLine({ o }: { o: OrderRow }) {
  const [op, ev] = o.event.includes(':') ? o.event.split(':') : ['', o.event]
  const [word, icon] = EVENTS[ev] ?? [ev.replace(/_/g, ' '), <Check key="i" />]
  const d = o.detail ?? {}
  const kind = op.startsWith('twap') ? 'TWAP' : text(d.kind) === 'tp' ? 'take profit' : text(d.kind) === 'sl' ? 'stop loss' : op.startsWith('perp_trigger') ? 'stop or target' : 'order'
  // The node keeps a spot order in its own pair (token0 for token1): turn it to the market's.
  let [price, amount] = [text(d.trigger_price) ?? text(d.price), text(d.amount) ?? text(d.size)]
  let side = text(d.side)
  try {
    if (o.shown?.inverted) {
      if (side) side = side === 'buy' ? 'sell' : 'buy'
      if (price && dec(price) > 0n) {
        if (amount) amount = str(mul(dec(amount), dec(price)))
        price = str(div(dec('1'), dec(price)))
      }
    }
  } catch {
    ;[price, amount] = [null, null]
  }
  const name = o.shown ? `${o.shown.base.symbol}/${o.shown.quote.symbol}` : o.market
  const why = text(d.error) ?? text(d.reason)
  return (
    <Line
      icon={icon}
      tone={ev === 'rejected' || ev === 'liquidated' ? 'text-ask' : 'text-muted-foreground'}
      title={
        <>
          {word}
          {ev !== 'cancel_all' && ` ${side ? `${side} ` : ''}${kind}`}
        </>
      }
      text={
        <>
          {o.market && (
            <Link href={o.shown?.path ?? perpPath(o.market)} className="transition-colors hover:text-foreground hover:underline">
              {name}
            </Link>
          )}
          {why && <span className={ev === 'rejected' ? 'text-ask' : undefined}>. {why}</span>}
        </>
      }
      right={
        price || amount ? (
          <span className="num">
            {amount && amount !== 'position' && (
              <span className="money">
                {fmtSize(amount)}
                {o.shown ? ` ${o.shown.base.symbol}` : ''}
              </span>
            )}
            {price && <span className="text-muted-foreground"> at {fmtPrice(price)}</span>}
          </span>
        ) : undefined
      }
      sub={<span title={new Date(o.block_time * 1000).toLocaleString()}>{clock(o.block_time)}</span>}
      tx={o.tx_hash}
    />
  )
}

/** A day as a person says it. */
export function dayName(day: string): string {
  const now = Date.now() / 1000
  if (day === dayKey(now)) return 'Today'
  if (day === dayKey(now - 86_400)) return 'Yesterday'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', ...(y === new Date().getFullYear() ? {} : { year: 'numeric' }) })
}

type Kind = 'trades' | 'orders' | 'sent'
type Side = 'all' | 'buy' | 'sell'

/** What the account has done, a day at a time. `day` shows one day alone (from the calendar). */
export function ActivityView({ address, pnl, own, day, onDay }: { address: string; pnl: PnlResponse | null; own: boolean; day: string | null; onDay: (d: string | null) => void }) {
  const [kind, setKind] = useState<Kind>('trades')
  const [side, setSide] = useState<Side>('all')
  const shown = day ? 'trades' : kind
  return (
    <Section
      className="mt-12 sm:mt-16"
      title={day ? dayName(day) : 'Activity'}
      text={day ? 'The trades of one day.' : 'Everything this account did on the exchange, newest first.'}
      right={<ExportMenu address={address} pnl={pnl} />}
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {day ? (
          <button type="button" onClick={() => onDay(null)} className="press inline-flex h-9 items-center gap-2 rounded-full border border-foreground/15 px-4 text-[13px] hover:border-foreground/40">
            <X className="h-3.5 w-3.5" /> Show every day
          </button>
        ) : (
          <Segment
            size="md"
            label="What to show"
            value={kind}
            onChange={(v) => setKind(v as Kind)}
            options={[{ value: 'trades', label: 'Trades' }, { value: 'orders', label: 'Orders' }, ...(own ? [{ value: 'sent' as const, label: 'Sent' }] : [])]}
          />
        )}
        {shown === 'trades' && (
          <Segment size="md" quiet label="Side" value={side} onChange={(v) => setSide(v as Side)} options={[{ value: 'all', label: 'All' }, { value: 'buy', label: 'Buys' }, { value: 'sell', label: 'Sells' }]} />
        )}
      </div>
      <div key={`${shown}${day}`} className="swap-in">
        {shown === 'trades' ? <Trades address={address} pnl={pnl} side={side} day={day} /> : shown === 'orders' ? <Orders address={address} /> : <Sent />}
      </div>
    </Section>
  )
}

function Trades({ address, pnl, side, day }: { address: string; pnl: PnlResponse | null; side: Side; day: string | null }) {
  const h = useTrades(address, 100)
  const days = useMemo(() => (pnl ? dailyPnl(pnl) : null), [pnl])
  // A day further back than what is loaded: keep reading until the rows are past it.
  const oldest = h.rows?.length ? dayKey(h.rows[h.rows.length - 1].block_time) : null
  const reading = !!day && !!h.more && (!oldest || oldest >= day)
  const { more, busy, error } = h
  useEffect(() => {
    if (reading && !busy && !error) more?.()
  }, [reading, busy, error, more])
  const rows = (h.rows ?? []).filter((t) => (!day || dayKey(t.block_time) === day) && (side === 'all' || read(t).buy === (side === 'buy')))
  return (
    <Days
      rows={h.rows ? rows : null}
      error={h.error}
      busy={h.busy}
      more={day ? null : h.more}
      reading={reading}
      empty={side === 'all' ? 'No trades' : side === 'buy' ? 'No buys' : 'No sells'}
      emptyText={h.more && !day ? 'None among the trades read so far.' : 'Trades show up here as soon as a block carries them.'}
      line={(t) => <TradeLine key={t.cursor} t={t} />}
      note={(d) => {
        const r = days?.get(d)?.realized ?? 0
        return Math.abs(r) >= 0.005 ? (
          <>
            <span className={cn('num money font-medium', toneOf(r))}>{dollars(r, true)}</span> settled
          </>
        ) : null
      }}
    />
  )
}

function Orders({ address }: { address: string }) {
  const h = useHistory<OrderRow>(address, 'orders', 100)
  return <Days rows={h.rows} error={h.error} busy={h.busy} more={h.more} reading={false} empty="No orders yet" emptyText="Orders you place, change or cancel are kept here, with what became of them." line={(o) => <OrderLine key={o.cursor} o={o} />} />
}

function Sent() {
  const w = useWallet()
  const { slot } = useNet()
  const { txs } = usePendingTxs(w.trader, slot)
  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      <Transactions txs={txs} />
    </div>
  )
}

function Days<T extends { block_time: number }>({ rows, error, busy, more, reading, empty, emptyText, line, note }: { rows: T[] | null; error: string | null; busy: boolean; more: (() => void) | null; reading: boolean; empty: string; emptyText: string; line: (r: T) => ReactNode; note?: (day: string) => ReactNode }) {
  const days = useMemo(() => {
    const m = new Map<string, T[]>()
    for (const r of rows ?? []) {
      const d = dayKey(r.block_time)
      m.set(d, [...(m.get(d) ?? []), r])
    }
    return [...m]
  }, [rows])
  if (error && !rows?.length) return <Boxed title="Could not read the history">{error}</Boxed>
  if (!rows || (reading && !rows.length))
    return (
      <div className="space-y-3" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <Shimmer key={i} className="h-16 w-full rounded-xl" style={{ opacity: 1 - i * 0.22 }} />
        ))}
      </div>
    )
  if (!rows.length && !more) return <Boxed title={empty}>{emptyText}</Boxed>
  return (
    <>
      {!rows.length && <Boxed title={empty}>{emptyText}</Boxed>}
      <div className="space-y-10">
        {days.map(([d, list]) => (
          <section key={d}>
            <h3 className="sticky top-14 z-[5] flex items-baseline justify-between gap-4 border-b bg-background pb-2.5 pt-3 text-[13px]">
              <span className="font-medium">
                {dayName(d)} <span className="num ml-1.5 font-normal text-muted-foreground">{list.length}{more && d === days[days.length - 1][0] ? '+' : ''}</span>
              </span>
              <span className="text-muted-foreground">{note?.(d)}</span>
            </h3>
            <ul className="divide-y divide-foreground/[0.05]">{list.map(line)}</ul>
          </section>
        ))}
      </div>
      {more && (
        <div className="mt-8 flex flex-col items-center gap-2">
          <button type="button" disabled={busy} onClick={more} className="press inline-flex h-10 items-center gap-2 rounded-full border border-foreground/15 px-6 text-sm hover:border-foreground/40 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Show older
          </button>
          {error && <p className="text-xs text-ask">{error}</p>}
        </div>
      )}
    </>
  )
}

const Boxed = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="rounded-2xl border border-dashed">
    <Nothing title={title}>{children}</Nothing>
  </div>
)
