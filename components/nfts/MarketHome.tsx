'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { How, SplitBar } from '@/components/earn/bits'
import { PageHeader, Pill, Segment, Shimmer, spotlight, Stats, WRAP } from '@/components/motion'
import { Section } from '@/components/portfolio/bits'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { compact } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import type { CollectionStats, NftItem, NftSale } from '@/lib/server/nfts'
import type { NodeNftCollection } from '@/lib/server/node'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { about, Empty, ItemTile, livePrice, Mosaic, qty, SalesList, useQrdxUsd } from './bits'
import { DeployMarket } from './DeployMarket'
import { ItemDialog } from './ItemDialog'
import { NftImage, shortAddr, useMetadata } from './NftMedia'

type Shown = NodeNftCollection & { stats: CollectionStats; samples: string[] }
interface Overview {
  market: string | null
  collections: Shown[]
  forSale: NftItem[]
  sales: NftSale[]
}
const FIRST = 8

/**
 * The NFT market: what is for sale now, the collections it comes from, what you own, and what sold.
 * Prices are what sellers set; nothing is estimated beyond the dollars beside them.
 */
export function MarketHome() {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const usd = useQrdxUsd()
  const data = useApi<Overview>(`${apiBase}/nfts`, 15_000)
  const mine = useApi<{ items: (NftItem & { marketApproved: boolean })[] }>(w.trader ? `${apiBase}/nfts/accounts/${w.trader}` : null, 15_000)
  const [open, setOpen] = useState<{ list: NftItem[]; at: number } | null>(null)
  const [sort, setSort] = useState<'new' | 'low' | 'high'>('new')
  const [all, setAll] = useState(false)
  const [allMine, setAllMine] = useState(false)
  const d = data.data
  const names = useMemo(() => new Map((d?.collections ?? []).map((c) => [c.collection.toLowerCase(), c.name])), [d])
  const selling = useMemo(() => {
    const list = d?.forSale ?? []
    if (sort === 'new') return list
    // Priced in another token: after the ones that can be compared.
    const v = (i: NftItem) => livePrice(i) ?? (sort === 'low' ? Infinity : -Infinity)
    return [...list].sort((a, b) => (sort === 'low' ? v(a) - v(b) : v(b) - v(a)))
  }, [d, sort])
  const collections = useMemo(() => [...(d?.collections ?? [])].sort((a, b) => Number(b.stats.volume) - Number(a.stats.volume) || b.stats.listed - a.stats.listed || b.supply - a.supply), [d])
  const art = useMemo(() => [...new Set([...(d?.forSale ?? []).map((i) => i.uri), ...(d?.collections ?? []).flatMap((c) => c.samples)])].filter(Boolean).slice(0, 24), [d])
  const owned = mine.data?.items ?? []
  const sum = (f: (c: Shown) => number) => (d?.collections ?? []).reduce((s, c) => s + f(c), 0)
  const cheapest = Math.min(...(d?.forSale ?? []).map((i) => livePrice(i) ?? Infinity))
  const name = (i: NftItem) => names.get(i.collection.toLowerCase()) ?? i.collection_name ?? ''

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`NFTs, ${network.name}`}
        title={[{ text: 'Own something' }, { text: 'singular', serif: true }]}
        text="Art and collectibles kept by the chain itself. The price you see is all you pay, and the person who made it gets a share of every sale."
        actions={
          <Pill href="/nfts/create" arrow>
            Create a collection
          </Pill>
        }
      >
        {art.length >= 6 && <Wall art={art} />}
        <Stats
          items={[
            { label: 'For sale', value: d ? String(d.forSale.length) : '—', sub: 'to buy right now' },
            { label: 'From', value: d ? (Number.isFinite(cheapest) ? `${qty(cheapest)} QRDX` : '—') : '—', sub: Number.isFinite(cheapest) ? about(cheapest, usd) : 'nothing priced in QRDX' },
            { label: 'Pieces', value: d ? sum((c) => c.supply).toLocaleString('en-US') : '—', sub: d ? `in ${collections.length} collection${collections.length === 1 ? '' : 's'}` : undefined },
            { label: 'Sold', value: d ? sum((c) => c.stats.sales).toLocaleString('en-US') : '—', sub: d ? (sum((c) => c.stats.sales) ? `for ${compact(sum((c) => Number(c.stats.volume)))} QRDX in all` : 'no sales yet') : undefined },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {d && !d.market && (
          <div className="mt-10">
            <DeployMarket onDeployed={data.refresh} />
          </div>
        )}

        {owned.length > 0 && (
          <Section title="Yours" text={`${owned.length === 1 ? 'One piece' : `${owned.length} pieces`} in this account${owned.some((i) => i.listing?.live) ? `, ${owned.filter((i) => i.listing?.live).length} of them for sale` : ''}. Open one to sell it, change its price or send it.`}>
            <Tiles items={allMine ? owned : owned.slice(0, 5)} name={name} usd={usd} small onOpen={(at) => setOpen({ list: owned, at })} />
            {owned.length > 5 && <More on={allMine} set={setAllMine} text={`Show all ${owned.length}`} />}
          </Section>
        )}

        <Section
          title="For sale now"
          text="Press a piece to see it properly, and to buy it."
          right={
            selling.length > 1 && (
              <Segment
                label="Order"
                value={sort}
                onChange={(v) => setSort(v)}
                options={[
                  { value: 'new', label: 'Newest' },
                  { value: 'low', label: 'Cheapest' },
                  { value: 'high', label: 'Dearest' },
                ]}
              />
            )
          }
        >
          {!d ? (
            data.error ? (
              <Empty title="The market could not be read">The {network.name} node did not answer. This page keeps asking.</Empty>
            ) : (
              <div className="grid grid-cols-2 gap-5 lg:grid-cols-4" aria-busy>
                {[0, 1, 2, 3].map((i) => (
                  <Shimmer key={i} className="aspect-square rounded-2xl" />
                ))}
              </div>
            )
          ) : selling.length === 0 ? (
            <Empty title="Nothing is for sale right now">{d.market ? 'Owners set the prices. When one lists a piece, it shows up here.' : `Selling opens once ${network.name} has its market contract.`}</Empty>
          ) : (
            <>
              <Tiles items={all ? selling : selling.slice(0, FIRST)} name={name} usd={usd} onOpen={(at) => setOpen({ list: selling, at })} />
              {selling.length > FIRST && <More on={all} set={setAll} text={`Show all ${selling.length}`} />}
            </>
          )}
        </Section>

        {d && (
          <Section title="Collections" text="Everything made by one person, under one name. Only its creator can add to it.">
            {collections.length === 0 ? (
              <Empty title={`No collections on ${network.name} yet`} action={<Pill href="/nfts/create">Create the first one</Pill>}>
                No contract to deploy: name it, then add pieces to it.
              </Empty>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {collections.map((c) => (
                  <CollectionCard key={c.collection} c={c} usd={usd} />
                ))}
              </div>
            )}
          </Section>
        )}

        {!!d?.sales.length && (
          <Section title="Latest sales">
            <SalesList sales={d.sales.slice(0, 12)} names={names} />
          </Section>
        )}

        <Section title="How buying works" text="No bids to place and no offers to wait for.">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <How title="The price is the price" text="The seller names it. You pay that, plus the network’s gas, and the piece is yours in the same block.">
              <span className="num text-[2.4rem] font-medium tracking-[-0.04em]">0.5 QRDX</span>
            </How>
            <How title="Creators share in it" text="Part of every sale goes to whoever made the piece. Each collection sets its own share, and you see it before you buy.">
              <SplitBar tall className="w-full self-center" label="An example sale" parts={[{ key: 's', label: 'Seller', value: 95, text: '95%', look: 'full' }, { key: 'c', label: 'Creator', value: 5, text: '5%', look: 'line' }]} />
            </How>
            <How title="It stays with its owner" text="Listing a piece does not hand it over. It stays in the seller’s account until the moment somebody pays.">
              <span className="relative grid h-24 w-24 place-items-center overflow-hidden rounded-2xl border">{art[0] ? <NftImage uri={art[0]} name="A piece" rounded="rounded-none" /> : <span className="h-10 w-10 rounded-full border-2 border-foreground" />}</span>
            </How>
          </div>
          {d?.market && (
            <p className="mt-6 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              The market is a contract without an owner: <span className="font-mono text-xs">{shortAddr(d.market)}</span> <ExplorerLink id={d.market} />
            </p>
          )}
        </Section>
      </div>
      {open && open.list[open.at] && (
        <ItemDialog
          collection={open.list[open.at].collection}
          tokenId={open.list[open.at].token_id}
          floor={d?.collections.find((c) => c.collection === open.list[open.at].collection)?.stats.floor ?? null}
          onClose={() => setOpen(null)}
          onChanged={() => (data.refresh(), mine.refresh())}
          onPrev={open.at > 0 ? () => setOpen({ ...open, at: open.at - 1 }) : undefined}
          onNext={open.at < open.list.length - 1 ? () => setOpen({ ...open, at: open.at + 1 }) : undefined}
        />
      )}
    </main>
  )
}

/** The market's own art, drifting past in two rows; it stops under the pointer, and stands still for reduced motion. */
function Wall({ art }: { art: string[] }) {
  const half = Math.ceil(art.length / 2)
  const rows = [art.slice(0, half), art.slice(half)]
  return (
    <div className="mb-9 space-y-2.5" aria-hidden>
      {rows.map((row, r) => {
        const run = Array.from({ length: Math.ceil(14 / Math.max(1, row.length)) }, () => row).flat()
        return (
          <div key={r} className="marquee marquee-fade overflow-hidden">
            <div className="animate-marquee flex w-max" style={{ ['--marquee-duration' as string]: `${run.length * 6}s`, animationDirection: r ? 'reverse' : undefined }}>
              {[...run, ...run].map((u, i) => (
                <span key={i} className="mr-2.5 block w-24 shrink-0 overflow-hidden rounded-xl border border-foreground/10 sm:w-32">
                  <NftImage uri={u} name="" rounded="rounded-none" />
                </span>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Tiles({ items, name, usd, small, onOpen }: { items: NftItem[]; name: (i: NftItem) => string; usd: number | null; small?: boolean; onOpen: (at: number) => void }) {
  return (
    <div className={cn('grid grid-cols-2 gap-x-4 gap-y-7 sm:gap-x-5', small ? 'sm:grid-cols-3 lg:grid-cols-5' : 'md:grid-cols-3 lg:grid-cols-4')}>
      {items.map((i, at) => (
        <ItemTile key={`${i.collection}:${i.token_id}`} item={i} collection={name(i)} usd={usd} onOpen={() => onOpen(at)} />
      ))}
    </div>
  )
}

function More({ on, set, text }: { on: boolean; set: (v: boolean) => void; text: string }) {
  return (
    <div className="mt-9 flex justify-center">
      <Pill variant="outline" onClick={() => set(!on)}>
        {on ? 'Show fewer' : text}
      </Pill>
    </div>
  )
}

function CollectionCard({ c, usd }: { c: Shown; usd: number | null }) {
  const meta = useMetadata(c.uri)
  const uris = c.samples.length ? c.samples : [c.uri]
  return (
    <Link href={`/nfts/${c.collection}`} onPointerMove={spotlight} className="spot group overflow-hidden rounded-2xl border bg-card transition-colors duration-300 hover:border-foreground/30">
      <Mosaic uris={uris} name={c.name} className="aspect-square" />
      <span className="block p-5">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-medium tracking-tight">{meta?.name ?? c.name}</span>
            <span className="block text-[13px] text-muted-foreground">
              by <span className="font-mono text-xs">{shortAddr(c.creator)}</span>
            </span>
          </span>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </span>
        <span className="num mt-5 flex items-end justify-between gap-4 border-t border-foreground/[0.07] pt-4 text-[13px]">
          <span>
            <span className="block text-xs text-muted-foreground">{c.stats.floor ? 'From' : 'Price'}</span>
            <span className="text-[15px] font-medium">{c.stats.floor ? `${qty(c.stats.floor)} QRDX` : c.non_transferable ? 'Cannot be sold' : 'None for sale'}</span>
            {c.stats.floor && usd && <span className="ml-2 text-xs text-muted-foreground">{about(c.stats.floor, usd)}</span>}
          </span>
          <span className="text-right text-muted-foreground">
            {c.stats.listed} of {c.supply.toLocaleString('en-US')} for sale
          </span>
        </span>
        <span aria-hidden className="mt-3 block h-1 overflow-hidden rounded-full bg-foreground/10">
          <span className="block h-full rounded-full bg-foreground" style={{ width: `${c.supply ? Math.min(100, (c.stats.listed / c.supply) * 100) : 0}%` }} />
        </span>
      </span>
    </Link>
  )
}
