'use client'

import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { showPrice, SplitBar } from '@/components/earn/bits'
import { useWidth } from '@/components/portfolio/bits'
import { compact, size as fmtSize } from '@/lib/format'
import { niceTicks } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

const N = 80
const H = 230
const FOOT = 26
const SIDE = 58
/** A quarter of the price to four times it. */
const REACH = Math.log(4)

/**
 * What a deposit turns into as the price moves, against having kept the two tokens: worked out from
 * the range alone, before any fee it earns. `at` gives the position's tokens at a price.
 */
export function WhatIf({ price, at, base, quote, example }: { price: number; at: (price: number) => { base: number; quote: number }; base: string; quote: string; example: boolean }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [i, setI] = useState(Math.round(N * 0.7))
  const start = useMemo(() => at(price), [at, price])
  const points = useMemo(
    () =>
      Array.from({ length: N + 1 }, (_, k) => {
        const p = price * Math.exp(((k / N) * 2 - 1) * REACH)
        const h = at(p)
        return { p, ...h, worth: h.base * p + h.quote, kept: start.base * p + start.quote }
      }),
    [at, price, start]
  )
  const top = Math.max(...points.map((p) => Math.max(p.worth, p.kept))) * 1.06 || 1
  const plot = Math.max(1, w - SIDE)
  const x = (k: number) => (k / N) * plot
  const y = (v: number) => (1 - v / top) * H
  const path = (f: (p: (typeof points)[number]) => number) => points.map((p, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(f(p)).toFixed(1)}`).join('')
  const cur = points[i]
  const diff = cur.worth - cur.kept
  const change = (cur.p / price - 1) * 100

  const point = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && !e.buttons && e.type === 'pointermove') return
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    setI(Math.round(Math.min(1, Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / plot)) * N))
  }
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, PageDown: i - 10, PageUp: i + 10, Home: 0, End: N }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setI(Math.min(N, Math.max(0, to)))
  }

  return (
    <div className="rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <p className="text-[13px] text-muted-foreground">
            If 1 {base} is <span className="num font-medium text-foreground">{showPrice(cur.p, price)}</span> {quote}{' '}
            <span className="num">
              ({change > 0 ? '+' : change < 0 ? '−' : ''}
              {Math.abs(change).toFixed(0)}%)
            </span>
          </p>
          <p className="num mt-1 text-[26px] font-medium tracking-[-0.03em]">
            {compact(cur.worth)} {quote}
          </p>
        </div>
        <p className="num max-w-[300px] text-[13px] leading-relaxed text-muted-foreground">
          Keeping the tokens: {compact(cur.kept)} {quote}.{' '}
          {Math.abs(diff) < cur.kept * 0.0005 ? (
            'The same, before fees.'
          ) : (
            <>
              <span className="text-foreground">{compact(Math.abs(diff))} less</span> in the pool, before the fees it earns on the way.
            </>
          )}
        </p>
      </div>
      <div ref={box} className="mt-6" style={{ height: H + FOOT }}>
        {w > 0 && (
          <svg
            width={w}
            height={H + FOOT}
            role="slider"
            tabIndex={0}
            aria-label={`Price of ${base}`}
            aria-valuemin={0}
            aria-valuemax={N}
            aria-valuenow={i}
            aria-valuetext={`${showPrice(cur.p, price)} ${quote}: worth ${compact(cur.worth)} in the pool, ${compact(cur.kept)} kept`}
            onPointerDown={point}
            onPointerMove={point}
            onKeyDown={key}
            className="block cursor-ew-resize touch-pan-y select-none overflow-visible rounded-lg"
          >
            {niceTicks(0, top, 4).map((v) => (
              <g key={v}>
                <line x1={0} x2={plot} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-foreground/25' : 'stroke-foreground/[0.07]'} />
                <text x={w} y={y(v) + 3.5} textAnchor="end" className="num fill-muted-foreground text-[11px]">
                  {v >= 1000 ? compact(v).replace(/\.?0+(?=[KMBT]$)/, '') : +v.toPrecision(3)}
                </text>
              </g>
            ))}
            <line x1={x(N / 2)} x2={x(N / 2)} y1={0} y2={H} strokeDasharray="2 5" className="stroke-foreground/40" />
            <path d={path((p) => p.kept)} fill="none" strokeWidth={2} strokeDasharray="1 6" strokeLinecap="round" className="stroke-foreground/60" />
            <path d={path((p) => p.worth)} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="stroke-foreground" />
            <line x1={x(i)} x2={x(i)} y1={0} y2={H} className="stroke-foreground/50" />
            <circle cx={x(i)} cy={y(cur.kept)} r={4} strokeWidth={2} className="fill-card stroke-foreground/60" />
            <circle cx={x(i)} cy={y(cur.worth)} r={7} strokeWidth={3} className="fill-foreground stroke-card" />
            {[
              [0, 'start', price / 4],
              [N / 2, 'middle', price],
              [N, 'end', price * 4],
            ].map(([k, anchor, p]) => (
              <text key={anchor} x={x(k as number)} y={H + 19} textAnchor={anchor as 'start'} className="num fill-muted-foreground text-[11px]">
                {anchor === 'middle' ? `${showPrice(p as number, price)} now` : showPrice(p as number, price)}
              </text>
            ))}
          </svg>
        )}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-muted-foreground">
        <li className="flex items-center gap-2">
          <span className="h-0.5 w-5 rounded-full bg-foreground" /> In the pool
        </li>
        <li className="flex items-center gap-2">
          <span className="w-5 border-t-2 border-dotted border-foreground/60" /> Tokens kept
        </li>
      </ul>
      <SplitBar
        className={cn('mt-6 border-t border-foreground/[0.07] pt-5')}
        label="What the position holds at that price"
        parts={[
          { key: 'b', label: base, value: cur.base * cur.p, text: fmtSize(cur.base.toFixed(8)), look: 'full' },
          { key: 'q', label: quote, value: cur.quote, text: fmtSize(cur.quote.toFixed(8)), look: 'light' },
        ]}
      />
      {example && <p className="mt-4 text-xs text-muted-foreground">An example of 1,000 {quote} in this range. Enter an amount to see yours.</p>}
    </div>
  )
}
