'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, Plus } from 'lucide-react'
import { Block, Nothing, PageHeader, Pill, Stats, WRAP } from '@/components/motion'
import { Welcome } from '@/components/chrome/Welcome'
import { AccountLabel, usdText } from '@/components/accounts/AccountBits'
import { useAccounts } from '@/components/accounts/AccountsContext'
import { DeadMansSwitch, FeesAndReferrals, TradingKeys } from '@/components/portfolio/AccountTools'
import { CopyIcon } from '@/components/portfolio/Portfolio'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { Button } from '@/components/ui/button'
import { S } from '@/lib/decimal'
import { fixed, size as fmtSize, tone } from '@/lib/format'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { accountName } from '@/lib/subaccounts'
import type { AccountSummary } from '@/lib/types'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const collateral = (t: string) => (t.toUpperCase() === 'QRDX' ? 'QRDX' : 'USDC')
const orders = (a: AccountSummary) => a.spotOrders + (a.perp?.orders ?? 0) + a.triggers

/**
 * The wallet account and every account it signs for, side by side: what each holds, its perps
 * account and orders, with moving funds between them, creating one, and switching which one the
 * trading screens use. The account-wide settings (fees, trading keys, dead man's switch) under it.
 */
export function AccountsView() {
  const w = useWallet()
  const features = useFeatures()
  const { accounts, loaded, available, usd, totalUsd, maxSubaccounts, openTransfer, openCreate } = useAccounts()
  const [open, setOpen] = useState<string | null>(null)

  if (w.status !== 'connected' || !w.trader) return <Disconnected />
  if (features.known && !features.trading) {
    return <Notice title="Not on this network yet" text="This network's node has no sub-accounts. They arrive with qrdx-node's 2026-10 release." />
  }

  const subs = accounts.filter((a) => a.kind === 'sub')
  // Perps equity alone: the account's value without its spot balances.
  const perpsUsd = accounts.reduce((s, a) => s + ((a.perp && usd({ ...a, balances: [] })) || 0), 0)
  const openOrders = accounts.reduce((s, a) => s + orders(a), 0)
  const unfunded = subs.filter((a) => S.isZero(a.qrdx) && (a.balances.length > 0 || a.spotOrders > 0))

  return (
    <main>
      <PageHeader
        eyebrow="Accounts"
        title={[{ text: 'One wallet,' }, { text: 'separate', serif: true }, { text: 'risk' }]}
        text="Your wallet account and the sub-accounts and vaults it signs for. Each keeps its own balances, margin, orders and positions, so a strategy’s risk stays in its own account."
        actions={
          <>
            <Pill variant="outline" icon={<ArrowLeftRight />} onClick={() => openTransfer()} disabled={!available || subs.length === 0}>
              Transfer
            </Pill>
            <Pill icon={<Plus />} onClick={openCreate} disabled={!available || subs.length >= maxSubaccounts}>
              New sub-account
            </Pill>
          </>
        }
      >
        <Stats
          items={[
            { label: 'Total value', value: loaded ? usdText(totalUsd) : '—', sub: 'All accounts, USD reference prices' },
            { label: 'Sub-accounts', value: loaded ? String(subs.length) : '—', sub: subs.length ? `${subs.filter((a) => a.balances.length).length} funded, up to ${maxSubaccounts}` : `None yet, up to ${maxSubaccounts}` },
            { label: 'Perps equity', value: loaded ? usdText(perpsUsd) : '—', sub: `${accounts.reduce((s, a) => s + (a.perp?.positions ?? 0), 0)} open positions` },
            { label: 'Open orders', value: loaded ? String(openOrders) : '—', sub: 'Spot, perps and triggers' },
          ]}
        />
      </PageHeader>
      <div className={WRAP}>
      {unfunded.length > 0 && (

        <div className="mt-8 flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
          <span className="flex-1">
            {unfunded.length === 1 ? `${accountName(unfunded[0])} holds funds but no QRDX` : `${unfunded.length} sub-accounts hold funds but no QRDX`}. A sub-account pays its own gas, so it cannot trade until it has some.
          </span>
          <Button size="sm" variant="outline" onClick={() => openTransfer({ to: unfunded[0].address, asset: 'QRDX' })}>
            Send QRDX
          </Button>
        </div>
      )}

      <section className="mt-10 overflow-hidden rounded-xl border bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_90px_minmax(0,0.8fr)_110px_60px_272px] gap-4 border-b px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground lg:grid">
          <span>Account</span>
          <span className="text-right">Value</span>
          <span>Holdings</span>
          <span className="text-right">Perps equity</span>
          <span className="text-right">Orders</span>
          <span className="text-right">Actions</span>
        </div>
        {!loaded ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 sheen rounded-md" />
            ))}
          </div>
        ) : (
          accounts.map((a) => (
            <Fragment key={a.address}>
              <AccountRow account={a} usd={usd(a)} open={open === a.address} onToggle={() => setOpen(open === a.address ? null : a.address)} />
              {open === a.address && <AccountDetail account={a} />}
            </Fragment>
          ))
        )}
        {loaded && subs.length === 0 && (
          <Nothing
            title="No sub-accounts yet"
            className="border-t"
            action={
              <Pill icon={<Plus />} onClick={openCreate}>
                New sub-account
              </Pill>
            }
          >
            Create one to trade a strategy with its own margin: a loss there cannot touch the rest of your funds. You can create up to {maxSubaccounts}.
          </Nothing>
        )}
      </section>

      <Block label="Settings" right="For the wallet account and everything it signs for">
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <FeesAndReferrals />
          <TradingKeys />
          <DeadMansSwitch />
        </div>
      </Block>
      </div>
    </main>
  )
}

function AccountRow({ account: a, usd, open, onToggle }: { account: AccountSummary; usd: number | null; open: boolean; onToggle: () => void }) {
  const w = useWallet()
  const router = useRouter()
  const { openTransfer } = useAccounts()
  const active = (w.tradingAccount ?? '').toLowerCase() === a.address.toLowerCase()
  const trade = () => w.setActingAs(a.kind === 'main' ? null : a.address)
  const top = a.balances.slice(0, 3)
  return (
    <div
      className={cn(
        'grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 border-b px-4 py-3 transition-colors last:border-b-0 hover:bg-foreground/[0.04] lg:grid-cols-[minmax(0,1fr)_90px_minmax(0,0.8fr)_110px_60px_272px]',
        open && 'bg-foreground/[0.04]'
      )}
      onClick={onToggle}
    >
      <div className="flex min-w-0 items-center gap-2">
        <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo', open && 'rotate-90')} />
        <AccountLabel account={a} address />
        {active && <span className="hidden shrink-0 rounded-full bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background sm:inline">Trading</span>}
      </div>
      <div className="num text-right text-sm font-medium">{usdText(usd)}</div>
      <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs lg:col-span-1">
        {top.length === 0 ? (
          <span className="text-muted-foreground">Empty</span>
        ) : (
          top.map((b) => (
            <span key={b.asset.segment} className="num flex items-center gap-1">
              <TokenBadge asset={b.asset} size="xs" />
              {fmtSize(S.add(b.balance, b.inOrders), 2)} <span className="text-muted-foreground">{b.asset.symbol}</span>
            </span>
          ))
        )}
        {a.balances.length > 3 && <span className="text-muted-foreground">+{a.balances.length - 3}</span>}
        {a.kind === 'sub' && S.isZero(a.qrdx) && a.balances.length > 0 && (
          <span className="flex items-center gap-1 text-warn" title="A sub-account pays its own gas">
            <AlertTriangle className="h-3 w-3" /> no QRDX for gas
          </span>
        )}
      </div>
      <div className="hidden text-right text-xs lg:block">
        {a.perp && !S.isZero(a.perp.equity) ? (
          <>
            <div className="num font-medium">
              {fixed(a.perp.equity, 2)} {collateral(a.perp.collateralToken)}
            </div>
            {a.perp.positions > 0 && <div className={cn('num', tone(a.perp.unrealizedPnl))}>{fixed(a.perp.unrealizedPnl, 2)} uPnL</div>}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </div>
      <div className="num hidden text-right text-xs lg:block">{orders(a) || <span className="text-muted-foreground">—</span>}</div>
      <div className="col-span-2 flex flex-wrap justify-end gap-1.5 lg:col-span-1" onClick={(e) => e.stopPropagation()}>
        {a.kind === 'sub' && (
          <>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => openTransfer({ to: a.address })} title="Move funds into it">
              <ArrowDownLeft className="mr-1 h-3 w-3" /> Deposit
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => openTransfer({ from: a.address })} disabled={!a.balances.some((b) => !S.isZero(b.balance))} title="Move funds out of it">
              <ArrowUpRight className="mr-1 h-3 w-3" /> Withdraw
            </Button>
          </>
        )}
        {a.kind === 'vault' && (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => router.push(`/vaults/${a.address}`)}>
            Vault page
          </Button>
        )}
        <Button size="sm" variant={active ? 'secondary' : 'default'} className="h-7 px-2.5 text-xs" disabled={active} onClick={() => (trade(), router.push('/trade'))}>
          {active ? 'Trading as' : 'Trade as'}
        </Button>
      </div>
    </div>
  )
}

function AccountDetail({ account: a }: { account: AccountSummary }) {
  const w = useWallet()
  const router = useRouter()
  return (
    <div className="grid gap-4 border-b bg-foreground/[0.02] px-4 py-4 text-xs lg:grid-cols-[2fr_1fr]">
      <div className="min-w-0">
        <div className="mb-2 font-medium text-muted-foreground">Balances</div>
        {a.balances.length === 0 ? (
          <p className="text-muted-foreground">Nothing here yet.</p>
        ) : (
          <table className="num w-full">
            <thead>
              <tr className="text-left text-[11px] text-muted-foreground">
                <th className="pb-1 font-normal">Asset</th>
                <th className="pb-1 text-right font-normal">Available</th>
                <th className="pb-1 text-right font-normal">In orders</th>
              </tr>
            </thead>
            <tbody>
              {a.balances.map((b) => (
                <tr key={b.asset.segment} className="border-t border-border/60">
                  <td className="py-1.5">
                    <span className="flex items-center gap-1.5">
                      <TokenBadge asset={b.asset} size="xs" /> {b.asset.symbol}
                    </span>
                  </td>
                  <td className="py-1.5 text-right">{fmtSize(b.balance)}</td>
                  <td className="py-1.5 text-right text-muted-foreground">{S.isZero(b.inOrders) ? '—' : fmtSize(b.inOrders)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="space-y-3">
        <div>
          <div className="mb-1 font-medium text-muted-foreground">Address</div>
          <div className="flex items-center gap-2">
            <span className="min-w-0 break-all font-mono text-[11px]">{a.address}</span>
            <CopyIcon value={a.address} />
            <ExplorerLink id={a.address} />
          </div>
        </div>
        {a.perp && (
          <div>
            <div className="mb-1 font-medium text-muted-foreground">Perps</div>
            <dl className="num grid grid-cols-2 gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Collateral</dt>
              <dd className="text-right">{fixed(a.perp.collateral, 2)}</dd>
              <dt className="text-muted-foreground">Withdrawable</dt>
              <dd className="text-right">{fixed(a.perp.withdrawable, 2)}</dd>
              <dt className="text-muted-foreground">Positions</dt>
              <dd className="text-right">{a.perp.positions}</dd>
              <dt className="text-muted-foreground">Unrealized</dt>
              <dd className={cn('text-right', tone(a.perp.unrealizedPnl))}>{fixed(a.perp.unrealizedPnl, 2)}</dd>
            </dl>
          </div>
        )}
        <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => (w.setActingAs(a.kind === 'main' ? null : a.address), router.push('/portfolio'))}>
          Open its portfolio
        </Button>
      </div>
    </div>
  )
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main>
      <PageHeader eyebrow="Accounts" title={[{ text: title }]} text={text} />
    </main>
  )
}

function Disconnected() {
  return (
    <Welcome
      eyebrow="Accounts"
      title={[{ text: 'One wallet,' }, { text: 'separate', serif: true }, { text: 'risk' }]}
      text="Connect the QRDX Wallet to manage its sub-accounts: separate balances and margin for each strategy, all signed for by the one wallet."
      points={[
        ['Isolated risk', 'A liquidation in one sub-account cannot touch the funds in another.'],
        ['One wallet', 'Up to 20 sub-accounts, all signed for by the same key. No new seed phrase.'],
        ['Instant transfers', 'Move any asset between them on chain, from one dialog.'],
      ]}
    />
  )
}
