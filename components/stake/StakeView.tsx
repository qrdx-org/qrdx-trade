'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { AmountField, How, Line, PANEL, partOf, Ring, SendError, SplitBar, Submit, useNow, useOnLanded, useSend } from '@/components/earn/bits'
import { Nothing, PageHeader, Pill, Segment, Shimmer, Slider, spotlight, Stats, WRAP } from '@/components/motion'
import { Section } from '@/components/portfolio/bits'
import { EpochClock, useClock } from '@/components/stake/EpochClock'
import { GrowthCurve } from '@/components/stake/GrowthCurve'
import { useStakeHistory, type StakeHistory } from '@/components/stake/useStakeHistory'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { Button } from '@/components/ui/button'
import { cmp, dec, isAmount, mul, round, str } from '@/lib/decimal'
import { along, delegatorBps, epochsPerYear, span, stakeAfter } from '@/lib/earn'
import { compact } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

// ─── API shapes (app/api/[version]/staking) ──────────────────────────────────────

interface Pool {
  commission_bps: number
  next_commission_bps: number | null
  value: string
  total_shares: string
  share_price: string
  delegators: number
}
interface Validator {
  address: string
  status: string
  stake: string
  delegated: string
  weight: string
  exit_epoch: number | null
  slashed: boolean
  pool: Pool | null
  commissionBps: number
}
interface Staking {
  validators: Validator[]
  params: { reward_rate_bps_per_year: number; min_delegation: string; warmup_epochs: number; unbonding_epochs: number; withdrawal_delay_epochs: number }
  clock: { slotMs: number; slotsPerEpoch: number; epochMs: number } | null
  epoch: number | null
  slotInEpoch: number | null
}
interface Stake {
  validator: string
  shares: string
  value: string
  warming_up: { amount: string; active_from_epoch: number }[]
}
interface Payout {
  id: number
  kind: string
  amount: string
  due_epoch: number
  validator: string
}
interface Mine {
  stakes: Stake[]
  payouts: Payout[]
  /** Spendable QRDX of the post-quantum account (what a delegation spends). */
  balance: string | null
}

/** Kept back on "Max" so the delegation can still pay its gas (gas limit × price is well under this). */
const GAS_RESERVE = '0.01'
/** What the curve shows until an amount is entered. */
const SAMPLE = 1000
const YEARS = ['1', '3', '5', '10'] as const

const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`
const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`
const qrdx = (v: string | null | undefined, places = 4) => (v == null ? '—' : Number(round(v, places, 'down')).toLocaleString('en-US', { maximumFractionDigits: places }))
/** A small figure to three places that count. */
const little = (n: number) => (n === 0 ? '0' : n >= 100 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(+n.toPrecision(3)))
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const open = (v: Validator) => v.status === 'active' && !v.slashed
const sum = (xs: { amount: string }[]) => xs.reduce((n, x) => n + dec(x.amount), 0n)
/** A moment as a person places it: a clock time today, a day further out. */
const moment = (ms: number, now: number) => new Date(ms).toLocaleString([], ms - now < 20 * 3_600_000 ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' })

export function StakeView() {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const staking = useApi<Staking>(`${apiBase}/staking`, 10_000)
  const mine = useApi<Mine>(w.trader ? `${apiBase}/staking/${w.trader}` : null, 8_000)
  useOnLanded(staking.refresh)
  useOnLanded(mine.refresh)
  // Re-read when the stake changes (a delegation landed), not on every poll.
  const history = useStakeHistory(w.trader, mine.data?.stakes.map((x) => `${x.validator}:${x.shares}`).join(',') ?? null)
  const [picked, setPicked] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [years, setYears] = useState<(typeof YEARS)[number]>('5')
  const [tab, setTab] = useState<'in' | 'out'>('in')

  const s = staking.data
  const validators = useMemo(() => [...(s?.validators ?? [])].sort((a, b) => Number(open(b)) - Number(open(a)) || Number(b.weight) - Number(a.weight)), [s])
  const able = validators.filter(open)
  const chosen = able.find((v) => v.address === picked) ?? able[0] ?? null
  const rate = s?.params.reward_rate_bps_per_year ?? 0
  const bps = chosen ? delegatorBps(rate, chosen.commissionBps) : 0
  const best = able.length ? Math.max(...able.map((v) => delegatorBps(rate, v.commissionBps))) : null
  const uneven = new Set(able.map((v) => v.commissionBps)).size > 1
  const epochMs = s?.clock?.epochMs
  const total = validators.filter((v) => v.status === 'active').reduce((n, v) => n + Number(v.weight), 0)
  const inMs = s && epochMs ? (s.params.warmup_epochs + 1) * epochMs : null
  const outMs = s && epochMs ? (s.params.unbonding_epochs + s.params.withdrawal_delay_epochs) * epochMs : null
  // The moment these figures arrived: the clock counts on from it.
  const read = useMemo(() => (s ? Date.now() : 0), [s])
  const clock = useClock(s?.clock && s.epoch !== null ? { epoch: s.epoch, slot: s.slotInEpoch ?? 0, read, slotMs: s.clock.slotMs, slotsPerEpoch: s.clock.slotsPerEpoch } : null)
  const epoch = clock?.epoch ?? s?.epoch ?? null
  const entered = isAmount(amount) && Number(amount) > 0
  const has = !!mine.data && (mine.data.stakes.length > 0 || mine.data.payouts.length > 0)
  const toPanel = (t: 'in' | 'out', validator?: string) => {
    setTab(t)
    if (validator) setPicked(validator)
    document.getElementById('stake')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`Staking, ${network.name}`}
        title={[{ text: 'Put QRDX to' }, { text: 'work', serif: true }]}
        text="Lend your QRDX’s weight to a validator and share what it earns for keeping the network honest. It grows by itself, and you can ask for it back whenever you like."
      >
        <Stats
          items={[
            { label: uneven ? 'You earn up to' : 'You earn', value: best === null ? '—' : pct(best), sub: 'a year, after commission' },
            { label: 'Staked', value: s ? compact(total) : '—', sub: 'QRDX, by everyone' },
            { label: 'Validators', value: s ? String(able.length) : '—', sub: 'to choose from' },
            { label: 'To get it back', value: outMs === null ? '—' : span(outMs), sub: 'after you unstake' },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {has && (
          <Section className="mt-12 sm:mt-16" title="Your stake" text="What it is worth now, with everything it has earned. There is nothing to claim.">
            <div className={cn('grid grid-cols-1 gap-5', mine.data!.stakes.length > 1 && 'md:grid-cols-2')}>
              {mine.data!.stakes.map((x) => (
                <StakeCard key={x.validator} stake={x} s={s} epoch={epoch} history={history} onMove={toPanel} />
              ))}
            </div>
            {mine.data!.payouts.length > 0 && <Payouts rows={mine.data!.payouts} s={s} epoch={epoch} />}
          </Section>
        )}

        <div id="stake" className={cn('grid scroll-mt-8 grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14', has ? 'mt-16 sm:mt-24' : 'mt-10 lg:mt-14')}>
          <section className="min-w-0">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <h2 className="text-[1.45rem] font-medium leading-tight tracking-[-0.03em] sm:text-[1.75rem]">How it grows</h2>
              <Segment size="md" label="How long" value={years} onChange={(v) => setYears(v as typeof years)} options={YEARS.map((y) => ({ value: y, label: `${y} yr` }))} />
            </div>
            {!s ? (
              staking.error ? (
                <div className="rounded-2xl border border-dashed">
                  <Nothing title="Staking could not be read">{staking.error.message}</Nothing>
                </div>
              ) : (
                <Shimmer className="h-[360px] w-full rounded-2xl" />
              )
            ) : chosen ? (
              <>
                <GrowthCurve amount={entered ? Number(amount) : SAMPLE} bps={bps} years={Number(years)} epochs={epochsPerYear(epochMs)} />
                <p className="mt-5 max-w-xl text-[13px] leading-relaxed text-muted-foreground">
                  A projection, not a promise: at today’s {pct(bps)} a year, if this validator votes every epoch. {!entered && `Enter an amount to see yours instead of ${SAMPLE.toLocaleString('en-US')}.`}
                </p>
              </>
            ) : (
              <div className="rounded-2xl border border-dashed">
                <Nothing title="No validator to stake with">None is active on {network.name} right now.</Nothing>
              </div>
            )}
          </section>
          <aside className={PANEL}>
            <Segment fill size="md" label="What to do" value={tab} onChange={(t) => setTab(t as 'in' | 'out')} options={[{ value: 'in', label: 'Stake' }, { value: 'out', label: 'Unstake' }]} />
            <div key={tab} className="swap-in mt-6">
              {tab === 'in' ? (
                <StakeForm s={s} v={chosen} many={able.length > 1} bps={bps} balance={mine.data?.balance ?? null} amount={amount} onAmount={setAmount} inMs={inMs} />
              ) : (
                <UnstakeForm s={s} stakes={mine.data?.stakes ?? null} outMs={outMs} picked={picked} onPick={setPicked} />
              )}
            </div>
          </aside>
        </div>

        <Section title="In and out" text="Going in is quick. Coming out is slow on purpose: a validator that cheated can still be caught while its stake waits.">
          <Journey inMs={inMs} outMs={outMs} />
          {s?.clock && (
            <div className="mt-10">
              <EpochClock clock={clock} slots={s.clock.slotsPerEpoch} seconds={s.clock.epochMs / 1000} />
            </div>
          )}
        </Section>

        <Section title="Validators" text={able.length > 1 ? 'Choose who your QRDX backs. The bar is each one’s share of all the weight: backing a smaller one spreads it out.' : 'Who your QRDX backs. The bar is its share of all the weight.'}>
          {!s ? (
            !staking.error && <Shimmer className="h-40 w-full rounded-2xl" />
          ) : validators.length ? (
            <ul id="validators" className="space-y-3" role="radiogroup" aria-label="Validator">
              {validators.map((v) => (
                <ValidatorRow key={v.address} v={v} on={chosen?.address === v.address} share={v.status === 'active' && total ? Number(v.weight) / total : 0} bps={delegatorBps(rate, v.commissionBps)} epoch={epoch} epochMs={epochMs} onPick={() => (setPicked(v.address), setTab('in'))} />
              ))}
            </ul>
          ) : (
            <div className="rounded-2xl border border-dashed">
              <Nothing title="No validators on this network" />
            </div>
          )}
        </Section>

        <Section title="What to know first">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <How title="It pays itself in" text="Every epoch the validator votes in, new QRDX is added to its pool, less its commission. Your shares are simply worth more.">
              <span className="flex h-full w-full max-w-[260px] items-end gap-1.5">
                {[2, 8, 15, 23, 32, 42, 54].map((h, i) => (
                  <span key={i} className="flex h-full flex-1 flex-col justify-end gap-0.5">
                    <span className="rounded-t-[3px] bg-bid" style={{ height: `${h}%` }} />
                    <span className="h-[34%] bg-foreground/20" />
                  </span>
                ))}
              </span>
            </How>
            <How title="Quiet means nothing" text="If the validator is offline and misses an epoch’s vote, its pool earns nothing for that epoch. You lose nothing you already had.">
              <span className="grid w-full grid-cols-12 gap-2 self-center">
                {Array.from({ length: 24 }, (_, i) => (
                  <span key={i} className={cn('aspect-square rounded-full', i === 8 || i === 9 || i === 17 ? 'border border-foreground/30' : 'bg-foreground')} />
                ))}
              </span>
            </How>
            <How title="Cheating costs half" text="A validator that signs two blocks for one slot, or votes both ways, loses half its stake. So does its pool, and anything still on its way out.">
              <SplitBar tall className="relative w-full self-center" label="What a slashed pool keeps" parts={[{ key: 'k', label: 'Kept', value: 1, text: 'half', look: 'full' }, { key: 'l', label: 'Lost', value: 1, text: 'half', look: 'ask' }]} />
            </How>
          </div>
        </Section>

        <History history={history} />
      </div>
    </main>
  )
}

const QRDX = { slug: 'qrdx', symbol: 'QRDX', color: '#ffffff', verified: true }

function StakeForm({ s, v, many, bps, balance, amount, onAmount, inMs }: { s: Staking | null; v: Validator | null; many: boolean; bps: number; balance: string | null; amount: string; onAmount: (a: string) => void; inMs: number | null }) {
  const { costs } = useFeatures()
  const now = useNow(1000)
  const { send, busy, error } = useSend()
  const min = s?.params.min_delegation ?? '1'
  // Gas, and the fee reserve where the network keeps one (lib/reserve.ts).
  const keep = costs.feeReserveQrdx && dec(costs.feeReserveQrdx) > dec(GAS_RESERVE) ? costs.feeReserveQrdx : GAS_RESERVE
  const max = balance === null ? null : str(dec(balance) > dec(keep) ? dec(balance) - dec(keep) : 0n)
  const ok = isAmount(amount) && Number(amount) > 0
  const over = ok && balance !== null && cmp(dec(amount), dec(balance)) > 0
  const problem = !s ? 'Reading the validators…' : !v ? 'No validator is active' : !ok ? 'Enter an amount' : cmp(dec(amount), dec(min)) < 0 ? `At least ${min} QRDX` : over ? 'Not enough QRDX' : null
  const n = ok ? Number(amount) : 0
  const year = ok ? stakeAfter(n, bps, 1, epochsPerYear(s?.clock?.epochMs)) - n : null
  const stake = async () => {
    if (v && (await send('in', 'STAKE_DELEGATE', { validator: v.address, amount }, `Stake ${amount} QRDX with ${short(v.address)}`))) onAmount('')
  }
  return (
    <>
      <AmountField id="stake-amount" label="How much" unit="QRDX" badge={<TokenBadge asset={QRDX} size="sm" />} value={amount} onChange={onAmount} max={max} over={over} />
      <dl className="my-5 border-y border-foreground/[0.07] py-2">
        <Line k="Earns a year" strong>
          {year === null ? '—' : `+${little(year)} QRDX`}
        </Line>
        <Line k="That is, a day">{year === null ? '—' : `+${little((n * bps) / 10_000 / 365.25)} QRDX`}</Line>
        <Line k="Starts earning">{inMs === null || now === null ? '—' : `in ${span(inMs)}`}</Line>
        <Line k="With">
          {v ? (
            <span className="inline-flex items-center gap-2">
              <span className="font-mono text-xs">{short(v.address)}</span>
              {many && (
                <button type="button" onClick={() => document.getElementById('validators')?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className="underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
                  Change
                </button>
              )}
            </span>
          ) : (
            '—'
          )}
        </Line>
        <Line k="Its commission">{v ? pct(v.commissionBps) : '—'}</Line>
      </dl>
      <Submit problem={problem} busy={busy !== null} onClick={() => void stake()}>
        Stake
      </Submit>
      <SendError text={error} />
    </>
  )
}

function UnstakeForm({ s, stakes, outMs, picked, onPick }: { s: Staking | null; stakes: Stake[] | null; outMs: number | null; picked: string | null; onPick: (v: string) => void }) {
  const w = useWallet()
  const now = useNow(30_000)
  const { send, busy, error } = useSend()
  const [percent, setPercent] = useState(100)
  const x = stakes?.find((y) => picked && same(y.validator, picked)) ?? stakes?.[0]
  if (!w.trader) return <Submit problem={null} busy={false} onClick={() => undefined}>Unstake</Submit>
  if (!stakes) return <Shimmer className="h-56 w-full rounded-xl" />
  if (!x) return <Nothing title="Nothing staked yet">Once you have staked, this is where you ask for it back.</Nothing>
  const price = s?.validators.find((v) => same(v.address, x.validator))?.pool?.share_price
  const shares = percent >= 100 ? 'all' : partOf(x.shares, percent, 18)
  const gets = percent >= 100 ? x.value : price ? str(mul(dec(shares), dec(price))) : partOf(x.value, percent, 18)
  const problem = !(Number(x.shares) > 0) ? 'Still on its way in' : percent <= 0 ? 'Choose how much' : null
  const unstake = () => void send('out', 'STAKE_UNDELEGATE', { validator: x.validator, shares }, `Unstake ${percent >= 100 ? 'everything' : `${qrdx(gets, 4)} QRDX`} from ${short(x.validator)}`)
  return (
    <>
      {stakes.length > 1 && (
        <div className="mb-6 space-y-2" role="radiogroup" aria-label="Which stake">
          {stakes.map((y) => (
            <button key={y.validator} type="button" role="radio" aria-checked={y === x} onClick={() => onPick(y.validator)} className={cn('press flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-[13px] transition-colors', y === x ? 'border-foreground' : 'hover:border-foreground/30')}>
              <span className="font-mono text-xs">{short(y.validator)}</span>
              <span className="num font-medium">{qrdx(y.value, 2)} QRDX</span>
            </button>
          ))}
        </div>
      )}
      <div className="mb-3 flex items-baseline justify-between">
        <span className="text-[13px] text-muted-foreground">How much to unstake</span>
        <span className="num text-xl font-medium tracking-tight">{percent}%</span>
      </div>
      <Slider label="How much to unstake" value={percent} marks={[25, 50, 75, 100]} onChange={setPercent} format={(v) => `${v}%`} />
      <dl className="my-5 border-y border-foreground/[0.07] py-2">
        <Line k="You get back about" strong>
          {qrdx(gets, 4)} QRDX
        </Line>
        <Line k="Paid to you">{outMs === null || now === null ? '—' : moment(now + outMs, now)}</Line>
        <Line k="Until then">earns nothing</Line>
      </dl>
      <Submit problem={problem} busy={busy !== null} onClick={unstake}>
        {percent >= 100 ? 'Unstake everything' : `Unstake ${percent}%`}
      </Submit>
      <SendError text={error} />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">It arrives by itself. While it waits it can still lose half if this validator is caught cheating.</p>
    </>
  )
}

/** One stake: its worth, what it earned, what is still joining, and the ways on from here. */
function StakeCard({ stake, s, epoch, history, onMove }: { stake: Stake; s: Staking | null; epoch: number | null; history: StakeHistory | null; onMove: (t: 'in' | 'out', validator: string) => void }) {
  const v = s?.validators.find((x) => same(x.address, stake.validator)) ?? null
  const bps = v && s ? delegatorBps(s.params.reward_rate_bps_per_year, v.commissionBps) : null
  const warming = sum(stake.warming_up)
  const entry = history?.byValidator.get(stake.validator.toLowerCase())
  // What went in is only known in full while nothing has been taken out (a redemption's value is not recorded).
  const earned = entry && !entry.undelegated && history!.complete ? dec(stake.value) + warming - dec(entry.delegated) : null
  const working = !!v && open(v)
  return (
    <article onPointerMove={spotlight} className="spot relative rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <span className={cn('h-2 w-2 rounded-full', working ? 'bg-bid' : 'bg-warn')} />
            {!v ? 'Its validator has left' : v.slashed ? 'Its validator was slashed' : working ? 'Earning with' : `Its validator is ${v.status}`}
            <span className="font-mono text-xs text-foreground">{short(stake.validator)}</span>
            <ExplorerLink id={stake.validator} />
          </p>
          <p className="num mt-3 text-[2rem] font-medium leading-none tracking-[-0.04em]">
            {qrdx(stake.value, 4)} <span className="text-base tracking-normal text-muted-foreground">QRDX</span>
          </p>
        </div>
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-foreground/[0.07] pt-5 text-sm">
        <Small k="Earned so far">{earned === null ? <span className="text-muted-foreground" title="Part was unstaked, or it was staked before the history the node keeps: what it earned cannot be told apart">not known</span> : <span className={cn(earned > 0n && 'text-bid')}>+{little(Math.max(0, Number(str(earned))))}</span>}</Small>
        <Small k="A day">{bps === null || !working ? '—' : `about ${little((Number(stake.value) * bps) / 10_000 / 365.25)}`}</Small>
        <Small k="A year">{bps === null ? '—' : pct(bps)}</Small>
      </dl>
      {stake.warming_up.map((x, i) => {
        const from = x.active_from_epoch - (s?.params.warmup_epochs ?? 0) - 1
        const left = epoch === null ? null : x.active_from_epoch - epoch
        return (
          <div key={i} className="mt-5 flex items-center gap-4 rounded-xl border bg-background/40 px-4 py-3">
            <Ring at={epoch === null ? 0 : along(from, x.active_from_epoch, epoch)} size={36} stroke={3.5} label="On its way in" />
            <p className="num text-[13px]">
              {qrdx(x.amount, 4)} QRDX more is joining
              <span className="block text-xs text-muted-foreground">{left === null ? `at epoch ${x.active_from_epoch.toLocaleString('en-US')}` : left > 0 ? `starts earning in ${span(left * (s?.clock?.epochMs ?? 0))}` : 'with the next epoch'}</span>
            </p>
          </div>
        )
      })}
      <div className="mt-6 flex flex-wrap gap-2">
        {working && (
          <Button size="sm" variant="outline" className="h-9 rounded-full px-4 text-[13px]" onClick={() => onMove('in', stake.validator)}>
            Add more
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-9 rounded-full px-4 text-[13px]" onClick={() => onMove('out', stake.validator)}>
          Unstake
        </Button>
      </div>
    </article>
  )
}

function Small({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="num mt-0.5 truncate font-medium">{children}</dd>
    </div>
  )
}

/** What is on its way back, and how far along. */
function Payouts({ rows, s, epoch }: { rows: Payout[]; s: Staking | null; epoch: number | null }) {
  const now = useNow(30_000)
  const wait = s ? s.params.unbonding_epochs + s.params.withdrawal_delay_epochs : 0
  const ms = s?.clock?.epochMs ?? 0
  return (
    <div className="mt-5 rounded-2xl border bg-card p-5 sm:p-6">
      <h3 className="text-[15px] font-medium tracking-tight">On its way back</h3>
      <ul className="mt-5 space-y-5">
        {[...rows].sort((a, b) => a.due_epoch - b.due_epoch).map((p) => {
          const at = epoch === null || !wait ? 0 : along(p.due_epoch - wait, p.due_epoch, epoch)
          const left = epoch === null ? null : Math.max(0, p.due_epoch - epoch) * ms
          return (
            <li key={p.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <span className="num text-[15px] font-medium">
                  {qrdx(p.amount, 4)} QRDX
                  {p.kind !== 'undelegate' && <span className="ml-2 text-xs font-normal text-muted-foreground">{p.kind.replace(/_/g, ' ')}</span>}
                </span>
                <span className="num text-[13px] text-muted-foreground">{left === null || now === null || !ms ? `at epoch ${p.due_epoch.toLocaleString('en-US')}` : left > 0 ? `${moment(now + left, now)}, in ${span(left)}` : 'with this epoch'}</span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label={`${qrdx(p.amount, 2)} QRDX on its way back`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)}>
                <span className="block h-full rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${Math.max(1, at * 100)}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The way in and the way out, with the times they would have if you began now. */
function Journey({ inMs, outMs }: { inMs: number | null; outMs: number | null }) {
  const now = useNow(1000)
  const at = (ms: number | null) => (now === null || ms === null ? '—' : moment(now + ms, now))
  const steps: { title: string; text: string; gap?: string; wide?: string }[] = [
    { title: 'You stake', text: now === null ? '—' : `now, ${at(0)}`, gap: inMs === null ? '' : span(inMs), wide: 'sm:grow' },
    { title: 'It starts earning', text: `from ${at(inMs)}`, gap: 'as long as you like', wide: 'sm:grow-[2]' },
    { title: 'You unstake', text: 'any time, all or part', gap: outMs === null ? '' : span(outMs), wide: 'sm:grow-[2]' },
    { title: 'It is back', text: outMs === null ? '—' : `${at(outMs)}, if you unstaked now` },
  ]
  return (
    <ol className="flex flex-col sm:flex-row sm:pt-8">
      {steps.map((x, i) => (
        <li key={x.title} className={cn('relative flex gap-4 pb-8 last:pb-0 sm:block sm:pb-0', x.wide)}>
          {x.gap !== undefined && (
            <>
              <span aria-hidden className={cn('absolute left-[7px] top-4 h-full w-px sm:left-4 sm:top-[7px] sm:h-px sm:w-full', i === 1 ? 'bg-bid' : 'border-l border-dashed border-foreground/40 sm:border-l-0 sm:border-t')} />
              <span className="num absolute left-9 top-[52px] text-xs text-muted-foreground sm:-top-6 sm:left-1/2 sm:-translate-x-1/2 sm:whitespace-nowrap">{x.gap}</span>
            </>
          )}
          <span aria-hidden className={cn('relative mt-0.5 block h-[15px] w-[15px] shrink-0 rounded-full border-2 sm:mt-0', i === 1 ? 'border-bid bg-bid' : i === 3 ? 'border-foreground bg-foreground' : 'border-foreground bg-background')} />
          <div className="sm:mt-4 sm:pr-4">
            <p className="text-[15px] font-medium leading-tight tracking-tight">{x.title}</p>
            <p className="num mt-1 text-[13px] text-muted-foreground sm:max-w-[170px]">{x.text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function ValidatorRow({ v, on, share, bps, epoch, epochMs, onPick }: { v: Validator; on: boolean; share: number; bps: number; epoch: number | null; epochMs: number | undefined; onPick: () => void }) {
  const ok = open(v)
  const next = v.pool?.next_commission_bps
  const changing = next != null && next !== v.pool!.commission_bps
  return (
    <li className={cn('relative rounded-2xl border bg-card p-5 transition-[border-color,box-shadow,opacity] duration-300', !ok && 'opacity-55', on ? 'border-foreground shadow-[inset_0_0_0_1px_hsl(var(--foreground))]' : ok && 'hover:border-foreground/30')}>
      <div className="grid grid-cols-2 items-center gap-x-6 gap-y-5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.6fr)_repeat(2,minmax(0,0.8fr))]">
        <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
          <span aria-hidden className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition-colors', on ? 'border-foreground' : 'border-foreground/25')}>
            {on && <span className="pop h-2.5 w-2.5 rounded-full bg-foreground" />}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2">
              <button type="button" role="radio" aria-checked={on} aria-label={`Stake with ${short(v.address)}, ${pct(bps)} a year`} disabled={!ok} onClick={onPick} className="font-mono text-[13px] font-medium after:absolute after:inset-0 after:rounded-2xl">
                {short(v.address)}
              </button>
              <span className="relative z-10">
                <ExplorerLink id={v.address} />
              </span>
            </p>
            <p className={cn('mt-0.5 text-xs', ok ? 'text-muted-foreground' : 'text-warn')}>
              {v.slashed ? 'Slashed for cheating' : ok ? `${v.pool?.delegators ?? 0} ${v.pool?.delegators === 1 ? 'person stakes' : 'people stake'} with it` : v.status}
              {v.exit_epoch != null && epoch !== null && v.exit_epoch > epoch && epochMs ? `, leaves in ${span((v.exit_epoch - epoch) * epochMs)}` : ''}
            </p>
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <div className="h-2 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
            <span className="block h-full rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${share * 100}%` }} />
          </div>
          <p className="num mt-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{(share * 100).toFixed(1)}%</span> of the weight, {compact(v.weight)} QRDX
          </p>
        </div>
        <div className="sm:text-right">
          <p className="num text-[15px] font-medium">{pct(v.commissionBps)}</p>
          <p className={cn('text-xs', changing ? 'text-warn' : 'text-muted-foreground')}>{changing ? `${pct(next)} next epoch` : 'commission'}</p>
        </div>
        <div className="text-right">
          <p className="num text-xl font-medium tracking-[-0.02em]">{ok ? pct(bps) : '—'}</p>
          <p className="text-xs text-muted-foreground">you earn a year</p>
        </div>
      </div>
    </li>
  )
}

/** The account's delegations and undelegations, newest first. */
function History({ history }: { history: StakeHistory | null }) {
  const [all, setAll] = useState(false)
  if (!history?.events.length) return null
  return (
    <Section title="What you did">
      <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">
        {history.events.slice(0, all ? 100 : 6).map((e) => {
          const into = e.op === 'STAKE_DELEGATE'
          return (
            <li key={e.tx} className="flex items-center gap-4 px-1 py-4 sm:px-3">
              <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground/[0.06] [&_svg]:h-4 [&_svg]:w-4', !e.ok && 'text-ask')}>{into ? <ArrowUpRight /> : <ArrowDownLeft />}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium tracking-tight">
                  {into ? 'Staked' : 'Unstaked'}
                  {!e.ok && <span className="ml-2 text-[13px] font-normal text-ask">refused</span>}
                </p>
                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{short(e.validator)}</p>
              </div>
              <div className="text-right">
                <p className="num text-[15px] font-medium">{e.amount === 'all' ? 'everything' : `${qrdx(e.amount, 4)} ${into ? 'QRDX' : 'shares'}`}</p>
                <p className="num mt-0.5 flex items-center justify-end gap-2 text-[13px] text-muted-foreground">
                  {e.time ? new Date(e.time * 1000).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : `block ${e.block.toLocaleString('en-US')}`}
                  <ExplorerLink kind="tx" id={e.tx} />
                </p>
              </div>
            </li>
          )
        })}
      </ul>
      {!all && history.events.length > 6 && (
        <div className="mt-6">
          <Pill variant="outline" onClick={() => setAll(true)}>
            Show all {Math.min(100, history.events.length)}
          </Pill>
        </div>
      )}
    </Section>
  )
}
