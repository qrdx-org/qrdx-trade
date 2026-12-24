/** Working with numbers, texts and lists. */
import { define, least, MAX_LIST, MAX_TEXT, mean, most, number, text, total, truthy, type Call, type FnDef, type List, type Val } from '../core'

/** A function of one number that is na where it has no answer. */
const one = (name: string, sig: string, about: string, f: (x: number) => number): Omit<FnDef, 'group'> => ({
  name,
  sig,
  about,
  run: (c) => {
    const x = c.num(0)
    return x === null ? null : number(f(x))
  },
})
/** Every argument, or the numbers of one list. */
const several = (c: Call): number[] | null => {
  if (!c.count) c.fail(`${c.def.name} needs values: ${c.def.sig}.`)
  const all = Array.from({ length: c.count }, (_, k) => c.arg(k))
  if (all.length === 1 && Array.isArray(all[0])) {
    const w = all[0].filter((v): v is number => typeof v === 'number')
    return w.length ? w : null
  }
  const w = all.map(number)
  return w.includes(null) ? null : (w as number[])
}

export const maths: FnDef[] = define('Maths', false, [
  { name: 'na', sig: 'na(x)', about: 'Whether x has no value yet', run: (c) => c.arg(0) === null },
  {
    name: 'nz',
    sig: 'nz(x, or = 0)',
    about: 'x, or this when it has no value',
    run: (c) => {
      const [v, or] = [c.arg(0), c.count > 1 ? c.arg(1) : 0]
      return v ?? or
    },
  },
  one('abs', 'abs(x)', 'Without its sign', Math.abs),
  one('sign', 'sign(x)', '1 above zero, −1 below, 0 at it', Math.sign),
  {
    name: 'min',
    sig: 'min(a, b, …)',
    about: 'The smallest; also of a list',
    run: (c) => {
      const w = several(c)
      return w && least(w)
    },
  },
  {
    name: 'max',
    sig: 'max(a, b, …)',
    about: 'The largest; also of a list',
    run: (c) => {
      const w = several(c)
      return w && most(w)
    },
  },
  {
    name: 'avg',
    sig: 'avg(a, b, …)',
    about: 'Their average; also of a list',
    run: (c) => {
      const w = several(c)
      return w && mean(w)
    },
  },
  {
    name: 'clamp',
    sig: 'clamp(x, low, high)',
    about: 'x, held between two values',
    run: (c) => {
      const [x, lo, hi] = [c.num(0), c.num(1), c.num(2)]
      return x === null || lo === null || hi === null ? null : Math.min(hi, Math.max(lo, x))
    },
  },
  {
    name: 'between',
    sig: 'between(x, a, b)',
    about: 'Whether x is from a to b, either way round',
    run: (c) => {
      const [x, a, b] = [c.num(0), c.num(1), c.num(2)]
      return x !== null && a !== null && b !== null && x >= Math.min(a, b) && x <= Math.max(a, b)
    },
  },
  {
    name: 'percent',
    sig: 'percent(a, b)',
    about: 'How far a is from b, in percent of b',
    run: (c) => {
      const [a, b] = [c.num(0), c.num(1)]
      return a === null || b === null || b === 0 ? null : (100 * (a - b)) / b
    },
  },
  {
    name: 'round',
    sig: 'round(x, places = 0)',
    about: 'Rounded',
    run: (c) => {
      const [x, places] = [c.num(0), c.num(1, 0) ?? 0]
      const m = 10 ** Math.min(12, Math.max(0, places))
      return x === null ? null : Math.round(x * m) / m
    },
  },
  {
    name: 'snap',
    sig: 'snap(x, step)',
    about: 'The nearest whole number of steps: snap(103, 25) is 100',
    run: (c) => {
      const [x, step] = [c.num(0), c.num(1)]
      return x === null || step === null || step <= 0 ? null : Number((Math.round(x / step) * step).toPrecision(12))
    },
  },
  one('floor', 'floor(x)', 'Rounded down', Math.floor),
  one('ceil', 'ceil(x)', 'Rounded up', Math.ceil),
  one('sqrt', 'sqrt(x)', 'Square root', Math.sqrt),
  {
    name: 'pow',
    sig: 'pow(x, y)',
    about: 'x to the power y',
    run: (c) => {
      const [x, y] = [c.num(0), c.num(1)]
      return x === null || y === null ? null : number(x ** y)
    },
  },
  one('log', 'log(x)', 'Natural logarithm', (x) => (x > 0 ? Math.log(x) : NaN)),
  one('log10', 'log10(x)', 'Logarithm to base 10', (x) => (x > 0 ? Math.log10(x) : NaN)),
  one('exp', 'exp(x)', 'e to the power x', Math.exp),
  one('sin', 'sin(x)', 'Sine, in radians', Math.sin),
  one('cos', 'cos(x)', 'Cosine, in radians', Math.cos),
  one('atan', 'atan(x)', 'The angle whose tangent is x', Math.atan),
])

const long = (c: Call, s: string) => (s.length > MAX_TEXT ? c.fail(`A text is at most ${MAX_TEXT.toLocaleString('en-US')} characters.`) : s)
export const texts: FnDef[] = define('Text', false, [
  {
    name: 'str',
    sig: 'str(x, places = auto)',
    about: 'A value as text, with that many places after the point',
    run: (c) => {
      const [v, p] = [c.arg(0), c.num(1, -1)]
      return typeof v === 'number' && p !== null && p >= 0 ? v.toFixed(Math.min(12, Math.round(p))) : long(c, text(v))
    },
  },
  { name: 'upper', sig: 'upper(s)', about: 'In capitals', run: (c) => c.words(0).toUpperCase() },
  { name: 'lower', sig: 'lower(s)', about: 'In small letters', run: (c) => c.words(0).toLowerCase() },
  {
    name: 'contains',
    sig: 'contains(s, part)',
    about: 'Whether a text has another in it, or a list an item',
    run: (c) => {
      const [v, part] = [c.arg(0), c.arg(1)]
      return Array.isArray(v) ? v.includes(part) : text(v).includes(text(part))
    },
  },
  {
    name: 'join',
    sig: 'join(xs, ", ")',
    about: 'A list’s items as one text',
    run: (c) => long(c, c.list(0).map((v) => text(v)).join(c.count > 1 ? c.words(1) : ', ')),
  },
])

const grown = (c: Call, xs: List) => (xs.length > MAX_LIST ? c.fail(`A list holds at most ${MAX_LIST.toLocaleString('en-US')} items.`) : xs)
/** A place in a list; from the end when below zero. */
const place = (c: Call, k: number, n: number, or: number) => {
  const v = c.num(k, or)
  if (v === null) return null
  return Math.min(n, Math.max(0, v < 0 ? n + Math.round(v) : Math.round(v)))
}
const order = (a: Val, b: Val): number => {
  // By the first item, so a list of pairs can be sorted by what comes first in each.
  if (Array.isArray(a) && Array.isArray(b)) return order(a[0] ?? null, b[0] ?? null)
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  return typeof a === 'string' && typeof b === 'string' ? (a < b ? -1 : a > b ? 1 : 0) : (number(a) ?? 0) - (number(b) ?? 0)
}

export const lists: FnDef[] = define('Lists', false, [
  {
    name: 'list',
    sig: 'list(n, value = na)',
    about: 'A list of n items, all the same',
    run: (c) => {
      const [n, v] = [c.num(0), c.count > 1 ? c.arg(1) : null]
      if (n === null || n < 0 || !Number.isInteger(n)) return c.fail('list needs a whole number of items: list(10, 0).')
      if (n > MAX_LIST) c.fail(`A list holds at most ${MAX_LIST.toLocaleString('en-US')} items.`)
      c.m.spend(n / 8, c.line)
      return Array<Val>(n).fill(v)
    },
  },
  {
    name: 'steps',
    sig: 'steps(from, to, by = 1)',
    about: 'A list of numbers, both ends included',
    run: (c) => {
      const [a, b, by] = [c.num(0), c.num(1), Math.abs(c.num(2, 1) ?? 0)]
      if (a === null || b === null || by === 0) return c.fail(`steps needs two numbers, and a step that is not 0: ${c.def.sig}.`)
      const n = Math.floor(Math.abs(b - a) / by + 1e-9) + 1
      if (n > MAX_LIST) c.fail(`A list holds at most ${MAX_LIST.toLocaleString('en-US')} items.`)
      c.m.spend(n / 8, c.line)
      return Array.from({ length: n }, (_, k) => Number((a + Math.sign(b - a) * k * by).toPrecision(12)))
    },
  },
  {
    name: 'last',
    sig: 'last(x, bars)',
    about: 'What x was on the last bars, oldest first',
    keeps: true,
    run: (c) => {
      const h = c.keep<Val[]>('v', () => [])
      const [v, n] = [c.arg(0), c.span(1)]
      h.push(v)
      c.m.spend(n / 8, c.line)
      return h.slice(-n)
    },
  },
  {
    name: 'push',
    sig: 'push(xs, v)',
    about: 'Puts v at the end',
    run: (c) => {
      const xs = c.list(0)
      xs.push(c.arg(1))
      return grown(c, xs)
    },
  },
  { name: 'pop', sig: 'pop(xs)', about: 'Takes the last item off, and gives it', run: (c) => c.list(0).pop() ?? null },
  { name: 'shift', sig: 'shift(xs)', about: 'Takes the first item off, and gives it', run: (c) => c.list(0).shift() ?? null },
  {
    name: 'insert',
    sig: 'insert(xs, at, v)',
    about: 'Puts v in at a place',
    run: (c) => {
      const xs = c.list(0)
      const [k, v] = [place(c, 1, xs.length, 0), c.arg(2)]
      if (k !== null) xs.splice(k, 0, v)
      return grown(c, xs)
    },
  },
  {
    name: 'remove',
    sig: 'remove(xs, at)',
    about: 'Takes the item at a place out, and gives it',
    run: (c) => {
      const xs = c.list(0)
      const k = place(c, 1, xs.length, 0)
      return k === null || k >= xs.length ? null : (xs.splice(k, 1)[0] ?? null)
    },
  },
  {
    name: 'size',
    sig: 'size(xs)',
    about: 'How many items; letters, for a text',
    run: (c) => {
      const v = c.arg(0)
      return Array.isArray(v) || typeof v === 'string' ? v.length : c.fail(`size needs a list or a text: ${c.def.sig}.`)
    },
  },
  {
    name: 'slice',
    sig: 'slice(xs, from, to = end)',
    about: 'A part of it, as a new list; −3 counts from the end',
    run: (c) => {
      const xs = c.list(0)
      const [a, b] = [place(c, 1, xs.length, 0), place(c, 2, xs.length, xs.length)]
      c.m.spend(xs.length / 8, c.line)
      return a === null || b === null ? [] : xs.slice(a, b)
    },
  },
  {
    name: 'sort',
    sig: 'sort(xs, down = false)',
    about: 'In order, as a new list; a list of lists goes by their first items',
    run: (c) => {
      const xs = c.list(0)
      const down = c.count > 1 && truthy(c.arg(1))
      c.m.spend(xs.length, c.line)
      const s = [...xs].sort(order)
      return down ? s.reverse() : s
    },
  },
  {
    name: 'reverse',
    sig: 'reverse(xs)',
    about: 'Back to front, as a new list',
    run: (c) => {
      const xs = c.list(0)
      c.m.spend(xs.length / 8, c.line)
      return [...xs].reverse()
    },
  },
  {
    name: 'indexof',
    sig: 'indexof(xs, v)',
    about: 'Where v first is, or −1',
    run: (c) => {
      const xs = c.list(0)
      c.m.spend(xs.length / 8, c.line)
      return xs.indexOf(c.arg(1))
    },
  },
  {
    name: 'total',
    sig: 'total(xs)',
    about: 'Its numbers added up',
    run: (c) => {
      const xs = c.list(0)
      c.m.spend(xs.length / 8, c.line)
      return total(xs.map((v) => number(v) ?? 0))
    },
  },
  {
    name: 'map',
    sig: 'map(xs, f)',
    about: 'A list of what f gives for each item',
    keeps: true,
    run: (c) => {
      const [xs, f] = [c.list(0), c.fn(1)]
      return xs.map((v, k) => c.m.invoke(f, [v], c.s, c.id, k, c.line))
    },
  },
  {
    name: 'filter',
    sig: 'filter(xs, f)',
    about: 'The items f is true for',
    keeps: true,
    run: (c) => {
      const [xs, f] = [c.list(0), c.fn(1)]
      return xs.filter((v, k) => truthy(c.m.invoke(f, [v], c.s, c.id, k, c.line)))
    },
  },
  {
    name: 'reduce',
    sig: 'reduce(xs, f, start)',
    about: 'One value from all: f(so far, item) for each',
    keeps: true,
    run: (c) => {
      const [xs, f] = [c.list(0), c.fn(1)]
      return xs.reduce<Val>((a, v, k) => c.m.invoke(f, [a, v], c.s, c.id, k, c.line), c.arg(2))
    },
  },
])
