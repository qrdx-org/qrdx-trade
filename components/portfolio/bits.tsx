'use client'

import { useLayoutEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, Copy } from 'lucide-react'
import { layoutLabels } from '@/lib/chart/levels'
import { dollars, railAt } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

/** A part of the page: a heading a person would say, and room around it. */
export function Section({ title, text, right, children, className }: { title: ReactNode; text?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mt-16 sm:mt-24', className)}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 sm:mb-8">
        <div className="min-w-0">
          <h2 className="text-[1.45rem] font-medium leading-tight tracking-[-0.03em] sm:text-[1.75rem]">{title}</h2>
          {text && <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground">{text}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

/** An amount of the account's: blurred while amounts are hidden (`.hide-money` on the page). */
export function Money({ v, signed = false, className }: { v: number | null; signed?: boolean; className?: string }) {
  return <span className={cn('num money', className)}>{v === null ? 'no price' : dollars(v, signed)}</span>
}

export const toneOf = (v: number) => (v > 0 ? 'text-bid' : v < 0 ? 'text-ask' : 'text-muted-foreground')

/** How many parts get a mark of their own on the dot map; the rest share the last. */
export const MARKS = 5

/**
 * The mark of a part of the whole. Without colour the parts are told apart by shape and weight: a
 * full dot, a ring, a grey dot, a small dot, and a speck for the rest.
 */
export function Mark({ i, className }: { i: number; className?: string }) {
  const k = Math.min(i, MARKS - 1)
  return (
    <span aria-hidden className={cn('grid place-items-center', className)}>
      <span
        className={cn(
          'block aspect-square rounded-full',
          k === 0 && 'w-[78%] bg-foreground',
          k === 1 && 'w-[78%] border-[1.5px] border-foreground',
          k === 2 && 'w-[78%] bg-foreground/35',
          k === 3 && 'w-[40%] bg-foreground',
          k === 4 && 'w-[24%] bg-foreground/60'
        )}
      />
    </span>
  )
}

/** The width of an element, as it changes, from whenever it is first drawn. */
export function useWidth<T extends HTMLElement>(): [Dispatch<SetStateAction<T | null>>, number] {
  const [el, ref] = useState<T | null>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [ref, w]
}

/** A price under (or over) its mark on a rail. */
export function RailLabel({ x, label, value }: { x: number; label: string; value: string }) {
  return (
    <span className="absolute -translate-x-1/2 whitespace-nowrap text-center leading-tight" style={{ left: x }}>
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <span className="num block text-xs font-medium">{value}</span>
    </span>
  )
}

export interface RailMark {
  /** Null: not known, and left out. */
  price: number | null
  label: string
  value: string
  tone?: 'bid' | 'ask' | 'warn'
}

const LABEL = 78
/** Labels in a row, moved apart just enough not to touch. */
export const spread = (xs: number[], w: number) => layoutLabels(xs, LABEL, LABEL / 2, Math.max(LABEL / 2, w - LABEL / 2))

/**
 * A position on a line of prices: where it was opened, where the price is now (the part between is
 * what it has made or lost), and over it what would end it: a stop, a target, a liquidation.
 */
export function PriceRail({ from, now, ends = [], good }: { from: RailMark; now: RailMark; ends?: RailMark[]; good: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const over = ends.filter((e) => e.price !== null && e.price > 0)
  const at = railAt([from.price, now.price, ...over.map((e) => e.price)], w ? Math.min(0.2, LABEL / 2 / w) : 0.1).map((x) => (x ?? 0.5) * w)
  const [x0, x1, ...xs] = at
  const under = w ? spread([x0, x1], w) : [0, 0]
  const top = w ? spread(xs, w) : []
  const tones = { bid: 'bg-bid', ask: 'bg-ask', warn: 'bg-warn' }
  const text = (m: RailMark, x: number, key: string) => <RailLabel key={key} x={x} label={m.label} value={m.value} />
  return (
    <div ref={ref} className={cn('relative', over.length ? 'h-[104px]' : 'h-[58px]')} role="img" aria-label={[from, now, ...over].map((m) => `${m.label} ${m.value}`).join(', ')}>
      {w > 0 && (
        <>
          {over.length > 0 && <div className="absolute inset-x-0 top-0 h-9">{over.map((m, i) => text(m, top[i], `${m.label}${i}`))}</div>}
          <div className={cn('absolute inset-x-0', over.length ? 'top-[54px]' : 'top-2')}>
            <span className="absolute inset-x-0 h-px bg-foreground/15" />
            <span
              className={cn('absolute -top-[2px] h-[5px] rounded-full transition-[left,width] duration-700 ease-out-expo', good ? 'bg-bid' : 'bg-ask')}
              style={{ left: Math.min(x0, x1), width: Math.max(Math.abs(x1 - x0), 1) }}
            />
            {over.map((m, i) => (
              <span key={i} className={cn('absolute -top-[9px] h-[19px] w-[3px] -translate-x-1/2 rounded-full', m.tone ? tones[m.tone] : 'bg-foreground')} style={{ left: xs[i] }} />
            ))}
            <span className="absolute -top-[6px] h-[13px] w-[3px] -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card" style={{ left: x0 }} />
            <span className="absolute -top-[6px] h-[13px] w-[13px] -translate-x-1/2 rounded-full bg-foreground ring-[3px] ring-card transition-[left] duration-700 ease-out-expo" style={{ left: x1 }} />
          </div>
          <div className={cn('absolute inset-x-0', over.length ? 'top-[70px]' : 'top-6')}>
            {text(from, under[0], 'from')}
            {text(now, under[1], 'now')}
          </div>
        </>
      )}
    </div>
  )
}

/** A name and a figure, one of a few across a card. */
export function Fact({ k, children, title }: { k: ReactNode; children: ReactNode; title?: string }) {
  return (
    <div title={title} className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="num mt-0.5 truncate text-sm font-medium">{children}</dd>
    </div>
  )
}

export function CopyIcon({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : 'Copy address'}
      className="relative text-muted-foreground transition-colors after:absolute after:-inset-2 hover:text-foreground"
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
