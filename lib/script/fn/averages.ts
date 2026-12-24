/** Averages of a series, and what follows a trend. */
import { define, fitted, least, mean, most, owns, total, truthy, weighted, type Call, type FnDef } from '../core'

type Average = (c: Call, name: string, v: number | null, n: number) => number | null
const wma: Average = (c, name, v, n) => {
  const w = c.tail(name, v, n)
  return w && weighted(w)
}
/** Every average that takes a value and a length, by the name `ma` knows it by. */
export const AVERAGES: Record<string, Average> = {
  sma: (c, name, v, n) => {
    const w = c.tail(name, v, n)
    return w && mean(w)
  },
  ema: (c, name, v, n) => c.ema(name, v, n),
  rma: (c, name, v, n) => c.rma(name, v, n),
  wma,
  hma: (c, name, v, n) => {
    const [half, full] = [wma(c, `${name}1`, v, Math.max(1, Math.floor(n / 2))), wma(c, `${name}2`, v, n)]
    return wma(c, `${name}3`, half === null || full === null ? null : 2 * half - full, Math.max(1, Math.floor(Math.sqrt(n))))
  },
  dema: (c, name, v, n) => {
    const a = c.ema(`${name}1`, v, n)
    const b = c.ema(`${name}2`, a, n)
    return a === null || b === null ? null : 2 * a - b
  },
  tema: (c, name, v, n) => {
    const a = c.ema(`${name}1`, v, n)
    const b = c.ema(`${name}2`, a, n)
    const d = c.ema(`${name}3`, b, n)
    return a === null || b === null || d === null ? null : 3 * a - 3 * b + d
  },
  zlema: (c, name, v, n) => {
    const p = c.ago(`${name}1`, v, Math.floor((n - 1) / 2))
    return c.ema(`${name}2`, v === null || p === null ? null : 2 * v - p, n)
  },
  vwma: (c, name, v, n) => {
    const [pv, vol] = [c.tail(`${name}1`, v === null ? null : v * c.bar.v, n), c.tail(`${name}2`, c.bar.v, n)]
    const t = vol ? total(vol) : 0
    return pv && t > 0 ? total(pv) / t : null
  },
  linreg: (c, name, v, n) => {
    const w = c.tail(name, v, n)
    return w && fitted(w).end
  },
}
const KINDS = Object.keys(AVERAGES)
const average = (name: string, about: string) => ({ name, sig: `${name}(x, bars)`, about, run: (c: Call) => AVERAGES[name](c, 'v', c.num(0), c.span(1)) })

export const averages: FnDef[] = define('Averages', true, [
  average('sma', 'Simple moving average'),
  average('ema', 'Exponential moving average'),
  average('rma', 'Wilder’s moving average'),
  average('wma', 'Weighted moving average'),
  average('vwma', 'Average weighted by volume'),
  average('hma', 'Hull average: smooth, with little lag'),
  average('dema', 'Double exponential average: turns sooner'),
  average('tema', 'Triple exponential average: sooner still'),
  average('zlema', 'Exponential average with its lag taken off'),
  {
    name: 'linreg',
    sig: 'linreg(x, bars, back = 0)',
    about: 'Where the straight line through the last bars ends',
    run: (c) => {
      const [v, n, back] = [c.num(0), c.span(1), c.num(2, 0) ?? 0]
      const w = c.tail('v', v, n)
      if (!w) return null
      const f = fitted(w)
      return f.end - f.slope * back
    },
  },
  {
    name: 'alma',
    sig: 'alma(x, bars, offset = 0.85, sigma = 6)',
    about: 'Average with a bell of weights near the newest bars',
    run: (c) => {
      const [v, n, offset, sigma] = [c.num(0), c.span(1), c.num(2, 0.85) ?? 0.85, c.num(3, 6) ?? 6]
      const w = c.tail('v', v, n)
      if (!w || sigma <= 0) return null
      const [m, s] = [offset * (n - 1), n / sigma]
      let [sum, norm] = [0, 0]
      w.forEach((x, k) => {
        const g = Math.exp(-((k - m) ** 2) / (2 * s * s))
        sum += x * g
        norm += g
      })
      return sum / norm
    },
  },
  {
    name: 'kama',
    sig: 'kama(x, bars, fast = 2, slow = 30)',
    about: 'Kaufman’s average: quick in a trend, still in noise',
    run: (c) => {
      const [v, n, fast, slow] = [c.num(0), c.span(1), c.num(2, 2) ?? 2, c.num(3, 30) ?? 30]
      const w = c.tail('v', v, n + 1)
      const s = c.keep('s', () => ({ v: null as number | null }))
      if (!w) return null
      const path = total(w.slice(1).map((x, k) => Math.abs(x - w[k])))
      const clean = path === 0 ? 0 : Math.abs(w[n] - w[0]) / path
      const a = (clean * (2 / (fast + 1) - 2 / (slow + 1)) + 2 / (slow + 1)) ** 2
      const from = s.v ?? w[n - 1]
      return (s.v = from + a * (w[n] - from))
    },
  },
  {
    name: 'ma',
    sig: 'ma(x, bars, "kind")',
    about: `Any of them by name: ${KINDS.join(', ')}`,
    run: (c) => {
      const [v, n, kind] = [c.num(0), c.span(1), c.words(2).trim().toLowerCase()]
      if (!owns(AVERAGES, kind)) c.fail(`“${c.words(2)}” is not an average ma knows. It knows ${KINDS.join(', ')}.`)
      return AVERAGES[kind](c, kind, v, n)
    },
  },
  {
    name: 'vwap',
    sig: 'vwap()',
    about: 'Volume-weighted average price since 00:00 UTC',
    run: (c) => {
      const s = c.keep('s', () => ({ day: -1, pv: 0, v: 0 }))
      const day = Math.floor((c.bar.at ?? c.bar.t) / 86_400)
      if (day !== s.day) Object.assign(s, { day, pv: 0, v: 0 })
      s.pv += ((c.bar.h + c.bar.l + c.bar.c) / 3) * c.bar.v
      s.v += c.bar.v
      return s.v > 0 ? s.pv / s.v : null
    },
  },
  {
    name: 'vwapsince',
    sig: 'vwapsince(cond)',
    about: 'The same, since cond was last true',
    run: (c) => {
      const s = c.keep('s', () => ({ on: false, pv: 0, v: 0 }))
      if (truthy(c.arg(0))) Object.assign(s, { on: true, pv: 0, v: 0 })
      if (!s.on) return null
      s.pv += ((c.bar.h + c.bar.l + c.bar.c) / 3) * c.bar.v
      s.v += c.bar.v
      return s.v > 0 ? s.pv / s.v : null
    },
  },
])

/** Wilder's directional lines, and how strong the trend is. */
function dmi(c: Call, n: number): [number, number, number | null] | null {
  const [b, p] = [c.bar, c.back()]
  const [up, down] = p ? [b.h - p.h, p.l - b.l] : [0, 0]
  const [plus, minus, tr] = [
    c.rma('+', p ? (up > down && up > 0 ? up : 0) : null, n),
    c.rma('-', p ? (down > up && down > 0 ? down : 0) : null, n),
    c.rma('r', p ? c.range() : null, n),
  ]
  if (plus === null || minus === null || tr === null) return null
  const [a, z] = tr === 0 ? [0, 0] : [(100 * plus) / tr, (100 * minus) / tr]
  return [a, z, c.rma('x', a + z === 0 ? 0 : (100 * Math.abs(a - z)) / (a + z), n)]
}
const middle = (c: Call, n: number) => {
  const w = c.recent(n)
  return w && (most(w.map((b) => b.h)) + least(w.map((b) => b.l))) / 2
}

export const trends: FnDef[] = define('Trend', true, [
  {
    name: 'supertrend',
    sig: 'supertrend(mult, bars)',
    about: 'Trailing volatility stop; below the price in an uptrend',
    run: (c) => {
      const [m, n] = [c.num(0), c.span(1)]
      const a = c.rma('a', c.range(), n)
      const s = c.keep('s', () => ({ up: NaN, lo: NaN, d: 1 }))
      if (a === null || m === null) return null
      const mid = (c.bar.h + c.bar.l) / 2
      const p = c.back()?.c ?? c.bar.c
      s.lo = Number.isNaN(s.lo) || p < s.lo ? mid - m * a : Math.max(s.lo, mid - m * a)
      s.up = Number.isNaN(s.up) || p > s.up ? mid + m * a : Math.min(s.up, mid + m * a)
      if (c.bar.c > s.up) s.d = 1
      else if (c.bar.c < s.lo) s.d = -1
      return s.d > 0 ? s.lo : s.up
    },
  },
  {
    name: 'psar',
    sig: 'psar(step = 0.02, most = 0.2)',
    about: 'Parabolic stop: dots that close in on a trend',
    run: (c) => {
      const [step, cap] = [c.num(0, 0.02) ?? 0.02, c.num(1, 0.2) ?? 0.2]
      const s = c.keep('s', () => ({ up: true, best: NaN, a: step, v: NaN }))
      const [b, p, q] = [c.bar, c.back(), c.back(2)]
      if (!p) return null
      if (Number.isNaN(s.v)) {
        s.up = b.c >= p.c
        s.best = s.up ? Math.max(b.h, p.h) : Math.min(b.l, p.l)
        return (s.v = s.up ? Math.min(b.l, p.l) : Math.max(b.h, p.h))
      }
      let v = s.v + s.a * (s.best - s.v)
      // Never inside the last two bars.
      v = s.up ? Math.min(v, p.l, q?.l ?? p.l) : Math.max(v, p.h, q?.h ?? p.h)
      if (s.up ? b.l < v : b.h > v) {
        v = s.best
        Object.assign(s, { up: !s.up, a: step, best: s.up ? b.l : b.h })
      } else if (s.up ? b.h > s.best : b.l < s.best) {
        s.best = s.up ? b.h : b.l
        s.a = Math.min(cap, s.a + step)
      }
      return (s.v = v)
    },
  },
  { name: 'adx', sig: 'adx(bars)', about: 'How strong the trend is, either way; above 25 is strong', run: (c) => dmi(c, c.span(0))?.[2] ?? null },
  { name: 'dmi', sig: 'dmi(bars)', about: '[plus, minus, adx]: push up, push down, strength', run: (c) => dmi(c, c.span(0)) ?? [null, null, null] },
  {
    name: 'aroon',
    sig: 'aroon(bars)',
    about: '[up, down]: how recent the high and the low are, 0 to 100',
    run: (c) => {
      const n = c.span(0)
      const w = c.recent(n + 1)
      if (!w) return [null, null]
      let [hi, lo] = [0, 0]
      w.forEach((b, k) => {
        if (b.h >= w[hi].h) hi = k
        if (b.l <= w[lo].l) lo = k
      })
      return [(100 * hi) / n, (100 * lo) / n]
    },
  },
  {
    name: 'ichimoku',
    sig: 'ichimoku(fast = 9, mid = 26, slow = 52)',
    about: '[conversion, base, a, b]: its lines and the cloud’s two edges',
    run: (c) => {
      const [f, m, l] = [middle(c, c.span(0, 9)), middle(c, c.span(1, 26)), middle(c, c.span(2, 52))]
      return [f, m, f === null || m === null ? null : (f + m) / 2, l]
    },
  },
  {
    name: 'vortex',
    sig: 'vortex(bars)',
    about: '[plus, minus]: the side on top is the trend’s',
    run: (c) => {
      const n = c.span(0)
      const [b, p] = [c.bar, c.back()]
      const [u, d, r] = [c.tail('u', p ? Math.abs(b.h - p.l) : null, n), c.tail('d', p ? Math.abs(b.l - p.h) : null, n), c.tail('r', p ? c.range() : null, n)]
      const t = r ? total(r) : 0
      return u && d && t > 0 ? [total(u) / t, total(d) / t] : [null, null]
    },
  },
  {
    name: 'slope',
    sig: 'slope(x, bars)',
    about: 'How much the line through the last bars climbs a bar',
    run: (c) => {
      const w = c.tail('v', c.num(0), c.span(1))
      return w && fitted(w).slope
    },
  },
  {
    name: 'chop',
    sig: 'chop(bars)',
    about: 'Choppiness: near 100 goes nowhere, near 0 goes straight',
    run: (c) => {
      const n = c.span(0)
      const [r, w] = [c.tail('r', c.range(), n), c.recent(n)]
      if (!r || !w || n < 2) return null
      const span = most(w.map((b) => b.h)) - least(w.map((b) => b.l))
      return span > 0 ? (100 * Math.log10(total(r) / span)) / Math.log10(n) : null
    },
  },
])
