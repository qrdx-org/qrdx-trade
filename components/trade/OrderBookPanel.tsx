'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown } from 'lucide-react'
import { Menu, MenuItem, RollingNumber, Shimmer, Tip } from '@/components/motion'
import { DepthChart } from '@/components/trade/DepthChart'
import { groupLevels, groupSteps } from '@/lib/book'
import { compact, fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import type { OrderBook } from '@/lib/types'
import { cn } from '@/lib/utils'

type View = 'both' | 'bids' | 'asks' | 'depth'
type Level = [price: string, size: string, total: string]
const ROW_PX = 20

/**
 * The node's book, re-oriented to the market. Asks on top (best nearest the spread), bids below;
 * bars show cumulative size. Pointing at a level sums the book up to it, and clicking one fills the
 * order form's price. Levels can be grouped into coarser steps, one side can take the whole panel,
 * or the book can be drawn as a depth chart. Everything here is the node's; nothing is padded.
 */
export function OrderBookPanel({
  book,
  error,
  baseSymbol,
  quoteSymbol,
  onPick,
  mark,
  poolPrice,
  last,
  mine,
}: {
  book: OrderBook | null
  error: Error | null
  baseSymbol: string
  quoteSymbol: string
  onPick?: (price: string) => void
  /** Perps: mark price, shown in the mid row's tooltip (the market bar shows it too). */
  mark?: string | null
  /** Spot: the pool price, when the market has a pool (market orders fill there with no resting orders). */
  poolPrice?: string | null
  /** The last price, shown between the sides while one of them is empty and there is no midpoint. */
  last?: string | null
  /** Prices of the account's own resting orders, marked in the book. */
  mine?: string[]
}) {
  const [view, setView] = useState<View>('both')
  const [step, setStep] = useState<string | null>(null)
  const [inQuote, setInQuote] = useState(false)
  const [hover, setHover] = useState<{ side: 'bid' | 'ask'; i: number } | null>(null)
  // As many whole rows as the panel has room for, per side.
  const [askFit, askBox] = useFitRows()
  const [bidFit, bidBox] = useFitRows()
  const rows = Math.max(1, view === 'bids' ? bidFit : view === 'asks' ? askFit : Math.min(askFit, bidFit))
  const middle = book?.mid ?? last ?? null
  const ref = Number(middle ?? book?.bestBid ?? book?.bestAsk ?? 1)
  const steps = useMemo(() => groupSteps(ref), [Math.floor(Math.log10(ref || 1))]) // eslint-disable-line react-hooks/exhaustive-deps
  const by = step && steps.includes(step) ? step : null
  const asks = useMemo(() => (by ? groupLevels(book?.asks ?? [], by, 'ask') : (book?.asks ?? [])).slice(0, rows) as Level[], [book, by, rows])
  const bids = useMemo(() => (by ? groupLevels(book?.bids ?? [], by, 'bid') : (book?.bids ?? [])).slice(0, rows) as Level[], [book, by, rows])
  const [askTotal, bidTotal] = [Number(asks[asks.length - 1]?.[2] ?? 0), Number(bids[bids.length - 1]?.[2] ?? 0)]
  const most = Math.max(askTotal, bidTotal, 1e-18)
  const dir = useDirection(middle)
  // A market whose liquidity is all in its pool: say so instead of two empty sides.
  const poolOnly = !!poolPrice && !!book && !book.bids.length && !book.asks.length

  const own = (l: Level, side: 'bid' | 'ask') => {
    if (!mine?.length) return false
    const [p, w] = [Number(l[0]), Number(by ?? 0)]
    return mine.some((m) => (w ? (side === 'bid' ? Number(m) >= p && Number(m) < p + w : Number(m) <= p && Number(m) > p - w) : Math.abs(Number(m) - p) <= p * 1e-9))
  }
  // Everything from the best price to the level under the pointer.
  const sum = useMemo(() => {
    const levels = hover?.side === 'bid' ? bids : asks
    if (!hover || !levels[hover.i]) return null
    let value = 0
    for (let i = 0; i <= hover.i; i++) value += Number(levels[i][0]) * Number(levels[i][1])
    const size = Number(levels[hover.i][2])
    return { size, value, avg: size ? value / size : 0 }
  }, [hover, bids, asks])

  const row = (l: Level, side: 'bid' | 'ask', i: number) => (
    <button
      key={l[0]}
      type="button"
      onClick={() => onPick?.(l[0])}
      onPointerEnter={() => setHover({ side, i })}
      title={onPick ? 'Use this price' : undefined}
      className={cn('num relative grid w-full shrink-0 grid-cols-3 items-center px-3 text-right text-xs focus-visible:-outline-offset-2', hover?.side === side && i <= hover.i && 'bg-foreground/[0.045]', hover?.side === side && i === hover.i && (side === 'bid' ? 'shadow-[inset_0_-1px_hsl(var(--foreground)/0.3)]' : 'shadow-[inset_0_1px_hsl(var(--foreground)/0.3)]'))}
      style={{ height: ROW_PX }}
    >
      <span className={cn('absolute inset-y-px right-0 origin-right rounded-l-[2px] transition-transform duration-500 ease-out-expo', side === 'bid' ? 'bg-bid/[0.13]' : 'bg-ask/[0.13]')} style={{ width: '100%', transform: `scaleX(${Math.min(1, Number(l[2]) / most)})` }} />
      <span className={cn('relative flex items-center gap-1.5 font-medium', side === 'bid' ? 'text-bid' : 'text-ask')}>
        {/* A price far from the rest keeps digits of its own rather than reading as zero. */}
        {fmtPrice(l[0], Number(l[0]) < ref / 1000 ? Number(l[0]) : ref)}
        {own(l, side) && <span className="h-1 w-1 rounded-full bg-foreground" title="You have an order here" />}
      </span>
      {/* Keyed by its size, so a level that changes is washed for a moment. */}
      <span key={l[1]} className="flash-in relative rounded-sm">
        {fmtSize(l[1])}
      </span>
      <span className="relative text-muted-foreground">{inQuote ? compact(Number(l[2]) * Number(l[0])) : fmtSize(l[2])}</span>
    </button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col" onPointerLeave={() => setHover(null)}>
      <div className="flex h-9 shrink-0 items-center justify-between px-2.5">
        <div className="flex gap-0.5" role="group" aria-label="Order book view">
          {(['both', 'bids', 'asks', 'depth'] as const).map((v) => (
            <Tip key={v} text={{ both: 'Bids and asks', bids: 'Bids only', asks: 'Asks only', depth: 'Depth chart' }[v]}>
              <button type="button" onClick={() => setView(v)} aria-label={{ both: 'Bids and asks', bids: 'Bids only', asks: 'Asks only', depth: 'Depth chart' }[v]} aria-pressed={view === v} className={cn('press flex h-6 w-7 items-center justify-center rounded-md transition-opacity', view === v ? 'bg-foreground/[0.08]' : 'opacity-45 hover:opacity-100')}>
                <ViewGlyph view={v} />
              </button>
            </Tip>
          ))}
        </div>
        {view !== 'depth' && (
          <Menu
            label="Group prices"
            align="end"
            trigger={
              <button type="button" aria-label="Group prices" className="press num flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground">
                {by ? Number(by) : 'Exact'} <ChevronDown className="h-3 w-3" />
              </button>
            }
          >
            {(close) => (
              <div className="w-40">
                {[null, ...steps].map((s) => (
                  <MenuItem key={s ?? 'exact'} active={s === by} hint={s === by ? <Check className="h-3 w-3" /> : undefined} onClick={() => (setStep(s), close())}>
                    {s ? `By ${Number(s)}` : 'Exact prices'}
                  </MenuItem>
                ))}
              </div>
            )}
          </Menu>
        )}
      </div>
      {view !== 'depth' && (
        <div className="grid shrink-0 grid-cols-3 px-3 pb-1.5 text-right text-[11px] text-muted-foreground">
          <span className="text-left">Price ({quoteSymbol})</span>
          <span>Size ({baseSymbol})</span>
          <button type="button" onClick={() => setInQuote((v) => !v)} title={`Show totals in ${inQuote ? baseSymbol : quoteSymbol}`} className="text-right underline decoration-foreground/25 decoration-dotted underline-offset-4 hover:text-foreground">
            Total ({inQuote ? quoteSymbol : baseSymbol})
          </button>
        </div>
      )}
      {error && !book ? (
        <Empty text="The QRDX node did not answer. Trying again." />
      ) : !book ? (
        <div className="min-h-0 flex-1 space-y-[5px] overflow-hidden px-3 py-2">
          {Array.from({ length: 20 }, (_, i) => (
            <Shimmer key={i} className="h-[15px]" style={{ width: `${40 + Math.abs(10 - i) * 6}%`, marginLeft: 'auto' }} />
          ))}
        </div>
      ) : poolOnly && view !== 'depth' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Pool price</p>
          <RollingNumber value={fmtPrice(poolPrice!, Number(poolPrice))} className="text-2xl font-medium tracking-tight" />
          <p className="mt-1 max-w-56 text-xs leading-relaxed text-muted-foreground">No resting orders yet. Market orders fill against the pool; a limit order here starts the book.</p>
          {onPick && (
            <button type="button" onClick={() => onPick(poolPrice!)} className="press mt-2 h-8 rounded-full border px-4 text-xs font-medium hover:border-foreground/40">
              Start the book
            </button>
          )}
        </div>
      ) : view === 'depth' ? (
        <DepthChart book={book} baseSymbol={baseSymbol} quoteSymbol={quoteSymbol} onPick={onPick} />
      ) : (
        <>
          {view !== 'bids' && (
            <div ref={askBox} className="flex min-h-0 flex-1 flex-col-reverse overflow-hidden">
              {asks.length ? asks.map((l, i) => row(l, 'ask', i)) : <Empty text="No asks" small />}
            </div>
          )}
          <div className="num flex h-10 shrink-0 items-center justify-between gap-2 border-y px-3">
            {sum ? (
              <>
                <span className="truncate text-[11px] text-muted-foreground">
                  Avg <span className="text-foreground">{fmtPrice(String(sum.avg), ref)}</span>
                </span>
                <span className="truncate text-[11px] text-muted-foreground">
                  <span className="text-foreground">{fmtSize(String(sum.size))}</span> {baseSymbol} · {compact(sum.value)} {quoteSymbol}
                </span>
              </>
            ) : (
              <>
                <span className={cn('flex items-center gap-1 text-[15px] font-medium', dir === 'up' ? 'text-bid' : dir === 'down' ? 'text-ask' : 'text-foreground')} title={mark ? `Mark ${fmtPrice(mark, ref)}` : book.mid ? 'Halfway between the best bid and ask' : 'Last price'}>
                  {middle ? <RollingNumber value={fmtPrice(middle, ref)} /> : '—'}
                  {dir === 'up' && <ArrowUp className="h-3.5 w-3.5" />}
                  {dir === 'down' && <ArrowDown className="h-3.5 w-3.5" />}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {book.spread ? `Spread ${fmtPrice(book.spread, ref)}` : 'Last price'}
                  {book.spreadBps && ` · ${fixed(String(Number(book.spreadBps) / 100), 2)}%`}
                </span>
              </>
            )}
          </div>
          {view !== 'asks' && (
            <div ref={bidBox} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {bids.length ? bids.map((l, i) => row(l, 'bid', i)) : <Empty text="No bids" small />}
            </div>
          )}
          {view === 'both' && bidTotal + askTotal > 0 && <Balance bid={bidTotal} ask={askTotal} />}
        </>
      )}
    </div>
  )
}

/** How the size on show splits between buyers and sellers. */
function Balance({ bid, ask }: { bid: number; ask: number }) {
  const b = (bid / (bid + ask)) * 100
  return (
    <div className="num flex h-7 shrink-0 items-center gap-2 border-t px-3 text-[10px]" title="Share of the size on show that is bids and asks">
      <span className="text-bid">{b.toFixed(0)}%</span>
      <span className="flex h-[3px] flex-1 gap-[2px] overflow-hidden rounded-full">
        <span className="rounded-full bg-bid/70 transition-[width] duration-700 ease-out-expo" style={{ width: `${b}%` }} />
        <span className="flex-1 rounded-full bg-ask/70" />
      </span>
      <span className="text-ask">{(100 - b).toFixed(0)}%</span>
    </div>
  )
}

function ViewGlyph({ view }: { view: View }) {
  if (view === 'depth')
    return (
      <svg viewBox="0 0 16 12" className="h-3 w-4" aria-hidden>
        <path d="M0 12V3h3v3h3v6Z" className="fill-bid" />
        <path d="M16 12V2h-3v4h-3v6Z" className="fill-ask" />
      </svg>
    )
  const rows = view === 'bids' ? ['bid', 'bid', 'bid'] : view === 'asks' ? ['ask', 'ask', 'ask'] : ['ask', 'mid', 'bid']
  return (
    <span className="flex w-3.5 flex-col gap-[2px]" aria-hidden>
      {rows.map((r, i) => (
        <span key={i} className={cn('h-[3px] rounded-[1px]', r === 'bid' ? 'bg-bid' : r === 'ask' ? 'bg-ask' : 'bg-foreground/40')} />
      ))}
    </span>
  )
}

/** How many book rows fit in an element, and the ref to put on it. */
function useFitRows(): [number, (el: HTMLDivElement | null) => void] {
  const [n, setN] = useState(12)
  const ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    ro.current = new ResizeObserver(() => setN(Math.max(1, Math.floor(el.clientHeight / ROW_PX))))
    ro.current.observe(el)
  }, [])
  useEffect(() => () => ro.current?.disconnect(), [])
  return [n, ref]
}

/** Whether the mid last moved up or down. */
function useDirection(mid: string | null): 'up' | 'down' | null {
  const prev = useRef<{ v: number; dir: 'up' | 'down' | null }>({ v: NaN, dir: null })
  if (mid !== null) {
    const v = Number(mid)
    if (!Number.isNaN(prev.current.v) && v !== prev.current.v) prev.current.dir = v > prev.current.v ? 'up' : 'down'
    prev.current.v = v
  }
  return prev.current.dir
}

function Empty({ text, small }: { text: string; small?: boolean }) {
  return <p className={cn('flex items-center justify-center px-4 text-center text-xs text-muted-foreground', small ? 'py-4' : 'flex-1 py-10')}>{text}</p>
}
