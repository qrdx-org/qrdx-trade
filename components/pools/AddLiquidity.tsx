'use client'

import { useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { AmountField, Line, SendError, showPrice, Step, Submit, typedAmount, useSend } from '@/components/earn/bits'
import { Segment } from '@/components/motion'
import { TokenBadge } from '@/components/trade/TokenBadge'
import type { PairMarket } from '@/components/pools/PositionCard'
import { dec, isAmount } from '@/lib/decimal'
import { size as fmtSize } from '@/lib/format'
import { useApi, useDebounced } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { amountsAt, concentration, feeShare, fullRange, liquidityFor, orientRange, priceTick, rangeTicks, snapTick, tickPrice } from '@/lib/liquidity'
import { dollars } from '@/lib/portfolio'
import { spendable } from '@/lib/reserve'
import type { ApiAsset } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

export type Side = 'base' | 'quote'
export interface Draft {
  side: Side
  amount: string
}

/** Kept back from "Max" of QRDX where the network names no reserve, so the deposit can pay for itself. */
const GAS = '0.01'
const PRESETS = [
  { id: 'narrow', label: '±5%', pct: 0.05 },
  { id: 'medium', label: '±20%', pct: 0.2 },
  { id: 'wide', label: '±50%', pct: 0.5 },
  { id: 'full', label: 'Full', pct: null },
] as const

/**
 * Put two tokens into a range. The range is the chart's: this sets it by name or by price, and says
 * what it takes and what it is good for. One amount decides the other. What is signed is the node's
 * own quote for exactly what is on screen.
 */
export function AddLiquidity({
  poolId,
  market,
  spacing,
  tick,
  active,
  paused,
  range,
  full,
  onRange,
  draft,
  onDraft,
  balance,
  usd,
}: {
  poolId: string
  market: PairMarket
  spacing: number
  /** The price now and the range, in ticks as the pair is quoted. */
  tick: number
  /** Liquidity in range now. */
  active: number
  paused: boolean
  range: [number, number]
  full: boolean
  onRange: (r: [number, number]) => void
  draft: Draft
  onDraft: (d: Draft) => void
  balance: (a: ApiAsset) => string
  usd: (base: string, quote: string) => number | null
}) {
  const w = useWallet()
  const { apiBase } = useNet()
  const { costs } = useFeatures()
  const { send, busy, error } = useSend()
  const { base, quote, inverted } = market
  const [lower, upper] = orientRange(range, inverted)
  const poolTick = inverted ? -tick : tick
  const index = (s: Side): 0 | 1 => ((s === 'base') !== inverted ? 0 : 1)
  // Outside the range only one of the tokens is taken.
  const takes = { base: tick < range[1], quote: tick > range[0] }
  const side: Side = takes[draft.side] ? draft.side : draft.side === 'base' ? 'quote' : 'base'
  const amount = side === draft.side ? draft.amount : ''
  const wanted = isAmount(amount) && dec(amount) > 0n

  const ask = wanted ? `${apiBase}/quote/liquidity?pool=${poolId}&tickLower=${lower}&tickUpper=${upper}&amount${index(side)}=${amount}` : null
  const asked = useDebounced(ask, 300)
  const q = useApi<{ liquidity: string; amount0: string; amount1: string; in_range: boolean }>(asked, 8_000)
  // Only a quote for what is on screen now may be signed.
  const fresh = ask !== null && ask === asked ? q.data : null
  const failed = ask !== null && ask === asked ? q.error : null

  const L = fresh ? Number(fresh.liquidity) : wanted ? (liquidityFor(index(side), Number(amount), lower, upper, poolTick) ?? 0) : 0
  const near = amountsAt(L, lower, upper, poolTick)
  const need = (s: Side) => (s === side && wanted ? amount : fresh ? (index(s) === 0 ? fresh.amount0 : fresh.amount1) : L > 0 ? near[index(s)].toFixed(18) : '')
  const field = (s: Side) => {
    if (s === side) return amount
    const n = need(s)
    return n && Number(n) > 0 ? fmtSize(n).replace(/,/g, '') : ''
  }
  const free = (a: ApiAsset) => (w.trader ? spendable(balance(a), a.address, costs.feeReserveQrdx ?? GAS) : null)
  const over = (s: Side) => {
    const [n, have] = [need(s), free(s === 'base' ? base : quote)]
    return !!w.trader && !!n && have !== null && dec(n) > dec(have)
  }
  const worth = (s: Side) => {
    const n = need(s)
    if (!n || !(Number(n) > 0)) return undefined
    const v = usd(s === 'base' ? n : '0', s === 'quote' ? n : '0')
    return v === null ? undefined : dollars(v)
  }
  const total = L > 0 ? usd(takes.base ? need('base') || '0' : '0', takes.quote ? need('quote') || '0' : '0') : null

  const harder = concentration(range, tick)
  const share = L > 0 && takes.base && takes.quote ? feeShare(L, active) : null
  const preset = PRESETS.find((p) => {
    const [lo, hi] = rangeTicks(tick, spacing, p.pct)
    return p.pct === null ? full : Math.abs(lo - range[0]) <= spacing && Math.abs(hi - range[1]) <= spacing
  })

  const problem = paused
    ? 'This pool is paused'
    : !wanted
      ? 'Enter an amount'
      : over('base')
        ? `Not enough ${base.symbol}`
        : over('quote')
          ? `Not enough ${quote.symbol}`
          : failed
            ? failed.message
            : !fresh
              ? 'Getting a quote…'
              : dec(fresh.liquidity) <= 0n
                ? 'Too small for this range'
                : null

  const add = async () => {
    if (!fresh || problem) return
    const ok = await send('add', 'ADD_LIQUIDITY', { pool_id: poolId, tick_lower: lower, tick_upper: upper, amount: fresh.liquidity }, `Add liquidity to ${base.symbol}/${quote.symbol}`)
    if (ok) onDraft({ side, amount: '' })
  }

  return (
    <>
      <Step n={1} title="Where it earns">
        <Segment fill label="Price range" value={preset?.id ?? 'custom'} onChange={(id) => { const p = PRESETS.find((x) => x.id === id); if (p) onRange(rangeTicks(tick, spacing, p.pct)) }} options={[...PRESETS.map((p) => ({ value: p.id as string, label: p.label })), ...(preset ? [] : [{ value: 'custom', label: 'Yours' }])]} />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <PriceBox label="Lowest price" tick={range[0]} none={full ? '0' : null} reference={tick} spacing={spacing} onTick={(t) => onRange([Math.min(t, range[1] - spacing), range[1]])} />
          <PriceBox label="Highest price" tick={range[1]} none={full ? '∞' : null} reference={tick} spacing={spacing} onTick={(t) => onRange([range[0], Math.max(t, range[0] + spacing)])} />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {harder === null ? (
            <span className="text-warn">
              The price is {tick >= range[1] ? 'above' : 'below'} this range. It takes only {takes.base ? base.symbol : quote.symbol}, and earns nothing until the price comes in.
            </span>
          ) : full ? (
            'It always earns, whatever the price does, but spreads your tokens thin.'
          ) : (
            <>
              While the price is inside, each dollar earns <span className="num font-medium text-foreground">{harder >= 10 ? Math.round(harder) : harder.toFixed(1)}×</span> what it would over the full range. Outside, nothing.
            </>
          )}
        </p>
      </Step>
      <Step n={2} title="How much">
        <div className="space-y-2.5">
          {(['base', 'quote'] as const).map((s) => {
            const a = s === 'base' ? base : quote
            return (
              <AmountField
                key={s}
                id={`add-${s}`}
                label={s === side || !wanted ? a.name : `${a.name}, to match`}
                badge={<TokenBadge asset={a} size="xs" />}
                unit={a.symbol}
                value={field(s)}
                onChange={(v) => onDraft({ side: s, amount: v })}
                max={free(a)}
                worth={worth(s)}
                over={over(s)}
                off={takes[s] ? undefined : 'None needed'}
              />
            )
          })}
        </div>
      </Step>
      <dl className="mt-5 border-t border-foreground/[0.07] pt-3">
        <Line k="You put in" strong>
          {total !== null ? dollars(total) : '—'}
        </Line>
        <Line k="Your share of fees at this price" title="Your liquidity beside all that is in range now. It changes as others come and go.">
          {share !== null ? `${share >= 0.0995 ? (share * 100).toFixed(0) : (share * 100).toPrecision(2)}%` : harder === null && L > 0 ? '0% for now' : '—'}
        </Line>
      </dl>
      <div className="mt-4">
        <Submit problem={problem} busy={busy !== null} onClick={() => void add()}>
          Add liquidity
        </Submit>
      </div>
      <SendError text={error} />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">You can take it out whenever you like. If the price moves before the block, the split between the two tokens moves with it.</p>
    </>
  )
}

/** An end of the range as a price: type one, or step it a tick at a time. It lands on a price the pool takes. */
function PriceBox({ label, tick, none, reference, spacing, onTick }: { label: string; tick: number; none: string | null; reference: number; spacing: number; onTick: (t: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const shown = none ?? showPrice(tickPrice(tick), tickPrice(reference)).replace(/,/g, '')
  useEffect(() => setTyped(null), [tick, none])
  const commit = () => {
    const n = Number(typed)
    if (typed && n > 0) onTick(snapTick(priceTick(n), spacing))
    setTyped(null)
  }
  const [lo, hi] = fullRange(spacing)
  const step = (d: number) => onTick(Math.min(hi, Math.max(lo, tick + d * spacing)))
  return (
    <div className="field rounded-xl px-3 py-2.5">
      <label className="block">
        <span className="text-xs text-muted-foreground">{label}</span>
        <input
          value={typed ?? shown}
          onChange={(e) => setTyped(typedAmount(e.target.value))}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setTyped(null)
          }}
          inputMode="decimal"
          autoComplete="off"
          className="num mt-0.5 block w-full min-w-0 bg-transparent text-[17px] font-medium tracking-[-0.02em]"
        />
      </label>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="num text-[11px] text-muted-foreground">{none ? 'no limit' : `${tick >= reference ? '+' : '−'}${Math.abs((tickPrice(tick - reference) - 1) * 100).toFixed(1)}%`}</span>
        <span className="flex gap-1">
          {([-1, 1] as const).map((d) => (
            <button key={d} type="button" disabled={!!none} onClick={() => step(d)} aria-label={`${label}, ${d < 0 ? 'lower' : 'higher'}`} className="press relative grid h-6 w-6 place-items-center rounded-full border border-foreground/12 text-muted-foreground after:absolute after:-inset-1.5 hover:border-foreground/40 hover:text-foreground disabled:opacity-30">
              {d < 0 ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            </button>
          ))}
        </span>
      </div>
    </div>
  )
}
