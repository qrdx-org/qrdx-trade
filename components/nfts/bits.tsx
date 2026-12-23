'use client'

import Link from 'next/link'
import { useMemo, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Nothing, TxMark } from '@/components/motion'
import { useWidth } from '@/components/portfolio/bits'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { compact, timeAgo } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { QRDX_CURRENCY, sameAccount } from '@/lib/nft-market'
import { niceTicks } from '@/lib/portfolio'
import type { NftItem, NftSale } from '@/lib/server/nfts'
import type { IndexPrice } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { NftImage, shortAddr, useMetadata } from './NftMedia'
import type { Step } from './useNftActions'

/** What a QRDX is worth in dollars, or null where nothing prices it. */
export function useQrdxUsd(): number | null {
  const { apiBase } = useNet()
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(`${apiBase}/prices`, 60_000)
  return Number(prices.data?.prices.qrdx?.price ?? 0) || null
}

export function display(units: string, decimals: number): string {
  const v = BigInt(units)
  const base = 10n ** BigInt(decimals)
  const frac = (v % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${(v / base).toLocaleString('en-US')}${frac ? '.' + frac.slice(0, 8) : ''}`
}

/** A decimal QRDX (or token) amount as the pages show it. */
export const qty = (v: string | number) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 6 })
/** Dollars beside an amount of QRDX: always "about". */
export const about = (qrdx: string | number, usd: number | null) => (usd ? `≈ $${compact(Number(qrdx) * usd)}` : null)
export const isQrdx = (currency: string) => currency === QRDX_CURRENCY
/** A live listing priced in QRDX, as a number to sort and place by. */
export const livePrice = (i: NftItem) => (i.listing?.live && isQrdx(i.listing.currency) ? Number(i.listing.priceDisplay) : null)
export const percentOf = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`

/** An NFT: its art first, then its name and what it costs. */
export function ItemTile({ item, collection, onOpen, usd, small }: { item: NftItem; collection?: string; onOpen: () => void; usd: number | null; small?: boolean }) {
  const meta = useMetadata(item.uri)
  const w = useWallet()
  const name = item.name || meta?.name || `#${item.token_id}`
  const l = item.listing
  const mine = !!w.trader && sameAccount(item.owner, w.trader)
  return (
    <button type="button" onClick={onOpen} className="press group text-left" aria-label={`${name}${l?.live ? `, ${qty(l.priceDisplay)} ${l.symbol}` : ', not for sale'}`}>
      <span className={cn('relative block overflow-hidden border border-foreground/10 transition-colors duration-300 group-hover:border-foreground/40', small ? 'rounded-xl' : 'rounded-2xl')}>
        <NftImage uri={item.uri} name={name} rounded="rounded-none" className="transition-transform duration-1000 ease-out-expo group-hover:scale-[1.05]" />
        {mine && <span className="absolute left-2 top-2 rounded-full bg-background/85 px-2 py-0.5 text-[11px] font-medium backdrop-blur">Yours</span>}
      </span>
      <span className={cn('block', small ? 'mt-2' : 'mt-3')}>
        <span className={cn('block truncate font-medium tracking-tight', small ? 'text-[13px]' : 'text-[15px]')}>{name}</span>
        {collection && !small && <span className="block truncate text-[13px] text-muted-foreground">{collection}</span>}
        {l ? (
          <span className={cn('num mt-0.5 flex flex-wrap items-baseline gap-x-2', small ? 'text-xs' : 'text-[15px]')}>
            {l.live ? (
              <span className="font-medium">
                {qty(l.priceDisplay)} {l.symbol}
              </span>
            ) : (
              <span className="text-warn">Listing no longer works</span>
            )}
            {l.live && !small && isQrdx(l.currency) && usd && <span className="text-xs text-muted-foreground">{about(l.priceDisplay, usd)}</span>}
          </span>
        ) : (
          <span className={cn('mt-0.5 block text-muted-foreground', small ? 'text-xs' : 'text-[13px]')}>Not for sale</span>
        )}
      </span>
    </button>
  )
}

/** Up to four of a collection's own pieces; one, across, when it has fewer. */
export function Mosaic({ uris, name, className }: { uris: string[]; name: string; className?: string }) {
  const four = uris.length >= 4
  return (
    <span className={cn('grid gap-px overflow-hidden bg-foreground/10', four ? 'grid-cols-2' : 'grid-cols-1', className)}>
      {(four ? uris.slice(0, 4) : [uris[0]]).map((u, i) => (
        <span key={i} className="block overflow-hidden">
          <NftImage uri={u} name={name} rounded="rounded-none" className="transition-transform duration-1000 ease-out-expo group-hover:scale-[1.05]" />
        </span>
      ))}
    </span>
  )
}

const THUMB = 52
/**
 * What is for sale, each piece standing at its price: cheapest on the left, dearest on the right, and
 * pieces at much the same price stacked. Press one to open it.
 */
export function PriceLadder({ items, onOpen, usd }: { items: NftItem[]; onOpen: (i: NftItem) => void; usd: number | null }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const { placed, rows, ticks, x } = useMemo(() => {
    const list = items.map((i) => ({ i, v: livePrice(i) })).filter((p): p is { i: NftItem; v: number } => p.v !== null).sort((a, b) => a.v - b.v)
    const [lo, hi] = [list[0]?.v ?? 0, list[list.length - 1]?.v ?? 1]
    const span = hi - lo || hi || 1
    const at = (v: number) => (w - THUMB) * (hi === lo ? 0.5 : (v - lo) / span) + THUMB / 2
    const ends: number[] = []
    const placed = list.map((p) => {
      const left = at(p.v) - THUMB / 2
      let row = ends.findIndex((e) => e <= left - 6)
      if (row < 0) row = ends.length
      ends[row] = left + THUMB
      return { ...p, left, row }
    })
    return { placed: placed.filter((p) => p.row < 4), rows: Math.min(4, ends.length), ticks: hi === lo ? [lo] : niceTicks(lo, hi, w < 500 ? 3 : 6).filter((t) => t >= lo && t <= hi), x: at }
  }, [items, w])
  const hidden = items.filter((i) => livePrice(i) !== null).length - placed.length
  return (
    <div ref={ref}>
      {w > 0 && (
        <>
          <ul className="relative" style={{ height: rows * (THUMB + 8) + 8 }}>
            {placed.map(({ i, v, left, row }) => (
              <li key={`${i.collection}:${i.token_id}`} className="absolute" style={{ left, bottom: row * (THUMB + 8) + 8 }}>
                <button type="button" onClick={() => onOpen(i)} title={`${i.name || `#${i.token_id}`}: ${qty(v)} QRDX${usd ? `, ${about(v, usd)}` : ''}`} aria-label={`${i.name || `#${i.token_id}`}, ${qty(v)} QRDX`} className="press block overflow-hidden rounded-xl border border-foreground/15 transition-[transform,border-color] duration-300 ease-out-expo hover:z-10 hover:scale-[1.18] hover:border-foreground" style={{ width: THUMB, height: THUMB }}>
                  <NftImage uri={i.uri} name={i.name} rounded="rounded-none" />
                </button>
              </li>
            ))}
          </ul>
          <div className="relative h-8 border-t border-foreground/25" aria-hidden>
            {ticks.map((t) => (
              <span key={t} className="num absolute top-0 -translate-x-1/2 whitespace-nowrap pt-2 text-[11px] text-muted-foreground before:absolute before:left-1/2 before:top-0 before:h-1.5 before:w-px before:bg-foreground/25" style={{ left: Math.min(w - 26, Math.max(26, x(t))) }}>
                {qty(t)} QRDX
              </span>
            ))}
          </div>
          {hidden > 0 && <p className="mt-1 text-xs text-muted-foreground">{hidden} more at these prices are in the list below.</p>}
        </>
      )}
    </div>
  )
}

/** Sales, newest first: which piece, for how much, between whom, when. */
export function SalesList({ sales, names }: { sales: NftSale[]; names?: Map<string, string> }) {
  return (
    <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">
      {sales.map((s) => (
        <li key={s.tx + s.tokenId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_7rem]">
          <Link href={`/nfts/${s.collection}?item=${s.tokenId}`} className="group flex items-center gap-2 truncate text-[15px] font-medium tracking-tight">
            <span className="truncate">
              {names?.get(s.collection.toLowerCase()) ?? shortAddr(s.collection)} #{s.tokenId}
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0.5 group-hover:opacity-100" />
          </Link>
          <span className="order-3 col-span-2 truncate text-[13px] text-muted-foreground sm:order-none sm:col-span-1">
            <span className="font-mono text-xs">{shortAddr(s.seller)}</span> sold to <span className="font-mono text-xs">{shortAddr(s.buyer)}</span>
          </span>
          <span className="num text-right text-[15px] font-medium">
            {display(s.price, s.currency.decimals)} {s.currency.symbol}
          </span>
          <span className="num hidden items-center justify-end gap-1.5 text-[13px] text-muted-foreground sm:flex">
            <span suppressHydrationWarning>{s.time ? timeAgo(s.time) : `block ${s.block.toLocaleString('en-US')}`}</span> <ExplorerLink kind="tx" id={s.tx} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Each sale as a dot at its price, oldest to newest: whether prices are going anywhere. */
export function SalesPlot({ sales, usd }: { sales: NftSale[]; usd: number | null }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const H = 180
  const list = useMemo(() => sales.filter((s) => isQrdx(s.currency.address)).map((s) => ({ s, v: Number(s.price) / 1e18 })).reverse(), [sales])
  if (list.length < 2) return null
  const [a, b] = [list[0].s.block, list[list.length - 1].s.block]
  const top = Math.max(...list.map((p) => p.v)) * 1.12
  const plot = w - 64
  const x = (block: number) => 6 + (plot - 12) * (b === a ? 0.5 : (block - a) / (b - a))
  const y = (v: number) => H - (v / top) * H
  return (
    <div ref={ref} className="mb-8" style={{ height: H + 24 }}>
      {w > 0 && (
        <svg width={w} height={H + 24} className="overflow-visible" role="img" aria-label={`${list.length} sales, from ${qty(Math.min(...list.map((p) => p.v)))} to ${qty(Math.max(...list.map((p) => p.v)))} QRDX`}>
          {niceTicks(0, top, 3).map((t) => (
            <g key={t}>
              <line x1={0} x2={plot} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-foreground/25' : 'stroke-foreground/[0.07]'} />
              <text x={w} y={y(t) + 3.5} textAnchor="end" className="num fill-muted-foreground text-[11px]">
                {qty(t)}
              </text>
            </g>
          ))}
          {list.map(({ s, v }) => (
            <circle key={s.tx} cx={x(s.block)} cy={y(v)} r={5} strokeWidth={2} className="fill-foreground stroke-background transition-[r] hover:[r:8px]">
              <title>{`#${s.tokenId}: ${qty(v)} QRDX${usd ? `, ${about(v, usd)} now` : ''}`}</title>
            </circle>
          ))}
          {[list[0], list[list.length - 1]].map(({ s }, i) => (
            <text key={i} x={i ? plot : 0} y={H + 18} textAnchor={i ? 'end' : 'start'} className="fill-muted-foreground text-[11px]" suppressHydrationWarning>
              {s.time ? timeAgo(s.time) : `block ${s.block.toLocaleString('en-US')}`}
            </text>
          ))}
        </svg>
      )}
    </div>
  )
}

/** What an action is doing: each signature and the block it waits for. */
export function Steps({ steps }: { steps: Step[] }) {
  if (!steps.length) return null
  return (
    <ol className="swap-in space-y-2.5 rounded-xl bg-foreground/[0.035] p-4 text-[13px]" aria-live="polite">
      {steps.map((s) => (
        <li key={s.label} className={cn('flex items-start gap-2.5', s.state === 'waiting' && 'opacity-50')}>
          <span className="mt-px grid h-[18px] w-[18px] shrink-0 place-items-center">{s.state === 'waiting' ? <span className="h-3.5 w-3.5 rounded-full border border-foreground/40" /> : <TxMark status={s.state === 'done' ? 'success' : s.state === 'failed' ? 'failed' : 'pending'} />}</span>
          <span className={cn(s.state === 'failed' && 'text-ask')}>
            {s.label}
            {s.state === 'signing' && <span className="text-muted-foreground">: confirm in your wallet, then it waits for a block</span>}
            {s.error && <span className="mt-0.5 block leading-relaxed">{s.error}</span>}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed">
      <Nothing className="py-16" title={title} action={action}>
        {children}
      </Nothing>
    </div>
  )
}
