'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Grid2x2, Grid3x3, Search, X } from 'lucide-react'
import { Chip, SplitBar } from '@/components/earn/bits'
import { Collapse, PageHeader, Pill, Segment, Shimmer, Stats, WRAP } from '@/components/motion'
import { DotMap } from '@/components/portfolio/DotMap'
import { Mark, Section } from '@/components/portfolio/bits'
import type { Part } from '@/components/portfolio/usePortfolio'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { ApiRequestError, useApi } from '@/lib/hooks/useApi'
import { resolveUri, sameAccount } from '@/lib/nft-market'
import type { CollectionStats, NftItem, NftSale } from '@/lib/server/nfts'
import type { NodeNftCollection } from '@/lib/server/node'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { about, Empty, ItemTile, livePrice, percentOf, PriceLadder, qty, SalesList, SalesPlot, useQrdxUsd } from './bits'
import { ItemDialog } from './ItemDialog'
import { MintPanel } from './MintPanel'
import { loadMetadata, NftImage, shortAddr, useMetadata } from './NftMedia'

interface CollectionResponse {
  market: string | null
  collection: NodeNftCollection
  items: NftItem[]
  truncated: boolean
  stats: CollectionStats
  sales: NftSale[]
}

type Filter = 'all' | 'listed' | 'mine'
type Sort = 'price' | 'id' | 'recent'
const PAGE = 40

/** One collection: what is for sale and at what price, every piece (find, filter, sort), who owns them, and what sold; ?item=ID opens one. */
export function CollectionView({ address }: { address: string }) {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const usd = useQrdxUsd()
  const router = useRouter()
  const params = useSearchParams()
  const data = useApi<CollectionResponse>(`${apiBase}/nfts/${address}`, 15_000)
  const d = data.data
  const meta = useMetadata(d?.collection.uri)
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('price')
  const [dense, setDense] = useState<'large' | 'small'>('large')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const traits = useTraits(d?.items)
  const openId = params.get('item')
  const open = (id: string | null) => router.replace(id ? `/nfts/${address}?item=${id}` : `/nfts/${address}`, { scroll: false })

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    // "#7" is that one piece; "7" is every piece with a 7 in its name.
    const found = (i: NftItem) => (needle.startsWith('#') ? i.token_id === needle.slice(1).trim() : i.token_id === needle || (i.name ?? '').toLowerCase().includes(needle))
    const list = (d?.items ?? []).filter(
      (i) =>
        (filter === 'listed' ? i.listing?.live : filter === 'mine' ? w.trader && sameAccount(i.owner, w.trader) : true) &&
        (!needle || needle === '#' || found(i)) &&
        traits.keep(i)
    )
    // For sale in QRDX first, then in another token, then the rest.
    const rank = (i: NftItem) => livePrice(i) ?? (i.listing?.live ? 1e30 : Infinity)
    const byId = (a: NftItem, b: NftItem) => Number(a.token_id) - Number(b.token_id)
    return [...list].sort((a, b) => {
      if (sort === 'recent') return b.minted_height - a.minted_height || byId(b, a)
      if (sort === 'price') {
        const [x, y] = [rank(a), rank(b)]
        return x === y ? byId(a, b) : x - y
      }
      return byId(a, b)
    })
  }, [d, filter, sort, q, w.trader, traits])

  const c = d?.collection
  const selling = useMemo(() => (d?.items ?? []).filter((i) => livePrice(i) !== null), [d])
  const owners = useMemo(() => ownersOf(d?.items ?? [], w.trader), [d, w.trader])
  const at = items.findIndex((i) => i.token_id === openId)

  const missing = data.error instanceof ApiRequestError && ['not_found', 'bad_request'].includes(data.error.code)
  if (!d || !c)
    return (
      <main>
        <PageHeader back={{ href: '/nfts', label: 'NFT market' }} title={[{ text: missing ? 'No such collection' : 'A collection' }]} text={missing ? 'There is no NFT collection at this address on this network.' : data.error ? `The ${network.name} node did not answer. This page keeps asking.` : 'Reading it from the chain.'} />
        {!missing && (
          <div className={cn(WRAP, 'mt-14 grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4')} aria-busy>
            {[0, 1, 2, 3].map((i) => (
              <Shimmer key={i} className="aspect-square rounded-2xl" />
            ))}
          </div>
        )}
      </main>
    )
  const site = resolveUri(meta?.external_url)
  const canMint = !!w.trader && sameAccount(c.mint_authority, w.trader)
  const change = (f: () => void) => (f(), setShown(PAGE))

  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/nfts', label: 'NFT market' }}
        badge={
          <span className="block w-24 overflow-hidden rounded-2xl border border-foreground/10 sm:w-32">
            <NftImage uri={c.uri} name={c.name} rounded="rounded-none" />
          </span>
        }
        title={[{ text: meta?.name ?? c.name }]}
        text={
          <>
            {meta?.description && <span className="mb-3 block whitespace-pre-line">{meta.description}</span>}
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <span className="inline-flex items-center gap-1.5">
                By <span className="font-mono text-xs">{shortAddr(c.creator)}</span> <ExplorerLink id={c.creator} />
              </span>
              <span className="inline-flex items-center gap-1.5">
                Collection <span className="font-mono text-xs">{shortAddr(c.collection)}</span> <ExplorerLink id={c.collection} />
              </span>
              {site && (
                <a href={site} target="_blank" rel="noreferrer noopener" className="text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                  Website
                </a>
              )}
            </span>
          </>
        }
      >
        <Stats
          items={[
            { label: 'From', value: d.stats.floor ? `${qty(d.stats.floor)} QRDX` : '—', sub: d.stats.floor ? (about(d.stats.floor, usd) ?? 'the cheapest for sale') : 'none for sale' },
            { label: 'For sale', value: String(d.stats.listed), sub: `of ${c.supply.toLocaleString('en-US')}` },
            { label: 'Owners', value: d.stats.owners != null ? d.stats.owners.toLocaleString('en-US') : '—', sub: d.stats.owners === 1 ? 'one account has them all' : 'different accounts' },
            { label: 'Sold', value: d.stats.sales.toLocaleString('en-US'), sub: d.stats.sales ? `for ${qty(d.stats.volume)} QRDX in all` : 'no sales yet' },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {canMint && <MintPanel collection={c} onMinted={data.refresh} />}

        {selling.length > 1 && (
          <Section title="Every price at a glance" text="Each piece for sale, standing at what it costs. Press one to open it.">
            <PriceLadder items={selling} usd={usd} onOpen={(i) => open(i.token_id)} />
          </Section>
        )}

        <Section title="All the pieces" text={d.truncated ? `It is a large one: ${d.items.length.toLocaleString('en-US')} of ${c.supply.toLocaleString('en-US')} are shown here.` : undefined}>
          {d.items.length === 0 ? (
            <Empty title="Nothing in it yet">{canMint ? 'Add the first piece above.' : 'Its creator has not made any pieces yet.'}</Empty>
          ) : (
            <>
              <div className="mb-7 flex flex-wrap items-center gap-2.5">
                <label className="field flex h-9 items-center gap-2 rounded-full px-3.5">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => change(() => setQ(e.target.value))} placeholder="Name or number" aria-label="Find a piece by name or number" className="w-28 bg-transparent text-[13px]" />
                </label>
                <Segment
                  label="Show"
                  value={filter}
                  onChange={(v) => change(() => setFilter(v))}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'listed', label: 'For sale' },
                    ...(w.trader ? [{ value: 'mine' as const, label: 'Yours' }] : []),
                  ]}
                />
                <Segment
                  label="Order"
                  value={sort}
                  onChange={(v) => change(() => setSort(v))}
                  options={[
                    { value: 'price', label: 'Cheapest' },
                    { value: 'id', label: 'By number' },
                    { value: 'recent', label: 'Newest' },
                  ]}
                />
                {traits.has && (
                  <Chip active={traits.open} onClick={() => traits.setOpen(!traits.open)}>
                    Traits{traits.picked.length ? `, ${traits.picked.length}` : ''}
                  </Chip>
                )}
                <span className="ml-auto flex items-center gap-3">
                  <span className="num text-[13px] text-muted-foreground" aria-live="polite">
                    {items.length.toLocaleString('en-US')} {items.length === 1 ? 'piece' : 'pieces'}
                  </span>
                  <Segment
                    label="Size"
                    value={dense}
                    onChange={(v) => setDense(v)}
                    options={[
                      { value: 'large', label: <Grid2x2 className="h-3.5 w-3.5" aria-label="Large" /> },
                      { value: 'small', label: <Grid3x3 className="h-3.5 w-3.5" aria-label="Small" /> },
                    ]}
                  />
                </span>
              </div>
              <Collapse open={traits.open}>
                <div className="mb-8 space-y-4 rounded-2xl border p-5">
                  {traits.loading ? (
                    <p className="text-[13px] text-muted-foreground">Reading what each piece has…</p>
                  ) : (
                    traits.groups.map(([type, values]) => (
                      <div key={type} className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-6">
                        <p className="w-32 shrink-0 truncate text-[13px] text-muted-foreground">{type}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {values.slice(0, 24).map(([v, n]) => (
                            <Chip key={v} active={traits.picked.includes(`${type}\n${v}`)} onClick={() => change(() => traits.toggle(`${type}\n${v}`))}>
                              {v} <span className="num opacity-60">{n}</span>
                            </Chip>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                  {traits.picked.length > 0 && (
                    <button type="button" onClick={() => change(traits.clear)} className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
                      <X className="h-3.5 w-3.5" /> Clear
                    </button>
                  )}
                </div>
              </Collapse>
              {items.length === 0 ? (
                <Empty title={q || traits.picked.length ? 'No piece like that' : filter === 'listed' ? 'None of them is for sale right now' : 'You own none of these'} action={<Pill variant="outline" onClick={() => change(() => (setQ(''), setFilter('all'), traits.clear()))}>Show all</Pill>} />
              ) : (
                <div className={cn('grid gap-x-4', dense === 'small' ? 'grid-cols-3 gap-y-5 sm:grid-cols-5 lg:grid-cols-8' : 'grid-cols-2 gap-y-7 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4')}>
                  {items.slice(0, shown).map((i) => (
                    <ItemTile key={i.token_id} item={i} usd={usd} small={dense === 'small'} onOpen={() => open(i.token_id)} />
                  ))}
                </div>
              )}
              {items.length > shown && (
                <div className="mt-9 flex justify-center">
                  <Pill variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                    Show {Math.min(PAGE, items.length - shown)} more
                  </Pill>
                </div>
              )}
            </>
          )}
        </Section>

        {owners.length > 1 && <Owners parts={owners} total={d.items.length} />}

        {d.sales.length > 0 && (
          <Section title="What they sold for" text="Every sale through the market, oldest on the left.">
            <SalesPlot sales={d.sales} usd={usd} />
            <SalesList sales={d.sales.slice(0, 20)} names={new Map([[c.collection.toLowerCase(), c.name]])} />
          </Section>
        )}

        <Section title="Good to know" text="Set by its creator, and held to by the chain.">
          <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2">
            <Know q="Can more be made?" a={!c.mint_authority ? 'No, never' : c.max_supply ? `Up to ${c.max_supply.toLocaleString('en-US')}` : 'Yes, without a limit'}>
              {!c.mint_authority ? 'Nobody can add to it any more.' : c.max_supply ? `${c.minted.toLocaleString('en-US')} made so far, by its creator only.` : 'Only its creator can add to it.'}
            </Know>
            <Know q="Can the pictures change?" a={c.update_authority ? 'Yes, by its creator' : 'No, never'}>
              {c.update_authority ? 'Names, pictures and descriptions can still be edited.' : 'What you buy stays as it is.'}
            </Know>
            <Know q="Who is paid when one sells?" a={c.non_transferable ? 'They cannot be sold' : c.royalty_bps ? `${percentOf(c.royalty_bps)} goes to its creator` : 'All of it goes to the seller'}>
              {!c.non_transferable && c.royalty_bps > 0 ? (
                <SplitBar className="mt-1" label="Who is paid" parts={[{ key: 's', label: 'Seller', value: 10_000 - c.royalty_bps, text: percentOf(10_000 - c.royalty_bps), look: 'full' }, { key: 'c', label: 'Creator', value: c.royalty_bps, text: percentOf(c.royalty_bps), look: 'line' }]} />
              ) : c.non_transferable ? (
                'Each stays with whoever got it first.'
              ) : (
                'Its creator takes no share.'
              )}
            </Know>
            <Know q="Is it really theirs?" a="Check the address">
              Anyone can use any name. On {network.name}, this one is
              <span className="mt-1 block break-all font-mono text-xs text-foreground">{c.collection}</span>
            </Know>
          </dl>
        </Section>
      </div>
      {openId && /^\d+$/.test(openId) && (
        <ItemDialog
          collection={c.collection}
          tokenId={openId}
          floor={d.stats.floor}
          onClose={() => open(null)}
          onChanged={data.refresh}
          onPrev={at > 0 ? () => open(items[at - 1].token_id) : undefined}
          onNext={at >= 0 && at < items.length - 1 ? () => open(items[at + 1].token_id) : undefined}
        />
      )}
    </main>
  )
}

function Know({ q, a, children }: { q: string; a: string; children: React.ReactNode }) {
  return (
    <div className="bg-card p-5 sm:p-6">
      <dt className="text-[13px] text-muted-foreground">{q}</dt>
      <dd className="mt-1">
        <span className="block text-[17px] font-medium tracking-tight">{a}</span>
        <span className="mt-1.5 block text-[13px] leading-relaxed text-muted-foreground">{children}</span>
      </dd>
    </div>
  )
}

/** How many pieces each account has, most first; past four, the rest together. */
function ownersOf(items: NftItem[], me: string | null): Part[] {
  const by = new Map<string, { owner: string; n: number }>()
  for (const i of items) {
    const o = by.get(i.ownerId) ?? { owner: i.owner, n: 0 }
    by.set(i.ownerId, { ...o, n: o.n + 1 })
  }
  const list = [...by.entries()].sort((a, b) => b[1].n - a[1].n).map(([key, o]) => ({ key, label: me && sameAccount(o.owner, me) ? 'You' : shortAddr(o.owner), usd: o.n }))
  return list.length <= 5 ? list : [...list.slice(0, 4), { key: '#rest', label: `${list.length - 4} other accounts`, usd: list.slice(4).reduce((s, o) => s + o.usd, 0) }]
}

function Owners({ parts, total }: { parts: Part[]; total: number }) {
  const [active, setActive] = useState<string | null>(null)
  return (
    <Section title="Who owns them" text="All of the collection, by who holds it.">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <DotMap parts={parts} total={total} active={active} onActive={setActive} label="Who owns the collection" />
        <ul>
          {parts.map((p, i) => (
            <li key={p.key} onPointerEnter={() => setActive(p.key)} onPointerLeave={() => setActive(null)} className={cn('flex items-center gap-3 rounded-xl px-3 py-3 transition-[background-color,opacity] duration-300', active === p.key && 'bg-foreground/[0.05]', active && active !== p.key && 'opacity-45')}>
              <Mark i={i} className="h-4 w-4 shrink-0" />
              <span className={cn('flex-1 truncate text-[15px]', p.label.startsWith('0x') ? 'font-mono text-[13px]' : 'font-medium tracking-tight')}>{p.label}</span>
              <span className="num text-[15px] font-medium">{p.usd.toLocaleString('en-US')}</span>
              <span className="num w-12 text-right text-[13px] text-muted-foreground">{Math.round((p.usd / total) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

/** Past this many pieces their files are not all read just to filter by trait. */
const TRAIT_ITEMS = 500

/**
 * The traits of a collection's pieces, from their metadata. Whether there are any is asked of the
 * first piece; the rest are read when the filter is opened, eight at a time.
 */
function useTraits(items: NftItem[] | undefined) {
  const first = useMetadata(items?.[0]?.uri)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [of, setOf] = useState<Map<string, string[]> | null>(null)
  const has = !!first?.attributes?.length && !!items && items.length <= TRAIT_ITEMS
  const key = items?.map((i) => `${i.token_id}:${i.uri}`).join('|')
  useEffect(() => {
    if (!open || !items) return
    let live = true
    const queue = [...items]
    const found = new Map<string, string[]>()
    void Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let i = queue.shift(); i && live; i = queue.shift()) {
          const m = await loadMetadata(i.uri)
          found.set(i.token_id, (m?.attributes ?? []).map((a) => `${a.trait_type ?? 'Trait'}\n${String(a.value ?? '')}`))
        }
      })
    ).then(() => live && setOf(found))
    return () => {
      live = false
    }
  }, [open, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const groups = new Map<string, Map<string, number>>()
    for (const list of of?.values() ?? [])
      for (const t of list) {
        const [type, v] = t.split('\n')
        const g = groups.get(type) ?? new Map<string, number>()
        g.set(v, (g.get(v) ?? 0) + 1)
        groups.set(type, g)
      }
    return {
      has,
      open,
      setOpen,
      loading: open && !of,
      picked,
      groups: [...groups].map(([type, vs]) => [type, [...vs].sort((a, b) => a[1] - b[1])] as const),
      toggle: (t: string) => setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t])),
      clear: () => setPicked([]),
      /** Within a trait, any of the picked values; across traits, all of them. */
      keep: (i: NftItem) => {
        if (!picked.length || !of) return true
        const mine = of.get(i.token_id) ?? []
        const types = [...new Set(picked.map((p) => p.split('\n')[0]))]
        return types.every((type) => picked.some((p) => p.startsWith(`${type}\n`) && mine.includes(p)))
      },
    }
  }, [has, open, picked, of])
}
