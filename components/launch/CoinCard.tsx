'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowUpRight, Lock, LockOpen, ShieldCheck, Snowflake } from 'lucide-react'
import { spotlight } from '@/components/motion'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { shortAddress } from '@/lib/assets'
import { compact, percent, price as fmtPrice, timeAgo, tone } from '@/lib/format'
import type { ApiAsset } from '@/lib/types'
import { cn } from '@/lib/utils'

/** A coin as the list shows it, and as the form previews it before it exists. */
export interface CoinView {
  asset: Pick<ApiAsset, 'symbol' | 'name' | 'color' | 'verified' | 'image' | 'slug'>
  address: string | null
  creator: string | null
  createdAt: number | null
  supply: string
  fixedSupply: boolean
  freezable: boolean
  description?: string | null
  href: string | null
  market: {
    unit: string
    cap: string | null
    capUsd: string | null
    price: string | null
    change24h: string | null
    volume24h: string | null
    curve: { sold: number; raised: number } | null
  } | null
  /** More than the supply and freeze flags say, from the form. */
  powers?: string[]
}

/** The curve as a row of bars that fill as its coins are bought, taller the dearer they get. */
export function CurveBars({ sold, className }: { sold: number; className?: string }) {
  const n = 28
  return (
    <span aria-hidden className={cn('flex h-9 items-end gap-[3px]', className)}>
      {Array.from({ length: n }, (_, i) => {
        const at = (i + 0.5) / n
        const height = 14 + 86 * at ** 2.2
        return (
          <span key={i} className="relative flex-1 overflow-hidden rounded-[2px] bg-foreground/12" style={{ height: `${height.toFixed(1)}%` }}>
            <span className="absolute inset-y-0 left-0 bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${Math.min(1, Math.max(0, sold * n - i)) * 100}%` }} />
          </span>
        )
      })}
    </span>
  )
}

export function CoinCard({ c, children, preview }: { c: CoinView; children?: ReactNode; preview?: boolean }) {
  const m = c.market
  const cap = m && (m.capUsd ? `$${compact(m.capUsd)}` : m.cap ? `${compact(m.cap)} ${m.unit}` : '—')
  const title = (
    <>
      <span className="truncate">{c.asset.name || 'Your coin'}</span>
      {c.href && <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />}
    </>
  )
  return (
    <article onPointerMove={spotlight} className={cn('spot group relative flex flex-col rounded-2xl border bg-card p-5 transition-colors duration-300', c.href && 'hover:border-foreground/25')}>
      <div className="flex items-start gap-3.5">
        <TokenBadge asset={c.asset} size="xl" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-medium leading-snug tracking-tight">
            {c.href ? (
              <Link href={c.href} className="flex items-center gap-1 outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-ring">
                {title}
              </Link>
            ) : (
              <span className="flex items-center gap-1">{title}</span>
            )}
          </h3>
          <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground/80">{c.asset.symbol || 'TICKER'}</span>
            {c.createdAt && <span suppressHydrationWarning>· {timeAgo(c.createdAt)}</span>}
            {c.creator && (
              <span className="relative z-[1]">
                · by <ExplorerLink id={c.creator} label={shortAddress(c.creator, 4)} className="inline-flex font-mono text-xs" />
              </span>
            )}
          </p>
        </div>
      </div>

      {c.description && <p className="mt-3.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{c.description}</p>}

      {m ? (
        // At the foot of the card, so the curves of a row line up whatever is written above them.
        <div className="mt-auto pt-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Worth</p>
              <p className="num text-[1.6rem] font-medium leading-tight tracking-[-0.03em]">{cap}</p>
            </div>
            <div className="num text-right text-[13px]">
              <p className={cn(m.change24h != null ? tone(m.change24h) : 'text-muted-foreground')}>{m.change24h != null ? percent(m.change24h) : `${fmtPrice(m.price)} ${m.unit}`}</p>
              {m.volume24h != null && <p className="text-muted-foreground">{Number(m.volume24h) > 0 ? `${compact(m.volume24h)} ${m.unit} today` : 'No trades today'}</p>}
            </div>
          </div>
          {m.curve && (
            <div className="mt-4" role="img" aria-label={`${Math.round(m.curve.sold * 100)}% of its launch curve is bought`}>
              <CurveBars sold={m.curve.sold} />
              <p className="num mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  <span className="text-foreground">{m.curve.sold > 0 && m.curve.sold < 0.01 ? '<1' : Math.round(m.curve.sold * 100)}%</span> of the curve bought
                </span>
                <span>
                  {m.curve.raised ? compact(m.curve.raised) : 'Nothing'} {m.curve.raised ? `${m.unit} paid in` : 'paid in yet'}
                </span>
              </p>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-5 text-[13px] leading-relaxed text-muted-foreground">{preview ? 'Just the coin: no market yet.' : `${compact(c.supply)} exist. No market yet, so it cannot be bought here.`}</p>
      )}

      <div className={cn('pt-5', !m && 'mt-auto')}>
        <ul className="flex flex-wrap gap-1.5 text-[11px]">
          <Flag good={c.fixedSupply} icon={c.fixedSupply ? <Lock /> : <LockOpen />}>
            {c.fixedSupply ? 'No more can be made' : 'More can be made'}
          </Flag>
          <Flag good={!c.freezable} icon={c.freezable ? <Snowflake /> : <ShieldCheck />}>
            {c.freezable ? 'Can be frozen' : 'Cannot be frozen'}
          </Flag>
          {c.powers?.map((p) => (
            <Flag key={p}>{p}</Flag>
          ))}
        </ul>
        {children}
      </div>
    </article>
  )
}

/** What its issuer can and cannot do to it: ink when they cannot, amber when they can. */
function Flag({ icon, good, children }: { icon?: ReactNode; good?: boolean; children: ReactNode }) {
  return <li className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 [&_svg]:h-3 [&_svg]:w-3', good ? 'border-foreground/15 text-muted-foreground' : 'border-warn/40 text-warn')}>{icon}{children}</li>
}
