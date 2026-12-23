'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Nothing, PageHeader, Stats } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { useAccount } from '@/lib/hooks/useAccount'
import { collateralLabel } from '@/components/trade/PerpOrderForm'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { fixed, compact, price as fmtPrice, size as fmtSize, timeAgo } from '@/lib/format'
import { isAmount } from '@/lib/decimal'
import { useApi } from '@/lib/hooks/useApi'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { shortAddr, type VaultRow } from './VaultsView'

export function VaultDetail({ address }: { address: string }) {
  const { apiBase } = useNet()
  const w = useWallet()
  const v = useApi<VaultRow>(`${apiBase}/vaults/${address}${w.trader ? `?holder=${w.trader}` : ''}`, 10_000)
  const account = useAccount()
  const unit = collateralLabel(account.data)
  const [amount, setAmount] = useState('')
  const [shares, setShares] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  if (v.error && !v.data) return <main><Nothing title="This vault could not be read">{v.error.message}</Nothing></main>
  const d = v.data
  if (!d) return <Loading />
  const leader = !!w.trader && d.leader.toLowerCase() === w.trader.toLowerCase() && !d.marketMakerFor
  const h = d.holding
  const unlock = h ? Number(h.unlock) : 0
  const locked = unlock > Date.now() / 1000
  const go = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key)
    setMsg(null)
    try {
      await fn()
      setMsg({ ok: true, text: 'Submitted: it applies with the next block.' })
      setAmount('')
      setShares('')
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }
  const positions = Object.entries(d.positions)
  return (
    <main>
      <PageHeader
        back={{ href: '/vaults', label: 'Vaults' }}
        title={[{ text: d.marketMakerFor ? `${d.marketMakerFor} market maker` : d.name || shortAddr(d.vault) }]}
        text={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="inline-flex items-center gap-1">
              <span className="font-mono text-xs">{shortAddr(d.vault)}</span> <ExplorerLink id={d.vault} />
            </span>
            {!d.marketMakerFor && (
              <span>
                Led by <span className="font-mono text-xs">{shortAddr(d.leader)}</span>
              </span>
            )}
            <span>Started {timeAgo(d.created)}</span>
          </span>
        }
      >
        <Stats
          items={[
            { label: 'Value', value: compact(Number(d.nav)), sub: `${unit}, net of open positions` },
            { label: 'Share value', value: d.shareValue ? fixed(d.shareValue, 6) : '—', sub: unit },
            { label: 'Leader’s share', value: `${(Number(d.profitShare) * 100).toFixed(0)}%`, sub: 'of what depositors gain' },
            { label: 'Depositors', value: String(d.holders) },
          ]}
        />
      </PageHeader>
      <div className="mx-auto mt-10 grid w-full max-w-[1200px] grid-cols-1 items-start gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px]">
      <section className="overflow-hidden rounded-xl border bg-card">
        <h2 className="border-b px-5 py-4 text-[15px] font-medium tracking-tight">Positions</h2>
        {positions.length === 0 ? (
          <Nothing title="Nothing open">The vault holds only collateral right now. Its positions show here as soon as the leader opens one.</Nothing>
        ) : (
          <table className="num w-full text-sm">
            <tbody>
              {positions.map(([mid, p]) => (
                <tr key={mid} className="border-t text-right first:border-t-0">
                  <td className="px-5 py-3 text-left">{mid}</td>
                  <td className={cn('px-5 py-3', Number(p.size) > 0 ? 'text-bid' : 'text-ask')}>{fmtSize(p.size)}</td>
                  <td className="px-5 py-3 text-muted-foreground">entry {fmtPrice(p.entry_price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="rounded-xl border bg-card p-5 lg:sticky lg:top-6">
        <h2 className="text-[15px] font-medium tracking-tight">Your shares</h2>
        {h && Number(h.shares) > 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {fixed(h.shares, 4)} shares worth {fixed(h.value, 2)} {unit} (cost {fixed(h.cost, 2)}){locked ? ` · locked until ${new Date(unlock * 1000).toLocaleString()}` : ''}
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">None. Deposits come from your free perps collateral and are locked for {Math.round(d.lockupSeconds / 3600)} h.</p>
        )}
        {!w.trader ? (
          <ConnectButton className="mt-3 w-full" />
        ) : (
          <div className="mt-4 grid gap-2">
            <div className="flex gap-2">
              <Input value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder={`Deposit (${unit})`} inputMode="decimal" className="num h-10 text-sm" />
              <Button
                variant="outline"
                className="h-10 w-28 shrink-0"
                disabled={!!busy || !isAmount(amount) || Number(amount) <= 0 || !!w.actingAs}
                onClick={() => void go('dep', () => w.sendExchange({ op: 'VAULT_DEPOSIT', params: { vault: d.vault, amount }, label: `Deposit ${amount} ${unit} into ${d.name || shortAddr(d.vault)}` }))}
              >
                {busy === 'dep' ? '…' : 'Deposit'}
              </Button>
            </div>
            <div className="flex gap-2">
              <Input value={shares} onChange={(e) => setShares(e.target.value.trim())} placeholder="Shares to withdraw" inputMode="decimal" className="num h-10 text-sm" />
              <Button
                variant="outline"
                className="h-10 w-28 shrink-0"
                disabled={!!busy || !h || locked || !isAmount(shares) || Number(shares) <= 0 || Number(shares) > Number(h.shares) || !!w.actingAs}
                onClick={() => void go('wd', () => w.sendExchange({ op: 'VAULT_WITHDRAW', params: { vault: d.vault, shares }, label: `Withdraw ${shares} shares of ${d.name || shortAddr(d.vault)}` }))}
              >
                {busy === 'wd' ? '…' : 'Withdraw'}
              </Button>
            </div>
          </div>
        )}
        {w.actingAs && <p className="mt-2 text-xs text-warn">Switch the trading account to your own to deposit or withdraw.</p>}
        {leader && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border p-3 text-xs">
            <span>You lead this vault: trade it from the perps screen.</span>
            <Button size="sm" onClick={() => w.setActingAs(d.vault)} asChild>
              <Link href="/perps">Trade as this vault</Link>
            </Button>
          </div>
        )}
        {msg && <p className={cn('mt-2 text-xs', msg.ok ? 'text-bid' : 'text-ask')}>{msg.text}</p>}
      </section>
      </div>
    </main>
  )
}

function Loading() {
  return (
    <main aria-busy="true">
      <PageHeader back={{ href: '/vaults', label: 'Vaults' }} title={[{ text: 'Vault' }]} text="Reading it from the node.">
        <div className="sheen h-[104px] rounded-xl" />
      </PageHeader>
    </main>
  )
}
