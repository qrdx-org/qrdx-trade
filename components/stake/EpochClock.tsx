'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export interface Clock {
  epoch: number
  /** Slots of it gone by, at `read` (this browser's time, ms). */
  slot: number
  read: number
  slotMs: number
  slotsPerEpoch: number
}

/** The epoch and slot now: counted on from the last block read, as slots are a fixed length. */
export function useClock(c: Clock | null): { epoch: number; slot: number } | null {
  const [now, setNow] = useState<number | null>(null)
  const ms = c?.slotMs ?? 0
  useEffect(() => {
    if (!ms) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), Math.max(250, ms))
    return () => clearInterval(id)
  }, [ms])
  if (!c || now === null) return null
  // No further than a minute past the last read: past that, the chain is not known to be moving.
  const gone = c.epoch * c.slotsPerEpoch + c.slot + Math.floor(Math.min(60_000, Math.max(0, now - c.read)) / c.slotMs)
  return { epoch: Math.floor(gone / c.slotsPerEpoch), slot: gone % c.slotsPerEpoch }
}

/** The epoch as its slots, filling as blocks go by. Everything staking does happens when one is full. */
export function EpochClock({ clock, slots, seconds }: { clock: { epoch: number; slot: number } | null; slots: number; seconds: number }) {
  return (
    <div className="rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-[15px] font-medium tracking-tight">
          Epoch <span className="num">{clock ? clock.epoch.toLocaleString('en-US') : '—'}</span>
        </p>
        <p className="text-[13px] text-muted-foreground">
          {slots} slots, {seconds} seconds. Stakes earn and move when one ends.
        </p>
      </div>
      <div className="mt-5 grid grid-cols-[repeat(16,minmax(0,1fr))] gap-1.5 sm:grid-cols-[repeat(32,minmax(0,1fr))]" role="img" aria-label="Slots of this epoch gone by">
        {Array.from({ length: slots }, (_, i) => (
          <span key={i} className={cn('aspect-square rounded-full transition-colors duration-300', !clock || i > clock.slot ? 'bg-foreground/10' : i === clock.slot ? 'bg-bid' : 'bg-foreground')} />
        ))}
      </div>
    </div>
  )
}
