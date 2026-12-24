/**
 * Candles beyond the chart's own: longer bars (`higher`) and other markets (`market`). A script only
 * names them. The page fetches them from this site's public API, says what they are, and runs the
 * script again; until then they are missing, never guessed.
 */
import type { Bar } from '../chart/indicators'
import type { Need } from './core'

const UNIT: Record<string, number> = { m: 60, h: 3_600, d: 86_400, w: 604_800 }
/** "4h" → 14400; null when it is not an interval. */
export function secondsOf(s: string): number | null {
  const m = /^(\d{1,3})\s*(m|h|d|w)$/i.exec(s.trim())
  const n = m ? Number(m[1]) * UNIT[m[2].toLowerCase()] : 0
  return n > 0 && n <= 4 * UNIT.w ? n : null
}
export function intervalOf(seconds: number): string {
  for (const u of ['w', 'd', 'h', 'm']) if (seconds % UNIT[u] === 0) return `${seconds / UNIT[u]}${u}`
  return `${seconds}s`
}

/** The API's intervals, longest first. */
const SERVED: [string, number][] = [['1d', 86_400], ['4h', 14_400], ['1h', 3_600], ['15m', 900], ['5m', 300], ['1m', 60]]
/** The bars to fetch to make bars of `seconds`: the longest that fit into them evenly. */
export const servedFor = (seconds: number) => SERVED.find(([, s]) => seconds % s === 0) ?? null

/** A market as a script writes it, tidied: "eth" and "ETH-USD" are the perp, "QRDX/USDC" the spot pair; null when it is neither. */
export function marketOf(s: string): string | null {
  const t = s.trim().toLowerCase()
  const seg = '[a-z0-9][a-z0-9.]{0,63}'
  if (new RegExp(`^${seg}$`).test(t)) return `${t}-usd`
  const m = new RegExp(`^(${seg})([-/])(${seg})$`).exec(t)
  return m ? `${m[1]}${m[2]}${m[3]}` : null
}
/** Where its candles are on the API, under the version. */
export function pathOf(market: string): string {
  const [a, b] = market.split(/[-/]/)
  return `${market.includes('/') ? '/markets' : '/perps'}/${a}/${b}`
}
export const nameOf = (market: string) => market.toUpperCase()

/** When the bar of `seconds` holding `t` starts. Weeks start on Monday, as days do at 00:00 UTC. */
export function startOf(t: number, seconds: number): number {
  const from = seconds % UNIT.w === 0 ? 345_600 : 0
  return Math.floor((t - from) / seconds) * seconds + from
}

/**
 * Bars put together into longer ones. `whole` leaves out a first one that starts part way, and one that
 * has not reached its end: `step` is what each bar lasts, 0 when they are not even in time.
 */
export function group(bars: Bar[], seconds: number, step: number, whole = true): Bar[] {
  const out: Bar[] = []
  let ends = 0
  for (const b of bars) {
    const at = b.at ?? b.t
    const t = startOf(at, seconds)
    const g = out[out.length - 1]
    if (!g || g.t !== t) out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })
    else {
      g.h = Math.max(g.h, b.h)
      g.l = Math.min(g.l, b.l)
      g.c = b.c
      g.v += b.v
    }
    ends = at + step
  }
  if (!whole || !out.length) return out
  const first = bars[0].at ?? bars[0].t
  if (out[out.length - 1].t + seconds > ends) out.pop()
  if (out.length && out[0].t === startOf(first, seconds) && first !== out[0].t) out.shift()
  return out
}

/** What the page says about candles it fetched for a script. */
export const about = (n: Need, chart: string) => `${n.market ? nameOf(n.market) : chart} ${intervalOf(n.seconds)}`
