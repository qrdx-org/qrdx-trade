/** How fast the price moves, how far, on what volume, and what is usual. */
import { define, least, mean, most, percentile, total, truthy, variance, type Call, type FnDef } from '../core'
import type { Bar } from '../../chart/indicators'

/** How much of the movement was up, 0 to 100. */
function rsi(c: Call, name: string, v: number | null, n: number): number | null {
  const p = c.ago(`${name}x`, v)
  const d = v === null || p === null ? null : v - p
  const [u, w] = [c.rma(`${name}u`, d === null ? null : Math.max(0, d), n), c.rma(`${name}d`, d === null ? null : Math.max(0, -d), n)]
  // A market that has not moved is neither overbought nor oversold.
  return u === null || w === null ? null : u + w === 0 ? 50 : (100 * u) / (u + w)
}
const typical = (b: Bar) => (b.h + b.l + b.c) / 3
const within = (x: number, lo: number, hi: number) => (hi === lo ? 50 : (100 * (x - lo)) / (hi - lo))
const over = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : a / b)

export const momentum: FnDef[] = define('Momentum', true, [
  { name: 'rsi', sig: 'rsi(x, bars)', about: 'Relative strength index, 0 to 100', run: (c) => rsi(c, '', c.num(0), c.span(1)) },
  {
    name: 'macd',
    sig: 'macd(x, fast, slow, signal = off)',
    about: 'Gap between two EMAs; with signal, [line, signal, histogram]',
    run: (c) => {
      const [x, f, s] = [c.num(0), c.span(1), c.span(2)]
      const [a, b] = [c.ema('f', x, f), c.ema('s', x, s)]
      const line = a === null || b === null ? null : a - b
      if (c.count < 4) return line
      const sig = c.ema('g', line, c.span(3))
      return [line, sig, line === null || sig === null ? null : line - sig]
    },
  },
  {
    name: 'ppo',
    sig: 'ppo(x, fast, slow)',
    about: 'The same gap in percent, to compare markets',
    run: (c) => {
      const [x, f, s] = [c.num(0), c.span(1), c.span(2)]
      const [a, b] = [c.ema('f', x, f), c.ema('s', x, s)]
      return a === null || b === null || b === 0 ? null : (100 * (a - b)) / b
    },
  },
  {
    name: 'stoch',
    sig: 'stoch(bars)',
    about: 'Where the close sits in the range, 0 to 100',
    run: (c) => {
      const w = c.recent(c.span(0))
      return w && within(c.bar.c, least(w.map((b) => b.l)), most(w.map((b) => b.h)))
    },
  },
  {
    name: 'stochrsi',
    sig: 'stochrsi(x, rsi_bars, bars)',
    about: 'Where the RSI sits in its own range, 0 to 100',
    run: (c) => {
      const w = c.tail('w', rsi(c, 'r', c.num(0), c.span(1)), c.span(2))
      return w && within(w[w.length - 1], least(w), most(w))
    },
  },
  {
    name: 'cci',
    sig: 'cci(bars)',
    about: 'How unusual the price is; past ±100 is stretched',
    run: (c) => {
      const w = c.recent(c.span(0))?.map(typical)
      if (!w) return null
      const m = mean(w)
      const d = mean(w.map((x) => Math.abs(x - m)))
      return d === 0 ? 0 : (w[w.length - 1] - m) / (0.015 * d)
    },
  },
  {
    name: 'willr',
    sig: 'willr(bars)',
    about: 'Williams %R: 0 at the top of the range, −100 at the foot',
    run: (c) => {
      const w = c.recent(c.span(0))
      return w && within(c.bar.c, least(w.map((b) => b.l)), most(w.map((b) => b.h))) - 100
    },
  },
  {
    name: 'cmo',
    sig: 'cmo(x, bars)',
    about: 'Chande’s momentum: gains less losses, −100 to 100',
    run: (c) => {
      const [x, n] = [c.num(0), c.span(1)]
      const p = c.ago('x', x)
      const w = c.tail('d', x === null || p === null ? null : x - p, n)
      if (!w) return null
      const all = total(w.map(Math.abs))
      return all === 0 ? 0 : (100 * total(w)) / all
    },
  },
  {
    name: 'tsi',
    sig: 'tsi(x, long, short)',
    about: 'True strength: changes smoothed twice, −100 to 100',
    run: (c) => {
      const [x, l, s] = [c.num(0), c.span(1), c.span(2)]
      const p = c.ago('x', x)
      const d = x === null || p === null ? null : x - p
      const [a, b] = [c.ema('a2', c.ema('a1', d, l), s), c.ema('b2', c.ema('b1', d === null ? null : Math.abs(d), l), s)]
      return a === null || b === null ? null : b === 0 ? 0 : (100 * a) / b
    },
  },
  {
    name: 'trix',
    sig: 'trix(x, bars)',
    about: 'Change of a triple-smoothed average, percent',
    run: (c) => {
      const [x, n] = [c.num(0), c.span(1)]
      const v = c.ema('3', c.ema('2', c.ema('1', x, n), n), n)
      const p = c.ago('v', v)
      return v === null || p === null || p === 0 ? null : (100 * (v - p)) / p
    },
  },
  {
    name: 'ao',
    sig: 'ao(fast = 5, slow = 34)',
    about: 'Awesome oscillator: a fast average of hl2 less a slow one',
    run: (c) => {
      const mid = (c.bar.h + c.bar.l) / 2
      const [f, s] = [c.tail('f', mid, c.span(0, 5)), c.tail('s', mid, c.span(1, 34))]
      return f && s && mean(f) - mean(s)
    },
  },
  {
    name: 'uo',
    sig: 'uo(a = 7, b = 14, c = 28)',
    about: 'Ultimate oscillator: buying pressure over three spans',
    run: (c) => {
      const p = c.back()
      const lo = p ? Math.min(c.bar.l, p.c) : null
      const [bp, tr] = [lo === null ? null : c.bar.c - lo, lo === null ? null : Math.max(c.bar.h, p!.c) - lo]
      const part = (k: number, n: number) => {
        const [x, y] = [c.tail(`b${k}`, bp, n), c.tail(`t${k}`, tr, n)]
        const t = y ? total(y) : 0
        return x && t > 0 ? total(x) / t : null
      }
      const [x, y, z] = [part(0, c.span(0, 7)), part(1, c.span(1, 14)), part(2, c.span(2, 28))]
      return x === null || y === null || z === null ? null : (100 * (4 * x + 2 * y + z)) / 7
    },
  },
  {
    name: 'fisher',
    sig: 'fisher(bars)',
    about: 'Fisher transform: sharp peaks where the price turns',
    run: (c) => {
      const w = c.recent(c.span(0))?.map((b) => (b.h + b.l) / 2)
      const s = c.keep('s', () => ({ x: 0, v: 0 }))
      if (!w) return null
      s.x = Math.min(0.999, Math.max(-0.999, 0.66 * (within(w[w.length - 1], least(w), most(w)) / 100 - 0.5) + 0.67 * s.x))
      return (s.v = 0.5 * Math.log((1 + s.x) / (1 - s.x)) + 0.5 * s.v)
    },
  },
  {
    name: 'change',
    sig: 'change(x, bars = 1)',
    about: 'x less what it was',
    run: (c) => {
      const x = c.num(0)
      const p = c.ago('x', x, c.span(1, 1))
      return x === null || p === null ? null : x - p
    },
  },
  {
    name: 'roc',
    sig: 'roc(x, bars)',
    about: 'Change in percent',
    run: (c) => {
      const x = c.num(0)
      const p = c.ago('x', x, c.span(1))
      return x === null || p === null || p === 0 ? null : (100 * (x - p)) / p
    },
  },
])

const channel = (mid: number | null, away: number | null) => (mid === null || away === null ? [null, null, null] : [mid + away, mid, mid - away])
/** The highest or lowest of a window; with `ago`, how many bars back it was. */
const extreme = (c: Call, sign: 1 | -1, ago: boolean) => {
  const w = c.tail('v', c.num(0), c.span(1))
  if (!w) return null
  let at = 0
  w.forEach((v, k) => (sign * (v - w[at]) >= 0 ? (at = k) : 0))
  return ago ? w.length - 1 - at : w[at]
}

export const ranges: FnDef[] = define('Range', true, [
  { name: 'atr', sig: 'atr(bars)', about: 'Average true range', run: (c) => c.rma('v', c.range(), c.span(0)) },
  {
    name: 'natr',
    sig: 'natr(bars)',
    about: 'The same in percent of the price',
    run: (c) => {
      const a = c.rma('v', c.range(), c.span(0))
      return a === null || c.bar.c === 0 ? null : (100 * a) / c.bar.c
    },
  },
  { name: 'tr', sig: 'tr()', about: 'This bar’s true range: its height, gap included', run: (c) => c.range() },
  {
    name: 'bb',
    sig: 'bb(x, bars, mult = 2)',
    about: 'Bollinger bands: [upper, middle, lower]',
    run: (c) => {
      const [x, n, k] = [c.num(0), c.span(1), c.num(2, 2)]
      const w = c.tail('v', x, n)
      return w && k !== null ? channel(mean(w), k * Math.sqrt(variance(w))) : [null, null, null]
    },
  },
  {
    name: 'keltner',
    sig: 'keltner(x, bars, mult = 2)',
    about: 'Average ranges around an EMA: [upper, middle, lower]',
    run: (c) => {
      const [x, n, k] = [c.num(0), c.span(1), c.num(2, 2)]
      const [m, a] = [c.ema('m', x, n), c.rma('a', c.range(), n)]
      return channel(m, a === null || k === null ? null : k * a)
    },
  },
  {
    name: 'donchian',
    sig: 'donchian(bars)',
    about: 'Highest high and lowest low: [upper, middle, lower]',
    run: (c) => {
      const w = c.recent(c.span(0))
      if (!w) return [null, null, null]
      const [hi, lo] = [most(w.map((b) => b.h)), least(w.map((b) => b.l))]
      return [hi, (hi + lo) / 2, lo]
    },
  },
  { name: 'highest', sig: 'highest(x, bars)', about: 'Highest of the last bars', run: (c) => extreme(c, 1, false) },
  { name: 'lowest', sig: 'lowest(x, bars)', about: 'Lowest of the last bars', run: (c) => extreme(c, -1, false) },
  { name: 'highestbars', sig: 'highestbars(x, bars)', about: 'How many bars ago the highest was', run: (c) => extreme(c, 1, true) },
  { name: 'lowestbars', sig: 'lowestbars(x, bars)', about: 'How many bars ago the lowest was', run: (c) => extreme(c, -1, true) },
])

/** Volume signed by where the bar closed in its range. */
const flow = (b: Bar) => (b.h === b.l ? 0 : ((2 * b.c - b.h - b.l) / (b.h - b.l)) * b.v)

export const volumes: FnDef[] = define('Volume', true, [
  {
    name: 'obv',
    sig: 'obv()',
    about: 'On-balance volume: added on up bars, taken off on down bars',
    run: (c) => {
      const s = c.keep('s', () => ({ v: 0 }))
      const p = c.back()
      return (s.v += p ? Math.sign(c.bar.c - p.c) * c.bar.v : 0)
    },
  },
  {
    name: 'adl',
    sig: 'adl()',
    about: 'Accumulation: volume weighed by where each bar closed',
    run: (c) => {
      const s = c.keep('s', () => ({ v: 0 }))
      return (s.v += flow(c.bar))
    },
  },
  {
    name: 'cmf',
    sig: 'cmf(bars)',
    about: 'Chaikin money flow, −1 to 1: above 0 is buying',
    run: (c) => {
      const w = c.recent(c.span(0))
      const v = w ? total(w.map((b) => b.v)) : 0
      return w && v > 0 ? total(w.map(flow)) / v : null
    },
  },
  {
    name: 'mfi',
    sig: 'mfi(bars)',
    about: 'Money flow index: an RSI that counts volume, 0 to 100',
    run: (c) => {
      const p = c.back()
      const [now, was] = [typical(c.bar), p ? typical(p) : null]
      const w = c.tail('v', was === null ? null : Math.sign(now - was) * now * c.bar.v, c.span(0))
      if (!w) return null
      const all = total(w.map(Math.abs))
      return all === 0 ? 50 : (100 * total(w.map((x) => Math.max(0, x)))) / all
    },
  },
  {
    name: 'force',
    sig: 'force(bars)',
    about: 'Force index: change times volume, smoothed',
    run: (c) => {
      const p = c.back()
      return c.ema('v', p ? (c.bar.c - p.c) * c.bar.v : null, c.span(0))
    },
  },
  {
    name: 'rvol',
    sig: 'rvol(bars)',
    about: 'Volume against what the bars before it usually had; 2 is twice',
    run: (c) => {
      const w = c.recent(c.span(0) + 1)
      return w && over(c.bar.v, mean(w.slice(0, -1).map((b) => b.v)))
    },
  },
  {
    name: 'valuearea',
    sig: 'valuearea(bars, rows = 24)',
    about: '[busiest, high, low]: the price most volume traded at, and where 70% did',
    run: (c) => {
      const [n, rows] = [c.span(0), Math.min(200, c.span(1, 24))]
      const w = c.recent(n)
      if (!w) return [null, null, null]
      const [hi, lo] = [most(w.map((b) => b.h)), least(w.map((b) => b.l))]
      const step = (hi - lo) / rows
      const all = total(w.map((b) => b.v))
      if (!(step > 0) || all <= 0) return [null, null, null]
      c.m.spend((n * rows) / 8, c.line)
      const v = Array<number>(rows).fill(0)
      // What a bar traded is spread evenly over the prices it crossed: a bar does not say where.
      for (const b of w) {
        const [a, z] = [Math.min(rows - 1, Math.floor((b.l - lo) / step)), Math.min(rows - 1, Math.floor((b.h - lo) / step))]
        for (let k = a; k <= z; k++) v[k] += b.v / (z - a + 1)
      }
      const top = v.indexOf(most(v))
      let [a, z, sum] = [top, top, v[top]]
      while (sum < all * 0.7 && (a > 0 || z < rows - 1)) {
        const [below, above] = [a > 0 ? v[a - 1] : -1, z < rows - 1 ? v[z + 1] : -1]
        sum += Math.max(below, above)
        if (above >= below) z++
        else a--
      }
      return [lo + (top + 0.5) * step, lo + (z + 1) * step, lo + a * step]
    },
  },
])

/** Two windows of the same bars. */
const both = (c: Call) => {
  const [x, y, n] = [c.num(0), c.num(1), c.span(2)]
  const [a, b] = [c.tail('a', x, n), c.tail('b', y, n)]
  return a && b ? ([a, b] as const) : null
}
const covariance = (a: number[], b: number[]) => {
  const [x, y] = [mean(a), mean(b)]
  return a.reduce((s, v, k) => s + (v - x) * (b[k] - y), 0) / a.length
}
/** A window of a series, or the numbers of a list. */
const sample = (c: Call, at: number, v = c.arg(0)): number[] | null => {
  if (!Array.isArray(v)) return c.tail('v', typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? Number(v) : null, c.span(at))
  const w = v.filter((x): x is number => typeof x === 'number')
  return w.length ? w : null
}

export const statistics: FnDef[] = define('Statistics', true, [
  {
    name: 'stdev',
    sig: 'stdev(x, bars)',
    about: 'Standard deviation',
    run: (c) => {
      const w = sample(c, 1)
      return w && Math.sqrt(variance(w))
    },
  },
  {
    name: 'variance',
    sig: 'variance(x, bars)',
    about: 'Its square',
    run: (c) => {
      const w = sample(c, 1)
      return w && variance(w)
    },
  },
  {
    name: 'meandev',
    sig: 'meandev(x, bars)',
    about: 'How far the values are from their average, on average',
    run: (c) => {
      const w = sample(c, 1)
      return w && mean(w.map((x) => Math.abs(x - mean(w))))
    },
  },
  {
    name: 'zscore',
    sig: 'zscore(x, bars)',
    about: 'How many deviations x is from its average',
    run: (c) => {
      const w = c.tail('v', c.num(0), c.span(1))
      if (!w) return null
      const d = Math.sqrt(variance(w))
      return d === 0 ? 0 : (w[w.length - 1] - mean(w)) / d
    },
  },
  {
    name: 'median',
    sig: 'median(x, bars)',
    about: 'The middle value; also of a list',
    run: (c) => {
      const w = sample(c, 1)
      return w && percentile(w, 50)
    },
  },
  {
    name: 'percentile',
    sig: 'percentile(x, bars, p)',
    about: 'The value p percent of the way up',
    run: (c) => {
      const v = c.arg(0)
      const w = sample(c, 1, v)
      const p = c.num(Array.isArray(v) && c.count === 2 ? 1 : 2)
      return w && p !== null ? percentile(w, p) : null
    },
  },
  {
    name: 'percentrank',
    sig: 'percentrank(x, bars)',
    about: 'The percent of earlier values at or under x',
    run: (c) => {
      const n = c.span(1)
      const w = c.tail('v', c.num(0), n + 1)
      return w && (100 * w.slice(0, -1).filter((v) => v <= w[n]).length) / n
    },
  },
  {
    name: 'correlation',
    sig: 'correlation(a, b, bars)',
    about: 'How alike two series move: 1 together, −1 opposite',
    run: (c) => {
      const w = both(c)
      if (!w) return null
      const d = Math.sqrt(variance(w[0]) * variance(w[1]))
      return d === 0 ? null : covariance(w[0], w[1]) / d
    },
  },
  {
    name: 'beta',
    sig: 'beta(a, b, bars)',
    about: 'How much a moves when b moves by one',
    run: (c) => {
      const w = both(c)
      if (!w) return null
      const d = variance(w[1])
      return d === 0 ? null : covariance(w[0], w[1]) / d
    },
  },
  {
    name: 'sum',
    sig: 'sum(x, bars)',
    about: 'Sum of the last bars',
    run: (c) => {
      const w = c.tail('v', c.num(0), c.span(1))
      return w && total(w)
    },
  },
  {
    name: 'cum',
    sig: 'cum(x)',
    about: 'Sum of every bar so far',
    run: (c) => {
      const s = c.keep('s', () => ({ v: 0 }))
      return (s.v += c.num(0) ?? 0)
    },
  },
  {
    name: 'count',
    sig: 'count(cond, bars)',
    about: 'On how many of the last bars cond was true',
    run: (c) => {
      const w = c.tail('v', truthy(c.arg(0)) ? 1 : 0, c.span(1))
      return w && total(w)
    },
  },
])
