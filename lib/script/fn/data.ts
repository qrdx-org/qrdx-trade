/** Bars other than the chart's own: longer ones, and other markets'. */
import { define, feedKey, owns, type Call, type Context, type FnDef, type Scope, type Val } from '../core'
import { intervalOf, marketOf, secondsOf } from '../feeds'

interface Place {
  next: number
  v: Val
  t: number
  cx: Context
  scope: Scope
}
/** This call's reading of other bars: which comes next, and what it last gave. */
const reading = (c: Call, market: string, step: number, id: string) =>
  c.keep<Place>(id, () => ({ next: 0, v: null, t: NaN, cx: { bars: [], i: 0, bar: c.bar, step, market }, scope: { ...c.s, memory: c.s.memory.kid(c.id, id), sampled: true } }))

/** Works out argument 1 on the bars up to `until`, one after the other. */
function advance(c: Call, p: Place, bars: Context['bars'], until: (b: Context['bar']) => boolean) {
  p.cx.bars = bars
  while (p.next < bars.length && until(bars[p.next])) {
    p.cx.i = p.next
    p.cx.bar = bars[p.next]
    p.v = c.m.within(p.cx, () => c.m.evaluate(c.e!.args[1], p.scope))
    p.t = p.cx.bar.t
    p.next++
  }
}
const inline = (c: Call) => (c.e ? c.e : c.fail(`${c.def.name} has to be called in the script, not handed to another function.`))

export const data: FnDef[] = define('Data', true, [
  {
    name: 'higher',
    sig: 'higher("4h", x)',
    about: 'x worked out on longer bars, as of the last one that closed',
    run: (c) => {
      inline(c)
      const s = c.words(0)
      const seconds = secondsOf(s)
      if (seconds === null) return c.fail(`“${s}” is not an interval: write it as "15m", "4h", "1d" or "1w".`)
      if (c.count < 2) c.fail(`higher is missing an argument: ${c.def.sig}.`)
      const { step, market } = c.cx
      if (seconds < step) {
        c.m.warn(c.line, `these bars are longer than ${intervalOf(seconds)}, so higher("${s}", …) has nothing to give on them.`)
        return null
      }
      if (seconds === step) return c.arg(1)
      const p = reading(c, market, seconds, feedKey({ market, seconds }))
      // Only bars that were over when this one closed: a script never sees ahead.
      const now = (c.bar.at ?? c.bar.t) + step
      advance(c, p, c.m.series(market, seconds), (b) => b.t + seconds <= now)
      return p.v
    },
  },
  {
    name: 'market',
    sig: 'market("ETH", x)',
    about: 'x worked out on another market’s bars of the same length',
    run: (c) => {
      inline(c)
      const s = c.words(0)
      const market = marketOf(s)
      if (market === null) return c.fail(`“${s}” is not a market: write a perp as "ETH", or a spot pair as "QRDX/USDC".`)
      if (c.count < 2) c.fail(`market is missing an argument: ${c.def.sig}.`)
      const { step } = c.cx
      if (step === 0) {
        c.m.warn(c.line, 'bars of so many trades do not line up between markets, so market has nothing to give on them.')
        return null
      }
      const p = reading(c, market, step, feedKey({ market, seconds: step }))
      const t = c.bar.t
      advance(c, p, c.m.series(market, step), (b) => b.t <= t)
      // No bar at this time on that market: nothing is filled in for it.
      return p.t === t ? p.v : null
    },
  },
  {
    name: 'source',
    sig: 'source("close")',
    about: 'One of the bar’s prices by name, to choose it with an input',
    keeps: false,
    run: (c) => {
      const s = c.words(0).trim().toLowerCase()
      const { o, h, l, c: k, v } = c.bar
      const all: Record<string, number> = { open: o, high: h, low: l, close: k, volume: v, hl2: (h + l) / 2, hlc3: (h + l + k) / 3, ohlc4: (o + h + l + k) / 4 }
      return owns(all, s) ? all[s] : c.fail(`“${s}” is not a price: use ${Object.keys(all).join(', ')}.`)
    },
  },
])
