'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Lock, ShieldCheck, Snowflake } from 'lucide-react'
import { Nothing, Segment, spotlight } from '@/components/motion'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { shortAddress } from '@/lib/assets'
import { compact, percent, price as fmtPrice, tone } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import type { Launch } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { cn } from '@/lib/utils'

type Sort = 'new' | 'cap' | 'volume'

export function LaunchFeed({ refreshKey }: { refreshKey?: number }) {
  const { apiBase, network } = useNet()
  const { data, error } = useApi<{ launches: Launch[]; height: number | null }>(
    `${apiBase}/launches?limit=60${refreshKey ? `&r=${refreshKey}` : ''}`,
    10_000
  )
  const [sort, setSort] = useState<Sort>('new')

  const rows = useMemo(() => {
    const list = [...(data?.launches ?? [])]
    const num = (v: string | null | undefined) => Number(v ?? 0)
    if (sort === 'cap') list.sort((a, b) => num(b.market?.marketCapUsd ?? b.market?.marketCap) - num(a.market?.marketCapUsd ?? a.market?.marketCap))
    if (sort === 'volume') list.sort((a, b) => num(b.market?.volume24h) - num(a.market?.volume24h))
    return list
  }, [data, sort])

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px] font-medium tracking-[-0.03em]">Community coins</h2>
        <Segment
          size="xs"
          label="Sort coins by"
          value={sort}
          onChange={(v) => setSort(v as Sort)}
          options={[
            { value: 'new', label: 'New' },
            { value: 'cap', label: 'Market cap' },
            { value: 'volume', label: '24h volume' },
          ]}
        />
      </div>
      <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
        Anyone can launch a coin, under any name. These are not verified: check the address, the supply flags and who holds
        it before you buy.
      </p>
      {error && !data && <p className="mt-6 text-sm text-muted-foreground">Launches unavailable: the {network.name} node did not answer.</p>}
      {data && rows.length === 0 && (
        <div className="mt-6 rounded-xl border">
          <Nothing title={`No coin has launched on ${network.name} yet`}>The first one appears here as soon as its block lands, with its price, market cap and how far along its launch curve it is.</Nothing>
        </div>
      )}
      {!data && !error && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-36 sheen rounded-xl" />
          ))}
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((l) => (
          <LaunchCard key={l.token.segment} l={l} height={data?.height ?? null} />
        ))}
      </div>
    </section>
  )
}

function LaunchCard({ l, height }: { l: Launch; height: number | null }) {
  const m = l.market
  const body = (
    <div onPointerMove={spotlight} className={cn('spot h-full rounded-xl border bg-card p-4 transition-colors duration-300', m && 'hover:border-foreground/30')}>
      <div className="flex items-start gap-3">
        <TokenBadge asset={l.token} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate font-medium">{l.token.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{l.token.symbol}</span>
          </div>
          <div className="font-mono text-[11px] text-muted-foreground">{shortAddress(l.token.address ?? '', 6)}</div>
        </div>
      </div>
      {m ? (
        <div className="mt-3 grid grid-cols-2 gap-y-1 text-xs tabular">
          <span className="text-muted-foreground">Market cap</span>
          <span className="text-right">
            {m.marketCapUsd ? `$${compact(m.marketCapUsd)}` : m.marketCap ? `${compact(m.marketCap)} ${m.quote.symbol}` : '—'}
          </span>
          <span className="text-muted-foreground">Price</span>
          <span className="text-right">
            {fmtPrice(m.price)} {m.quote.symbol}
            {m.priceUsd && <span className="block text-[10px] text-muted-foreground">≈ ${fmtPrice(m.priceUsd)}</span>}
          </span>
          <span className="text-muted-foreground">24h</span>
          <span className={cn('text-right', tone(m.change24h))}>
            {percent(m.change24h)} · vol {compact(m.volume24h)}
          </span>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          No market yet.{' '}
          <Link href={`/launch?token=${l.token.address}`} className="text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
            Start one
          </Link>
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1 text-[10px]">
        {l.fixedSupply ? (
          <Flag icon={<Lock className="h-3 w-3" />} text="Fixed supply" good />
        ) : (
          <Flag icon={<Lock className="h-3 w-3" />} text="Mintable" />
        )}
        {l.freezable ? (
          <Flag icon={<Snowflake className="h-3 w-3" />} text="Freezable" />
        ) : (
          <Flag icon={<ShieldCheck className="h-3 w-3" />} text="Not freezable" good />
        )}
        <span className="ml-auto text-muted-foreground">
          by <ExplorerLink id={l.creator} label={shortAddress(l.creator, 4)} className="inline-flex font-mono" />
          {height !== null ? ` · ${blocksAgo(height - l.createdHeight)}` : ''}
        </span>
      </div>
    </div>
  )
  return m ? <Link href={m.path}>{body}</Link> : body
}

function blocksAgo(blocks: number) {
  return blocks <= 0 ? 'this block' : blocks === 1 ? '1 block ago' : `${blocks} blocks ago`
}

function Flag({ icon, text, good }: { icon: React.ReactNode; text: string; good?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5', good ? 'border-bid/40 text-bid' : 'border-warn/40 text-warn')}>
      {icon}
      {text}
    </span>
  )
}
