/** Grouping an order book's levels into coarser price steps, for display. */
import { dec, str } from './decimal'

type Level = [price: string, size: string, total: string]

/** The steps offered for a price of this magnitude: 0.01, 0.1, 1 and 10 for one near 900. */
export function groupSteps(mid: number): string[] {
  if (!(mid > 0) || !Number.isFinite(mid)) return []
  const m = Math.floor(Math.log10(mid))
  return [-4, -3, -2, -1].map((d) => m + d).filter((e) => e >= -18).map((e) => (e >= 0 ? `1${'0'.repeat(e)}` : `0.${'0'.repeat(-e - 1)}1`))
}

/**
 * Levels summed into steps, best first. A bid is counted at the step below it and an ask at the one
 * above, so a grouped price is never better than what is really resting there.
 */
export function groupLevels(levels: readonly Level[], step: string, side: 'bid' | 'ask'): Level[] {
  const w = dec(step)
  if (w <= 0n) return [...levels]
  const out: { p: bigint; size: bigint }[] = []
  for (const [price, size] of levels) {
    const x = dec(price)
    const p = side === 'bid' ? (x / w) * w : ((x + w - 1n) / w) * w
    const last = out[out.length - 1]
    if (last && last.p === p) last.size += dec(size)
    else out.push({ p, size: dec(size) })
  }
  let total = 0n
  return out.map(({ p, size }) => [str(p), str(size), str((total += size))])
}
