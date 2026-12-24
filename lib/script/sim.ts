/**
 * The account a script's signals are tested on. It fills the cautious way:
 *
 *   - A signal is known only when its bar closes, so it fills at the next bar's open, moved against the
 *     trade by the slippage.
 *   - A stop fills when a bar reaches it, at the open if the price gapped past, with slippage. A target
 *     or a limit order is a resting order: its price or better, without slippage.
 *   - A bar that reaches both the stop and the target counts as the stop. On the bar a limit order fills,
 *     its target counts only if the bar closed past it, since the bar's high may have come first.
 *   - Every fill pays the fee on what changes hands.
 *
 * The balance starts at 1. Nothing here can place an order.
 */
import type { Bar } from '../chart/indicators'

export interface SimTrade {
  side: 'long' | 'short'
  entryT: number
  /** What was paid, averaged over every entry. */
  entry: number
  exitT: number
  exit: number
  /** Net of fees, in percent of the entry. */
  pct: number
  /** The same in percent of the balance when the position was opened. */
  gain: number
  bars: number
  reason: string
  /** The part of the position this closed, percent; absent for all that was left. */
  part?: number
  open?: boolean
}

export interface Report {
  /** Percent, net of fees, from the first bar to the last. */
  net: number
  /** What holding from the first bar to the last would have made, before fees. */
  hold: number
  trades: number
  wins: number
  /** Sum of the wins over the sum of the losses; null without a loss. */
  profitFactor: number | null
  maxDrawdown: number
  avg: number
  /** Share of the bars spent in a trade, percent. */
  exposure: number
  avgWin: number | null
  avgLoss: number | null
  best: number | null
  worst: number | null
  /** Most losses in a row. */
  streak: number
  /** The balance's yearly return over its yearly spread; null on bars that are not even in time, or with too few. */
  sharpe: number | null
  /** Paid in fees, percent of the starting balance. */
  fees: number
  longs: number
  shorts: number
  /** What each half of the bars made on its own, percent. */
  halves: [number, number] | null
  equity: { t: number; v: number }[]
  list: SimTrade[]
}

export interface Order {
  /** 1 buys, −1 sells, 0 closes. */
  side: 1 | -1 | 0
  label: string
  stop: number | null
  target: number | null
  trail: number | null
  /** Percent of the balance. */
  size: number | null
  /** Percent of the balance lost if the stop is hit: sets the size. */
  risk: number | null
  /** Waits for a better price, or for a worse one. */
  limit: number | null
  trigger: number | null
  /** The last bar it waits on. */
  until: number
  add: boolean
  /** For closing: percent of the position. */
  part: number
}

interface Position {
  side: 1 | -1
  qty: number
  entry: number
  bar: number
  stop: number | null
  target: number | null
  trail: number | null
  /** The best price since it opened, for the trailing stop. */
  best: number
  /** The balance it was opened with, and the most it has held. */
  stake: number
  most: number
  adds: number
  /** Part exits already made, by label. */
  parts: Set<string>
}

/** The most a position may be, percent of the balance. */
export const MAX_SIZE = { spot: 100, perps: 500 }
const MAX_ADDS = 10
const MAX_RESTING = 20

export class Account {
  pos: Position | null = null
  /** Filled at the next open. */
  next: Order | null = null
  resting: Order[] = []
  readonly trades: SimTrade[] = []
  readonly equity: { t: number; v: number }[] = []
  cash = 1
  fees = 0
  used = false
  private peak = 1
  drawdown = 0
  private inTrade = 0
  private seen = 0

  constructor(
    private readonly bars: Bar[],
    private readonly fee: number,
    private readonly slip: number,
    readonly shorts: boolean
  ) {}

  /** What the balance is worth with the position closed at `price`. */
  worth(price: number): number {
    const p = this.pos
    return Math.max(0, p ? this.cash + p.side * p.qty * (price - p.entry) - this.fee * p.qty * price : this.cash)
  }
  /** The open trade's gain at `price`, percent of its entry, before fees. */
  profit(price: number): number | null {
    const p = this.pos
    return p ? (p.side * (price - p.entry) * 100) / p.entry : null
  }

  private charge(notional: number) {
    this.cash -= this.fee * notional
    this.fees += this.fee * notional
  }

  private enter(i: number, o: Order, raw: number, slipped: boolean): boolean {
    const side = o.side as 1 | -1
    const price = slipped ? raw * (1 + side * this.slip) : raw
    const had = this.pos
    const now = this.worth(price)
    if (!(price > 0) || now <= 0) return false
    const cap = (this.shorts ? MAX_SIZE.perps : MAX_SIZE.spot) / 100
    let share = (o.size ?? 100) / 100
    if (o.risk !== null) {
      const away = o.stop === null ? 0 : (side * (price - o.stop)) / price
      // The stop is already behind the price it filled at: there is nothing to size by.
      if (away <= 0) return false
      share = o.risk / 100 / away
    }
    const room = cap - (had ? (had.qty * price) / now : 0)
    const qty = (now * Math.min(share, room)) / price
    if (!(qty > 0)) return false
    if (had) {
      had.entry = (had.entry * had.qty + price * qty) / (had.qty + qty)
      had.qty += qty
      had.most = Math.max(had.most, had.qty)
      had.adds++
      if (o.stop !== null) had.stop = o.stop
      if (o.target !== null) had.target = o.target
      if (o.trail !== null) had.trail = o.trail
    } else {
      this.pos = { side, qty, entry: price, bar: i, stop: o.stop, target: o.target, trail: o.trail, best: price, stake: this.cash, most: qty, adds: 0, parts: new Set() }
    }
    this.charge(qty * price)
    return true
  }

  private leave(i: number, raw: number, reason: string, slipped: boolean, part = 100) {
    const p = this.pos!
    const price = slipped ? raw * (1 - p.side * this.slip) : raw
    const qty = part >= 100 ? p.qty : (p.qty * part) / 100
    const all = qty >= p.qty * 0.999999
    const made = p.side * qty * (price - p.entry) - this.fee * qty * (price + p.entry)
    this.cash += p.side * qty * (price - p.entry)
    this.charge(qty * price)
    this.cash = Math.max(0, this.cash)
    this.trades.push({
      side: p.side > 0 ? 'long' : 'short',
      entryT: this.bars[p.bar].t,
      entry: p.entry,
      exitT: this.bars[i].t,
      exit: price,
      pct: (made / (qty * p.entry)) * 100,
      gain: p.stake > 0 ? (made / p.stake) * 100 : 0,
      bars: i - p.bar,
      reason,
      ...(all ? {} : { part: (qty / p.most) * 100 }),
    })
    if (all) {
      this.pos = null
      this.resting = this.resting.filter((o) => o.side !== 0)
    } else p.qty -= qty
  }

  /** Does what an order says at `raw`. */
  private fill(i: number, o: Order, raw: number, slipped: boolean) {
    const p = this.pos
    if (o.side === 0) {
      if (p && !(o.part < 100 && p.parts.has(o.label))) {
        p.parts.add(o.label)
        this.leave(i, raw, o.label, slipped, o.part)
      }
      return false
    }
    if (p && p.side !== o.side) this.leave(i, raw, o.label, slipped)
    if (this.pos && !(o.add && this.pos.adds < MAX_ADDS)) return false
    if (o.side < 0 && !this.shorts) return false
    return this.enter(i, o, raw, slipped)
  }

  /** The stop, or the price at which nothing would be left. */
  private stopped(i: number): boolean {
    const p = this.pos
    if (!p) return false
    const bar = this.bars[i]
    const long = p.side > 0
    const broke = long ? (p.qty * p.entry - this.cash) / (p.qty * (1 - this.fee)) : (this.cash + p.qty * p.entry) / (p.qty * (1 + this.fee))
    const first = p.stop === null ? broke : long ? Math.max(broke, p.stop) : Math.min(broke, p.stop)
    if (!(first > 0) || (long ? bar.l > first : bar.h < first)) return false
    this.leave(i, long ? Math.min(bar.o, first) : Math.max(bar.o, first), p.stop !== null && first === p.stop ? 'Stop' : 'Nothing left', true)
    return true
  }

  /** Before the script sees bar `i`: the last bar's signal, then what its prices reached. */
  settle(i: number) {
    const bar = this.bars[i]
    if (this.next) {
      const o = this.next
      this.next = null
      this.fill(i, o, bar.o, true)
    }
    this.resting = this.resting.filter((o) => i <= o.until)
    if (this.pos && !this.stopped(i)) {
      // Closing orders between here and the target come before it.
      for (const o of this.resting.filter((x) => x.side === 0)) {
        const at = this.pos && this.reached(o, bar, this.pos.side === 1 ? -1 : 1)
        if (at == null) continue
        this.resting = this.resting.filter((x) => x !== o)
        this.fill(i, o, at, o.trigger !== null)
      }
      const p = this.pos as Position | null
      if (p && p.target !== null && (p.side > 0 ? bar.h >= p.target : bar.l <= p.target)) this.leave(i, p.side > 0 ? Math.max(bar.o, p.target) : Math.min(bar.o, p.target), 'Target', false)
    }
    for (const o of this.resting.filter((x) => x.side !== 0)) {
      const at = this.reached(o, bar, o.side as 1 | -1)
      if (at === null) continue
      this.resting = this.resting.filter((x) => x !== o)
      if (!this.fill(i, o, at, o.trigger !== null) || this.stopped(i)) continue
      const p = this.pos!
      // A trigger fills on the way to the high; a limit fills on the way down, after which only the close is known.
      const far = o.trigger !== null ? (p.side > 0 ? bar.h : bar.l) : bar.c
      if (p.target !== null && (p.side > 0 ? far >= p.target : far <= p.target)) this.leave(i, p.target, 'Target', false)
    }
  }

  /** Where a waiting order fills on this bar, or null. `side` is what it does: 1 buys, −1 sells. */
  private reached(o: Order, bar: Bar, side: 1 | -1): number | null {
    if (o.limit !== null) return side > 0 ? (bar.l <= o.limit ? Math.min(bar.o, o.limit) : null) : bar.h >= o.limit ? Math.max(bar.o, o.limit) : null
    if (o.trigger !== null) return side > 0 ? (bar.h >= o.trigger ? Math.max(bar.o, o.trigger) : null) : bar.l <= o.trigger ? Math.min(bar.o, o.trigger) : null
    return null
  }

  /**
   * Takes a signal made at a bar's close. True when it is a new one: saying again what is already so, or
   * already waiting, only moves its prices.
   */
  signal(o: Order, moves: { stop: boolean; target: boolean; trail: boolean }): boolean {
    this.used = true
    const p = this.pos
    const now = this.next ? this.next.side : p ? p.side : 0
    const waits = o.limit !== null || o.trigger !== null
    if (o.side === 0) {
      if (now === 0 || (o.part < 100 && p?.parts.has(o.label))) return false
    } else if (now === o.side && !(o.add && (p?.adds ?? 0) < MAX_ADDS)) {
      if (p && !waits) this.protect(moves.stop ? o.stop : undefined, moves.target ? o.target : undefined, moves.trail ? o.trail : undefined)
      return false
    }
    if (!waits) {
      this.next = o
      return true
    }
    const k = this.resting.findIndex((x) => x.side === o.side && x.label === o.label)
    if (k >= 0) {
      this.resting[k] = o
      return false
    }
    if (this.resting.length >= MAX_RESTING) this.resting.shift()
    this.resting.push(o)
    return true
  }

  protect(stop?: number | null, target?: number | null, trail?: number | null): boolean {
    const p = this.pos
    if (!p) return false
    if (stop !== undefined) p.stop = stop
    if (target !== undefined) p.target = target
    if (trail !== undefined) p.trail = trail
    return true
  }

  cancel(label: string | null): number {
    const had = this.resting.length
    this.resting = label === null ? [] : this.resting.filter((o) => o.label !== label)
    return had - this.resting.length
  }

  /** After the script has seen bar `i`: the trailing stop follows, and the balance is written down. */
  close(i: number, counts: boolean) {
    const bar = this.bars[i]
    const p = this.pos
    if (p) {
      // On the bar it opened on, the high may have come before the fill.
      const reach = p.bar === i ? bar.c : p.side > 0 ? bar.h : bar.l
      p.best = p.side > 0 ? Math.max(p.best, reach) : Math.min(p.best, reach)
      if (p.trail !== null && p.trail > 0) {
        const s = p.best - p.side * p.trail
        if (p.stop === null || p.side * (s - p.stop) > 0) p.stop = s
      }
    }
    if (!counts) return
    const worth = this.worth(bar.c)
    this.seen++
    if (p) this.inTrade++
    this.peak = Math.max(this.peak, worth)
    this.drawdown = Math.max(this.drawdown, 1 - worth / this.peak)
    this.equity.push({ t: bar.t, v: (worth - 1) * 100 })
  }

  /** `step`: seconds a bar lasts, or 0. */
  report(step: number): Report {
    const closed = this.trades
    const p = this.pos
    const last = this.bars.length - 1
    const end = this.bars[last]
    const list = [...closed]
    if (p) {
      const made = p.side * (end.c - p.entry) - this.fee * (end.c + p.entry)
      list.push({ side: p.side > 0 ? 'long' : 'short', entryT: this.bars[p.bar].t, entry: p.entry, exitT: end.t, exit: end.c, pct: (made / p.entry) * 100, gain: p.stake > 0 ? ((made * p.qty) / p.stake) * 100 : 0, bars: last - p.bar, reason: 'Still open', open: true })
    }
    const wins = closed.filter((t) => t.pct > 0)
    const losses = closed.filter((t) => t.pct <= 0)
    const won = wins.reduce((s, t) => s + t.gain, 0)
    const lost = -losses.reduce((s, t) => s + t.gain, 0)
    let [run, streak] = [0, 0]
    for (const t of closed) streak = Math.max(streak, (run = t.pct > 0 ? 0 : run + 1))
    const at = (k: number) => 1 + (this.equity[k]?.v ?? 0) / 100
    const n = this.equity.length
    const mid = Math.floor(n / 2)
    return {
      net: n ? this.equity[n - 1].v : 0,
      hold: this.bars[0].o > 0 && n ? (this.bars[n - 1].c / this.bars[0].o - 1) * 100 : 0,
      trades: closed.length,
      wins: wins.length,
      profitFactor: lost > 0 ? won / lost : null,
      maxDrawdown: this.drawdown * 100,
      avg: closed.length ? closed.reduce((s, t) => s + t.pct, 0) / closed.length : 0,
      exposure: this.seen ? (100 * this.inTrade) / this.seen : 0,
      avgWin: wins.length ? wins.reduce((s, t) => s + t.pct, 0) / wins.length : null,
      avgLoss: losses.length ? losses.reduce((s, t) => s + t.pct, 0) / losses.length : null,
      best: closed.length ? closed.reduce((m, t) => Math.max(m, t.pct), -Infinity) : null,
      worst: closed.length ? closed.reduce((m, t) => Math.min(m, t.pct), Infinity) : null,
      streak,
      sharpe: this.sharpe(step),
      fees: this.fees * 100,
      longs: closed.filter((t) => t.side === 'long').length,
      shorts: closed.filter((t) => t.side === 'short').length,
      halves: n >= 20 ? [(at(mid) - 1) * 100, at(mid) > 0 ? (at(n - 1) / at(mid) - 1) * 100 : 0] : null,
      equity: this.equity,
      list,
    }
  }

  private sharpe(step: number): number | null {
    if (step <= 0 || this.equity.length < 30) return null
    const r: number[] = []
    for (let k = 1; k < this.equity.length; k++) {
      const [a, b] = [1 + this.equity[k - 1].v / 100, 1 + this.equity[k].v / 100]
      if (a > 0) r.push(b / a - 1)
    }
    const m = r.reduce((a, b) => a + b, 0) / r.length
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length)
    return sd > 0 ? (m / sd) * Math.sqrt((365 * 86_400) / step) : null
  }
}
