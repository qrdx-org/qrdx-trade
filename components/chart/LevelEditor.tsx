'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Segment } from '@/components/motion'
import { dec, isAmount, str } from '@/lib/decimal'
import { signedMoney, signedPercent } from '@/lib/chart/levels'
import { price as fmtPrice, size as fmtSize } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ChartPosition, LegResult } from './types'

const STEPS = [1, 2, 5, 10, 25]

/** A level's exact price, typed: what a drag does, for a keyboard, a small screen or a round number. */
export function LevelEditor({
  title,
  unit,
  initial,
  verb,
  onSubmit,
  onRemove,
  removeLabel = 'Cancel order',
  check,
  result,
  snap,
  steps,
  note,
}: {
  title: string
  unit: string
  initial: string
  verb: string
  onSubmit: (price: string) => void
  onRemove?: () => void
  removeLabel?: string
  check?: (price: string) => string | null
  result?: (price: string) => LegResult | null
  snap: (p: number) => string
  /** Offer prices this far from an entry, up for a gain in price or down. */
  steps?: { from: string; up: boolean }
  note?: string
}) {
  const [price, setPrice] = useState(initial)
  const ok = isAmount(price) && dec(price) > 0n
  const error = ok ? (check?.(price) ?? null) : null
  const r = ok && !error ? result?.(price) : null
  return (
    <form
      className="w-60 space-y-2.5 p-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok && !error) onSubmit(price)
      }}
    >
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium">{title}</span>
        <span className="text-[10px] text-muted-foreground">{unit}</span>
      </div>
      <label className="field flex h-10 items-center px-3">
        <span className="sr-only">Price</span>
        <input autoFocus value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ''))} onFocus={(e) => e.currentTarget.select()} inputMode="decimal" className="num w-full bg-transparent text-right text-sm font-medium" />
      </label>
      {steps && (
        <div className="grid grid-cols-5 gap-1">
          {STEPS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setPrice(snap(Number(steps.from) * (1 + ((steps.up ? 1 : -1) * s) / 100)))}
              className="press num h-6 rounded-md bg-foreground/[0.06] text-[10px] font-medium text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            >
              {steps.up ? '+' : '−'}
              {s}%
            </button>
          ))}
        </div>
      )}
      {(result || error) && (
        <div className="flex min-h-4 items-baseline justify-between gap-2 text-[11px]">
          {error ? (
            <span className="text-ask">{error}</span>
          ) : (
            <>
              <span className="text-muted-foreground">Makes{r?.size ? ` on ${r.size}` : ''}</span>
              <span className={cn('num font-medium', r && (r.value.startsWith('-') ? 'text-ask' : 'text-bid'))}>{r ? `${signedMoney(r.value, unit)} ${r.percent ? `(${signedPercent(r.percent)})` : ''}` : '—'}</span>
            </>
          )}
        </div>
      )}
      <button type="submit" disabled={!ok || !!error} className="press h-9 w-full rounded-full bg-foreground text-xs font-medium text-background disabled:opacity-40">
        {verb}
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} className="press h-8 w-full rounded-full border border-ask/30 text-xs font-medium text-ask hover:bg-ask/10">
          {removeLabel}
        </button>
      )}
      {note && <p className="text-[10px] leading-relaxed text-muted-foreground">{note}</p>}
    </form>
  )
}

/** Close all of a position or a share of it. */
export function CloseEditor({ position, unit, onDone }: { position: ChartPosition; unit: string; onDone: () => void }) {
  const [pct, setPct] = useState<'25' | '50' | '75' | '100'>('100')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const part = (v: string) => str((dec(v) * BigInt(pct)) / 100n)
  const go = async () => {
    setBusy(true)
    setError(null)
    try {
      await position.close!(Number(pct))
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="w-60 space-y-3 p-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium">
          {position.verb} {position.symbol}
        </span>
        <span className="num text-[10px] text-muted-foreground">at about {fmtPrice(position.last, Number(position.last))}</span>
      </div>
      <Segment
        label="How much to close"
        value={pct}
        onChange={(v) => setPct(v as typeof pct)}
        options={(['25', '50', '75', '100'] as const).map((v) => ({ value: v, label: v === '100' ? 'All' : `${v}%` }))}
        size="sm"
        fill
      />
      <dl className="space-y-1 text-[11px]">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Size</dt>
          <dd className="num">
            {fmtSize(part(position.size))} {position.symbol}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Realizes about</dt>
          <dd className={cn('num font-medium', position.pnl.startsWith('-') ? 'text-ask' : 'text-bid')}>{signedMoney(part(position.pnl), unit)}</dd>
        </div>
      </dl>
      {error && <p className="text-[11px] text-ask">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void go()} className="press flex h-9 w-full items-center justify-center gap-2 rounded-full bg-foreground text-xs font-medium text-background disabled:opacity-60">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {busy ? 'Confirm in wallet' : `${position.verb} ${pct === '100' ? 'all' : `${pct}%`}`}
      </button>
      <p className="text-[10px] leading-relaxed text-muted-foreground">{position.closeNote}</p>
    </div>
  )
}
