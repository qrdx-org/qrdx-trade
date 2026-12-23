'use client'

import type { ReactNode } from 'react'
import { Star } from 'lucide-react'
import { AlertBell } from '@/components/alerts/AlertBell'
import { iconButton, RollingNumber, Tip } from '@/components/motion'
import { useFavorites } from '@/lib/hooks/useFavorites'
import { usePriceFlash } from '@/lib/hooks/usePriceFlash'
import { cn } from '@/lib/utils'

export interface HeaderStat {
  label: string
  value: ReactNode
  className?: string
  title?: string
}

/**
 * The bar over a terminal: the market and its picker, the price (its digits roll, and a wash of
 * green or red says which way it went), and the market's figures between hairlines.
 */
export function MarketHeader({
  path,
  selector,
  price,
  priceRaw,
  priceClass,
  priceSub,
  stats,
  right,
  alertLabel,
  alertUnit,
}: {
  path: string
  /** The market's name and price unit for price alerts ("QRDX/USDC", "USDC"). */
  alertLabel?: string
  alertUnit?: string
  selector: ReactNode
  price: string
  priceRaw: string | null
  priceClass?: string
  priceSub?: ReactNode
  stats: HeaderStat[]
  right?: ReactNode
}) {
  const fav = useFavorites()
  const flash = usePriceFlash(priceRaw)
  const starred = fav.has(path)
  return (
    <header className="flex shrink-0 flex-wrap items-stretch border-b md:h-16 md:flex-nowrap">
      <div className="flex min-w-0 flex-1 items-center gap-1 py-2 pl-2 pr-3 md:flex-none">
        {selector}
        <Tip text={starred ? 'Remove from favorites' : 'Add to favorites'}>
          <button type="button" onClick={() => fav.toggle(path)} className={iconButton()} aria-pressed={starred} aria-label={starred ? 'Remove from favorites' : 'Add to favorites'}>
            <Star className={cn('transition-transform duration-500 ease-out-expo', starred && 'scale-110 fill-warn text-warn')} />
          </button>
        </Tip>
        {alertLabel && <AlertBell path={path} label={alertLabel} unit={alertUnit ?? ''} priceRaw={priceRaw} />}
      </div>
      <div className={cn('flex shrink-0 flex-col items-end justify-center px-4 md:items-start md:border-l', flash)}>
        <RollingNumber value={price} className={cn('text-[22px] font-medium leading-none tracking-[-0.03em]', priceClass)} />
        {priceSub && <span className="mt-1 text-[11px] leading-none text-muted-foreground">{priceSub}</span>}
      </div>
      <dl className="no-bar flex min-w-0 basis-full items-stretch overflow-x-auto border-t md:flex-1 md:basis-auto md:border-t-0">
        {stats.map((s) => (
          <div key={s.label} title={s.title} className="flex shrink-0 flex-col justify-center border-l px-4 py-2 first:border-l-0 md:first:border-l">
            <dt className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">{s.label}</dt>
            <dd className={cn('num mt-1 whitespace-nowrap text-[13px] font-medium leading-none', s.className)}>{s.value}</dd>
          </div>
        ))}
      </dl>
      {right && <div className="hidden shrink-0 items-center gap-1 border-l px-3 xl:flex">{right}</div>}
    </header>
  )
}
