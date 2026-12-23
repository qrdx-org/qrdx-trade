import type { TicketPatch } from '@/components/trade/ticket/store'

export type Leg = 'tp' | 'sl'

/** What a level would make, against the entry: signed amounts in the market's unit, before fees. */
export interface LegResult {
  value: string
  percent: string | null
  /** The size closed there, when it is not all of it. */
  size?: string
}

/** An open position (perps) or what the account bought and holds (spot), as a line at its price. */
export interface ChartPosition {
  /** "Long 5×", "Short", "Holding". */
  label: string
  long: boolean
  /** Unsigned, in the base. */
  size: string
  symbol: string
  entry: string
  /** What it is marked at, and what that is called ("mark", "last trade"). */
  last: string
  lastName: string
  pnl: string
  percent: string | null
  liquidation: string | null
  /** Close this share of it, in percent. Absent: cannot be closed from here. */
  close?: (percent: number) => Promise<void>
  /** "Close" or "Sell". */
  verb: string
  /** What closing does, said before it is signed. */
  closeNote: string
}

/** A resting order or a waiting trigger. */
export interface ChartOrder {
  id: string
  kind: 'limit' | 'stop' | Leg
  side: 'buy' | 'sell'
  price: string
  /** "0.5 QRDX", "All". */
  sizeText: string
  /** Move it to a new price; absent with `fixed` saying why. */
  move?: (price: string) => Promise<void>
  fixed?: string
  cancel?: () => Promise<void>
  /** It closes (part of) the position: its result is shown. */
  closes?: boolean
  /** Fills the form with a market order in place of this one, which can carry a take profit and a stop loss, and about where that fills. */
  asMarket?: { ticket: TicketPatch; fillsAt: string }
}

export interface ChartFill {
  /** Unix seconds. */
  time: number
  side: 'buy' | 'sell'
  price: string
  amount: string
}

/** Everything the chart shows and does about the account's trading on its market. */
export interface ChartTrading {
  position: ChartPosition | null
  orders: ChartOrder[]
  fills: ChartFill[]
  /** A price dragged on the chart, onto one the market takes. */
  snap: (price: number) => string
  /** Why a take profit or stop loss cannot sit there for `long`; null when it can. `fillsAt`: for a spot market order, judged where it fills. */
  check: (leg: Leg, price: string, long: boolean, fillsAt?: string) => string | null
  /** What the position's take profit or stop loss makes at `price`. */
  result: (leg: Leg, price: string) => LegResult | null
  /** How much of a spot order's `sure` size each of its levels covers at its price. Absent (perps): all of it. */
  covers?: (side: 'buy' | 'sell', sure: string, entry: string, legs: Partial<Record<Leg, string>>) => Record<Leg, string | null>
  /** Set the position's take profit, stop loss or both. Absent: not offered here, with `protectNote` saying why. */
  protect?: (legs: Partial<Record<Leg, string>>) => Promise<void>
  protectNote?: string
}

export type FillTicket = (p: TicketPatch) => void
