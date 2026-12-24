/** Settings, and everything a script can put on the chart or beside it. */
import { colour, define, owns, text, truthy, type Call, type FnDef } from '../core'
import type { Band, Plot, Shade, Shape } from '../../chart/indicators'

export const MAX_PLOTS = 40
export const MAX_MARKS = 1_000
export const MAX_SHAPES = 300
export const MAX_PRINTS = 300
const MAX_LAYERS = 20

const STYLES: Record<string, Plot['kind']> = { line: 'line', dash: 'line', histogram: 'histogram', columns: 'histogram', step: 'step', area: 'area', dots: 'dots' }
/** Of the options that cannot change along the way, what they are on the first bar this runs. */
const fixed = <T>(c: Call, make: () => T): T => c.keep('fixed', make)
const thick = (c: Call): 1 | 2 | 3 => Math.min(3, Math.max(1, Math.round(c.optNum('width') ?? 1))) as 1 | 2 | 3
const blank = (c: Call) => Array<null>(c.m.bars.length).fill(null)

/** Lines, boxes and labels: one with an `id` moves when it is drawn again, and the oldest make way. */
function put(c: Call, s: Omit<Shape, 'id'>): boolean {
  const all = c.m.out.shapes
  const id = c.label(c.opt('id'))
  const key = id ? `=${id}` : `#${c.m.serial()}`
  const at = id ? all.findIndex((x) => x.id === key) : -1
  if (at >= 0) all[at] = { ...s, id: key }
  else {
    if (all.length >= MAX_SHAPES) all.shift()
    all.push({ ...s, id: key })
  }
  return true
}

/** A bar number a shape may be at: not before the first, and a little past the last. */
const spot = (c: Call, v: number | null) => (v === null ? null : Math.min(c.m.last + 200, Math.max(0, Math.round(v))))

export const drawing: FnDef[] = define('Drawing', false, [
  {
    name: 'input',
    sig: 'input("Name", default, min:, max:, step:, options:, group:, about:)',
    about: 'A setting you can change without editing: a number, a switch, a text or a choice',
    run: (c) => {
      const name = c.label(c.arg(0))
      const d = c.arg(1)
      if (!name || (typeof d !== 'number' && typeof d !== 'boolean' && typeof d !== 'string')) return c.fail('An input needs a name and a number, a text, true or false: input("Length", 14).')
      const had = c.m.out.inputs.find((x) => x.name === name)
      if (had) return had.value
      const [min, max, step, given] = [c.optNum('min'), c.optNum('max'), c.optNum('step'), c.opt('options')]
      const options = Array.isArray(given) ? given.map((v) => text(v)) : undefined
      if (options && (typeof d !== 'string' || !options.includes(d))) return c.fail(`The default of “${name}” has to be one of its options.`)
      const set = c.m.opts.inputs && owns(c.m.opts.inputs, name) ? c.m.opts.inputs[name] : undefined
      let value = typeof set === typeof d ? set! : d
      if (typeof value === 'number') value = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value))
      if (options && !options.includes(value as string)) value = d
      const [group, about] = [c.label(c.opt('group')), text(c.opt('about') ?? '').slice(0, 200)]
      c.m.out.inputs.push({ name, default: d, value, ...(min !== null ? { min } : {}), ...(max !== null ? { max } : {}), ...(step !== null && step > 0 ? { step } : {}), ...(options ? { options } : {}), ...(group ? { group } : {}), ...(about ? { about } : {}) })
      return value
    },
  },
  {
    name: 'plot',
    sig: 'plot(x, "Title", color:, width:, style:, pane:, back:)',
    about: 'Draws a line; style: "line", "dash", "step", "area", "dots" or "histogram"',
    run: (c) => {
      const v = c.num(0)
      const at = c.s.memory.slot(c.id)
      let p = c.m.plotKeys.get(at)
      if (!p) {
        if (c.m.out.plots.length >= MAX_PLOTS) c.fail(`A script draws at most ${MAX_PLOTS} lines.`)
        const style = c.label(c.opt('style'), 'line')
        p = {
          id: `p${c.m.out.plots.length}`,
          title: c.label(c.opt('title', 1), `Plot ${c.m.out.plots.length + 1}`),
          kind: owns(STYLES, style) ? STYLES[style] : 'line',
          pane: c.label(c.opt('pane'), 'price'),
          color: c.colour('fg'),
          width: thick(c),
          dash: style === 'dash',
          values: blank(c),
          colors: undefined,
        }
        c.m.out.plots.push(p)
        c.m.plotKeys.set(at, p)
      }
      const k = c.m.i - Math.max(0, Math.round(c.optNum('back') ?? 0))
      if (k >= 0) {
        p.values[k] = v
        if (c.has('color')) (p.colors ??= blank(c))[k] = c.colour('fg')
      }
      return v
    },
  },
  {
    name: 'fill',
    sig: 'fill(a, b, color:, opacity:, pane:)',
    about: 'Colours the space between two values',
    run: (c) => {
      const [a, b] = [c.num(0), c.num(1)]
      const band = fixed<Band>(c, () => {
        if (c.m.out.bands.length >= MAX_LAYERS) c.fail(`A script fills at most ${MAX_LAYERS} spaces.`)
        const x: Band = { id: `f${c.m.out.bands.length}`, pane: c.label(c.opt('pane'), 'price'), a: blank(c), b: blank(c), opacity: c.opacity(0.12), colors: blank(c) }
        c.m.out.bands.push(x)
        return x
      })
      band.a[c.m.i] = a
      band.b[c.m.i] = b
      band.colors[c.m.i] = a === null || b === null ? null : c.colour('fg')
      return a !== null && b !== null
    },
  },
  {
    name: 'hline',
    sig: 'hline(value, "Title", color:, pane:)',
    about: 'A fixed level',
    run: (c) => {
      const v = c.num(0)
      if (c.m.i === c.m.last && v !== null) c.m.out.levels.push({ value: v, title: c.label(c.opt('title', 1)) || undefined, color: c.colour('muted'), pane: c.label(c.opt('pane'), 'price') })
      return v
    },
  },
  {
    name: 'mark',
    sig: 'mark(cond, "Text", above:, color:, shape:, back:)',
    about: 'A marker on bars where cond is true; shape: "dot", "up", "down" or "square"',
    run: (c) => {
      const on = truthy(c.arg(0))
      const label = c.opt('text', 1)
      const bar = c.m.bars[c.m.i - Math.max(0, Math.round(c.optNum('back') ?? 0))]
      if (on && bar) {
        const shape = c.label(c.opt('shape'), 'dot')
        if (c.m.out.marks.length >= MAX_MARKS) c.m.out.marks.shift()
        c.m.out.marks.push({ t: bar.t, text: c.label(label), above: truthy(c.opt('above') ?? false), color: c.colour('fg'), shape: shape === 'up' || shape === 'down' || shape === 'square' ? shape : 'dot' })
      }
      return on
    },
  },
  {
    name: 'shade',
    sig: 'shade(cond, color:, opacity:, pane:)',
    about: 'Colours the background of bars where cond is true',
    run: (c) => {
      const on = truthy(c.arg(0))
      const s = fixed<Shade>(c, () => {
        if (c.m.out.shades.length >= MAX_LAYERS) c.fail(`A script shades at most ${MAX_LAYERS} ways.`)
        const pane = c.opt('pane')
        const x: Shade = { id: `s${c.m.out.shades.length}`, pane: pane === undefined ? null : c.label(pane, 'price'), opacity: c.opacity(0.1), colors: blank(c) }
        c.m.out.shades.push(x)
        return x
      })
      s.colors[c.m.i] = on ? c.colour('fg') : null
      return on
    },
  },
  {
    name: 'paint',
    sig: 'paint(cond, color:)',
    about: 'Colours the candles where cond is true',
    run: (c) => {
      const on = truthy(c.arg(0))
      if (on) (c.m.out.paint ??= blank(c))[c.m.i] = c.colour('fg')
      return on
    },
  },
  {
    name: 'line',
    sig: 'line(bar1, price1, bar2, price2, "Text", color:, width:, style:, extend:, pane:, id:)',
    about: 'A straight line between two points; with an id, drawing it again moves it',
    run: (c) => {
      const [x1, y1, x2, y2] = [spot(c, c.num(0)), c.num(1), spot(c, c.num(2)), c.num(3)]
      if (x1 === null || y1 === null || x2 === null || y2 === null) return false
      return put(c, { kind: 'line', pane: c.label(c.opt('pane'), 'price'), from: { bar: x1, v: y1 }, to: { bar: x2, v: y2 }, text: c.label(c.opt('text', 4)), color: c.colour('fg'), width: thick(c), dash: c.label(c.opt('style')) === 'dash', opacity: 1, extend: truthy(c.opt('extend') ?? false), above: true })
    },
  },
  {
    name: 'box',
    sig: 'box(bar1, top, bar2, bottom, "Text", color:, opacity:, extend:, pane:, id:)',
    about: 'A filled area from one bar and price to another',
    run: (c) => {
      const [x1, y1, x2, y2] = [spot(c, c.num(0)), c.num(1), spot(c, c.num(2)), c.num(3)]
      if (x1 === null || y1 === null || x2 === null || y2 === null) return false
      return put(c, { kind: 'box', pane: c.label(c.opt('pane'), 'price'), from: { bar: Math.min(x1, x2), v: Math.max(y1, y2) }, to: { bar: Math.max(x1, x2), v: Math.min(y1, y2) }, text: c.label(c.opt('text', 4)), color: c.colour('fg'), width: 1, dash: false, opacity: c.opacity(0.14), extend: truthy(c.opt('extend') ?? false), above: true })
    },
  },
  {
    name: 'label',
    sig: 'label(bar, price, "Text", color:, above:, pane:, id:)',
    about: 'A text at a point on the chart',
    run: (c) => {
      const [x, y, words] = [spot(c, c.num(0)), c.num(1), c.label(c.arg(2))]
      if (x === null || y === null || !words) return false
      return put(c, { kind: 'label', pane: c.label(c.opt('pane'), 'price'), from: { bar: x, v: y }, to: { bar: x, v: y }, text: words, color: c.colour('fg'), width: 1, dash: false, opacity: 1, extend: false, above: truthy(c.opt('above') ?? true) })
    },
  },
  {
    name: 'erase',
    sig: 'erase("id")',
    about: 'Takes away the line, box or label with that id',
    run: (c) => {
      const all = c.m.out.shapes
      const at = all.findIndex((s) => s.id === `=${c.label(c.arg(0))}`)
      if (at >= 0) all.splice(at, 1)
      return at >= 0
    },
  },
  {
    name: 'stat',
    sig: 'stat("Name", value, color:)',
    about: 'A figure in the table on the chart; the last bar’s is shown',
    run: (c) => {
      const [name, v] = [c.label(c.arg(0)), c.arg(1)]
      const all = c.m.out.stats
      const at = all.findIndex((s) => s.name === name)
      const s = { name, value: text(v).slice(0, 60), color: c.colour('fg') }
      if (at >= 0) all[at] = s
      else if (all.length < 24) all.push(s)
      return v
    },
  },
  {
    name: 'blend',
    sig: 'blend(x, from, to, "color", "color")',
    about: 'A colour between two, by where x is from one value to the other',
    run: (c) => {
      const [x, a, b, p, q] = [c.num(0), c.num(1), c.num(2), colour(c.label(c.arg(3))), colour(c.label(c.arg(4)))]
      if (x === null || a === null || b === null) return 'muted'
      const at = a === b ? 1 : Math.min(1, Math.max(0, (x - a) / (b - a)))
      // Hundredths are finer than the eye, and keep the number of colours small.
      return `mix:${p}:${q}:${Math.round(at * 100) / 100}`
    },
  },
  {
    name: 'print',
    sig: 'print(x, "Label")',
    about: 'Writes a value to the console with its bar, and gives it back',
    run: (c) => {
      const v = c.arg(0)
      const label = c.label(c.opt('label', 1))
      const all = c.m.out.prints
      if (all.length >= MAX_PRINTS) all.shift()
      all.push({ t: c.m.bars[c.m.i].t, bar: c.m.i, line: c.line, text: `${label ? `${label} ` : ''}${text(v)}`.slice(0, 200) })
      return v
    },
  },
  {
    name: 'alert',
    sig: 'alert(cond, "Text")',
    about: 'Tells you when a bar closes with cond true',
    run: (c) => {
      const on = truthy(c.arg(0))
      const words = c.opt('text', 1)
      if (on && c.m.i === c.m.closed) c.m.out.alerts.push({ t: c.m.bars[c.m.i].t, text: text(words ?? 'Alert').slice(0, 200) })
      return on
    },
  },
])
