/** Drawings on the chart: their shape, how they are kept in this browser, and the arithmetic of placing them. */

export type Tool = 'cursor' | 'trend' | 'ray' | 'hline' | 'rect' | 'fib' | 'long' | 'short' | 'measure'
export interface Point {
  t: number
  p: number
}
export interface Drawing {
  id: string
  kind: 'trend' | 'ray' | 'hline' | 'rect' | 'fib' | 'long' | 'short'
  a: Point
  b?: Point
  /** A trade plan (`long`, `short`): entry at `a`, and these. */
  tp?: number
  sl?: number
}

export const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const
const KINDS = ['trend', 'ray', 'hline', 'rect', 'fib', 'long', 'short']
const point = (p: unknown): p is Point => !!p && Number.isFinite((p as Point).p) && Number.isFinite((p as Point).t)

/** What was stored, checked. The old take-profit and stop-loss markers become plain levels: real ones now sit on the position. */
export function readDrawings(raw: string | null): Drawing[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown
    if (!Array.isArray(list)) return []
    return list.flatMap((d: Drawing & { kind: string }) => {
      if (!d || typeof d.id !== 'string' || !point(d.a)) return []
      const kind = d.kind === ('tp' as string) || d.kind === ('sl' as string) ? 'hline' : d.kind
      if (!KINDS.includes(kind)) return []
      if (kind !== 'hline' && !point(d.b)) return []
      if ((kind === 'long' || kind === 'short') && !(Number.isFinite(d.tp) && Number.isFinite(d.sl))) return []
      return [{ ...d, kind } as Drawing]
    })
  } catch {
    return []
  }
}

/** Time ↔ the chart's bar index, extrapolated past either end by the bar length. */
export function logicalOf(times: number[], interval: number, t: number): number {
  const n = times.length
  if (!n) return 0
  if (t <= times[0]) return (t - times[0]) / interval
  if (t >= times[n - 1]) return n - 1 + (t - times[n - 1]) / interval
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) lo = mid
    else hi = mid
  }
  return lo + (t - times[lo]) / (times[hi] - times[lo] || interval)
}

export function timeOf(times: number[], interval: number, logical: number): number {
  const n = times.length
  if (!n) return 0
  if (logical <= 0) return times[0] + logical * interval
  if (logical >= n - 1) return times[n - 1] + (logical - (n - 1)) * interval
  const i = Math.floor(logical)
  return times[i] + (logical - i) * (times[i + 1] - times[i])
}

/** Reward over risk of a plan. */
export const planRatio = (d: Drawing): number | null => (d.tp === undefined || d.sl === undefined || d.a.p === d.sl ? null : Math.abs(d.tp - d.a.p) / Math.abs(d.a.p - d.sl))
