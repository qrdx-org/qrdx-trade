'use client'

import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Disclosure, Nothing, Pill, Segment, Shimmer } from '@/components/motion'
import { TradeLine, useTrades } from '@/components/portfolio/Activity'
import { Section, toneOf } from '@/components/portfolio/bits'
import { DotMap, grouped, PartList } from '@/components/portfolio/DotMap'
import { openCount, PerpCard, SpotCard, spotHeld } from '@/components/portfolio/Open'
import { PnlCurve, type CurvePoint } from '@/components/portfolio/PnlCurve'
import type { Part, PortfolioData } from '@/components/portfolio/usePortfolio'
import type { View } from '@/components/portfolio/Portfolio'
import { dollars, pnlCurve, RANGES, type RangeId } from '@/lib/portfolio'
import type { AccountResponse, PnlResponse } from '@/lib/types'
import { cn } from '@/lib/utils'

/** What an account is, how it has done, what is open and what it did last: a screen of each, and the way to the rest. */
export function Overview({ address, account, data, own, history, go }: { address: string; account: AccountResponse | null; data: PortfolioData; own: boolean; history: boolean; go: (v: View) => void }) {
  const { pnl, value } = data
  const p = pnl.data
  return (
    <>
      <PnlPanel pnl={p} error={pnl.error?.message ?? null} own={own} />
      <Owned value={value} loaded={value.ready} own={own} go={go} />
      <OpenNow account={account} pnl={p} own={own} go={go} />
      {history && !!p?.totals.trades && <Latest address={address} go={go} />}
    </>
  )
}

function More({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
      {children} <ArrowRight className="h-3.5 w-3.5 transition-transform duration-500 ease-out-expo group-hover:translate-x-0.5" />
    </button>
  )
}

function PnlPanel({ pnl, error, own }: { pnl: PnlResponse | null; error: string | null; own: boolean }) {
  const [range, setRange] = useState<RangeId>('all')
  const [point, setPoint] = useState<CurvePoint | null>(null)
  const curve = useMemo(() => (pnl ? pnlCurve(pnl, range) : null), [pnl, range])
  const r = RANGES.find((x) => x.id === range)!
  const v = point?.v ?? curve?.end ?? 0
  const none = !!pnl && !pnl.totals.trades && !pnl.markets.length
  return (
    <section className="mt-12 sm:mt-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <h2 className="text-sm text-muted-foreground">Profit and loss</h2>
          <p className={cn('num money mt-1 text-[2rem] font-medium leading-none tracking-[-0.04em] sm:text-[2.6rem]', curve ? toneOf(v) : 'text-muted-foreground')}>{curve && !none ? dollars(v, true) : '—'}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {point && !point.now ? `by ${new Date(point.t * 1000).toLocaleString([], { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : r.words}
          </p>
        </div>
        <Segment size="md" label="Time range" value={range} onChange={(x) => (setRange(x as RangeId), setPoint(null))} options={RANGES.map((x) => ({ value: x.id, label: x.label }))} />
      </div>
      {none ? (
        <div className="rounded-2xl border border-dashed">
          <Nothing title={own ? 'Your line starts with your first trade' : 'No trades yet'} action={own && <Pill href="/trade" arrow>Find a market</Pill>}>
            {own ? 'Buy or sell on any market, and what it made or lost is drawn here from then on.' : 'When this account trades, what it made or lost is drawn here.'}
          </Nothing>
        </div>
      ) : curve ? (
        <PnlCurve key={range} curve={curve} onPoint={setPoint} />
      ) : error ? (
        <div className="rounded-2xl border border-dashed">
          <Nothing title="Could not read the trades">{error}</Nothing>
        </div>
      ) : (
        <Shimmer className="h-[280px] w-full rounded-2xl sm:h-[400px]" />
      )}
      {curve && !none && (
        <div className="mt-4 max-w-2xl">
          <div className="mb-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <span className="h-0.5 w-4 rounded-full bg-foreground" /> After each trade
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-4 border-t-2 border-dotted border-foreground/60" /> To now
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="relative h-3 w-2">
                <span className="absolute left-0 top-0 h-1.5 w-0.5 rounded-full bg-bid" />
                <span className="absolute bottom-0 right-0 h-1.5 w-0.5 rounded-full bg-ask" />
              </span>
              Buys above, sells below
            </span>
          </div>
          <Disclosure title="How this is worked out">
            <p className="max-w-xl pb-1 text-[13px] leading-relaxed text-muted-foreground">
              The line is what trades have settled plus what was still open, priced at that trade. The dots lead to now, with everything open at today’s price. Spot uses the average price paid per market; selling coins held
              from before counts against having kept them. Perps are as the exchange settled them. Dollars are at today’s prices, from public exchanges or this network’s pools.
              {pnl?.window.truncated && ' Trades older than the node still lists are left out.'}
              {!!pnl?.totals.unpriced.length && ` Left out, with no dollar price: ${pnl.totals.unpriced.join(', ')}.`}
            </p>
          </Disclosure>
        </div>
      )}
    </section>
  )
}

function Owned({ value, loaded, own, go }: { value: PortfolioData['value']; loaded: boolean; own: boolean; go: (v: View) => void }) {
  const [active, setActive] = useState<string | null>(null)
  const parts = useMemo(() => grouped(value.parts), [value.parts])
  return (
    <Section
      title={own ? 'What you own' : 'What it owns'}
      text={parts.length > 0 ? 'Every dot is a quarter of a percent of the total. Point at one to see what it is.' : undefined}
      right={parts.length > 0 && <More onClick={() => go('holdings')}>All holdings</More>}
    >
      {!loaded ? (
        <Shimmer className="h-52 w-full rounded-2xl" />
      ) : !parts.length ? (
        <div className="rounded-2xl border border-dashed">
          <Nothing title="Nothing here yet" action={own && <Pill href="/swap" arrow>Swap into a token</Pill>}>
            {value.tokens.length ? 'The tokens held here have no dollar price on this network yet. They are listed under Holdings.' : 'Tokens sent to this account, or bought with it, show up here.'}
          </Nothing>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <DotMap parts={parts} total={value.total} active={active} onActive={setActive} />
          <PartList parts={parts} total={value.total} active={active} onActive={setActive} onOpen={(p: Part) => go(p.view ?? 'holdings')} />
        </div>
      )}
    </Section>
  )
}

function OpenNow({ account, pnl, own, go }: { account: AccountResponse | null; pnl: PnlResponse | null; own: boolean; go: (v: View) => void }) {
  if (!account || !pnl) return null
  const { positions, orders } = openCount(account)
  const held = spotHeld(pnl)
  const cards = [...positions.map(([id]) => <PerpCard key={id} id={id} account={account} readOnly={!own} />), ...held.map((m) => <SpotCard key={m.path} m={m} account={account} />)]
  if (!cards.length && !orders) return null
  return (
    <Section
      title="Open now"
      text={orders ? `${orders} order${orders === 1 ? '' : 's'} waiting for ${orders === 1 ? 'its' : 'their'} price.` : undefined}
      right={<More onClick={() => go('open')}>{own ? 'Manage' : 'See all'}</More>}
    >
      {cards.length > 0 && <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">{cards.slice(0, 4)}</div>}
    </Section>
  )
}

function Latest({ address, go }: { address: string; go: (v: View) => void }) {
  const { rows, error } = useTrades(address, 5)
  if (error || (rows && !rows.length)) return null
  return (
    <Section title="Latest trades" right={<More onClick={() => go('activity')}>All activity</More>}>
      {!rows ? <Shimmer className="h-64 w-full rounded-2xl" /> : <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">{rows.slice(0, 5).map((t) => <TradeLine key={t.cursor} t={t} ago />)}</ul>}
    </Section>
  )
}
