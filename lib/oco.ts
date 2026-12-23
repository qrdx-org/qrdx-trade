/**
 * Take profits placed from this browser as one leg of a spot `oco`. qrdx-node's list of waiting
 * triggers gives an oco's stop but not its target, so the site keeps the target it sent, matched to
 * the order by its market and stop. An oco placed elsewhere shows its stop only.
 */

const KEY = 'qrdx-trade:oco'
const MAX = 100

interface Sent {
  path: string
  sl: string
  tp: string
}

function read(): Sent[] {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Sent[]
    return Array.isArray(s) ? s.filter((x) => x && [x.path, x.sl, x.tp].every((v) => typeof v === 'string') && /^\d*\.?\d+$/.test(x.tp)) : []
  } catch {
    return []
  }
}

/** The same price, allowing for the last digit an inverted pair's price loses on the way there and back. */
export const samePrice = (a: string, b: string) => Math.abs(Number(a) - Number(b)) <= Math.abs(Number(b)) * 1e-9

export function rememberTarget(path: string, sl: string, tp: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([{ path, sl, tp }, ...read().filter((x) => !(x.path === path && samePrice(x.sl, sl)))].slice(0, MAX)))
  } catch {
    /* storage unavailable: the stop still shows */
  }
}

export function rememberedTarget(path: string | null, sl: string): string | null {
  return (path && read().find((x) => x.path === path && samePrice(x.sl, sl))?.tp) || null
}
