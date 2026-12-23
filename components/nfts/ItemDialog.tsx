'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Chip, SplitBar, Submit, TextField, typedAmount } from '@/components/earn/bits'
import { Collapse, Disclosure, Segment, Shimmer } from '@/components/motion'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { dec } from '@/lib/decimal'
import { fixed, timeAgo } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { QRDX_CURRENCY, resolveUri, sameAccount, toBaseUnits } from '@/lib/nft-market'
import type { Currency, NftItem } from '@/lib/server/nfts'
import type { NodeNftCollection } from '@/lib/server/node'
import type { AccountResponse, ApiAsset } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { about, display, isQrdx, percentOf, qty, Steps, useQrdxUsd } from './bits'
import { NftImage, shortAddr, useMetadata } from './NftMedia'
import { useNftActions } from './useNftActions'

interface ItemResponse {
  market: string | null
  collection: NodeNftCollection
  item: NftItem
  mintedAt: number | null
  history: ({ kind: 'listed' | 'delisted' | 'sold'; block: number; time: number | null; tx: string; price?: string; seller?: string; buyer?: string; currency: Currency | null } & Record<string, unknown>)[]
}

const ADDRESS = /^0x(PQ[0-9a-fA-F]{64}|[0-9a-fA-F]{40})$/

/**
 * One NFT, looked at properly: the piece large, what it costs and where the money goes, and what has
 * happened to it. Buy it, or sell, re-price, take back or send your own. The arrow keys step through
 * the list it was opened from.
 */
export function ItemDialog({
  collection,
  tokenId,
  floor,
  onClose,
  onChanged,
  onPrev,
  onNext,
}: {
  collection: string
  tokenId: string
  /** The collection's cheapest QRDX listing, to price against. */
  floor?: string | null
  onClose: () => void
  onChanged: () => void
  onPrev?: () => void
  onNext?: () => void
}) {
  const { apiBase } = useNet()
  const data = useApi<ItemResponse>(`${apiBase}/nfts/${collection}/${tokenId}`, 15_000)
  // While the next piece loads, the one before it is still in hand: show neither as the other.
  const d = data.data && data.data.item.token_id === tokenId && data.data.item.collection.toLowerCase() === collection.toLowerCase() ? data.data : null
  const meta = useMetadata(d ? d.item.uri || d.collection.uri : null)
  const name = d?.item.name || meta?.name || (d ? `${d.collection.name} #${tokenId}` : `#${tokenId}`)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest?.('input, textarea, select, [role=radiogroup], [role=slider]')) return
      if (e.key === 'ArrowLeft') onPrev?.()
      if (e.key === 'ArrowRight') onNext?.()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onPrev, onNext])

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent hideClose className="block max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-5xl overflow-y-auto rounded-2xl p-0 sm:rounded-3xl">
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <DialogDescription className="sr-only">An NFT in {d?.collection.name ?? 'a collection'}</DialogDescription>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-popover/85 px-4 py-2.5 backdrop-blur sm:px-6">
          <span className="flex gap-1.5">
            <Round label="The piece before" onClick={onPrev} show={!!(onPrev || onNext)}>
              <ChevronLeft className="h-4 w-4" />
            </Round>
            <Round label="The next piece" onClick={onNext} show={!!(onPrev || onNext)}>
              <ChevronRight className="h-4 w-4" />
            </Round>
          </span>
          <DialogClose className="press grid h-9 w-9 place-items-center rounded-full border hover:border-foreground/40" aria-label="Close">
            <X className="h-4 w-4" />
          </DialogClose>
        </div>
        {!d ? (
          data.error ? (
            <p className="px-6 py-24 text-center text-sm text-muted-foreground">{data.error.message}</p>
          ) : (
            <div className="grid gap-8 p-4 sm:p-6 md:grid-cols-2" aria-busy>
              <Shimmer className="aspect-square rounded-2xl" />
              <div className="space-y-4 pt-2">
                <Shimmer className="h-4 w-32 rounded" />
                <Shimmer className="h-9 w-56 rounded" />
                <Shimmer className="h-40 rounded-2xl" />
              </div>
            </div>
          )
        ) : (
          // A form of its own for each piece: a price typed for one is never offered for another.
          <Piece key={`${collection}:${tokenId}`} d={d} name={name} floor={floor ?? null} onChanged={() => (data.refresh(), onChanged())} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Round({ label, onClick, show, children }: { label: string; onClick?: () => void; show: boolean; children: ReactNode }) {
  if (!show) return null
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={!onClick} className="press grid h-9 w-9 place-items-center rounded-full border hover:border-foreground/40 disabled:opacity-30">
      {children}
    </button>
  )
}

function Piece({ d, name, floor, onChanged }: { d: ItemResponse; name: string; floor: string | null; onChanged: () => void }) {
  const w = useWallet()
  const { item, collection: c } = d
  const meta = useMetadata(item.uri || c.uri)
  const mine = !!w.trader && sameAccount(item.owner, w.trader)
  const actions = useNftActions(d.market, onChanged)
  const file = resolveUri(item.uri)
  return (
    <div className="grid items-start gap-x-10 gap-y-7 p-4 sm:p-6 md:grid-cols-2 lg:p-8">
      <div className="md:sticky md:top-20">
        <NftImage uri={item.uri || c.uri} name={name} rounded="rounded-2xl" className="swap-in border border-foreground/10" />
      </div>
      <div className="min-w-0">
        <Link href={`/nfts/${c.collection}`} className="text-[13px] text-muted-foreground transition-colors hover:text-foreground">
          {c.name}
        </Link>
        <h2 className="mt-1 text-balance text-[1.9rem] font-medium leading-tight tracking-[-0.04em]">{name}</h2>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {mine ? (
            'You own it'
          ) : (
            <>
              Owned by <span className="font-mono text-xs">{shortAddr(item.owner)}</span>
            </>
          )}
          <ExplorerLink id={item.owner} />
        </p>
        {meta?.description && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{meta.description}</p>}

        <div className="mt-6">
          <Trade d={d} mine={mine} name={name} floor={floor} actions={actions} />
        </div>

        {!!meta?.attributes?.length && (
          <div className="mt-8">
            <h3 className="text-[15px] font-medium tracking-tight">What it has</h3>
            <dl className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-3">
              {meta.attributes.slice(0, 24).map((a, i) => (
                <div key={i} className="min-w-0 rounded-xl border px-3.5 py-2.5">
                  <dt className="truncate text-xs text-muted-foreground">{a.trait_type ?? 'Trait'}</dt>
                  <dd className="truncate text-sm font-medium" title={String(a.value ?? '')}>
                    {String(a.value ?? '')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className="mt-8">
          <h3 className="text-[15px] font-medium tracking-tight">What has happened to it</h3>
          <ol className="mt-4">
            {d.history.slice(0, 12).map((h) => (
              <Event key={`${h.tx}:${h.kind}`} time={h.time} block={h.block} tx={h.tx} strong={h.kind === 'sold'}>
                {h.kind === 'sold' ? 'Sold' : h.kind === 'listed' ? 'Put up for sale' : 'Taken off sale'}
                {h.price && h.currency && (
                  <span className="num">
                    {' '}
                    for {display(h.price, h.currency.decimals)} {h.currency.symbol}
                  </span>
                )}
              </Event>
            ))}
            <Event time={d.mintedAt} block={item.minted_height} last>
              Made
            </Event>
          </ol>
        </div>

        <div className="mt-6 border-t border-foreground/[0.07] pt-3">
          <Disclosure title="Details">
            <dl className="space-y-2 pb-1 text-[13px]">
              <Row k="Number">#{item.token_id}</Row>
              <Row k="Collection address">
                <span className="font-mono text-xs">{shortAddr(c.collection)}</span> <ExplorerLink id={c.collection} />
              </Row>
              <Row k="Creator’s share">{c.royalty_bps ? percentOf(c.royalty_bps) : 'None'}</Row>
              <Row k="Can its details change?">{c.update_authority ? 'Yes, by its creator' : 'No, never'}</Row>
              {file && /^https?:/.test(file) && (
                <Row k="Its file">
                  <a href={file} target="_blank" rel="noreferrer noopener" className="underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                    Open
                  </a>
                </Row>
              )}
            </dl>
          </Disclosure>
        </div>
      </div>
    </div>
  )
}

function Event({ time, block, tx, strong, last, children }: { time: number | null; block: number; tx?: string; strong?: boolean; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-5 last:pb-0">
      {!last && <span aria-hidden className="absolute bottom-0 left-[4.5px] top-3 w-px bg-foreground/15" />}
      <span aria-hidden className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border border-foreground', strong ? 'bg-foreground' : 'bg-popover')} />
      <p className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span>{children}</span>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground" title={`Block ${block.toLocaleString('en-US')}`}>
          {time ? timeAgo(time) : `block ${block.toLocaleString('en-US')}`} {tx && <ExplorerLink kind="tx" id={tx} />}
        </span>
      </p>
    </li>
  )
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="flex items-center gap-1.5">{children}</dd>
    </div>
  )
}

/** The price and what can be done about it, for whoever is looking: buy, sell, change, take back, send. */
function Trade({ d, mine, name, floor, actions }: { d: ItemResponse; mine: boolean; name: string; floor: string | null; actions: ReturnType<typeof useNftActions> }) {
  const w = useWallet()
  const { apiBase, network } = useNet()
  const usd = useQrdxUsd()
  const { item, collection: c } = d
  const listing = item.listing
  const account = useApi<{ items: (NftItem & { marketApproved: boolean })[] }>(mine && w.trader ? `${apiBase}/nfts/accounts/${w.trader}` : null, 15_000)
  const approved = account.data?.items.find((i) => i.collection === item.collection && i.token_id === item.token_id)?.marketApproved ?? false
  const purse = useApi<AccountResponse>(!mine && listing?.live && w.trader ? `${apiBase}/accounts/${w.trader}${isQrdx(listing.currency) ? '' : `?tokens=${listing.currency}`}` : null, 15_000)
  const have = listing ? (purse.data?.balances.find((b) => (isQrdx(listing.currency) ? b.asset.slug === 'qrdx' : b.asset.address?.toLowerCase() === listing.currency))?.balance ?? null) : null
  const [mode, setMode] = useState<'sell' | 'send' | null>(null)
  const [to, setTo] = useState('')
  const royalty = c.royalty_bps
  const live = !!listing?.live
  const nft = { ...item, name }

  if (!d.market) return <p className="rounded-2xl border border-dashed p-5 text-sm leading-relaxed text-muted-foreground">Buying and selling open once {network.name} has its market contract.</p>
  return (
    <div className="space-y-5 rounded-2xl border p-5">
      {listing && live ? (
        <>
          <div>
            <p className="text-[13px] text-muted-foreground">Price</p>
            <p className="num mt-0.5 flex flex-wrap items-baseline gap-x-3 text-[2rem] font-medium leading-tight tracking-[-0.04em]">
              {qty(listing.priceDisplay)} {listing.symbol}
              {isQrdx(listing.currency) && usd && <span className="text-sm font-normal tracking-normal text-muted-foreground">{about(listing.priceDisplay, usd)}</span>}
            </p>
          </div>
          <Money price={listing.price} decimals={listing.decimals} symbol={listing.symbol} royalty={royalty} mine={mine} />
        </>
      ) : (
        <div>
          <p className="text-[17px] font-medium tracking-tight">{listing ? 'Its listing no longer works' : 'Not for sale'}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {listing
              ? sameAccount(item.owner, listing.seller)
                ? 'The market is not allowed to move it any more, so nobody can buy it until its owner lists it again.'
                : 'Whoever listed it does not own it any more. Anyone can clear the old listing away.'
              : c.non_transferable
                ? 'It belongs to one account for good: it can never be sold or sent.'
                : mine
                  ? 'Name a price, and anyone can buy it at that price.'
                  : 'Its owner has not put a price on it.'}
          </p>
        </div>
      )}

      {!mine && live && listing && (
        <>
          {have !== null && dec(have) < dec(listing.priceDisplay) && (
            <p className="text-[13px] text-warn">
              You have {fixed(have, 4)} {listing.symbol}, which is not enough.
            </p>
          )}
          <Submit problem={null} busy={actions.busy} onClick={() => void actions.buy(nft, listing, listing.symbol)}>
            Buy for {qty(listing.priceDisplay)} {listing.symbol}
          </Submit>
        </>
      )}
      {!mine && listing && !live && w.trader && (
        <Button variant="outline" className="h-11 w-full" disabled={actions.busy || !w.rightNetwork} onClick={() => void actions.delist(nft)}>
          Clear the old listing
        </Button>
      )}

      {mine && !c.non_transferable && (
        <div>
          <div className="flex flex-wrap gap-2">
            <Chip active={mode === 'sell'} disabled={actions.busy} onClick={() => setMode(mode === 'sell' ? null : 'sell')}>
              {listing ? 'Change the price' : 'Sell it'}
            </Chip>
            {listing && (
              <Chip disabled={actions.busy} onClick={() => void actions.delist(nft)}>
                Take it off sale
              </Chip>
            )}
            <Chip active={mode === 'send'} disabled={actions.busy} onClick={() => setMode(mode === 'send' ? null : 'send')}>
              Send it
            </Chip>
          </div>
          <Collapse open={mode === 'sell'}>
            <Sell item={item} name={name} royalty={royalty} floor={floor} approved={approved} actions={actions} usd={usd} />
          </Collapse>
          <Collapse open={mode === 'send'}>
            <div className="space-y-3 pt-4">
              <TextField mono id="nft-to" label="Send to" value={to} onChange={(v) => setTo(v.trim())} placeholder="0xPQ… or 0x…" bad={!!to && !ADDRESS.test(to)} note={`This cannot be undone${listing ? ', and it ends the listing' : ''}.`} />
              <Submit problem={ADDRESS.test(to) ? null : 'Enter who gets it'} busy={actions.busy} onClick={() => void actions.transfer(nft, to)}>
                Send {name}
              </Submit>
            </div>
          </Collapse>
        </div>
      )}
      <Steps steps={actions.steps} />
    </div>
  )
}

/** Where the money of a sale goes. */
function Money({ price, decimals, symbol, royalty, mine }: { price: string; decimals: number; symbol: string; royalty: number; mine?: boolean }) {
  const units = BigInt(price)
  const cut = (units * BigInt(royalty)) / 10_000n
  return (
    <SplitBar
      label="Where the money goes"
      parts={[
        { key: 'seller', label: mine ? 'You get' : 'The seller gets', value: 10_000 - royalty, text: `${display((units - cut).toString(), decimals)} ${symbol}`, look: 'full' },
        ...(royalty ? [{ key: 'creator', label: `Its creator, ${percentOf(royalty)}`, value: royalty, text: `${display(cut.toString(), decimals)} ${symbol}`, look: 'line' as const }] : []),
      ]}
    />
  )
}

function Sell({ item, name, royalty, floor, approved, actions, usd }: { item: NftItem; name: string; royalty: number; floor: string | null; approved: boolean; actions: ReturnType<typeof useNftActions>; usd: number | null }) {
  const { apiBase } = useNet()
  const assets = useApi<{ assets: ApiAsset[] }>(`${apiBase}/assets`, 300_000)
  const currencies = useMemo(
    () => [{ address: QRDX_CURRENCY, symbol: 'QRDX', decimals: 18 }, ...(assets.data?.assets ?? []).filter((a) => a.address && a.address !== 'QRDX' && a.listed).map((a) => ({ address: a.address!.toLowerCase(), symbol: a.symbol, decimals: a.decimals }))],
    [assets.data]
  )
  const [cur, setCur] = useState(item.listing?.currency ?? QRDX_CURRENCY)
  const [price, setPrice] = useState('')
  const c = currencies.find((x) => x.address === cur) ?? currencies[0]
  const { units, bad } = (() => {
    if (!price) return { units: null, bad: null }
    try {
      const u = toBaseUnits(price, c.decimals)
      return u === 0n ? { units: null, bad: 'The price must be above zero' } : { units: u, bad: null }
    } catch (e) {
      return { units: null, bad: (e as Error).message }
    }
  })()
  const near = floor && isQrdx(c.address) ? [['The cheapest', 1], ['A tenth more', 1.1], ['Half as much again', 1.5]] as const : []
  const at = (k: number) => String(Number((Number(floor) * k).toPrecision(4)))
  return (
    <div className="space-y-4 pt-4">
      <TextField
        id="nft-price"
        label="Your price"
        value={price}
        onChange={(v) => setPrice(typedAmount(v))}
        inputMode="decimal"
        placeholder="0.0"
        bad={!!bad}
        note={bad ?? (price && isQrdx(c.address) ? about(price, usd) : undefined)}
        right={currencies.length > 1 ? <Segment label="Priced in" value={c.address} onChange={(v) => setCur(v)} options={currencies.slice(0, 4).map((x) => ({ value: x.address, label: x.symbol }))} /> : <span className="text-sm font-medium">{c.symbol}</span>}
      />
      {near.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {near.map(([label, k]) => (
            <Chip key={label} active={price === at(k)} onClick={() => setPrice(at(k))}>
              {label}, {at(k)}
            </Chip>
          ))}
        </div>
      )}
      {units && <Money price={units.toString()} decimals={c.decimals} symbol={c.symbol} royalty={royalty} mine />}
      {!approved && <p className="text-[13px] leading-relaxed text-muted-foreground">Two signatures this first time: one lets the market move pieces of this collection, only ever when one sells.</p>}
      <Submit problem={units ? null : (bad ?? 'Enter a price')} busy={actions.busy} onClick={() => units && void actions.list({ ...item, name }, c.address, units, approved)}>
        {item.listing ? 'Change the price' : 'Put it up for sale'}
      </Submit>
    </div>
  )
}
