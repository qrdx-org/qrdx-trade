/**
 * The same test run over a range of one setting, to see whether a result stands on its own or only at
 * one lucky value. It says how each did on these bars; it does not pick one.
 */
import type { Bar } from '../chart/indicators'
import type { RunOptions, ScriptInput } from './core'
import { run } from './run'

export interface Tried {
  value: number | boolean | string
  net: number
  trades: number
  maxDrawdown: number
  profitFactor: number | null
}

/** The values to try for a setting: all it may be, or up to `most` spread over its range. Empty without one. */
export function valuesOf(i: ScriptInput, most = 25): (number | boolean | string)[] {
  if (typeof i.default === 'boolean') return [false, true]
  if (typeof i.default === 'string') return i.options ?? []
  const base = Math.abs(i.default) || 1
  const [lo, hi] = [i.min ?? (i.default > 0 ? Math.min(base / 4, i.default) : i.default - base), i.max ?? i.default + base * 2]
  if (!(hi > lo)) return []
  const whole = i.step === undefined && Number.isInteger(i.default) && Number.isInteger(lo)
  const step = Math.max(i.step ?? 0, whole ? 1 : 0, (hi - lo) / (most - 1))
  // Kept on the setting's own steps, so every value tried is one it can be set to.
  const unit = i.step ?? (whole ? 1 : 0)
  const by = unit ? Math.ceil(step / unit - 1e-9) * unit : step
  const out: number[] = []
  for (let v = lo; v <= hi + by * 1e-6 && out.length < most; v += by) out.push(Number(v.toPrecision(10)))
  return out
}

/** Runs the script once for each value; null when it stops with an error or never signals. */
export function sweep(source: string, bars: Bar[], opts: RunOptions, name: string, values: (number | boolean | string)[]): Tried[] | null {
  const out: Tried[] = []
  for (const value of values) {
    const r = run(source, bars, { ...opts, inputs: { ...opts.inputs, [name]: value } })
    if (!r.report) return null
    const { net, trades, maxDrawdown, profitFactor } = r.report
    out.push({ value, net, trades, maxDrawdown, profitFactor })
  }
  return out
}
