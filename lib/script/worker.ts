/** Runs scripts off the page's thread, so a heavy one never holds up the chart or the order form. */
import { run, type RunOptions, type RunResult } from './run'
import type { Bar } from '../chart/indicators'

export interface Job {
  id: number
  source: string
  bars: Bar[]
  opts: RunOptions
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: { id: number; result: RunResult }) => void }
scope.onmessage = (e) => {
  const { id, source, bars, opts } = e.data
  scope.postMessage({ id, result: run(source, bars, opts) })
}
