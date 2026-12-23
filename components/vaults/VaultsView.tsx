'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AmountField, How, Line, PANEL, SendError, SplitBar, Step, Submit, useOnLanded, useSend } from '@/components/earn/bits'
import { Nothing, PageHeader, Pill, Segment, Shimmer, Slider, Stats, WRAP } from '@/components/motion'
import { Section, toneOf } from '@/components/portfolio/bits'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { type Collateral, HoldingCard, holds, returnText, same, VaultCard, type VaultRow } from '@/components/vaults/bits'
import { Example } from '@/components/vaults/Example'
import { isAmount } from '@/lib/decimal'
import { LEADER_MIN, VAULT_MAX_CUT, VAULT_MIN, vaultReturn } from '@/lib/earn'
import { compact } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const SORTS = [
  { id: 'value', label: 'Largest' },
  { id: 'return', label: 'Best return' },
  { id: 'new', label: 'Newest' },
] as const
type Sort = (typeof SORTS)[number]['id']
const by: Record<Sort, (a: VaultRow, b: VaultRow) => number> = {
  value: (a, b) => Number(b.nav) - Number(a.nav),
  return: (a, b) => (vaultReturn(b.shareValue) ?? -9) - (vaultReturn(a.shareValue) ?? -9),
  new: (a, b) => b.created - a.created,
}
/** This many at a time: each card reads its vault's trades. */
const PAGE = 8

/**
 * User vaults (copy trading, qrdx-node docs/TRADING_FEATURES.md §9): a leader trades a margin
 * account others deposit into for shares at its value, and takes a share of their gains. Markets'
 * liquidity vaults are the same kind of account, quoted on their book by the protocol.
 */
export function VaultsView() {
  const { apiBase, network } = useNet()
  const { trading, known } = useFeatures()
  const w = useWallet()
  const list = useApi<{ vaults: VaultRow[] } & Collateral>(trading ? `${apiBase}/vaults${w.trader ? `?holder=${w.trader}` : ''}` : null, 15_000)
  useOnLanded(list.refresh)
  const [sort, setSort] = useState<Sort>('value')
  const [shown, setShown] = useState(PAGE)
  const rows = list.data?.vaults ?? []
  const user = rows.filter((v) => !v.marketMakerFor)
  const makers = rows.filter((v) => v.marketMakerFor)
  const mine = rows.filter((v) => holds(v) || same(v.leader, w.trader))
  const unit = list.data?.collateral?.symbol ?? ''
  // The node answered, and has nothing for vaults to be in.
  const closed = list.data?.collateral === null
  const best = user.reduce<number | null>((m, v) => { const r = vaultReturn(v.shareValue); return r === null ? m : Math.max(m ?? -Infinity, r) }, null)
  const none = known && !trading

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`Vaults, ${network.name}`}
        title={[{ text: 'Follow a' }, { text: 'trader', serif: true }]}
        text="Put money in with someone who trades perps. They trade it, you own a share of the result, and they keep a part of what you gain."
        actions={
          !none && (
            <Pill href="#start" variant="outline" arrow>
              Lead one yourself
            </Pill>
          )
        }
      >
        <Stats
          items={[
            { label: 'Vaults', value: list.data ? String(user.length) : '—', sub: 'led by traders' },
            { label: 'In them', value: !list.data ? '—' : user.length ? compact(user.reduce((n, v) => n + Number(v.nav), 0)) : '0', sub: unit || 'by everyone together' },
            { label: 'Depositors', value: list.data ? user.reduce((n, v) => n + v.holders, 0).toLocaleString('en-US') : '—', sub: 'leaders included' },
            { label: 'Best so far', value: returnText(best), sub: 'return since it started', tone: best === null ? 'text-muted-foreground' : toneOf(best) },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {none ? (
          <div className="mt-12 rounded-2xl border border-dashed">
            <Nothing title={`No vaults on ${network.name} yet`}>Its nodes do not run them yet. This page opens by itself once they do.</Nothing>
          </div>
        ) : (
          <>
            {mine.some(holds) && (
              <Section className="mt-12 sm:mt-16" title="Yours" text="The ring fills until your deposit can leave.">
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {mine.filter(holds).map((v) => (
                    <HoldingCard key={v.vault} v={v} trader={w.trader} unit={unit} />
                  ))}
                </div>
              </Section>
            )}

            <Section
              className={mine.some(holds) ? undefined : 'mt-12 sm:mt-16'}
              title="Find a trader"
              text={user.length ? 'The line is what each vault’s trades have made. What happened so far does not say what comes next.' : undefined}
              right={user.length > 1 && <Segment label="Order" value={sort} onChange={(v) => setSort(v as Sort)} options={SORTS.map((s) => ({ value: s.id, label: s.label }))} />}
            >
              {list.error && !list.data ? (
                <div className="rounded-2xl border border-dashed">
                  <Nothing title="Vaults could not be read">The QRDX node did not answer. This page keeps asking.</Nothing>
                </div>
              ) : !list.data ? (
                <Shimmer className="h-80 w-full rounded-2xl" />
              ) : !user.length ? (
                <div className="rounded-2xl border border-dashed">
                  <Nothing title={`Nobody leads a vault on ${network.name} yet`} action={!closed && <Pill href="#start">Be the first</Pill>}>
                    {closed ? 'Vaults hold the money perps settle in, and this network has not set one yet. They open once it does.' : 'Start one with your own money, trade it, and others can put theirs in beside it.'}
                  </Nothing>
                </div>
              ) : (
                <>
                  <div className={cn('grid grid-cols-1 gap-5', user.length > 1 && 'md:grid-cols-2')}>
                    {[...user].sort(by[sort]).slice(0, shown).map((v) => (
                      <VaultCard key={v.vault} v={v} trader={w.trader} unit={unit} />
                    ))}
                  </div>
                  {user.length > shown && (
                    <div className="mt-8 text-center">
                      <Pill variant="outline" onClick={() => setShown(shown + PAGE)}>
                        Show {Math.min(PAGE, user.length - shown)} more
                      </Pill>
                    </div>
                  )}
                </>
              )}
            </Section>

            <Section title="What you would get" text="An example, not a forecast. Drag each line to see how a deposit comes back.">
              <Example unit={unit} />
            </Section>

            <Section title="In and out" text="The same three steps for every vault.">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <How title="Put money in" text="It buys shares at what the vault is worth right then. Everyone’s share moves together from there.">
                  <span className="flex h-full w-full max-w-[240px] items-end gap-1.5">
                    {[44, 44, 44, 44].map((h, i) => (
                      <span key={i} className="flex-1 rounded-t-md bg-foreground/15" style={{ height: `${h}%` }} />
                    ))}
                    <span className="flex-1 -translate-y-3 rounded-md bg-foreground" style={{ height: '44%' }} />
                  </span>
                </How>
                <How title="It stays a day" text="A deposit is locked for 24 hours, so nobody can hop in and out around a trade. Adding more starts the day again.">
                  <span className="flex w-full items-center gap-[3px] self-center">
                    {Array.from({ length: 24 }, (_, i) => (
                      <span key={i} className={cn('h-8 flex-1 rounded-[3px]', i < 15 ? 'bg-foreground' : 'bg-foreground/15')} />
                    ))}
                  </span>
                </How>
                <How title="Take it out" text="You get what your shares are worth, less the leader’s cut of your gain. Money tied up in open trades has to free up first.">
                  <SplitBar tall className="relative w-full self-center" label="What a withdrawal is made of" parts={[{ key: 'y', label: 'You', value: 97, text: 'the rest', look: 'full' }, { key: 'l', label: 'Leader', value: 8, text: 'cut of the gain', look: 'line' }]} />
                </How>
              </div>
              <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                A leader can lose your money. The network only holds them to orders within 10% of the market price, and to owning at least {LEADER_MIN * 100}% of their own vault while anyone else is in it.
              </p>
            </Section>

            {makers.length > 0 && (
              <Section title="Market vaults" text="No trader here: the protocol quotes both sides of one market’s order book with the money in them. Whoever puts money in shares what that makes or loses.">
                <div className={cn('grid grid-cols-1 gap-5', makers.length > 1 && 'md:grid-cols-2')}>
                  {makers.slice(0, PAGE).map((v) => (
                    <VaultCard key={v.vault} v={v} trader={w.trader} unit={unit} />
                  ))}
                </div>
              </Section>
            )}

            <Start unit={unit} asset={list.data?.collateral ?? null} closed={closed} />
          </>
        )}
      </div>
    </main>
  )
}

/** Leading a vault: its name, your own money in it, and your cut, beside what that comes to. */
function Start({ unit, asset, closed }: { unit: string; asset: Collateral['collateral']; closed: boolean }) {
  const w = useWallet()
  const account = useAccount()
  const { send, busy, error } = useSend()
  const [name, setName] = useState('')
  const [amount, setAmount] = useState(String(VAULT_MIN))
  const [cut, setCut] = useState(10)
  const free = w.actingAs || !w.trader ? null : (account.data?.perp?.withdrawable ?? null)
  const over = free !== null && isAmount(amount) && Number(amount) > Number(free)
  const problem = w.actingAs
    ? 'Switch to your own account first'
    : !name.trim()
      ? 'Give it a name'
      : !isAmount(amount) || Number(amount) < VAULT_MIN
        ? `Start with at least ${VAULT_MIN}`
        : over
          ? `Not enough free ${unit || 'collateral'}`
          : null
  const mine = Number(amount) || 0
  const room = mine / LEADER_MIN - mine
  const start = async () => {
    const tx = await send('start', 'VAULT_CREATE', { name: name.trim(), amount, profit_share: String(cut / 100) }, `Start the vault ${name.trim()} with ${amount} ${unit}`)
    if (tx) setName('')
  }
  return (
    <div id="start" className="scroll-mt-8">
      <Section title="Lead one yourself" text="Your trades, other people’s money beside yours, and a part of what they gain.">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-16">
          <div>
            <Step n={1} title="Name it">
              <div className="field rounded-xl px-4 py-3">
                <label htmlFor="vault-name" className="text-xs text-muted-foreground">
                  What people will see
                </label>
                <input id="vault-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} autoComplete="off" placeholder="Steady hands" className="block h-10 w-full bg-transparent text-[22px] font-medium tracking-[-0.02em] placeholder:text-muted-foreground/50" />
              </div>
            </Step>
            <Step n={2} title="Put your own money in">
              <AmountField id="vault-amount" label={`From your free perps ${unit || 'collateral'}`} unit={unit} badge={asset ? <TokenBadge asset={asset} size="sm" /> : undefined} value={amount} onChange={setAmount} max={free} have="Free" over={over} places={2} />
              {free !== null && Number(free) < VAULT_MIN && !closed && (
                <p className="mt-2.5 text-[13px] text-muted-foreground">
                  A vault starts with {VAULT_MIN} or more.{' '}
                  <Link href="/perps" className="text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
                    Add {unit || 'some'} on the perps screen
                  </Link>
                  , then come back.
                </p>
              )}
            </Step>
            <Step n={3} title="Set your cut" right={<span className="num text-[17px] font-medium">{cut}%</span>}>
              <Slider label="Your cut of what others gain" value={cut} min={0} max={VAULT_MAX_CUT * 100} marks={[10, 20, 30]} onChange={setCut} format={(v) => `${v}%`} />
              <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
                {cut === 0 ? 'You keep nothing of what others gain.' : `When someone leaves with a gain of 100, you keep ${cut}. On a loss you get nothing.`} It cannot be changed later.
              </p>
            </Step>
          </div>
          <aside className={PANEL}>
            <p className="text-[13px] text-muted-foreground">Your vault</p>
            <p className={cn('mt-1 truncate text-[1.6rem] font-medium leading-tight tracking-[-0.03em]', !name.trim() && 'text-muted-foreground/50')}>{name.trim() || 'Its name'}</p>
            <SplitBar
              tall
              className="mt-6"
              label="Yours, and what others may add"
              parts={[
                { key: 'you', label: 'Yours', value: mine, text: compact(mine), look: 'full' },
                { key: 'room', label: 'Room for others', value: room, text: compact(room), look: 'light' },
              ]}
            />
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">You own at least {LEADER_MIN * 100}% while others are in, so put in more and there is room for more.</p>
            <dl className="my-6 border-y border-foreground/[0.07] py-2">
              <Line k="You put in" strong>
                {mine.toLocaleString('en-US')} {unit}
              </Line>
              <Line k="Your cut of gains">{cut}%</Line>
              <Line k="Vaults you can lead">5 at most</Line>
            </dl>
            <Submit closed={closed} problem={problem} busy={busy !== null} onClick={() => void start()}>
              Start the vault
            </Submit>
            <SendError text={error} />
          </aside>
        </div>
      </Section>
    </div>
  )
}
