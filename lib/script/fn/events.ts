/** Moments: crossings, turns, candle patterns, days and sessions. True or false unless it says otherwise. */
import { define, truthy, type Call, type FnDef, type Val } from '../core'

/** a and b on this bar and the last. */
const pair = (c: Call) => {
  const [a, b] = [c.num(0), c.num(1)]
  const [p, q] = [c.ago('a', a), c.ago('b', b)]
  return a === null || b === null || p === null || q === null ? null : { over: a > b && p <= q, under: a < b && p >= q }
}
/** Whether cond is true, and whether it was a bar ago. */
const turn = (c: Call) => {
  const on = truthy(c.arg(0))
  const s = c.keep('s', () => ({ was: false }))
  const was = s.was
  s.was = on
  return { on, was }
}
/** The value `right` bars ago, if it stands above (or below) the `left` bars before it and all since. */
const pivot = (c: Call, name: string, v: number | null, left: number, right: number, sign: 1 | -1) => {
  const w = c.tail(name, v, left + right + 1)
  if (!w) return null
  const x = w[left]
  return w.every((y, k) => (k < left ? sign * (x - y) >= 0 : k > left ? sign * (x - y) > 0 : true)) ? x : null
}

export const events: FnDef[] = define('Events', true, [
  { name: 'crossover', sig: 'crossover(a, b)', about: 'a has just crossed above b', run: (c) => !!pair(c)?.over },
  { name: 'crossunder', sig: 'crossunder(a, b)', about: 'a has just crossed below b', run: (c) => !!pair(c)?.under },
  {
    name: 'cross',
    sig: 'cross(a, b)',
    about: 'Either of the two',
    run: (c) => {
      const x = pair(c)
      return !!x && (x.over || x.under)
    },
  },
  {
    name: 'rising',
    sig: 'rising(x, bars)',
    about: 'x rose on every one of the last bars',
    run: (c) => {
      const w = c.tail('v', c.num(0), c.span(1) + 1)
      return !!w && w.every((v, k) => k === 0 || v > w[k - 1])
    },
  },
  {
    name: 'falling',
    sig: 'falling(x, bars)',
    about: 'x fell on every one of the last bars',
    run: (c) => {
      const w = c.tail('v', c.num(0), c.span(1) + 1)
      return !!w && w.every((v, k) => k === 0 || v < w[k - 1])
    },
  },
  {
    name: 'starts',
    sig: 'starts(cond)',
    about: 'cond has just become true',
    run: (c) => {
      const t = turn(c)
      return t.on && !t.was
    },
  },
  {
    name: 'ends',
    sig: 'ends(cond)',
    about: 'cond has just stopped being true',
    run: (c) => {
      const t = turn(c)
      return !t.on && t.was
    },
  },
  {
    name: 'changed',
    sig: 'changed(x)',
    about: 'x is not what it was a bar ago',
    run: (c) => {
      const v = c.arg(0)
      const s = c.keep('s', () => ({ v: null as Val, any: false }))
      const [was, any] = [s.v, s.any]
      Object.assign(s, { v, any: true })
      return any && v !== was
    },
  },
  {
    name: 'barssince',
    sig: 'barssince(cond)',
    about: 'Bars since cond was last true',
    run: (c) => {
      const s = c.keep('s', () => ({ at: -1 }))
      if (truthy(c.arg(0))) s.at = c.cx.i
      return s.at < 0 ? null : c.cx.i - s.at
    },
  },
  {
    name: 'valuewhen',
    sig: 'valuewhen(cond, x, before = 0)',
    about: 'x when cond was last true, or that many times before',
    run: (c) => {
      const all = c.keep<Val[]>('s', () => [])
      const [on, v, n] = [truthy(c.arg(0)), c.arg(1), c.num(2, 0)]
      if (on) all.push(v)
      if (n === null || n < 0 || !Number.isInteger(n)) c.fail('valuewhen counts back in whole numbers from 0.')
      return all[all.length - 1 - n!] ?? null
    },
  },
  {
    name: 'every',
    sig: 'every(bars)',
    about: 'True on one bar of every so many',
    keeps: false,
    run: (c) => c.cx.i % c.span(0) === 0,
  },
  {
    name: 'pivothigh',
    sig: 'pivothigh(x, left, right)',
    about: 'A peak, known once right bars have passed; its value, else na',
    run: (c) => pivot(c, 'v', c.num(0), c.span(1), c.span(2), 1),
  },
  {
    name: 'pivotlow',
    sig: 'pivotlow(x, left, right)',
    about: 'A trough, the same way',
    run: (c) => pivot(c, 'v', c.num(0), c.span(1), c.span(2), -1),
  },
  {
    name: 'divergence',
    sig: 'divergence(x, left = 5, right = 5)',
    about: '1 when the price makes a lower low and x does not, −1 at the opposite highs, else 0',
    run: (c) => {
      const [x, l, r] = [c.num(0), c.span(1, 5), c.span(2, 5)]
      const then = c.ago('x', x, r)
      const [lo, hi] = [pivot(c, 'l', c.bar.l, l, r, -1), pivot(c, 'h', c.bar.h, l, r, 1)]
      const s = c.keep('s', () => ({ lo: null as { p: number; x: number } | null, hi: null as { p: number; x: number } | null }))
      let out = 0
      if (lo !== null && then !== null) {
        if (s.lo && lo < s.lo.p && then > s.lo.x) out = 1
        s.lo = { p: lo, x: then }
      }
      if (hi !== null && then !== null) {
        if (s.hi && hi > s.hi.p && then < s.hi.x) out = -1
        s.hi = { p: hi, x: then }
      }
      return out
    },
  },
])

const shape = (c: Call, n = 0) => {
  const b = n ? c.back(n) : c.bar
  if (!b) return null
  return { b, body: Math.abs(b.c - b.o), up: b.c > b.o, down: b.c < b.o, top: b.h - Math.max(b.o, b.c), foot: Math.min(b.o, b.c) - b.l, all: b.h - b.l }
}

export const patterns: FnDef[] = define('Patterns', false, [
  {
    name: 'doji',
    sig: 'doji(part = 0.1)',
    about: 'Opened and closed at about the same price',
    run: (c) => {
      const [s, part] = [shape(c)!, c.num(0, 0.1) ?? 0.1]
      return s.all > 0 && s.body <= part * s.all
    },
  },
  {
    name: 'hammer',
    sig: 'hammer()',
    about: 'A long tail below a small body: sold off, then bought back',
    run: (c) => {
      const s = shape(c)!
      return s.body > 0 && s.foot >= 2 * s.body && s.top <= 0.25 * s.all
    },
  },
  {
    name: 'star',
    sig: 'star()',
    about: 'A long tail above a small body: bought up, then sold back',
    run: (c) => {
      const s = shape(c)!
      return s.body > 0 && s.top >= 2 * s.body && s.foot <= 0.25 * s.all
    },
  },
  {
    name: 'engulfing',
    sig: 'engulfing()',
    about: '1 when a rising body covers the falling one before, −1 the other way, else 0',
    run: (c) => {
      const [s, p] = [shape(c)!, shape(c, 1)]
      if (!p) return 0
      return s.up && p.down && s.b.o <= p.b.c && s.b.c > p.b.o ? 1 : s.down && p.up && s.b.o >= p.b.c && s.b.c < p.b.o ? -1 : 0
    },
  },
  {
    name: 'harami',
    sig: 'harami()',
    about: '1 when a small rising body sits inside a falling one, −1 the other way, else 0',
    run: (c) => {
      const [s, p] = [shape(c)!, shape(c, 1)]
      if (!p || s.body >= p.body) return 0
      return s.up && p.down && s.b.o >= p.b.c && s.b.c <= p.b.o ? 1 : s.down && p.up && s.b.o <= p.b.c && s.b.c >= p.b.o ? -1 : 0
    },
  },
  {
    name: 'inside',
    sig: 'inside()',
    about: 'The whole bar fits in the one before',
    run: (c) => {
      const p = c.back()
      return !!p && c.bar.h < p.h && c.bar.l > p.l
    },
  },
  {
    name: 'outside',
    sig: 'outside()',
    about: 'It reaches past the one before on both sides',
    run: (c) => {
      const p = c.back()
      return !!p && c.bar.h > p.h && c.bar.l < p.l
    },
  },
  {
    name: 'soldiers',
    sig: 'soldiers()',
    about: '1 after three strong rising bars in a row, −1 after three falling, else 0',
    run: (c) => {
      const w = [shape(c, 2), shape(c, 1), shape(c)]
      if (w.some((s) => !s)) return 0
      const all = w as NonNullable<(typeof w)[number]>[]
      const go = (d: 1 | -1) => all.every((s, k) => (d > 0 ? s.up : s.down) && s.body >= 0.5 * s.all && (k === 0 || (d * (s.b.c - all[k - 1].b.c) > 0 && d * (s.b.o - all[k - 1].b.o) > 0 && d * (all[k - 1].b.c - s.b.o) >= 0)))
      return go(1) ? 1 : go(-1) ? -1 : 0
    },
  },
])

const DAY = 86_400
const at = (c: Call, n = 0) => {
  const b = n ? c.back(n) : c.bar
  return b ? (b.at ?? b.t) : null
}
/** The first bar of a new stretch of time; the chart's own first bar is not known to be one. */
const fresh = (c: Call, of: (t: number) => number) => {
  const [now, was] = [at(c)!, at(c, 1)]
  return was !== null && of(now) !== of(was)
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

export const times: FnDef[] = define('Time', false, [
  { name: 'newday', sig: 'newday()', about: 'The first bar of a day, UTC', run: (c) => fresh(c, (t) => Math.floor(t / DAY)) },
  { name: 'newweek', sig: 'newweek()', about: 'The first bar since Monday 00:00 UTC', run: (c) => fresh(c, (t) => Math.floor((t - 4 * DAY) / (7 * DAY))) },
  {
    name: 'newmonth',
    sig: 'newmonth()',
    about: 'The first bar of a month, UTC',
    run: (c) => fresh(c, (t) => new Date(t * 1000).getUTCFullYear() * 12 + new Date(t * 1000).getUTCMonth()),
  },
  {
    name: 'session',
    sig: 'session("13:00-21:00", "1-5")',
    about: 'The bar opened between these hours, UTC, on these weekdays',
    run: (c) => {
      const s = c.words(0)
      const m = /^\s*(\d{1,2}):?(\d{2})\s*-\s*(\d{1,2}):?(\d{2})\s*$/.exec(s)
      const [from, to] = m ? [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])] : [NaN, NaN]
      if (!m || from >= 1440 || to > 1440) return c.fail(`“${s}” is not a session: write its hours as "13:00-21:00".`)
      const days = c.count > 1 ? c.words(1).replace(/\s/g, '') : '1-7'
      if (!/^[1-7](-[1-7])?(,[1-7](-[1-7])?)*$/.test(days)) return c.fail(`“${days}” are not weekdays: 1 is Monday, as in "1-5" or "1,3,5".`)
      const d = new Date(at(c)! * 1000)
      const [now, day] = [d.getUTCHours() * 60 + d.getUTCMinutes(), d.getUTCDay() || 7]
      const on = days.split(',').some((p) => {
        const [a, b] = p.split('-').map(Number)
        return b === undefined ? day === a : a <= b ? day >= a && day <= b : day >= a || day <= b
      })
      return on && (from <= to ? now >= from && now < to : now >= from || now < to)
    },
  },
  {
    name: 'date',
    sig: 'date("2026-12-24 08:00")',
    about: 'A moment in seconds, UTC, to compare with time',
    run: (c) => {
      const s = c.words(0)
      const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?\s*$/.exec(s)
      const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) : NaN
      // 31 February is not a day, though the calendar would roll it over to one.
      if (!m || new Date(t).getUTCDate() !== +m[3] || new Date(t).getUTCMonth() !== +m[2] - 1) return c.fail(`“${s}” is not a date: write it as "2026-12-24" or "2026-12-24 08:00".`)
      return t / 1000
    },
  },
  {
    name: 'clock',
    sig: 'clock(time, show = "time")',
    about: 'A moment as text; show: "time", "date" or "both"',
    run: (c) => {
      const t = c.num(0)
      const how = c.count > 1 ? c.words(1) : 'time'
      if (t === null || Math.abs(t) > 8e12) return null
      const d = new Date(t * 1000)
      const [time, date] = [`${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`, `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`]
      return how === 'date' ? date : how === 'both' ? `${date} ${time}` : time
    },
  },
])
