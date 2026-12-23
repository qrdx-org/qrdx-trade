'use client'

import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import { SendError, useSend } from '@/components/earn/bits'
import { Collapse, Slider } from '@/components/motion'
import { Fact, positionRange, RangeRail } from '@/components/portfolio/bits'
import { PairBadge } from '@/components/trade/TokenBadge'
import { Button } from '@/components/ui/button'
import { dec, div, mul, round, str } from '@/lib/decimal'
import { size as fmtSize } from '@/lib/format'
import { dollars } from '@/lib/portfolio'
import type { ApiAsset, LpPosition } from '@/lib/types'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

export interface PairMarket {
  base: ApiAsset
  quote: ApiAsset
  inverted: boolean
}

/** `percent` of an amount, exactly. */
const part = (x: string, percent: number) => str(div(mul(dec(x), dec(percent)), dec(100)))

/**
 * One of your positions: where it earns, what is in it, what it has earned, and taking either out.
 * With `link`, it is on a list and leads to its pool.
 */
export function PositionCard({ pos, market, now, usd, link = false }: { pos: LpPosition; market: PairMarket; now: string | null; usd: (base: string, quote: string) => number | null; link?: boolean }) {
  const w = useWallet()
  const { send, busy, error, clear } = useSend()
  const [open, setOpen] = useState(false)
  const [percent, setPercent] = useState(100)
  const { base, quote, inverted } = market
  const [b, q, fb, fq] = inverted ? [pos.amount1, pos.amount0, pos.fees1, pos.fees0] : [pos.amount0, pos.amount1, pos.fees0, pos.fees1]
  const earned = Number(fb) > 0 || Number(fq) > 0
  const [worth, fees] = [usd(b, q), usd(fb, fq)]
  const name = `${base.symbol}/${quote.symbol}`
  const params = { pool_id: pos.pool_id, position_id: pos.position_id }
  const collect = () => send('collect', 'REMOVE_LIQUIDITY', { ...params, amount: '0' }, `Collect fees from ${name}`)
  const remove = async () => {
    // All of it: no amount, so nothing is left behind by rounding.
    const all = percent >= 100
    const ok = await send('remove', 'REMOVE_LIQUIDITY', all ? params : { ...params, amount: round(part(pos.liquidity, percent), 18, 'down') }, `Take ${percent}% out of ${name}`)
    if (ok) setOpen(false)
  }
  const head = (
    <span className="flex min-w-0 items-center gap-3">
      {link && <PairBadge base={base} quote={quote} size="lg" />}
      <span className="min-w-0">
        <span className="flex items-center gap-1 text-[15px] font-medium tracking-tight sm:text-[17px]">
          <span className="truncate">{link ? name : pos.in_range ? 'Earning fees' : 'Out of range'}</span>
          {link && <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />}
        </span>
        <span className={cn('block text-[13px]', !link ? 'text-muted-foreground' : pos.in_range ? 'text-bid' : 'text-warn')}>
          {link ? (pos.in_range ? 'Earning fees' : 'Out of range') : pos.in_range ? 'The price is inside its range' : 'It earns again when the price comes back'}
        </span>
      </span>
    </span>
  )
  return (
    <article className="flex flex-col rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        {link ? (
          <Link href={`/pools/${pos.pool_id}`} className="group min-w-0">
            {head}
          </Link>
        ) : (
          <span className="flex min-w-0 items-start gap-2.5">
            <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', pos.in_range ? 'bg-bid' : 'bg-warn')} />
            {head}
          </span>
        )}
        <span className="num shrink-0 text-[17px] font-medium tracking-[-0.02em] sm:text-xl">{worth === null ? '' : dollars(worth)}</span>
      </div>
      <div className="mt-8">
        <RangeRail {...positionRange(pos, inverted)} now={now} inRange={pos.in_range} />
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-foreground/[0.07] pt-5">
        <Fact k="In the pool">
          {fmtSize(b)} {base.symbol}
          <span className="block">
            {fmtSize(q)} {quote.symbol}
          </span>
        </Fact>
        <Fact k={<>Fees to collect{fees !== null && `, ${dollars(fees)}`}</>}>
          <span className={cn(earned && 'text-bid')}>
            {fmtSize(fb)} {base.symbol}
            <span className="block">
              {fmtSize(fq)} {quote.symbol}
            </span>
          </span>
        </Fact>
      </dl>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-9 rounded-full px-4 text-[13px]" disabled={!earned || busy !== null || !w.rightNetwork} onClick={() => void collect()}>
          {busy === 'collect' ? 'Confirm in wallet…' : earned ? 'Collect fees' : 'No fees yet'}
        </Button>
        <Button size="sm" variant="ghost" className="h-9 rounded-full px-4 text-[13px]" aria-expanded={open} onClick={() => (clear(), setOpen(!open))}>
          {open ? 'Keep it' : 'Take out'}
        </Button>
      </div>
      <Collapse open={open}>
        <div className="mt-5 rounded-xl border bg-background/40 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">How much to take out</p>
            <p className="num text-xl font-medium tracking-[-0.02em]">{percent}%</p>
          </div>
          <div className="mt-3">
            <Slider value={percent} min={1} max={100} marks={[25, 50, 75, 100]} onChange={setPercent} label="Part of the position to take out" format={(v) => `${v}%`} />
          </div>
          <p className="num mt-4 text-[13px] leading-relaxed">
            <span className="text-muted-foreground">You get about</span> {fmtSize(str(dec(part(b, percent)) + dec(fb)))} {base.symbol} <span className="text-muted-foreground">and</span> {fmtSize(str(dec(part(q, percent)) + dec(fq)))} {quote.symbol}
            <span className="block text-xs text-muted-foreground">With all of its fees, at the price when the block takes it.</span>
          </p>
          <Button className="mt-4 h-10 w-full" disabled={busy !== null || !w.rightNetwork} onClick={() => void remove()}>
            {busy === 'remove' ? 'Confirm in wallet…' : percent >= 100 ? 'Take everything out' : `Take ${percent}% out`}
          </Button>
        </div>
      </Collapse>
      <SendError text={error} />
    </article>
  )
}
