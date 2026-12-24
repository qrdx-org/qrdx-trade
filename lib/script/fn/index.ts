/** Every built-in, in the order the reference shows them. A new group is a file here and a line below. */
import { GROUPS, type FnDef } from '../core'
import { averages, trends } from './averages'
import { data } from './data'
import { drawing } from './draw'
import { events, patterns, times } from './events'
import { momentum, ranges, statistics, volumes } from './momentum'
import { trading } from './trade'
import { lists, maths, texts } from './values'

export const FUNCTIONS: FnDef[] = [averages, trends, momentum, ranges, volumes, statistics, events, patterns, times, data, maths, texts, lists, drawing, trading].flat()
export const BUILT_IN = new Map(FUNCTIONS.map((f) => [f.name, f]))
export { GROUPS }

/** What a pattern allows: its options, and the values that go without a name, in their order. */
export interface Shape {
  options: Set<string>
  /** `or`: what a value is when it is left out, when the pattern says. */
  places: { name: string; or?: number | boolean | string }[]
  /** It takes as many values as it is given. */
  endless: boolean
}
const shapes = new Map<string, Shape>()
export function shapeOf(f: FnDef): Shape {
  let s = shapes.get(f.name)
  if (!s) {
    const options = new Set<string>()
    const places: Shape['places'] = []
    let endless = false
    for (const [part, option, word, name, or] of f.sig.slice(f.name.length + 1, -1).matchAll(/(\w+):|"([A-Za-z]+)"|(\w+)(?: = ("[^"]*"|-?[\w.]+))?|"[^"]*"|…/g)) {
      if (option) options.add(option)
      else if (part === '…') endless = true
      else {
        const v = or === undefined ? undefined : or[0] === '"' ? or.slice(1, -1) : or === 'true' || or === 'false' ? or === 'true' : Number(or)
        // A quoted word, "Title", is what the text is for. A quoted example, "4h", has no name.
        places.push({ name: word ? word.toLowerCase() : (name ?? ''), ...(v === undefined || Number.isNaN(v) ? {} : { or: v }) })
      }
    }
    shapes.set(f.name, (s = { options, places, endless }))
  }
  return s
}
