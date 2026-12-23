'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts'
import * as Popover from '@radix-ui/react-popover'
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import { toast } from '@/components/notify/toast'
import { dec, isAmount } from '@/lib/decimal'
import { layoutLabels, moveAt, pnlAt, signedMoney, signedPercent } from '@/lib/chart/levels'
import { price as fmtPrice, size as fmtSize } from '@/lib/format'
import { useMedia } from '@/lib/hooks/useMedia'
import { cn } from '@/lib/utils'
import type { TicketDraft } from '@/components/trade/ticket/store'
import { CloseEditor, LevelEditor } from './LevelEditor'
import type { ChartOrder, ChartTrading, FillTicket, Leg, LegResult } from './types'
import { useChartFrame } from './useChartFrame'

type Tone = 'fg' | 'bid' | 'ask' | 'warn' | 'muted'
const INK: Record<Tone, string> = { fg: 'hsl(var(--foreground))', bid: 'hsl(var(--bid))', ask: 'hsl(var(--ask))', warn: 'hsl(var(--warn))', muted: 'hsl(var(--muted-foreground))' }
const LEG_NAME: Record<Leg, string> = { tp: 'Take profit', sl: 'Stop loss' }

/** Pixels before a press becomes a drag, and the height of a label with the gap under it. */
const SLOP = 4
const PILL = 26
const GAP = PILL + 3
/** Height of a price tag on the axis. */
const TAG = 18
/** How long a sent change is shown as on its way before the chain's own state is shown again. */
const WAIT_MS = 15_000

interface Grab {
  leg: Leg | null
  /** Told to the wallet on release; `live` changes something on this page as it moves. */
  drop?: (price: string) => Promise<void>
  live?: (price: string) => void
  /** Put back what `live` changed, when the drag is given up. */
  undo?: () => void
  check?: (price: string) => string | null
}
interface Line {
  key: string
  price: string
  tone: Tone
  kind: 'position' | 'liquidation' | 'order' | 'draft'
  dash?: string
  leg?: Leg | null
  order?: ChartOrder
  /** The result of closing here. */
  result?: LegResult | null
  grab?: Grab
  label: string
  size?: string
}

/**
 * The account's trading, drawn at its prices: what is open and what it makes, the take profit and
 * stop loss with their amounts, resting orders, the liquidation price, and the order being written.
 *
 * Levels are dragged by their line or their label. While one moves, the amount it stands for moves
 * with it and the band to the entry fills; letting go sends the change for signing, and it stays
 * marked as on its way until the chain shows it. Escape, or letting go where it was, changes nothing.
 * Dragging the TP or SL handle off a position or a draft makes a new one.
 */
export function TradeLines({
  chart,
  series,
  trading,
  draft,
  patch,
  unit,
  topInset,
  last,
  counts,
  onFit,
  extend,
}: {
  chart: IChartApi | null
  series: ISeriesApi<SeriesType> | null
  trading: ChartTrading | null
  draft: TicketDraft | null
  patch?: FillTicket
  unit: string
  /** Space the legend takes at the top left. */
  topInset: number
  /** The price the chart tags on its axis itself, with the bar's time left under it when `counts`. */
  last: number | null
  counts: boolean
  /** Rescale so every level is in view. */
  onFit: () => void
  /** Rescale a little further out, while a drag pushes against an edge. */
  extend: (dir: 'up' | 'down') => void
}) {
  useChartFrame(chart, series)
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ key: string; leg: Leg | null; price: string; error: string | null } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  /** Changes sent and not yet seen on chain: `wallet` while it waits for a signature. */
  const [sent, setSent] = useState<Record<string, { price: string; at: number; wallet: boolean }>>({})

  const phone = !useMedia('(min-width: 640px)')
  const y = (p: string | number) => series?.priceToCoordinate(Number(p)) ?? null
  const height = chart?.panes()[0]?.getHeight() ?? 0
  const axis = chart?.priceScale('right').width() ?? 0
  const width = Math.max(0, (box.current?.clientWidth ?? 0) - axis)

  const position = trading?.position ?? null
  const orders = trading?.orders ?? []
  const has = (leg: Leg) => orders.find((o) => o.kind === leg && o.closes)

  // A sent change is done once the chain's own state shows it (or its order is gone).
  const stamp = orders.map((o) => `${o.id}:${o.price}`).join()
  useEffect(() => {
    setSent((all) => {
      const next = Object.fromEntries(
        Object.entries(all).filter(([key, s]) => {
          if (s.wallet) return true
          if (key === 'new:tp' || key === 'new:sl') return !orders.some((o) => o.closes && o.kind === key.slice(4))
          const o = orders.find((x) => `order:${x.id}` === key)
          return !!o && o.price !== s.price
        })
      )
      return Object.keys(next).length === Object.keys(all).length ? all : next
    })
  }, [stamp]) // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = Object.keys(sent).length > 0
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => setSent((all) => Object.fromEntries(Object.entries(all).filter(([, s]) => s.wallet || Date.now() - s.at < WAIT_MS))), 1_000)
    return () => clearInterval(id)
  }, [waiting])

  const send = useCallback(async (key: string, price: string, fn: (p: string) => Promise<void>) => {
    setSent((s) => ({ ...s, [key]: { price, at: Date.now(), wallet: true } }))
    try {
      await fn(price)
      setSent((s) => (s[key] ? { ...s, [key]: { price, at: Date.now(), wallet: false } } : s))
    } catch (e) {
      setSent(({ [key]: _, ...rest }) => rest)
      toast({ title: 'Nothing was changed', body: (e as Error).message, tone: 'ask' })
    }
  }, [])

  const snap = (p: number) => trading?.snap(p) ?? String(p)
  /** Follow the pointer until it lets go. Under the slop it was a click. */
  const begin = (e: React.PointerEvent, key: string, from: string | null, grab: Grab, click?: () => void) => {
    if (e.button !== 0 || !series || !box.current) return
    e.preventDefault()
    e.stopPropagation()
    const top = box.current.getBoundingClientRect().top
    const start = e.clientY
    // Held where it was grabbed, so nothing jumps; a handle's level starts at the pointer.
    const held = from === null ? 0 : (y(from) ?? start - top) - (start - top)
    let moved = false
    let at = start
    let price: string | null = null
    const follow = () => {
      const p = series.coordinateToPrice(Math.min(height - 1, Math.max(1, at - top + held)))
      if (p === null || Number(p) <= 0) return
      const next = snap(Number(p))
      if (next === price || dec(next) <= 0n) return
      price = next
      grab.live?.(next)
      setDrag({ key, leg: grab.leg, price: next, error: grab.check?.(next) ?? null })
    }
    const edge = setInterval(() => {
      if (!moved) return
      if (at - top < 18) extend('up')
      else if (at - top > height - 18) extend('down')
      else return
      follow()
    }, 40)
    const move = (ev: PointerEvent) => {
      at = ev.clientY
      if (!moved && Math.abs(at - start) < SLOP) return
      moved = true
      document.body.style.cursor = 'grabbing'
      follow()
    }
    const stop = () => {
      clearInterval(edge)
      document.body.style.cursor = ''
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', esc, true)
      setDrag(null)
    }
    const up = () => {
      stop()
      if (!moved) return click?.()
      if (price === null || price === from || !grab.drop) return
      const error = grab.check?.(price)
      if (error) return void toast({ title: 'Nothing was changed', body: error, tone: 'warn', ttl: 5_000 })
      void send(key, price, grab.drop)
    }
    const cancel = () => {
      stop()
      if (!moved) return
      if (grab.undo) grab.undo()
      else if (from !== null) grab.live?.(from)
    }
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.stopPropagation()
      cancel()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', esc, true)
  }

  // ── What there is to draw ──
  const lines: Line[] = []
  const at = (key: string, price: string) => (drag?.key === key ? drag.price : (sent[key]?.price ?? price))
  if (trading && position) {
    lines.push({ key: 'position', kind: 'position', price: position.entry, tone: position.long ? 'bid' : 'ask', label: position.label })
    if (position.liquidation && dec(position.liquidation) > 0n) lines.push({ key: 'liquidation', kind: 'liquidation', price: position.liquidation, tone: 'warn', dash: '1 3', label: 'Liquidation' })
  }
  const legGrab = (leg: Leg, drop: (p: string) => Promise<void>): Grab => ({ leg, drop, check: position ? (p) => trading!.check(leg, p, position.long) : undefined })
  for (const o of orders) {
    const key = `order:${o.id}`
    const leg = o.kind === 'tp' || o.kind === 'sl' ? o.kind : null
    const price = at(key, o.price)
    lines.push({
      key,
      kind: 'order',
      order: o,
      // One that opens or buys back is not measured against what is held.
      leg: o.closes ? leg : null,
      price,
      tone: leg ? (leg === 'tp' ? 'bid' : 'ask') : o.side === 'buy' ? 'bid' : 'ask',
      dash: leg ? '6 4' : o.kind === 'stop' ? '2 4' : '4 3',
      label: leg ? `${leg.toUpperCase()}${o.closes ? '' : ` ${o.side}`}` : `${o.kind === 'stop' ? 'Stop' : 'Limit'} ${o.side}`,
      size: o.sizeText,
      result: o.closes && leg ? trading!.result(leg, price) : null,
      grab: o.move ? (leg && o.closes ? legGrab(leg, o.move) : { leg, drop: o.move, check: leg ? (p) => trading!.check(leg, p, o.side === 'sell') : undefined }) : undefined,
    })
  }
  for (const leg of ['tp', 'sl'] as const) {
    const key = `new:${leg}`
    const price = drag?.key === key ? drag.price : sent[key]?.price
    if (position && price && !has(leg)) lines.push({ key, kind: 'order', leg, price, tone: leg === 'tp' ? 'bid' : 'ask', dash: '6 4', label: leg.toUpperCase(), result: trading!.result(leg, price) })
  }
  const written = draft && isAmount(draft.entry) && dec(draft.entry) > 0n ? draft : null
  const draftSize = written && isAmount(written.size) ? written.size : '0'
  const engaged = !!written && (dec(draftSize) > 0n || !!written.tp || !!written.sl)
  /** What the order being written would make at `price`, on the part of it that leg covers there. */
  const draftResult = (leg: Leg, price: string): LegResult | null => {
    if (!written || !isAmount(price) || dec(price) <= 0n) return null
    const buys = written.side === 'buy'
    const sure = written.sure || draftSize
    const other: Leg = leg === 'tp' ? 'sl' : 'tp'
    const part = trading?.covers?.(written.side, sure, written.entry, { [leg]: price, ...(written[other] && dec(written[other]) > 0n ? { [other]: written[other] } : {}) })[leg] ?? sure
    const all = dec(part) * 1000n >= dec(sure) * 995n
    return { value: pnlAt(price, written.entry, buys ? part : `-${part}`), percent: moveAt(price, written.entry, buys), ...(all ? {} : { size: fmtSize(part) }) }
  }
  /** Set the draft's level from the chart. A limit order becomes a market one with it, and giving the drag up puts the limit back. */
  const draftGrab = (leg: Leg): Grab => {
    const was = written!
    const kind = was.protects === 'market' ? ({ kind: 'market' } as const) : {}
    return { leg, live: (p) => patch!({ ...kind, [leg]: p, quiet: true }), undo: () => patch!({ kind: was.kind, tp: was.tp, sl: was.sl, quiet: true }), check: (p) => trading?.check(leg, p, was.side === 'buy', was.now) ?? null }
  }
  /** A take profit or stop loss pulled out of a resting limit: the form gets a market order in its place, to look at and send. */
  const turnGrab = (o: ChartOrder, leg: Leg): Grab => {
    const { ticket, fillsAt } = o.asMarket!
    return { leg, live: (p) => patch!({ ...ticket, [leg]: p, quiet: true }), undo: () => patch!({ replaces: '', quiet: true }), check: (p) => trading?.check(leg, p, o.side === 'buy', fillsAt) ?? null }
  }
  const turn = (o: ChartOrder, leg: Leg) => turnGrab(o, leg).live!(offset(o.asMarket!.fillsAt, (leg === 'tp') === (o.side === 'buy'), leg, snap))
  /** A clicked TP or SL starts from where the order fills: for a limit that turns into a market order, the price now. */
  const placeLeg = (leg: Leg) => draftGrab(leg).live!(offset(written!.now || written!.entry, (leg === 'tp') === (written!.side === 'buy'), leg, snap))
  if (written && engaged && patch) {
    const { side, field } = written
    lines.push({
      key: 'draft:entry',
      kind: 'draft',
      price: at('draft:entry', written.entry),
      tone: side === 'buy' ? 'bid' : 'ask',
      dash: '3 5',
      label: `${side === 'buy' ? 'Buy' : 'Sell'} ${written.kind}`,
      size: dec(draftSize) > 0n ? (field ? draftSize : fmtSize(draftSize)) : undefined,
      grab: field ? { leg: null, live: (p) => patch({ [field]: p }) } : undefined,
    })
    for (const leg of ['tp', 'sl'] as const) {
      const key = `draft:${leg}`
      const price = drag?.key === key ? drag.price : written[leg]
      if (!isAmount(price) || dec(price) <= 0n) continue
      lines.push({ key, kind: 'draft', leg, price, tone: leg === 'tp' ? 'bid' : 'ask', dash: '3 5', label: leg.toUpperCase(), result: draftResult(leg, price), grab: draftGrab(leg) })
    }
  }

  const placed = lines.map((l) => ({ ...l, y: y(l.price) })).filter((l): l is Line & { y: never } & { y: number } => l.y !== null)
  const tops = layoutLabels(
    placed.map((l) => l.y),
    GAP,
    Math.min(height / 2, topInset + PILL / 2),
    // On a phone the drawing tools' button holds the lower left corner.
    height - PILL / 2 - (phone ? 46 : 4)
  )

  // Tags on the axis keep clear of each other and of the chart's own last price. The one being moved
  // stays exactly at its level, over the rest.
  const lastY = last === null ? null : y(last)
  const shown = placed.filter((l) => l.y >= 0 && l.y <= height && drag?.key !== l.key)
  const tagTops = new Map<string, number>()
  const stack = (group: typeof shown, lo: number, hi: number) => layoutLabels(group.map((l) => l.y), TAG + 1, lo, Math.max(lo, hi)).forEach((v, i) => tagTops.set(group[i].key, v))
  if (lastY === null || lastY < 0 || lastY > height) stack(shown, TAG / 2, height - TAG / 2)
  else {
    stack(shown.filter((l) => l.y < lastY), TAG / 2, lastY - TAG - 2)
    stack(shown.filter((l) => l.y >= lastY), lastY + TAG + (counts ? 16 : 2), height - TAG / 2)
  }
  const moved = placed.find((l) => l.key === drag?.key)
  if (moved) tagTops.set(moved.key, moved.y)

  // The band between the entry and the level being moved, looked at or written.
  const focus = placed.find((l) => l.key === (drag?.key ?? hover ?? edit) && l.leg)
  const entryOf = (l: Line) => (l.kind === 'draft' ? written?.entry : position?.entry)
  const zones = placed.filter((l) => l.leg && (l === focus || l.kind === 'draft'))
  const ratio = (() => {
    const of = focus ?? zones[0]
    if (!of) return null
    const group = placed.filter((l) => l.leg && (l.kind === 'draft') === (of.kind === 'draft'))
    const [tp, sl] = [group.find((l) => l.leg === 'tp'), group.find((l) => l.leg === 'sl')]
    const entry = Number(entryOf(of))
    if (!tp || !sl || !entry || Number(sl.price) === entry) return null
    return { v: Math.abs(Number(tp.price) - entry) / Math.abs(entry - Number(sl.price)), y: y(entry) }
  })()

  return (
    <div ref={box} data-trade-lines className="pointer-events-none absolute inset-x-0 top-0 z-[6] overflow-hidden" style={{ height: height || undefined }}>
      {zones.map((l) => {
        const e = y(entryOf(l) ?? 0)
        if (e === null) return null
        return (
          <div
            key={`zone-${l.key}`}
            className={cn('absolute left-0 transition-opacity duration-300', l.leg === 'tp' ? 'bg-bid' : 'bg-ask', drag?.key === l.key ? 'opacity-[0.13]' : 'opacity-[0.07]')}
            style={{ top: Math.min(e, l.y), height: Math.abs(e - l.y), width }}
          />
        )
      })}

      <svg className="absolute inset-0 h-full w-full" aria-hidden>
        {placed.map((l, i) => {
          const on = l.y >= 0 && l.y <= height
          const busy = !!sent[l.key]
          return (
            <g key={l.key} style={{ color: INK[l.tone] }}>
              {on && (
                <line
                  x1={0}
                  x2={width}
                  y1={Math.round(l.y) + 0.5}
                  y2={Math.round(l.y) + 0.5}
                  stroke="currentColor"
                  strokeWidth={drag?.key === l.key || hover === l.key ? 1.5 : 1}
                  strokeOpacity={l.kind === 'draft' ? 0.75 : 0.9}
                  strokeDasharray={busy ? '4 4' : l.dash}
                  className={cn((busy || l.kind === 'draft') && 'march')}
                />
              )}
              {on && Math.abs(tops[i] - l.y) > 2 && <path d={`M 7 ${l.y} V ${tops[i]} H 12`} fill="none" stroke="currentColor" strokeOpacity={0.6} />}
              {on && l.grab && (
                <line
                  x1={0}
                  x2={width}
                  y1={l.y}
                  y2={l.y}
                  stroke="transparent"
                  strokeWidth={11}
                  className="pointer-events-auto cursor-ns-resize touch-none"
                  onPointerDown={(e) => begin(e, l.key, l.price, l.grab!)}
                  onPointerEnter={() => setHover(l.key)}
                  onPointerLeave={() => setHover(null)}
                />
              )}
            </g>
          )
        })}
      </svg>

      {placed.map((l, i) => {
        const above = l.y < 0
        const below = l.y > height
        const moving = drag?.key === l.key
        const busy = sent[l.key]
        const editable = l.grab && l.kind !== 'position'
        const drop = l.grab?.drop
        const live = l.grab?.live
        const body = (
          <div
            data-line={l.key}
            className={cn(
              'pointer-events-auto absolute left-3 flex h-[26px] items-stretch overflow-hidden whitespace-nowrap rounded-full border bg-popover/95 text-[11px] shadow-[0_2px_12px_rgb(0_0_0/0.18)] backdrop-blur-md transition-[box-shadow,border-color] duration-300',
              l.kind === 'draft' && 'border-dashed',
              moving && 'shadow-[0_8px_28px_rgb(0_0_0/0.35)]',
              busy && 'awaiting',
              l.order && draft?.replaces === l.order.id && 'opacity-60'
            )}
            style={{ top: tops[i] - PILL / 2, borderColor: moving && drag.error ? INK.ask : `color-mix(in srgb, ${INK[l.tone]} ${moving || hover === l.key ? 85 : 42}%, transparent)`, maxWidth: Math.max(120, width - 24) }}
            onPointerEnter={() => setHover(l.key)}
            onPointerLeave={() => setHover(null)}
          >
            <button
              type="button"
              tabIndex={editable || above || below ? 0 : -1}
              onPointerDown={(e) => l.grab && begin(e, l.key, l.price, l.grab, () => (above || below ? onFit() : setEdit(l.key)))}
              onClick={() => !l.grab && (above || below) && onFit()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  if (above || below) onFit()
                  else if (editable) setEdit(l.key)
                }
              }}
              title={l.order?.fixed ?? (editable ? 'Drag to move, click to type a price' : undefined)}
              className={cn('flex min-w-0 touch-none items-stretch focus-visible:-outline-offset-2', l.grab ? 'cursor-grab active:cursor-grabbing' : 'cursor-default')}
            >
              <span className="flex items-center gap-1 px-2 font-medium" style={{ background: `color-mix(in srgb, ${INK[l.tone]} ${l.kind === 'draft' ? 14 : 22}%, transparent)`, color: INK[l.tone] }}>
                {above ? <ArrowUp className="h-3 w-3" /> : below ? <ArrowDown className="h-3 w-3" /> : editable ? <GripVertical className="-ml-1 h-3 w-3 opacity-60" /> : null}
                {l.label}
              </span>
              <span className="num flex min-w-0 items-center gap-1.5 px-2">
                {busy ? (
                  <span className="text-muted-foreground">{busy.wallet ? 'Confirm in wallet' : 'On its way'}</span>
                ) : moving && drag.error ? (
                  <span className="truncate text-ask">{drag.error}</span>
                ) : l.kind === 'position' ? (
                  <PositionText position={position!} unit={unit} />
                ) : l.result ? (
                  <ResultText r={l.result} unit={unit} />
                ) : l.kind === 'liquidation' ? (
                  <span className="text-muted-foreground">{signedPercent(moveAt(l.price, position!.last, true))}</span>
                ) : l.size ? (
                  <span>{l.size}</span>
                ) : (
                  <span className="text-muted-foreground">{fmtPrice(l.price, Number(l.price))}</span>
                )}
                {(above || below) && !busy && <span className="text-muted-foreground">@ {fmtPrice(l.price, Number(l.price))}</span>}
              </span>
            </button>

            {l.kind === 'position' && position && (
              <>
                {trading?.protect &&
                  (['tp', 'sl'] as const).map(
                    (leg) =>
                      !has(leg) &&
                      !sent[`new:${leg}`] && (
                        <Handle key={leg} leg={leg} onPointerDown={(e) => begin(e, `new:${leg}`, null, legGrab(leg, (p) => trading.protect!({ [leg]: p })), () => setEdit(`new:${leg}`))} onOpen={() => setEdit(`new:${leg}`)} />
                      )
                  )}
                {position.close && (
                  <button type="button" onClick={() => setEdit('close')} className="border-l border-foreground/10 px-2.5 font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground">
                    {position.verb}
                  </button>
                )}
              </>
            )}
            {l.order?.asMarket &&
              patch &&
              !busy &&
              draft?.replaces !== l.order.id &&
              (['tp', 'sl'] as const).map((leg) => (
                <Handle key={leg} leg={leg} note="Puts a market order in its place in the form. Nothing is sent until you confirm it there." onPointerDown={(e) => begin(e, `draft:${leg}`, null, turnGrab(l.order!, leg), () => turn(l.order!, leg))} onOpen={() => turn(l.order!, leg)} />
              ))}
            {l.key === 'draft:entry' &&
              written!.protects &&
              (['tp', 'sl'] as const).map(
                (leg) =>
                  !written![leg] && (
                    <Handle key={leg} leg={leg} note={written!.protects === 'market' ? 'Makes this a market order.' : undefined} onPointerDown={(e) => begin(e, `draft:${leg}`, null, draftGrab(leg), () => placeLeg(leg))} onOpen={() => placeLeg(leg)} />
                  )
              )}
            {l.order?.cancel && !busy && <Remove label={`Cancel ${l.leg ? LEG_NAME[l.leg].toLowerCase() : 'order'}`} onClick={() => void l.order!.cancel!().catch((e: Error) => toast({ title: 'Nothing was changed', body: e.message, tone: 'ask' }))} />}
            {l.kind === 'draft' && l.leg && <Remove label={`Remove ${LEG_NAME[l.leg].toLowerCase()}`} onClick={() => patch!({ [l.leg!]: '' })} />}
          </div>
        )
        const close = () => setEdit(null)
        const newLeg = l.kind === 'position' && (edit === 'new:tp' || edit === 'new:sl') ? (edit.slice(4) as Leg) : null
        const panel: ReactNode = newLeg ? (
          <LevelEditor
            title={LEG_NAME[newLeg]}
            unit={unit}
            initial=""
            verb={`Set ${LEG_NAME[newLeg].toLowerCase()}`}
            snap={snap}
            check={(p) => trading!.check(newLeg, p, position!.long)}
            result={(p) => trading!.result(newLeg, p)}
            steps={{ from: position!.entry, up: (newLeg === 'tp') === position!.long }}
            onSubmit={(p) => (close(), void send(`new:${newLeg}`, p, (x) => trading!.protect!({ [newLeg]: x })))}
            note={trading!.protectNote}
          />
        ) : l.kind === 'position' && edit === 'close' ? (
          <CloseEditor position={position!} unit={unit} onDone={close} />
        ) : edit === l.key && editable ? (
          <LevelEditor
            title={l.leg ? LEG_NAME[l.leg] : l.label}
            unit={unit}
            initial={l.price}
            verb={live && !drop ? 'Use this price' : 'Move'}
            snap={snap}
            check={l.grab!.check}
            result={l.leg ? (p) => (l.kind === 'draft' ? draftResult(l.leg!, p) : trading!.result(l.leg!, p)) : undefined}
            steps={l.leg && entryOf(l) ? { from: entryOf(l)!, up: (l.leg === 'tp') === (l.kind === 'draft' ? written!.side === 'buy' : position?.long !== false) } : undefined}
            onSubmit={(p) => {
              close()
              if (p === l.price) return
              if (drop) void send(l.key, p, drop)
              else live?.(p)
            }}
            onRemove={l.order?.cancel ? () => (close(), void l.order!.cancel!().catch((e: Error) => toast({ title: 'Nothing was changed', body: e.message, tone: 'ask' }))) : undefined}
          />
        ) : null
        return (
          <Popover.Root key={l.key} open={!!panel} onOpenChange={(o) => !o && close()}>
            <Popover.Anchor asChild>{body}</Popover.Anchor>
            <Popover.Portal>
              <Popover.Content side="bottom" align="start" sideOffset={8} collisionPadding={8} updatePositionStrategy="always" className="menu pop pop-up z-50 p-1.5 outline-none">
                {panel}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )
      })}

      {/* The levels' prices, on the axis. */}
      {placed.map(
        (l) =>
          tagTops.has(l.key) && (
            <span
              key={`tag-${l.key}`}
              className={cn('num absolute flex h-[18px] items-center justify-end rounded-l-[3px] pr-1.5 text-[11px] font-medium', drag?.key === l.key && 'z-[1]')}
              style={{ top: tagTops.get(l.key)! - TAG / 2, right: 0, width: axis - 1, background: l.kind === 'draft' ? `color-mix(in srgb, ${INK[l.tone]} 78%, hsl(var(--background)))` : INK[l.tone], color: l.tone === 'ask' || l.tone === 'bid' ? '#fff' : 'hsl(var(--background))' }}
            >
              {fmtPrice(l.price, Number(l.price))}
            </span>
          )
      )}

      {ratio && ratio.y !== null && (
        <span className="num pop absolute rounded-full bg-foreground px-2 py-0.5 text-[10px] font-medium text-background" style={{ top: Math.min(height - 24, Math.max(4, ratio.y - 24)), right: axis + 10 }}>
          Reward : risk {ratio.v.toFixed(2)}
        </span>
      )}
    </div>
  )
}

/** Where a clicked TP or SL starts: 5 % for a target, 2 % for a stop. */
const offset = (entry: string, up: boolean, leg: Leg, snap: (p: number) => string) => snap(Number(entry) * (1 + (up ? 1 : -1) * (leg === 'tp' ? 0.05 : 0.02)))

function Handle({ leg, note, onPointerDown, onOpen }: { leg: Leg; note?: string; onPointerDown: (e: React.PointerEvent) => void; onOpen: () => void }) {
  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
      aria-label={`Add a ${LEG_NAME[leg].toLowerCase()}`}
      title={`Drag to set a ${LEG_NAME[leg].toLowerCase()}, or click to add one.${note ? ` ${note}` : ''}`}
      className={cn('touch-none cursor-ns-resize border-l border-foreground/10 px-2 font-medium transition-colors', leg === 'tp' ? 'text-bid hover:bg-bid hover:text-white' : 'text-ask hover:bg-ask hover:text-white')}
    >
      {leg.toUpperCase()}
    </button>
  )
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="flex items-center border-l border-foreground/10 px-1.5 text-muted-foreground transition-colors hover:bg-ask hover:text-white">
      <X className="h-3 w-3" />
    </button>
  )
}

function ResultText({ r, unit }: { r: LegResult; unit: string }) {
  const loss = r.value.startsWith('-')
  return (
    <>
      <span className={cn('font-semibold', loss ? 'text-ask' : 'text-bid')}>{signedMoney(r.value, unit)}</span>
      {r.percent && <span className="hidden text-muted-foreground @md:inline">{signedPercent(r.percent)}</span>}
      {r.size && <span className="hidden text-muted-foreground @xl:inline">on {r.size}</span>}
    </>
  )
}

function PositionText({ position: p, unit }: { position: NonNullable<ChartTrading['position']>; unit: string }) {
  const loss = p.pnl.startsWith('-')
  return (
    <>
      <span className="hidden text-muted-foreground @md:inline">
        {fmtSize(p.size)} {p.symbol}
      </span>
      <span className={cn('font-semibold', loss ? 'text-ask' : 'text-bid')}>{signedMoney(p.pnl, unit)}</span>
      {p.percent && <span className={cn('hidden @[26rem]:inline', loss ? 'text-ask/80' : 'text-bid/80')}>{signedPercent(p.percent)}</span>}
    </>
  )
}
