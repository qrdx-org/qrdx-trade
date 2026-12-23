'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Chip, Choice, Line, PANEL, Part, SendError, SplitBar, Submit, TextField, typedAmount } from '@/components/earn/bits'
import { CoinCard, type CoinView } from '@/components/launch/CoinCard'
import { CurveChart, FirstBuy } from '@/components/launch/CurveChart'
import { useLaunchJob, type Kind } from '@/components/launch/job'
import { LaunchProgress } from '@/components/launch/LaunchProgress'
import { TokenStandard } from '@/components/launch/TokenStandard'
import { Disclosure, Nothing, PageHeader, Pill, Segment, Shimmer, Slider, WRAP } from '@/components/motion'
import type { PoolRow } from '@/components/pools/PoolsList'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { isTokenAddress } from '@/lib/assets'
import { dec, round, str } from '@/lib/decimal'
import { compact, fixed, price as fmtPrice } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { FEE_TIERS, PLAIN_TOKEN, PoolType, deployParams, extensionSummary, isAuthorityAddress, launchCurve, poolTypes, tickSpacing, untradableReason, validateLaunch, type TokenExtensions } from '@/lib/launch'
import type { AccountResponse, ApiAsset, IndexPrice, Launch } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

interface TokenInfo extends ApiAsset {
  token: { totalSupply: string; creator: string; mintAuthority: string | null; freezeAuthority: string | null } | null
}

const isDec = (v: string) => /^\d+(\.\d+)?$/.test(v)
/** A share of `of`, rounded down to 18 places. */
const share = (of: string, pct: number) => (!isDec(of) ? '0' : pct >= 100 ? of : round(str((dec(of) * BigInt(pct)) / 100n), 18, 'down'))
const SUPPLIES = [
  ['1000000', '1M'],
  ['100000000', '100M'],
  ['1000000000', '1B'],
  ['1000000000000', '1T'],
] as const
const CAPS_USD = [1000, 5000, 25_000]
const link = 'text-foreground underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground'

/**
 * Make a coin, one question at a time, with the coin itself beside the questions as people will see it.
 * `?token=0x…` starts a market for a coin that already exists instead. What is signed: lib/launch.ts
 * and job.ts.
 */
export function CreateCoin() {
  const param = useSearchParams().get('token')
  const existing = param && isTokenAddress(param) ? param.toLowerCase() : null
  // A form of its own for each coin: nothing typed for one carries over to another.
  return <Form key={existing ?? 'new'} existing={existing} />
}

function Form({ existing }: { existing: string | null }) {
  const w = useWallet()
  const router = useRouter()
  const { apiBase, network } = useNet()
  const features = useFeatures()
  const run = useLaunchJob()
  const { job } = run
  const assets = useApi<{ assets: ApiAsset[] }>(`${apiBase}/assets`, 60_000)
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(`${apiBase}/prices`, 60_000)
  const others = useApi<{ launches: Launch[] }>(existing ? null : `${apiBase}/launches?limit=200`, 60_000)
  const info = useApi<TokenInfo>(existing ? `${apiBase}/assets/${existing}` : null)
  const holdings = useApi<AccountResponse>(existing && w.trader ? `${apiBase}/accounts/${w.trader}?tokens=${existing}` : null, 10_000)

  const [choice, setChoice] = useState<'launch' | 'token'>('launch')
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [supply, setSupply] = useState('1000000000')
  const [quoteSeg, setQuoteSeg] = useState('')
  const [startCap, setStartCap] = useState('')
  const [multiple, setMultiple] = useState(100)
  /** New coin: the part of the supply its creator keeps. A coin that exists: the part of the holding that goes on the curve. */
  const [keep, setKeep] = useState(0)
  const [put, setPut] = useState(100)
  const [mintMode, setMintMode] = useState<'none' | 'self' | 'other'>('none')
  const [mintOther, setMintOther] = useState('')
  const [maxSupply, setMaxSupply] = useState('')
  const [extensions, setExtensions] = useState<TokenExtensions>(PLAIN_TOKEN)
  const [feeTier, setFeeTier] = useState<number>(10000)
  const [poolType, setPoolType] = useState<PoolType>('SUBSIDIZED')
  const [qrdxBalance, setQrdxBalance] = useState<string | null>(null)

  // What a coin can be priced in: verified assets with a token on this network, native QRDX first.
  const quotes = useMemo(() => (assets.data?.assets ?? []).filter((a) => a.listed && a.address && a.address !== existing).sort((a, b) => Number(b.slug === 'qrdx') - Number(a.slug === 'qrdx')), [assets.data, existing])
  const noQuotes = !!assets.data && !quotes.length
  // Transfer-fee, soulbound and default-frozen tokens cannot be pooled: those are made alone.
  const untradable = existing ? null : untradableReason(extensions)
  const kind: Kind = existing ? 'market' : noQuotes || untradable ? 'token' : choice
  const withMarket = kind !== 'token'

  useEffect(() => {
    if (!quoteSeg && quotes[0]) setQuoteSeg(quotes[0].segment)
  }, [quotes, quoteSeg])
  const quote = quotes.find((q) => q.segment === quoteSeg) ?? null
  const quoteUsd = quote?.slug ? Number(prices.data?.prices[quote.slug]?.price ?? 0) || null : null
  const capFor = (usd: number) => (quoteUsd ? round(String(usd / quoteUsd), quoteUsd > 100 ? 4 : 2) : String(usd))
  // About $5,000 to start with when the quote has a USD price, else 5,000 units.
  const priced = prices.data !== null
  useEffect(() => {
    if (quote && priced) setStartCap(capFor(5000))
  }, [quote?.segment, priced]) // eslint-disable-line react-hooks/exhaustive-deps

  const token = info.data
  const coinName = existing ? (token?.name ?? '') : name.trim()
  const coinSymbol = existing ? (token?.symbol ?? '') : symbol.trim()
  const totalSupply = existing ? (token?.token?.totalSupply ?? '0') : supply
  const holding = holdings.data?.balances.find((b) => b.asset.address === existing)?.balance ?? '0'
  const kept = kind === 'token' ? supply : share(supply, keep)
  const curveAmount = existing ? share(holding, put) : isDec(supply) ? str(dec(supply) - dec(kept)) : '0'

  // QRDX to pay for the pool: read from the wallet, which knows the PQ account's ledger id.
  const { wallet, account, rightNetwork } = w
  useEffect(() => {
    const p = wallet?.provider
    if (!p || !account?.pqAccountId || !rightNetwork) return setQrdxBalance(null)
    p.request<string>({ method: 'eth_getBalance', params: [account.pqAccountId, 'latest'] })
      // Wei are 18-place QRDX, which is exactly how lib/decimal scales: str(wei) is the QRDX amount.
      .then((hex) => setQrdxBalance(str(BigInt(hex))))
      .catch(() => setQrdxBalance(null))
  }, [wallet, account, rightNetwork, job?.stage])
  const costs = poolTypes(features.costs)
  const cost = costs.find((p) => p.type === poolType)!

  // The node refuses a second pool of a pair at the same fee.
  const pairPools = useApi<{ pools: PoolRow[] }>(existing && quote ? `${apiBase}/pools?base=${existing}&quote=${quote.segment}` : null)
  const taken = (pairPools.data?.pools ?? []).find((p) => p.feeTier === feeTier)

  const startPrice = isDec(startCap) && isDec(totalSupply) && dec(totalSupply) > 0n && Number(startCap) > 0 ? Number(startCap) / Number(totalSupply) : null
  const fits = useMemo(() => {
    if (!withMarket || !quote?.address || !startPrice) return null
    try {
      // A new token's address is not known yet; which side of the pair it lands on can move the
      // curve by up to one tick, so the page says "about".
      return launchCurve({ token: existing ?? '0x' + '0'.repeat(40), quote: quote.address, startPrice, multiple, spacing: tickSpacing(feeTier) })
    } catch (e) {
      return (e as Error).message
    }
  }, [withMarket, existing, quote, startPrice, multiple, feeTier])
  const [from, to, amount] = [typeof fits === 'object' ? fits?.startPrice : undefined, typeof fits === 'object' ? fits?.endPrice : undefined, Number(curveAmount)]
  const shape = useMemo(() => (from && to && amount > 0 ? { supply: amount, from, to } : null), [from, to, amount])

  const mintAuthority = mintMode === 'self' ? w.trader : mintMode === 'other' ? mintOther.trim() : null
  const spec = { name, symbol, supply, keep: kept, tokenOnly: kind === 'token', mintAuthority: mintMode === 'self' ? (w.trader ?? '0x' + '0'.repeat(40)) : mintAuthority, maxSupply: mintMode === 'none' ? '' : maxSupply.trim(), extensions, creator: w.trader }
  const powers = extensionSummary(extensions, w.trader)
  const same = existing || !coinSymbol ? 0 : (others.data?.launches ?? []).filter((l) => l.token.symbol.toUpperCase() === coinSymbol).length
  const famous = !existing && coinSymbol ? (assets.data?.assets ?? []).find((a) => a.symbol.toUpperCase() === coinSymbol) : null

  const problem = (() => {
    if (existing) {
      if (info.error) return info.error.message
      if (!token?.token) return 'Reading the coin…'
      if (dec(curveAmount) <= 0n) return `You hold no ${coinSymbol}`
    } else {
      if (!name.trim()) return 'Give it a name'
      if (!symbol.trim()) return 'Give it a ticker'
      if (mintMode === 'other' && !isAuthorityAddress(mintOther.trim())) return 'Enter who can make more'
      const v = validateLaunch(spec)
      if (v) return v
    }
    if (!withMarket) return null
    if (!quote) return 'Choose what it is priced in'
    if (taken) return 'This market is open already'
    if (!startPrice) return 'Enter what it is worth at the start'
    if (typeof fits === 'string') return fits
    if (!cost.qrdx) return 'Reading the cost…'
    if (qrdxBalance !== null && dec(qrdxBalance) < dec(cost.qrdx) + dec('1')) return `You need ${Number(cost.qrdx) + 1} QRDX for the pool and gas`
    return null
  })()

  const start = () =>
    void run.start({
      kind,
      name: coinName,
      symbol: coinSymbol,
      supply,
      existingToken: existing,
      deploy: existing ? null : deployParams({ ...spec, mintAuthority }),
      market: withMarket ? { quote: { segment: quote!.segment, address: quote!.address!, symbol: quote!.symbol }, curveAmount, startPrice: startPrice!, multiple, feeTier, poolType, cost: cost.qrdx } : null,
    })

  if (job)
    return (
      <LaunchProgress
        job={job}
        busy={run.busy}
        msg={run.msg}
        onDeposit={run.deposit}
        onReset={() => {
          run.reset()
          if (existing) router.push('/launch/new')
        }}
        onStartMarket={() => {
          run.reset()
          router.push(`/launch/new?token=${job.tokenAddress}`)
        }}
      />
    )

  const unit = quote?.symbol ?? ''
  const rate = Number(FEE_TIERS.find((f) => f.tier === feeTier)!.tier) / 1e6
  const view: CoinView = {
    asset: { symbol: coinSymbol, name: coinName, color: token?.color ?? '', verified: !!token?.verified, image: token?.image ?? null, slug: token?.slug ?? null },
    address: existing,
    creator: existing ? (token?.token?.creator ?? null) : w.trader,
    createdAt: null,
    supply: totalSupply,
    fixedSupply: existing ? !token?.token?.mintAuthority : mintMode === 'none',
    freezable: existing ? !!token?.token?.freezeAuthority : extensions.freeze !== 'none',
    href: null,
    market: withMarket && startPrice ? { unit, cap: startCap, capUsd: quoteUsd ? String(Number(startCap) * quoteUsd) : null, price: String(startPrice), change24h: null, volume24h: null, curve: { sold: 0, raised: 0 } } : null,
    powers: [extensions.pausable && 'Can be paused', extensions.nonTransferable && 'Cannot be sent', extensions.transferFeeBps.trim() !== '' && 'Fee on transfers', !!extensions.permanentDelegate.trim() && 'Can be taken back'].filter((x): x is string => !!x && !existing),
  }
  let n = 0

  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/launch', label: 'Launch' }}
        title={existing ? [{ text: 'Start its' }, { text: 'market', serif: true }] : [{ text: 'Make a' }, { text: 'coin', serif: true }]}
        text={
          existing ? (
            <>
              A pool for a coin that already exists, with a curve that sells yours from the price you choose. Or{' '}
              <Link href="/launch/new" className={link}>
                make a new coin
              </Link>
              .
            </>
          ) : (
            'A few questions, and the coin beside them as people will see it. Nothing is sent until you sign.'
          )
        }
      />
      <div className={cn(WRAP, 'mt-10 grid grid-cols-1 items-start gap-10 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16')}>
        <div className="space-y-14">
          {existing ? (
            <Part n={++n} title={`Start a market for ${coinSymbol || 'a coin'}`} text="Any holder can. What you put on the curve is for sale; the rest stays in your wallet.">
              {info.error ? (
                <div className="rounded-2xl border border-dashed">
                  <Nothing title="No such coin here" action={<Pill href="/launch">See every coin</Pill>}>
                    {info.error.message}
                  </Nothing>
                </div>
              ) : !token ? (
                <Shimmer className="h-40 rounded-2xl" />
              ) : (
                <div className="rounded-2xl border bg-card p-5">
                  <div className="flex items-center gap-3">
                    <TokenBadge asset={token} size="lg" />
                    <div className="min-w-0">
                      <p className="truncate text-[17px] font-medium tracking-tight">{token.name}</p>
                      <p className="break-all font-mono text-[11px] text-muted-foreground">{token.address}</p>
                    </div>
                  </div>
                  {!token.verified && <p className="mt-3 text-xs text-warn">Unverified: anyone can use this name.</p>}
                  <div className="mt-6 flex items-baseline justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">On the curve</span>
                    <span className="num font-medium">
                      {compact(curveAmount)} of your {compact(holding)}
                    </span>
                  </div>
                  <div className="mt-3">
                    <Slider label="How much of your coins goes on the curve" value={put} min={1} max={100} marks={[25, 50, 75, 100]} onChange={setPut} format={(v) => `${v}%`} disabled={dec(holding) <= 0n} />
                  </div>
                </div>
              )}
            </Part>
          ) : (
            <>
              <Part n={++n} title="What is it called?" text="The name and ticker people see. Anyone can use any name, so yours is not reserved.">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                  <TextField id="coin-name" label="Name" value={name} onChange={setName} maxLength={64} placeholder="Quantum Frog" />
                  <TextField id="coin-ticker" label="Ticker" value={symbol} onChange={(v) => setSymbol(v.replace(/\s/g, '').toUpperCase())} maxLength={16} placeholder="QFROG" />
                </div>
                {famous ? (
                  <p className="mt-3 text-[13px] text-warn">{famous.symbol} is {famous.name}, a verified asset. Yours will always be marked as unverified beside it.</p>
                ) : (
                  same > 0 && (
                    <p className="mt-3 text-[13px] text-muted-foreground">
                      {same === 1 ? 'Another coin uses' : `${same} other coins use`} {coinSymbol} already. People can only tell them apart by address.
                    </p>
                  )
                )}
              </Part>

              <Part n={++n} title="Should people be able to buy it?" text="A market is a pool with your coins in it. You can also start one later.">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="With a market or without">
                  <Choice on={kind === 'launch'} onPick={() => setChoice('launch')} disabled={noQuotes || !!untradable} title="Coin and market">
                    On sale from the next block. {cost.qrdx ? `${cost.verb} ${Number(cost.qrdx).toLocaleString('en-US')} QRDX for the pool.` : ''}
                  </Choice>
                  <Choice on={kind === 'token'} onPick={() => setChoice('token')} title="Token only">
                    All of it in your wallet, for the price of gas.
                  </Choice>
                </div>
                {untradable && <p className="mt-3 text-[13px] leading-relaxed text-warn">{untradable} So it is made without a market.</p>}
                {noQuotes && <p className="mt-3 text-[13px] leading-relaxed text-warn">{network.name} has no verified asset to price it in yet, so only the coin can be made for now.</p>}
              </Part>

              <Part n={++n} title={withMarket ? 'How many are there, and who gets them?' : 'How many are there?'} text={mintMode === 'none' ? 'This is all there will ever be, unless you say otherwise below.' : 'Made now. More can be made later, as you chose below.'}>
                <TextField
                  id="coin-supply"
                  label="Coins"
                  value={supply}
                  onChange={(v) => setSupply(typedAmount(v))}
                  inputMode="decimal"
                  right={
                    <span className="hidden gap-1.5 sm:flex">
                      {SUPPLIES.map(([v, l]) => (
                        <Chip key={v} active={supply === v} onClick={() => setSupply(v)}>
                          {l}
                        </Chip>
                      ))}
                    </span>
                  }
                />
                <p className="num mt-2 text-xs text-muted-foreground">{isDec(supply) ? Number(supply).toLocaleString('en-US') : 'Enter a number'}</p>
                {withMarket && (
                  <div className="mt-7">
                    <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
                      <span className="text-muted-foreground">You keep</span>
                      <span className="num text-[17px] font-medium tracking-tight">{keep}%</span>
                    </div>
                    <Slider label="Keep for yourself" value={keep} min={0} max={90} marks={[0, 10, 25, 50]} onChange={setKeep} format={(v) => `${v}%`} />
                    <SplitBar
                      tall
                      className="mt-6"
                      label="Where the coins go"
                      parts={[
                        { key: 'curve', label: 'For sale on the curve', value: 100 - keep, text: compact(curveAmount), look: 'full' },
                        { key: 'kept', label: 'In your wallet', value: keep, text: keep ? compact(kept) : 'none', look: 'line' },
                      ]}
                    />
                    {keep > 20 && <p className="mt-3 text-[13px] text-muted-foreground">Everyone can see what you hold. The more you keep, the more buyers worry that you will sell it.</p>}
                  </div>
                )}
              </Part>
            </>
          )}

          {withMarket && (
            <Part n={++n} title="Where does the price start, and end?" text="All the coins together are worth this much at the first buy. The price climbs from there as they sell.">
              {quotes.length > 1 && (
                <div className="mb-5 flex flex-wrap items-center gap-3">
                  <span className="text-sm text-muted-foreground">Priced in</span>
                  <Segment label="Priced in" value={quoteSeg} onChange={setQuoteSeg} options={quotes.map((q) => ({ value: q.segment, label: q.symbol }))} />
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <TextField id="coin-cap" label="Worth at the start" value={startCap} onChange={(v) => setStartCap(typedAmount(v))} inputMode="decimal" right={<span className="flex items-center gap-2 text-sm font-medium"><TokenBadge asset={quote} size="sm" /> {unit}</span>} />
                  <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {quoteUsd && isDec(startCap) && <span className="num mr-1">≈ ${compact(Number(startCap) * quoteUsd)}</span>}
                    {CAPS_USD.map((c) => (
                      <Chip key={c} active={startCap === capFor(c)} onClick={() => setStartCap(capFor(c))}>
                        {quoteUsd ? '$' : ''}{compact(c).replace('.00', '')}
                      </Chip>
                    ))}
                  </p>
                </div>
                <div className="field rounded-xl px-4 py-3">
                  <p className="text-xs text-muted-foreground">The last coin costs</p>
                  <div className="mt-1.5">
                    <Segment fill label="The last coin costs" value={String(multiple)} onChange={(v) => setMultiple(Number(v))} options={[10, 100, 1000].map((m) => ({ value: String(m), label: `${m.toLocaleString('en-US')}×` }))} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">what the first one did</p>
                </div>
              </div>
              {shape ? (
                <div className="mt-8 rounded-2xl border bg-card p-5 sm:p-6">
                  <CurveChart curve={shape} supply={Number(totalSupply)} unit={unit} usd={quoteUsd} height={200} />
                  <FirstBuy curve={shape} supply={Number(totalSupply)} unit={unit} coin={coinSymbol || 'coins'} fee={rate} usd={quoteUsd} />
                </div>
              ) : (
                typeof fits === 'string' && <p className="mt-4 text-[13px] text-ask">{fits}</p>
              )}
            </Part>
          )}

          {!existing && (
            <Part n={++n} title="What can change later?" text="Decided now, for good. The less anyone can change, the more buyers trust it.">
              <p className="mb-3 text-sm text-muted-foreground" id="who-mints">Who can make more coins?</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-labelledby="who-mints">
                <Choice on={mintMode === 'none'} onPick={() => setMintMode('none')} title="Nobody">
                  The number is fixed.
                </Choice>
                <Choice on={mintMode === 'self'} onPick={() => setMintMode('self')} title="Only me">
                  Until you give it up.
                </Choice>
                <Choice on={mintMode === 'other'} onPick={() => setMintMode('other')} title="Someone else">
                  An address you name.
                </Choice>
              </div>
              {mintMode !== 'none' && (
                <div className="swap-in mt-4 space-y-3">
                  {mintMode === 'other' && <TextField mono id="mint-other" label="Their address" value={mintOther} onChange={setMintOther} placeholder="0xPQ… or 0x…" bad={!!mintOther && !isAuthorityAddress(mintOther.trim())} />}
                  <TextField
                    id="coin-max"
                    label="Never more than (optional)"
                    value={maxSupply}
                    onChange={(v) => setMaxSupply(typedAmount(v))}
                    inputMode="decimal"
                    placeholder="No limit"
                    note={`Buyers will see that more ${coinSymbol || 'coins'} can be made${maxSupply && isDec(maxSupply) ? `, up to ${compact(maxSupply)}` : ', with no limit'}.`}
                  />
                </div>
              )}
              <div className="mt-6">
                <TokenStandard value={extensions} onChange={setExtensions} creator={w.trader} />
              </div>
            </Part>
          )}

          {withMarket && (
            <Part n={++n} title="How do you back it?" text="Opening a pool costs QRDX. You choose whether you can get it back.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="How to pay for the pool">
                {costs.map((p) => (
                  <Choice key={p.type} on={poolType === p.type} onPick={() => setPoolType(p.type)} title={p.label}>
                    {p.detail}
                  </Choice>
                ))}
              </div>
              <div className="mt-6">
                <Disclosure card title="Fee on each swap" summary={FEE_TIERS.find((f) => f.tier === feeTier)!.rate}>
                  <Segment fill label="Fee on each swap" value={String(feeTier)} onChange={(v) => setFeeTier(Number(v))} options={FEE_TIERS.map((f) => ({ value: String(f.tier), label: f.rate }))} />
                  <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">70% of it goes to the coins in the pool, which are yours until others add theirs. 1% is usual for a new coin.</p>
                </Disclosure>
              </div>
              {taken && (
                <p className="mt-3 text-[13px] text-warn">
                  That pool is open already.{' '}
                  <Link href={`/pools/${taken.poolId}`} className={link}>
                    Add liquidity to it
                  </Link>
                  , or pick another fee.
                </p>
              )}
            </Part>
          )}
        </div>

        <aside className="lg:sticky lg:top-6">
          <p className="mb-3 text-[13px] text-muted-foreground">How people will see it</p>
          <CoinCard c={view} preview />
          <div className={cn(PANEL, 'mt-5 lg:static')}>
            <dl className="border-b border-foreground/[0.07] pb-3">
              {withMarket && <Line k="First coin costs">{shape ? `${fmtPrice(String(shape.from))} ${unit}` : '—'}</Line>}
              {withMarket && <Line k="Last coin costs">{shape ? `${fmtPrice(String(shape.to))} ${unit}` : '—'}</Line>}
              <Line k={withMarket ? (poolType === 'SUBSIDIZED' ? 'You burn' : 'You stake') : 'You pay'} strong>
                {withMarket ? (cost.qrdx ? `${Number(cost.qrdx).toLocaleString('en-US')} QRDX` : '—') : 'Gas only'}
              </Line>
              {qrdxBalance !== null && <Line k="You have">{fixed(qrdxBalance, 2)} QRDX</Line>}
              <Line k="Signatures">{kind === 'launch' ? '2 now, 1 a block later' : kind === 'market' ? '1 now, 1 a block later' : '1'}</Line>
            </dl>
            <div className="mt-5">
              <Submit problem={problem} busy={run.busy} onClick={start}>
                {kind === 'launch' ? `Launch ${coinSymbol}` : kind === 'token' ? `Create ${coinSymbol}` : `Start ${coinSymbol} market`}
              </Submit>
              <SendError text={run.msg} />
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              {!existing && powers.length > 0 && `Buyers will see that ${powers.join('; ')}. `}
              {withMarket ? 'The coins on the curve stay yours to withdraw, and buyers can see that you can.' : 'You can start its market whenever you like.'}
            </p>
          </div>
        </aside>
      </div>
    </main>
  )
}
