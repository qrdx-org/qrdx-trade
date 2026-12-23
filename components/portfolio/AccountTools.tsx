'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeftRight, KeyRound, Layers, Percent, Plus, ShieldOff } from 'lucide-react'
import { AccountLabel, usdText } from '@/components/accounts/AccountBits'
import { useAccounts } from '@/components/accounts/AccountsContext'
import { Section } from '@/components/portfolio/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAccountControl } from '@/components/trade/TradingAccount'
import { fixed, compact } from '@/lib/format'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-4)}`
const pct = (r: string | undefined) => (r === undefined ? '—' : `${(Number(r) * 100).toFixed(3)}%`)

/** One action at a time, with its outcome under it. */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const run = async (key: string, fn: () => Promise<unknown>, ok = 'Submitted: it applies with the next block.') => {
    setBusy(key)
    setMsg(null)
    try {
      await fn()
      setMsg({ ok: true, text: ok })
      return true
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
      return false
    } finally {
      setBusy(null)
    }
  }
  const note = msg && <p role="status" className={cn('mt-3 text-[13px]', msg.ok ? 'text-bid' : 'text-ask')}>{msg.text}</p>
  return { busy, run, note }
}

function Card({ icon: Icon, title, sub, children, className }: { icon: typeof Layers; title: string; sub: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col rounded-2xl border bg-card p-5 sm:p-6', className)}>
      <span className="grid h-10 w-10 place-items-center rounded-full bg-foreground/[0.06]">
        <Icon className="h-4 w-4" />
      </span>
      <h3 className="mt-5 text-[17px] font-medium tracking-tight">{title}</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{sub}</p>
      <div className="mt-6 flex-1">{children}</div>
    </section>
  )
}

/**
 * The wallet account's tools of the 2026-10 node (docs/TRADING_FEATURES.md): sub-accounts (managed
 * on /accounts), fee tier and referrals, trading keys (agents), and the dead man's switch.
 */
export function AccountTools() {
  const control = useAccountControl()
  if (!control.data) return null
  return (
    <Section className="mt-12 sm:mt-16" title="Account" text="What you pay to trade, who may trade for you, and how to keep parts of your funds apart.">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <FeesAndReferrals wide />
        <SubAccounts />
        <TradingKeys />
        <DeadMansSwitch />
      </div>
    </Section>
  )
}

/** The accounts this wallet signs for, by what each holds: one click trades as one; the rest is on /accounts. */
function SubAccounts() {
  const w = useWallet()
  const { accounts, usd, maxSubaccounts, openTransfer, openCreate } = useAccounts()
  const subs = accounts.filter((a) => a.kind !== 'main')
  const most = Math.max(...accounts.map((a) => usd(a) ?? 0), 0)
  return (
    <Card icon={Layers} title="Sub-accounts" sub={`Separate balances, margin and orders under the same wallet. ${subs.filter((a) => a.kind === 'sub').length} of ${maxSubaccounts} made.`}>
      {subs.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground">Make one per strategy, and a bad trade in it cannot reach the rest of your funds.</p>
      ) : (
        <ul className="-mx-3 space-y-1">
          {accounts.map((a) => {
            const on = w.tradingAccount?.toLowerCase() === a.address.toLowerCase()
            const v = usd(a)
            return (
              <li key={a.address}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => w.setActingAs(a.kind === 'main' ? null : a.address)}
                  className={cn('w-full rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-foreground/[0.04]', on && 'bg-foreground/[0.05]')}
                >
                  <span className="flex items-center gap-3 text-[13px]">
                    <AccountLabel account={a} className="flex-1" />
                    <span className="num money font-medium">{usdText(v)}</span>
                    <span className={cn('w-16 text-right', on ? 'font-medium' : 'text-muted-foreground')}>{on ? 'Trading' : 'Trade as'}</span>
                  </span>
                  <span className="mt-2 block h-1 overflow-hidden rounded-full bg-foreground/10">
                    <span className="block h-full rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${most > 0 ? (100 * (v ?? 0)) / most : 0}%` }} />
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-9 px-4 text-[13px]" onClick={openCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" /> New
        </Button>
        <Button size="sm" variant="outline" className="h-9 px-4 text-[13px]" onClick={() => openTransfer()} disabled={!subs.length}>
          <ArrowLeftRight className="mr-1 h-3.5 w-3.5" /> Transfer
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto h-9 px-4 text-[13px]" asChild>
          <Link href="/accounts">Manage accounts</Link>
        </Button>
      </div>
    </Card>
  )
}

const money = (v: string | number) => (Number(v) === 0 ? '$0' : compact(Number(v), '$').replace(/\.00(?=[KMBT]?$)/, ''))

/** The fee tiers as steps down: the one in force is solid, and pointing at another says what it takes and what it saves. */
function Ladder({ tiers, volume }: { tiers: { volume: string; taker: string; maker: string }[]; volume: number }) {
  const [over, setOver] = useState<number | null>(null)
  const mine = tiers.reduce((at, t, i) => (Number(t.volume) <= volume ? i : at), 0)
  const at = over ?? mine
  const t = tiers[at]
  const top = Math.max(...tiers.map((x) => Number(x.taker)))
  const next = tiers[mine + 1]
  return (
    <div onPointerLeave={() => setOver(null)}>
      <div className="grid grid-cols-2 gap-4">
        <Figure k="Orders that fill at once" v={pct(t.taker)} />
        <Figure k="Orders that wait" v={Number(t.maker) < 0 ? `${pct(t.maker.replace('-', ''))} back` : pct(t.maker)} />
      </div>
      <div className="mt-5 flex h-20 items-end gap-1" role="group" aria-label="Fee tiers">
        {tiers.map((x, i) => (
          <button
            key={x.volume}
            type="button"
            aria-label={`From ${money(x.volume)}: ${pct(x.taker)} at once, ${pct(x.maker)} waiting${i === mine ? ', yours now' : ''}`}
            onPointerEnter={() => setOver(i)}
            onFocus={() => setOver(i)}
            onBlur={() => setOver(null)}
            className="group flex h-full flex-1 items-end"
          >
            <span
              className={cn('block w-full rounded-t-[4px] transition-colors duration-300', i === mine ? 'bg-foreground' : i === at ? 'bg-foreground/45' : 'bg-foreground/15')}
              style={{ height: `${(Number(x.taker) / top) * 100}%` }}
            />
          </button>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-muted-foreground" aria-live="polite">
        {at === mine ? (
          <>
            Your tier now.{next && <> <span className="num text-foreground">{money(Number(next.volume) - volume)}</span> more volume to the next.</>}
          </>
        ) : (
          <>
            From <span className="num text-foreground">{money(t.volume)}</span> traded{at < mine ? ': you are past it' : ''}.
          </>
        )}
      </p>
    </div>
  )
}

function Figure({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted-foreground">{k}</p>
      <p className="num mt-0.5 text-xl font-medium tracking-[-0.02em]">{v}</p>
    </div>
  )
}

/** Fees and referrals; `wide` sets the two side by side across a row of its own. */
export function FeesAndReferrals({ wide = false }: { wide?: boolean }) {
  const w = useWallet()
  const control = useAccountControl()
  const fees = control.data?.fees
  const { busy, run, note } = useAction()
  const [code, setCode] = useState('')
  const [join, setJoin] = useState('')
  if (!fees) return null
  const volume = Number(fees.volume ?? 0)
  const discount = `${Number(fees.referral.referee_discount) * 100}%`
  const valid = (c: string) => /^[a-z0-9_]{3,16}$/.test(c)
  return (
    <Card icon={Percent} title="Fees and referrals" sub={`What each trade costs. It falls as you trade perps: ${money(volume)} in the last ${fees.volume_days} days. Spot books charge the same.`} className={wide ? 'lg:col-span-3' : undefined}>
      <div className={wide ? 'grid grid-cols-1 gap-x-14 gap-y-8 lg:grid-cols-2' : 'space-y-6'}>
        <Ladder tiers={fees.tiers} volume={volume} />
        <div className="space-y-3 text-[13px] leading-relaxed">
          <p className="text-[15px] font-medium tracking-tight">Referrals</p>
          {fees.referral_code ? (
            <p>
              Your referral code: <span className="font-mono font-medium">{fees.referral_code}</span>. You earn {Number(fees.referral.referrer_share) * 100}% of the fees the accounts using it pay.
            </p>
          ) : (
            <div className="flex gap-2">
              <Input value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} aria-label="A referral code of your own: 3 to 16 of a to z, 0 to 9 and _" placeholder="Pick a code to share" className="h-9 text-[13px]" maxLength={16} />
              <Button size="sm" variant="outline" className="h-9 px-4 text-[13px]" disabled={!!busy || !valid(code)} onClick={() => void run('reg', async () => { await w.sendExchange({ op: 'REFERRAL_REGISTER', params: { code }, label: `Take the referral code ${code}` }); setTimeout(control.refresh, 2000) })}>
                {busy === 'reg' ? '…' : 'Take'}
              </Button>
            </div>
          )}
          {!!(code || join) && !valid(code || join) && <p className="text-xs text-muted-foreground">A code is 3 to 16 letters, digits or _.</p>}
          {fees.referrer ? (
            <p className="text-muted-foreground">
              Referred by {short(fees.referrer)}: {discount} off your fees on the first {compact(Number(fees.referral.volume_cap))} of volume ({compact(Number(fees.referred_volume ?? 0))} used).
            </p>
          ) : volume < Number(fees.referral.join_before_volume) ? (
            <div className="flex gap-2">
              <Input value={join} onChange={(e) => setJoin(e.target.value.toLowerCase())} aria-label="Someone’s referral code" placeholder={`A friend’s code: ${discount} off fees`} className="h-9 text-[13px]" maxLength={16} />
              <Button size="sm" variant="outline" className="h-9 px-4 text-[13px]" disabled={!!busy || !valid(join)} onClick={() => void run('join', async () => { await w.sendExchange({ op: 'REFERRAL_JOIN', params: { code: join }, label: `Use the referral code ${join}` }); setTimeout(control.refresh, 2000) })}>
                {busy === 'join' ? '…' : 'Use'}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      {note}
    </Card>
  )
}

export function TradingKeys() {
  const w = useWallet()
  const control = useAccountControl()
  const agents = control.data?.agents ?? []
  const { busy, run, note } = useAction()
  const now = Date.now() / 1000
  return (
    <Card icon={KeyRound} title="Trading keys" sub="Keys that may trade for this account (never withdraw): one-click trading in a browser, or a bot. At most 10.">
      {agents.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground">None. Turn on one-click trading above an order form to add this browser.</p>
      ) : (
        <ul className="space-y-4 text-[13px]">
          {agents.map((a) => {
            const until = Number(a.valid_until)
            const mine = w.oneClick?.address.toLowerCase() === a.agent.toLowerCase()
            const expired = until > 0 && until < now
            return (
              <li key={a.agent} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{a.name || 'Unnamed'}</span>
                  {mine && <span className="ml-1 rounded bg-bid/10 px-1 text-[10px] text-bid">this browser</span>}
                  <span className="block font-mono text-muted-foreground">{short(a.agent)}</span>
                  <span className="block text-muted-foreground">
                    {until === 0 ? 'Until revoked' : expired ? 'Expired' : `Until ${new Date(until * 1000).toLocaleString()}`}
                    {a.max_notional_per_day ? ` · ${fixed(a.placed_today ?? '0', 0)} of ${fixed(a.max_notional_per_day, 0)} a day` : ''}
                  </span>
                </span>
                {!expired && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      void run(a.agent, async () => {
                        if (mine) await w.disableOneClick()
                        else await w.sendExchange({ op: 'AGENT_REVOKE', params: { agent: a.agent }, label: `Revoke trading key ${short(a.agent)}` })
                        setTimeout(control.refresh, 2000)
                      })
                    }
                    className="press h-8 rounded-full border border-foreground/15 px-3.5 text-xs font-medium hover:border-ask/50 hover:text-ask disabled:opacity-50"
                  >
                    {busy === a.agent ? '…' : 'Revoke'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {note}
    </Card>
  )
}

/** SCHEDULE_CANCEL: cancel every order, trigger and TWAP at a time unless renewed (Hyperliquid's dead man's switch). */
export function DeadMansSwitch() {
  const w = useWallet()
  const { busy, run, note } = useAction()
  const arm = (minutes: number) =>
    run(String(minutes), () =>
      w.sendExchange({
        op: 'SCHEDULE_CANCEL',
        params: { time: Math.floor(Date.now() / 1000) + minutes * 60 },
        label: `Cancel all orders in ${minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`} unless renewed`,
      })
    , 'Armed: everything is cancelled then unless you arm it again first.')
  return (
    <Card icon={ShieldOff} title="Dead man's switch" sub="Cancel every order, trigger and TWAP of the trading account at a time, unless you renew it first: for bots and for stepping away.">
      <div className="flex flex-wrap gap-2">
        {[5, 60, 24 * 60].map((m) => (
          <Button key={m} size="sm" variant="outline" className="h-9 px-4 text-[13px]" disabled={!!busy} onClick={() => void arm(m)}>
            {busy === String(m) ? '…' : `In ${m >= 60 ? `${m / 60} h` : `${m} min`}`}
          </Button>
        ))}
        <Button size="sm" variant="ghost" className="h-9 px-4 text-[13px]" disabled={!!busy} onClick={() => void run('off', () => w.sendExchange({ op: 'SCHEDULE_CANCEL', params: {}, label: "Turn off the dead man's switch" }), 'Turned off.')}>
          {busy === 'off' ? '…' : 'Turn off'}
        </Button>
      </div>
      {note}
    </Card>
  )
}
