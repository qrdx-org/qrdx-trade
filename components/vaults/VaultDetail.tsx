'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AmountField, Line, PANEL, partOf, SendError, Submit, useNow, useOnLanded, useSend } from '@/components/earn/bits'
import { Nothing, PageHeader, Segment, Shimmer, Slider, Stats, WRAP } from '@/components/motion'
import { TradeLine, useTrades } from '@/components/portfolio/Activity'
import { CopyIcon, Mark, Section, toneOf } from '@/components/portfolio/bits'
import { DotMap } from '@/components/portfolio/DotMap'
import { openCount, PerpCard } from '@/components/portfolio/Open'
import { PnlCurve, type CurvePoint } from '@/components/portfolio/PnlCurve'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { Button } from '@/components/ui/button'
import { type Collateral, cutOf, holds, Lock, owners, partText, returnText, same, shortAddr, vaultName, type VaultRow } from '@/components/vaults/bits'
import { isAmount } from '@/lib/decimal'
import { LEADER_MIN, span, vaultExit, vaultReturn, vaultRoom } from '@/lib/earn'
import { compact, fixed, timeAgo } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { dollars, pnlCurve, RANGES, type RangeId } from '@/lib/portfolio'
import type { AccountResponse, PnlResponse } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

type Vault = VaultRow & Collateral
const moment = (ms: number) => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** One vault: how it has done, what it holds, whose it is, and putting money in or taking it out. */
export function VaultDetail({ address }: { address: string }) {
  const { apiBase } = useNet()
  const w = useWallet()
  const v = useApi<Vault>(`${apiBase}/vaults/${address}${w.trader ? `?holder=${w.trader}` : ''}`, 10_000)
  useOnLanded(v.refresh)
  const d = v.data
  if (!d)
    return (
      <main aria-busy={!v.error}>
        <PageHeader back={{ href: '/vaults', label: 'Vaults' }} title={[{ text: 'Vault' }]} text={v.error ? 'It could not be read.' : 'Reading it from the node.'}>
          {v.error ? <Nothing title="This vault could not be read">{v.error.message}</Nothing> : <div className="sheen h-[104px] rounded-xl" />}
        </PageHeader>
      </main>
    )
  const unit = d.collateral?.symbol ?? ''
  const r = vaultReturn(d.shareValue)
  const leads = same(d.leader, w.trader) && !d.marketMakerFor
  const acting = same(w.actingAs, d.vault)
  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/vaults', label: 'Vaults' }}
        title={[{ text: vaultName(d) }]}
        text={
          <>
            {d.marketMakerFor ? `The protocol quotes both sides of ${d.marketMakerFor.split('-')[0]} perps with the money in here.` : leads ? 'You lead this vault.' : <>Led by <span className="font-mono text-[0.9em] text-foreground">{shortAddr(d.leader)}</span>.</>} Started {timeAgo(d.created)}.
            <span className="mt-2 flex items-center gap-2 text-[13px]">
              <span className="font-mono text-xs">{shortAddr(d.vault)}</span> <CopyIcon value={d.vault} /> <ExplorerLink id={d.vault} />
            </span>
          </>
        }
        actions={
          leads && (
            <Button className="h-10 rounded-full px-5" onClick={() => w.setActingAs(acting ? null : d.vault)} asChild={!acting}>
              {acting ? 'Stop trading as it' : <Link href="/perps">Trade as this vault</Link>}
            </Button>
          )
        }
      >
        <Stats
          items={[
            { label: 'Return', value: returnText(r), sub: 'since it started', tone: r === null ? undefined : toneOf(+r.toFixed(6)) },
            { label: 'In it', value: compact(d.nav), sub: unit ? `${unit}, open trades counted` : 'open trades counted' },
            { label: d.marketMakerFor ? 'Kept from you' : 'Leader’s cut', value: cutOf(d), sub: 'of what you gain' },
            { label: 'People', value: d.holders.toLocaleString('en-US'), sub: 'with shares in it' },
          ]}
        />
      </PageHeader>
      <div className={cn(WRAP, 'mt-10 grid grid-cols-1 items-start gap-10 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_400px]')}>
        <Made vault={d.vault} />
        <aside className={PANEL}>
          <Move d={d} unit={unit} leads={leads} />
        </aside>
      </div>
      <div className={WRAP}>
        <OpenNow d={d} unit={unit} acting={acting} />
        <Whose d={d} unit={unit} trader={w.trader} />
        <Latest vault={d.vault} />
      </div>
    </main>
  )
}

/** What its trades have made, over time. */
function Made({ vault }: { vault: string }) {
  const { apiBase } = useNet()
  const pnl = useApi<PnlResponse>(`${apiBase}/accounts/${vault}/pnl`, 30_000)
  const [range, setRange] = useState<RangeId>('all')
  const [point, setPoint] = useState<CurvePoint | null>(null)
  const curve = useMemo(() => (pnl.data ? pnlCurve(pnl.data, range) : null), [pnl.data, range])
  const none = !!pnl.data && !pnl.data.series.length && !pnl.data.markets.length
  const v = point?.v ?? curve?.end ?? 0
  return (
    <section className="min-w-0">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <h2 className="text-sm text-muted-foreground">What its trades have made</h2>
          <p className={cn('num mt-1 text-[2rem] font-medium leading-none tracking-[-0.04em] sm:text-[2.6rem]', curve && !none ? toneOf(v) : 'text-muted-foreground')}>{curve && !none ? dollars(v, true) : '—'}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {point && !point.now ? `by ${moment(point.t * 1000)}` : RANGES.find((x) => x.id === range)!.words}
          </p>
        </div>
        {!none && <Segment size="md" label="Time range" value={range} onChange={(x) => (setRange(x as RangeId), setPoint(null))} options={RANGES.map((x) => ({ value: x.id, label: x.label }))} />}
      </div>
      {none ? (
        <div className="rounded-2xl border border-dashed">
          <Nothing title="No trades yet">Its line starts with the first trade. Until then it holds what people put in.</Nothing>
        </div>
      ) : curve ? (
        <PnlCurve key={range} curve={curve} onPoint={setPoint} />
      ) : pnl.error ? (
        <div className="rounded-2xl border border-dashed">
          <Nothing title="Could not read its trades">{pnl.error.message}</Nothing>
        </div>
      ) : (
        <Shimmer className="h-[280px] w-full rounded-2xl sm:h-[400px]" />
      )}
    </section>
  )
}

/** The panel: put money in, or take it out. */
function Move({ d, unit, leads }: { d: Vault; unit: string; leads: boolean }) {
  const [tab, setTab] = useState<'in' | 'out'>('in')
  const mine = holds(d)
  const h = d.holding
  const e = h ? vaultExit(Number(h.value), Number(h.cost), Number(d.profitShare), leads) : null
  return (
    <>
      {mine && h && e && (
        <div className="mb-6 flex items-center justify-between gap-4 border-b border-foreground/[0.07] pb-6">
          <div>
            <p className="text-[13px] text-muted-foreground">Your part</p>
            <p className="num mt-1 text-[26px] font-medium leading-none tracking-[-0.03em]">
              {fixed(h.value, 2)} <span className="text-sm tracking-normal text-muted-foreground">{unit}</span>
            </p>
            <p className="num mt-2 text-[13px] text-muted-foreground">
              <span className={toneOf(+e.gain.toFixed(6))}>
                {e.gain > 0 ? '+' : ''}
                {fixed(e.gain.toFixed(8), 2)}
              </span>{' '}
              on {fixed(h.cost, 2)} put in
            </p>
          </div>
          <Lock v={d} leads={leads} size={60} />
        </div>
      )}
      <Segment fill size="md" label="What to do" value={tab} onChange={(t) => setTab(t as 'in' | 'out')} options={[{ value: 'in', label: 'Put in' }, { value: 'out', label: 'Take out' }]} />
      <div key={tab} className="swap-in mt-6">
        {tab === 'in' ? <PutIn d={d} unit={unit} leads={leads} /> : <TakeOut d={d} unit={unit} leads={leads} />}
      </div>
    </>
  )
}

function PutIn({ d, unit, leads }: { d: Vault; unit: string; leads: boolean }) {
  const w = useWallet()
  const account = useAccount()
  const now = useNow(30_000)
  const { send, busy, error } = useSend()
  const [amount, setAmount] = useState('')
  const free = w.actingAs || !w.trader ? null : (account.data?.perp?.withdrawable ?? null)
  const n = isAmount(amount) ? Number(amount) : 0
  const over = free !== null && n > Number(free)
  // Others may only add while the leader still holds their part; a market vault has no such leader.
  const room = leads || d.marketMakerFor ? null : vaultRoom(d)
  const full = room !== null && n > room
  const problem = w.actingAs
    ? 'Switch to your own account first'
    : !(n > 0)
      ? 'Enter an amount'
      : over
        ? `Not enough free ${unit || 'collateral'}`
        : full
          ? 'More than there is room for'
          : null
  const nav = Number(d.nav)
  const held = d.holding ? Number(d.holding.value) : 0
  const share = n > 0 && nav + n > 0 ? (held + n) / (nav + n) : null
  const out = now === null ? null : now + d.lockupSeconds * 1000
  const put = async () => {
    if (await send('in', 'VAULT_DEPOSIT', { vault: d.vault, amount }, `Put ${amount} ${unit} into ${vaultName(d)}`)) setAmount('')
  }
  return (
    <>
      <AmountField id="vault-in" label={`From your free perps ${unit || 'collateral'}`} unit={unit} badge={d.collateral ? <TokenBadge asset={d.collateral} size="sm" /> : undefined} value={amount} onChange={setAmount} max={free} have="Free" over={over} places={2} />
      {free !== null && !(Number(free) > 0) && d.collateral !== null && (
        <p className="mt-2.5 text-[13px] text-muted-foreground">
          Nothing free yet.{' '}
          <Link href="/perps" className="text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
            Add {unit || 'some'} on the perps screen
          </Link>
          .
        </p>
      )}
      <dl className="my-5 border-y border-foreground/[0.07] py-2">
        <Line k="You would own" strong>
          {share === null ? '—' : partText(share)}
        </Line>
        <Line k={d.marketMakerFor ? 'Kept from you' : 'Leader keeps'}>{leads ? 'nothing of yours' : `${cutOf(d)} of your gain`}</Line>
        {!leads && <Line k="Can leave from">{out === null ? '—' : moment(out)}</Line>}
        {room !== null && (
          <Line k="Room left" title={`The leader has to own ${LEADER_MIN * 100}% of the shares`}>
            <span className={cn(full && 'text-ask')}>
              {compact(room)} {unit}
            </span>
          </Line>
        )}
      </dl>
      <Submit closed={d.collateral === null} problem={problem} busy={busy !== null} onClick={() => void put()}>
        Put it in
      </Submit>
      <SendError text={error} />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {leads
          ? 'What you put in as the leader is never locked.'
          : holds(d)
            ? `Adding locks everything you have here again, for ${span(d.lockupSeconds * 1000)}.`
            : `You can lose what you put in. ${d.marketMakerFor ? 'It takes the other side of people’s trades.' : 'The leader decides every trade.'}`}
      </p>
    </>
  )
}

function TakeOut({ d, unit, leads }: { d: Vault; unit: string; leads: boolean }) {
  const w = useWallet()
  const now = useNow(1000)
  const { send, busy, error } = useSend()
  const [percent, setPercent] = useState(100)
  const h = d.holding
  if (!w.trader) return <Submit problem={null} busy={false} onClick={() => undefined}>Take it out</Submit>
  if (!h || !holds(d)) return <Nothing title="Nothing of yours in here">Once you have put money in, this is where you take it out.</Nothing>
  const until = leads ? 0 : Number(h.unlock) * 1000
  const locked = now === null || until > now
  const f = percent / 100
  const e = vaultExit(Number(h.value) * f, Number(h.cost) * f, Number(d.profitShare), leads)
  const free = Number(d.withdrawable)
  const stuck = Number(h.value) * f > free * 1.000001
  // The leader's own part may not fall under the minimum while others are in.
  const [total, own] = [Number(d.totalShares), Number(h.shares)]
  const thin = leads && total - own > total * 1e-9 && (own * (1 - f)) / (total - own * f) < LEADER_MIN
  const problem = locked ? (now === null ? 'Reading the clock…' : `Locked for ${span(until - now)}`) : w.actingAs ? 'Switch to your own account first' : percent <= 0 ? 'Choose how much' : thin ? `You must keep ${LEADER_MIN * 100}% of the vault` : stuck ? 'Tied up in open trades' : null
  const take = () => void send('out', 'VAULT_WITHDRAW', { vault: d.vault, shares: partOf(h.shares, percent, 18) }, `Take ${percent}% out of ${vaultName(d)}`)
  return (
    <>
      <div className="mb-3 flex items-baseline justify-between">
        <span className="text-[13px] text-muted-foreground">How much to take out</span>
        <span className="num text-xl font-medium tracking-tight">{percent}%</span>
      </div>
      <Slider label="How much to take out" value={percent} marks={[25, 50, 75, 100]} onChange={setPercent} format={(v) => `${v}%`} />
      <dl className="my-5 border-y border-foreground/[0.07] py-2">
        <Line k="You get about" strong>
          {fixed(e.paid.toFixed(8), 2)} {unit}
        </Line>
        <Line k="Of that, gained">
          <span className={toneOf(+e.gain.toFixed(6))}>
            {e.gain > 0 ? '+' : ''}
            {fixed((e.gain - e.cut).toFixed(8), 2)}
          </span>
        </Line>
        {!leads && <Line k={d.marketMakerFor ? 'Kept, taken off' : 'Leader’s cut, taken off'}>{e.cut > 0 ? fixed(e.cut.toFixed(8), 2) : 'none'}</Line>}
        <Line k="Free in the vault now">
          <span className={cn(stuck && 'text-ask')}>
            {compact(d.withdrawable)} {unit}
          </span>
        </Line>
      </dl>
      <Submit problem={problem} busy={busy !== null} onClick={take}>
        {percent >= 100 ? 'Take everything out' : `Take ${percent}% out`}
      </Submit>
      <SendError text={error} />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {locked && now !== null ? `Yours can leave from ${moment(until)}.` : `It goes to your free perps ${unit || 'collateral'}, at what the shares are worth when the block takes it.`}
      </p>
    </>
  )
}

function OpenNow({ d, unit, acting }: { d: Vault; unit: string; acting: boolean }) {
  const { apiBase } = useNet()
  const account = useApi<AccountResponse>(`${apiBase}/accounts/${d.vault}`, 15_000)
  const open = account.data ? openCount(account.data).positions : []
  return (
    <Section title="Open now" text={open.length ? 'What the vault is holding, and where each trade was opened.' : undefined}>
      {!account.data && !account.error ? (
        <Shimmer className="h-52 w-full rounded-2xl" />
      ) : open.length ? (
        <div className={cn('grid grid-cols-1 gap-5', open.length > 1 && 'lg:grid-cols-2')}>
          {open.map(([id]) => (
            <PerpCard key={id} id={id} account={account.data!} readOnly={!acting} unit={unit} />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed">
          <Nothing title={account.error ? 'Could not read its positions' : 'Nothing open'}>{account.error ? account.error.message : 'It holds only what people put in right now. Trades show here as soon as they open.'}</Nothing>
        </div>
      )}
    </Section>
  )
}

/** Everyone's shares as dots, so a small part can still be seen beside a large one. */
function Whose({ d, unit, trader }: { d: Vault; unit: string; trader: string | null }) {
  const [active, setActive] = useState<string | null>(null)
  const o = owners(d, trader)
  const nav = Number(d.nav)
  const parts = [
    { key: 'leader', label: o.leads ? 'You, leading' : d.marketMakerFor ? 'Protocol' : 'The leader', x: o.leader },
    { key: 'others', label: d.marketMakerFor ? 'Depositors' : 'Everyone else', x: o.others },
    { key: 'you', label: 'You', x: o.you },
  ]
    .filter((p) => p.x > 1e-9)
    .map((p) => ({ key: p.key, label: p.label, usd: p.x * nav, x: p.x }))
    .sort((a, b) => b.usd - a.usd)
  if (!parts.length || !(nav > 0)) return null
  return (
    <Section title="Whose money it is" text={d.marketMakerFor ? 'Every dot is a quarter of a percent.' : `Every dot is a quarter of a percent. A leader with more of their own in it loses more when it goes wrong.`}>
      <div className="grid grid-cols-1 items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <DotMap parts={parts} total={nav} active={active} onActive={setActive} label="Who owns the shares" />
        <ul className="-mx-3">
          {parts.map((p, i) => (
            <li key={p.key} onPointerEnter={() => setActive(p.key)} onPointerLeave={() => setActive(null)} className={cn('flex items-center gap-3 rounded-xl px-3 py-3 transition-[background-color,opacity] duration-300', active === p.key && 'bg-foreground/[0.05]', active && active !== p.key && 'opacity-45')}>
              <Mark i={i} className="h-4 w-4 shrink-0" />
              <span className="flex-1 text-[15px] font-medium tracking-tight">{p.label}</span>
              <span className="text-right">
                <span className="num block text-[15px] font-medium">{partText(p.x)}</span>
                <span className="num block text-xs text-muted-foreground">
                  {compact(p.usd)} {unit}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

function Latest({ vault }: { vault: string }) {
  const { rows, more, busy } = useTrades(vault, 8)
  if (!rows?.length) return null
  return (
    <Section title="Latest trades">
      <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">
        {rows.map((t) => (
          <TradeLine key={t.cursor} t={t} ago />
        ))}
      </ul>
      {more && (
        <button type="button" onClick={more} disabled={busy} className="mt-5 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">
          {busy ? 'Reading…' : 'Show older trades'}
        </button>
      )}
    </Section>
  )
}
