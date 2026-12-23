'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import { Chip, Line, PANEL, showPrice, typedAmount } from '@/components/earn/bits'
import { PageHeader, WRAP } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { TokenPicker } from '@/components/swap/SwapCard'
import { PairBadge, TokenBadge } from '@/components/trade/TokenBadge'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { dec, isAmount } from '@/lib/decimal'
import { apiGet, useApi } from '@/lib/hooks/useApi'
import { FEE_TIERS, PoolType, canonicalInitialPrice, poolTypes } from '@/lib/launch'
import { useFeatures } from '@/lib/hooks/useFeatures'
import type { ApiAsset, IndexPrice } from '@/lib/types'
import type { PoolRow } from '@/components/pools/PoolsList'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

type AssetList = { assets: ApiAsset[]; tokens?: ApiAsset[] }

/**
 * Create a pool for any two tokens (CREATE_POOL). Creating a pool also creates
 * the pair's order book. Liquidity is added afterwards, from the pool's page.
 */
export function CreatePool() {
  const w = useWallet()
  const { apiBase } = useNet()
  const features = useFeatures()
  const params = useSearchParams()
  const list = useApi<AssetList>(`${apiBase}/assets?all=1`, 60_000)
  const all = useMemo(() => [...(list.data?.assets ?? []), ...(list.data?.tokens ?? [])].filter((a) => a.listed), [list.data])

  const [a, setA] = useState<string>((params.get('token') ?? '').toLowerCase())
  const [b, setB] = useState<string>('qrdx')
  const [picking, setPicking] = useState<'a' | 'b' | null>(null)
  const [feeTier, setFeeTier] = useState<number>(3000)
  const [poolType, setPoolType] = useState<PoolType>('STANDARD')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [tx, setTx] = useState<string | null>(null)
  const [poolId, setPoolId] = useState<string | null>(null)

  const find = (seg: string) => all.find((x) => x.segment === seg || x.address === seg) ?? null
  const A = find(a)
  const B = find(b)
  const existing = useApi<{ pools: PoolRow[] }>(A && B && A.segment !== B.segment ? `${apiBase}/pools?base=${A.segment}&quote=${B.segment}` : null)
  const taken = (existing.data?.pools ?? []).some((p) => p.feeTier === feeTier)
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(A && B && A.segment !== B.segment ? `${apiBase}/prices?assets=${A.segment},${B.segment}` : null, 60_000)
  const [priceA, priceB] = [A, B].map((x) => (x && prices.data?.prices[x.segment.toLowerCase()]) || null)
  const poolCosts = poolTypes(features.costs)
  const cost = poolCosts.find((p) => p.type === poolType)!

  // Wait for the pool's receipt to learn its id.
  useEffect(() => {
    if (!tx || poolId) return
    const id = setInterval(async () => {
      const r = await apiGet<{ success: boolean; error: string; data: { pool_id?: string } }>(`${apiBase}/receipts/${tx}`).catch(() => null)
      if (!r) return
      clearInterval(id)
      if (r.data.success) setPoolId(String(r.data.data.pool_id))
      else setMsg({ ok: false, text: `Creating the pool failed: ${r.data.error}` })
    }, 4000)
    return () => clearInterval(id)
  }, [tx, poolId, apiBase])

  const problem = (() => {
    if (!A || !B) return 'Choose two tokens'
    if (A.segment === B.segment) return 'Choose two different tokens'
    if (taken) return 'This pool already exists'
    if (!isAmount(price) || dec(price) <= 0n) return 'Enter a starting price'
    if (!cost.qrdx) return 'Reading the cost…'
    return null
  })()

  const submit = async () => {
    if (problem || !A?.address || !B?.address) return
    setBusy(true)
    setMsg(null)
    try {
      const [token0, token1] = A.address < B.address ? [A.address, B.address] : [B.address, A.address]
      const res = await w.sendExchange({
        op: 'CREATE_POOL',
        params: {
          token0,
          token1,
          fee_tier: feeTier,
          pool_type: poolType,
          initial_price: canonicalInitialPrice(A.address, B.address, price),
          stake_amount: cost.qrdx,
        },
        label: `Create ${A.symbol}/${B.symbol} pool (${FEE_TIERS.find((f) => f.tier === feeTier)?.rate})`,
      })
      setTx(res.txHash)
      setMsg({ ok: true, text: 'Submitted. The pool exists as soon as the next block includes it.' })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const rate = FEE_TIERS.find((f) => f.tier === feeTier)!.rate
  const publicPrice = priceA && priceB && Number(priceB.price) > 0 ? Number(priceA.price) / Number(priceB.price) : null
  const off = publicPrice && Number(price) > 0 ? Number(price) / publicPrice - 1 : null

  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/pools', label: 'Pools' }}
        title={[{ text: 'Open a' }, { text: 'market', serif: true }]}
        text={
          <>
            Four choices make a pool, and the pair’s order book with it. To launch a new coin with its market in one go, use{' '}
            <Link href="/launch" className="text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">
              Launch
            </Link>
            .
          </>
        }
      />
      <div className={cn(WRAP, 'mt-10 grid grid-cols-1 items-start gap-10 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16')}>
        <div className="space-y-14">
          <Part n={1} title="Which two tokens?" text="The first is what is being priced, the second is what it is priced in.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  ['a', A, 'Priced'],
                  ['b', B, 'Priced in'],
                ] as const
              ).map(([k, asset, label]) => (
                <button key={k} type="button" onClick={() => setPicking(k)} className="press flex items-center gap-3.5 rounded-2xl border bg-card p-4 text-left hover:border-foreground/30">
                  <TokenBadge asset={asset} size="lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted-foreground">{label}</span>
                    <span className="block truncate text-[17px] font-medium tracking-tight">{asset?.symbol ?? 'Choose a token'}</span>
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
            {[A, B]
              .filter((x) => x && !x.verified)
              .map((x) => (
                <p key={x!.segment} className="mt-3 text-xs text-warn">
                  {x!.symbol} is unverified: <span className="break-all font-mono">{x!.address}</span>
                </p>
              ))}
          </Part>

          <Part n={2} title="What does a swap cost?" text="A higher fee pays more for each swap, and wins fewer of them.">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="radiogroup" aria-label="Fee">
              {FEE_TIERS.map((f) => {
                const exists = (existing.data?.pools ?? []).find((p) => p.feeTier === f.tier)
                return (
                  <Choice key={f.tier} on={feeTier === f.tier} onPick={() => setFeeTier(f.tier)} disabled={!!exists}>
                    <span className="num block text-xl font-medium tracking-[-0.03em]">{f.rate}</span>
                    <span className="mt-1 block text-xs leading-snug text-muted-foreground">{exists ? 'Already open' : FOR[f.tier]}</span>
                  </Choice>
                )
              })}
            </div>
            {taken && (
              <p className="mt-3 text-[13px] text-muted-foreground">
                This pair already has a {rate} pool.{' '}
                <Link href={`/pools/${existing.data!.pools.find((p) => p.feeTier === feeTier)!.poolId}`} className="text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                  Add liquidity to it
                </Link>{' '}
                instead, or pick another fee.
              </p>
            )}
          </Part>

          <Part n={3} title="Where does the price start?" text="Set it with care. The first liquidity goes in at this price, and if it is off, traders take the difference from whoever provided it.">
            <div className="field rounded-2xl px-5 py-4">
              <label htmlFor="start-price" className="text-xs text-muted-foreground">
                1 {A?.symbol ?? 'token'} costs
              </label>
              <div className="flex items-center gap-3">
                <input id="start-price" value={price} onChange={(e) => setPrice(typedAmount(e.target.value))} inputMode="decimal" autoComplete="off" placeholder="0" className="num min-w-0 flex-1 bg-transparent py-1 text-[28px] font-medium tracking-[-0.03em] placeholder:text-muted-foreground/50" />
                <span className="flex items-center gap-2 text-[15px] font-medium">
                  <TokenBadge asset={B} size="sm" /> {B?.symbol ?? ''}
                </span>
              </div>
              {Number(price) > 0 && A && B && (
                <p className="num mt-1 text-xs text-muted-foreground">
                  1 {B.symbol} = {showPrice(1 / Number(price))} {A.symbol}
                </p>
              )}
            </div>
            {publicPrice !== null && (
              <p className="num mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
                Elsewhere it is about {showPrice(publicPrice)} {B!.symbol}
                {off !== null && Math.abs(off) > 0.02 && <span className="text-warn">Yours is {Math.abs(off * 100).toFixed(Math.abs(off) < 0.1 ? 1 : 0)}% {off > 0 ? 'above' : 'below'}</span>}
                <Chip onClick={() => setPrice(showPrice(publicPrice).replace(/,/g, ''))}>Use it</Chip>
              </p>
            )}
          </Part>

          <Part n={4} title="How do you back it?" text="Opening a pool costs QRDX. You choose whether you can get it back.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="How to pay for the pool">
              {poolCosts.map((p) => (
                <Choice key={p.type} on={poolType === p.type} onPick={() => setPoolType(p.type)}>
                  <span className="block text-[17px] font-medium tracking-tight">{p.label}</span>
                  <span className="mt-1.5 block text-[13px] leading-relaxed text-muted-foreground">{p.detail}</span>
                </Choice>
              ))}
            </div>
          </Part>
        </div>

        <aside className={PANEL}>
          <div className="flex items-center gap-3">
            <PairBadge base={A} quote={B} size="lg" />
            <div>
              <p className="text-[17px] font-medium tracking-tight">
                {A?.symbol ?? '…'}/{B?.symbol ?? '…'}
              </p>
              <p className="text-[13px] text-muted-foreground">Your new pool</p>
            </div>
          </div>
          <dl className="mt-6 border-y border-foreground/[0.07] py-2">
            <Line k="Fee on each swap">{rate}</Line>
            <Line k="To people with liquidity">70% of it</Line>
            <Line k="To you, for opening it">15% of it</Line>
            <Line k="Starting price">{Number(price) > 0 && B ? `${showPrice(Number(price))} ${B.symbol}` : '—'}</Line>
            <Line k={poolType === 'SUBSIDIZED' ? 'You burn' : 'You stake'} strong>
              {cost.qrdx ? `${Number(cost.qrdx).toLocaleString('en-US')} QRDX` : '—'}
            </Line>
          </dl>
          <div className="mt-6">
            {!w.trader ? (
              <ConnectButton className="h-12 w-full justify-center text-[15px]" />
            ) : poolId ? (
              <Button className="h-12 w-full text-[15px]" asChild>
                <Link href={`/pools/${poolId}`}>Add the first liquidity</Link>
              </Button>
            ) : (
              <Button className="h-12 w-full text-[15px]" disabled={!!problem || busy || !!tx || !w.rightNetwork} onClick={submit}>
                {busy ? 'Confirm in wallet…' : tx ? 'Waiting for the block…' : (problem ?? 'Open the pool')}
              </Button>
            )}
          </div>
          {msg && <p className={cn('mt-3 text-xs leading-relaxed', msg.ok ? 'text-muted-foreground' : 'text-ask')}>{msg.text}</p>}
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">It opens empty. You add liquidity on its own page, once the block has it.</p>
        </aside>
      </div>

      <TokenPicker
        open={picking !== null}
        assets={all}
        onClose={() => setPicking(null)}
        onPick={(x) => {
          if (picking === 'a') setA(x.segment)
          else setB(x.segment)
          setPicking(null)
        }}
      />
    </main>
  )
}

const FOR: Record<number, string> = { 100: 'Two dollars', 500: 'Pairs that move together', 3000: 'Most pairs', 10000: 'New or rare coins' }

function Part({ n, title, text, children }: { n: number; title: string; text: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex gap-4">
        <span className="num mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-foreground/20 text-[13px]">{n}</span>
        <div>
          <h2 className="text-[1.3rem] font-medium leading-tight tracking-[-0.03em]">{title}</h2>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">{text}</p>
        </div>
      </div>
      <div className="mt-6 sm:pl-11">{children}</div>
    </section>
  )
}

function Choice({ on, onPick, disabled, children }: { on: boolean; onPick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onPick} className={cn('press flex flex-col items-start justify-start rounded-2xl border bg-card p-4 text-left transition-[border-color,box-shadow] duration-300 disabled:opacity-45', on ? 'border-foreground shadow-[inset_0_0_0_1px_hsl(var(--foreground))]' : 'hover:border-foreground/30')}>
      {children}
    </button>
  )
}
