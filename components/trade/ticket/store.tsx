'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'

export type OrderSide = 'buy' | 'sell'
export type OrderKind = 'limit' | 'market' | 'stop' | 'twap'

/** The order being written, as the chart shows it. Prices in the market's quote; '' when not set. */
export interface TicketDraft {
  side: OrderSide
  kind: OrderKind
  /** In the base; '' until one is entered. */
  size: string
  /** Where it would open: the limit, the trigger, or about where a market order fills. */
  entry: string
  /** The field the chart may move the entry by; null when the market sets it. */
  field: 'price' | 'trigger' | null
  tp: string
  sl: string
  /**
   * Whether the chart offers it a take profit and a stop loss: 'order', it carries them as it is;
   * 'market', setting one from the chart makes it a market order, which carries them.
   */
  protects: 'order' | 'market' | null
  /** The part of `size` a take profit or stop loss can count on, when that is less (a market order's slippage). */
  sure?: string
  /** Spot: where it fills as a market order now, which is what a take profit or stop loss sent with it is judged against. */
  now?: string
  /** The resting order this one takes the place of. */
  replaces?: string
}

/** What another part of the page asks the form to fill in. The form never sends anything by itself. */
export interface TicketPatch {
  side?: OrderSide
  kind?: OrderKind
  price?: string
  trigger?: string
  size?: string
  tp?: string
  sl?: string
  /** Perps: only ever makes the position smaller. */
  reduceOnly?: boolean
  /** What a market order spends: the quote for a buy, the base for a sale. */
  spend?: string
  /** A resting order to cancel in the same step, its funds going into this one; '' to leave it after all. */
  replaces?: string
  /** Set from the chart, where it shows: on a phone the form stays closed instead of opening over the drag. */
  quiet?: boolean
}

interface Store {
  draft: TicketDraft | null
  publish: (d: TicketDraft | null) => void
  patch: (p: TicketPatch) => void
  subscribe: (l: () => void) => () => void
  onPatch: (l: (p: TicketPatch) => void) => () => void
}

function createStore(): Store {
  const listeners = new Set<() => void>()
  const patches = new Set<(p: TicketPatch) => void>()
  const s: Store = {
    draft: null,
    publish: (d) => {
      const a = s.draft
      if (a === d || (a && d && (Object.keys(d) as (keyof TicketDraft)[]).every((k) => a[k] === d[k]))) return
      s.draft = d
      listeners.forEach((l) => l())
    },
    patch: (p) => patches.forEach((l) => l(p)),
    subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)),
    onPatch: (l) => (patches.add(l), () => void patches.delete(l)),
  }
  return s
}

const Ctx = createContext<Store | null>(null)

/** Joins the order form to the chart, the book and scripts on one trading page. */
export function TicketProvider({ children }: { children: ReactNode }) {
  const store = useMemo(createStore, [])
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useTicket() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useTicket needs a TicketProvider')
  return s
}

export function useTicketDraft(): TicketDraft | null {
  const s = useTicket()
  return useSyncExternalStore(s.subscribe, () => s.draft, () => null)
}

/** The form's side: apply what is asked of it. */
export function useTicketPatches(apply: (p: TicketPatch) => void) {
  const s = useTicket()
  const cb = useRef(apply)
  cb.current = apply
  useEffect(() => s.onPatch((p) => cb.current(p)), [s])
}
