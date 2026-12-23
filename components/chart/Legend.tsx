'use client'

import { useLayoutEffect, useRef } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { compact, price as fmtPrice, priceDecimals } from '@/lib/format'
import { plotCss } from '@/lib/chart/theme'
import type { Candle } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { Study } from './Chart'

/** What is under the pointer, or the latest bar: its prices, and each line's value there. */
export function Legend({
  row,
  previous,
  index,
  perBar,
  studies,
  script,
  source,
  sourceTitle,
  live,
  averaged,
  onRemove,
  onToggle,
  onHeight,
  fills,
}: {
  row: Candle
  previous: Candle | null
  index: number
  /** Tick bars: trades per bar. */
  perBar: number | null
  studies: Study[]
  script: Study | null
  source: string
  sourceTitle?: string
  live: boolean
  averaged: boolean
  onRemove: (id: string) => void
  onToggle: (id: string) => void
  onHeight: (px: number) => void
  fills: string[]
}) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(() => box.current && onHeight(box.current.offsetHeight + 8))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [onHeight])
  const up = +row.c >= +row.o
  const dp = priceDecimals(Number(row.c) || 1)
  const change = previous && +previous.c > 0 ? ((+row.c - +previous.c) / +previous.c) * 100 : null
  return (
    <div ref={box} className="pointer-events-none absolute left-3 right-20 top-2 z-[8] space-y-0.5 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span className="flex items-center gap-1.5" title={sourceTitle}>
          {live && <span className="h-1.5 w-1.5 rounded-full bg-bid" title="Live: every trade as it commits" />}
          <span>{source}</span>
          {averaged && <span title="Heikin-Ashi averages each candle with the last: its prices were not all traded">· averaged candles</span>}
        </span>
        <span className="num flex flex-wrap gap-x-2">
          {(['o', 'h', 'l', 'c'] as const).map((k) => (
            <span key={k} className={cn(k !== 'c' && 'hidden @md:inline')}>
              {k.toUpperCase()} <span className={up ? 'text-bid' : 'text-ask'}>{Number(row[k]).toFixed(dp)}</span>
            </span>
          ))}
          {change !== null && Number.isFinite(change) && (
            <span className={change >= 0 ? 'text-bid' : 'text-ask'}>
              {change >= 0 ? '+' : '−'}
              {Math.abs(change).toFixed(2)}%
            </span>
          )}
          {row.n !== undefined && perBar !== null && (
            <span>
              Trades <span className="text-foreground/80">{row.n}/{perBar}</span>
            </span>
          )}
          {+row.v > 0 && (
            <span className="hidden @lg:inline">
              Vol <span className="text-foreground/80">{compact(row.v)}</span>
            </span>
          )}
        </span>
      </div>
      {[...studies, ...(script ? [script] : [])].map((s) => (
        <div key={s.id} className={cn('group pointer-events-auto flex w-fit max-w-full items-center gap-2', s.hidden && 'opacity-50')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="h-0.5 w-2.5 shrink-0 rounded-full" style={{ background: plotCss(s.plots[0]?.color ?? 'fg') }} />
            <span className="truncate text-foreground/90">{s.name}</span>
          </span>
          {!s.hidden && (
            <span className="num flex gap-1.5">
              {s.plots.slice(0, 5).map((p) => {
                const v = p.values[index]
                return (
                  <span key={p.id} title={p.title} style={{ color: plotCss(p.colors?.[index] ?? p.color) }}>
                    {v === null || v === undefined ? '' : p.pane === 'price' ? fmtPrice(String(v), Number(row.c)) : compactValue(v)}
                  </span>
                )
              })}
            </span>
          )}
          <span className="flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            {s.id !== 'script' && (
              <button type="button" onClick={() => onToggle(s.id)} aria-label={s.hidden ? `Show ${s.name}` : `Hide ${s.name}`} className="rounded p-0.5 hover:text-foreground">
                {s.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              </button>
            )}
            <button type="button" onClick={() => onRemove(s.id)} aria-label={`Remove ${s.name}`} className="rounded p-0.5 hover:text-ask">
              <X className="h-3 w-3" />
            </button>
          </span>
        </div>
      ))}
      {fills.map((f) => (
        <p key={f} className="num text-foreground/90">
          {f}
        </p>
      ))}
    </div>
  )
}

const compactValue = (v: number) => (Math.abs(v) >= 10_000 ? compact(v) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(3).replace(/\.?0+$/, ''))
