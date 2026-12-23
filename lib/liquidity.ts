/**
 * Concentrated liquidity, for reading: what sits at which price, what a range would hold, and how
 * hard money works in it. Prices are 1.0001^tick, token1 per token0, as the node keeps them; the
 * pages turn them around with `orient` when a pair is quoted the other way.
 *
 * Numbers here are floats. Nothing in this file is signed: deposits are signed with the node's own
 * quote (/quote/liquidity).
 */

/** qrdx-node constants.py EXCHANGE_MIN_TICK / EXCHANGE_MAX_TICK. */
export const MIN_TICK = -887272
export const MAX_TICK = 887272
const LOG_BASE = Math.log(1.0001)

/** What the liquidity in range gets of every fee (qrdx-node amm.py FEE_LP_SHARE). The rest is the pool's creator's (15%), the treasury's (10%) and the validators' (5%). */
export const LP_SHARE = 0.7

export const tickPrice = (t: number) => Math.exp(t * LOG_BASE)
/** Not rounded: where a price is, not the tick below it. */
export const priceTick = (p: number) => Math.log(p) / LOG_BASE
const sqrtAt = (t: number) => Math.exp((t * LOG_BASE) / 2)

/** The outermost ticks a pool of this spacing takes. */
export const fullRange = (spacing: number): [number, number] => [Math.ceil(MIN_TICK / spacing) * spacing, Math.floor(MAX_TICK / spacing) * spacing]

export function isFull([lo, hi]: readonly [number, number], spacing: number): boolean {
  const [a, b] = fullRange(spacing)
  return lo <= a && hi >= b
}

/** The nearest tick the pool takes (the node refuses anything off its spacing). */
export function snapTick(t: number, spacing: number): number {
  const [a, b] = fullRange(spacing)
  return Math.min(b, Math.max(a, Math.round(t / spacing) * spacing)) || 0
}

/** The range that reaches `pct` either side of the price, on the pool's spacing. */
export function rangeTicks(tick: number, spacing: number, pct: number | null): [number, number] {
  const [a, b] = fullRange(spacing)
  if (pct === null) return [a, b]
  const lo = Math.floor((tick + Math.log(1 - pct) / LOG_BASE) / spacing) * spacing
  const hi = Math.ceil((tick + Math.log(1 + pct) / LOG_BASE) / spacing) * spacing
  return [Math.max(lo, a), Math.min(hi === lo ? lo + spacing : hi, b)]
}

/** The tokens `L` of liquidity over a range holds with the price at `tick`: [token0, token1]. */
export function amountsAt(L: number, lo: number, hi: number, tick: number): [number, number] {
  const [a, b, p] = [sqrtAt(lo), sqrtAt(hi), sqrtAt(Math.min(hi, Math.max(lo, tick)))]
  return [L * (1 / p - 1 / b), L * (p - a)]
}

/** The liquidity an amount of one token buys over a range; null where the range takes none of it. */
export function liquidityFor(side: 0 | 1, amount: number, lo: number, hi: number, tick: number): number | null {
  const unit = amountsAt(1, lo, hi, tick)[side]
  return unit > 0 ? amount / unit : null
}

export interface Segment {
  lo: number
  hi: number
  L: number
}

/** The pool's liquidity as steps between the ticks where it changes. */
export function segments(ticks: readonly { tick: number; liquidity_net: string }[]): Segment[] {
  const sorted = [...ticks].sort((x, y) => x.tick - y.tick)
  const out: Segment[] = []
  let L = 0
  for (let i = 0; i < sorted.length - 1; i++) {
    L += Number(sorted[i].liquidity_net)
    // Float dust after a large position ends is not liquidity.
    if (L > 1e-6) out.push({ lo: sorted[i].tick, hi: sorted[i + 1].tick, L })
  }
  return out
}

/** Every token in the pool's positions, fees apart: [token0, token1]. */
export function tokensIn(segs: readonly Segment[], tick: number): [number, number] {
  return segs.reduce<[number, number]>(
    (sum, s) => {
      const [x, y] = amountsAt(s.L, s.lo, s.hi, tick)
      return [sum[0] + x, sum[1] + y]
    },
    [0, 0]
  )
}

export interface Bucket {
  lo: number
  hi: number
  amount0: number
  amount1: number
}

/** What is in the pool between `lo` and `hi`, in `n` steps of equal ratio. */
export function buckets(segs: readonly Segment[], lo: number, hi: number, n: number, tick: number): Bucket[] {
  const step = (hi - lo) / n
  const out: Bucket[] = Array.from({ length: n }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, amount0: 0, amount1: 0 }))
  for (const s of segs) {
    if (s.hi <= lo || s.lo >= hi) continue
    const first = Math.max(0, Math.floor((s.lo - lo) / step))
    const last = Math.min(n - 1, Math.floor((s.hi - lo) / step))
    for (let i = first; i <= last; i++) {
      const [a, b] = [Math.max(s.lo, out[i].lo), Math.min(s.hi, out[i].hi)]
      if (b <= a) continue
      const [x, y] = amountsAt(s.L, a, b, tick)
      out[i].amount0 += x
      out[i].amount1 += y
    }
  }
  return out
}

/** A holding in token1 at a price. */
export const worthIn1 = ([x, y]: readonly [number, number], tick: number) => x * tickPrice(tick) + y

/**
 * How much more of each fee a dollar earns here than it would over every price, while the price is
 * inside: the liquidity a dollar buys in this range over what it buys in the full one. Null when the
 * price is outside, where it earns nothing.
 */
export function concentration([lo, hi]: readonly [number, number], tick: number): number | null {
  if (tick < lo || tick >= hi) return null
  const here = worthIn1(amountsAt(1, lo, hi, tick), tick)
  const full = worthIn1(amountsAt(1, MIN_TICK, MAX_TICK, tick), tick)
  return here > 0 ? full / here : null
}

/** The share of the fees `L` would earn beside the liquidity already at this price. */
export const feeShare = (L: number, active: number) => (L > 0 ? L / (L + Math.max(active, 0)) : 0)

/**
 * A tick or range as the pair is quoted: turned over when the pool keeps it the other way round, so
 * up is always the base going up. Its own inverse.
 */
export const orientTick = (t: number, inverted: boolean) => (inverted ? -t || 0 : t)
export const orientRange = ([lo, hi]: readonly [number, number], inverted: boolean): [number, number] => (inverted ? [-hi || 0, -lo || 0] : [lo, hi])
