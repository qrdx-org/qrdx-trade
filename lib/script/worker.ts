/** Runs scripts off the page's thread, so a heavy one never holds up the chart or the order form. */
import { run, type RunOptions, type RunResult } from './run'
import { sweep, type Tried } from './sweep'
import type { Bar } from '../chart/indicators'

export interface Job {
  id: number
  source: string
  bars: Bar[]
  opts: RunOptions
  /** Try these values of a setting instead of running it once. */
  tries?: { name: string; values: (number | boolean | string)[] }
}
export type Answer = { id: number; result: RunResult } | { id: number; tried: Tried[] | null }

const scope = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: Answer) => void }
scope.onmessage = (e) => {
  const { id, source, bars, opts, tries } = e.data
  scope.postMessage(tries ? { id, tried: sweep(source, bars, opts, tries.name, tries.values) } : { id, result: run(source, bars, opts) })
}
