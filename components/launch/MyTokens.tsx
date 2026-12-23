'use client'

import { useMemo, useState } from 'react'
import { Chip, SendError, SplitBar, TextField, typedAmount, useOnLanded, useSend } from '@/components/earn/bits'
import { Collapse, Pill } from '@/components/motion'
import { CopyIcon, Fact, Section } from '@/components/portfolio/bits'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { Button } from '@/components/ui/button'
import { shortAddress } from '@/lib/assets'
import { dec, str } from '@/lib/decimal'
import { compact } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { isAuthorityAddress } from '@/lib/launch'
import type { AccountResponse, ApiAsset, Launch } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

interface TokenRow extends ApiAsset {
  totalSupply: string
  maxSupply: string | null
  creator: string
  mintAuthority: string | null
  freezeAuthority: string | null
  /** Its unique ticker (TICKER_CLAIM), on a node from 2026-10. */
  ticker?: string | null
}

const isNumber = (v: string) => /^\d+(\.\d+)?$/.test(v)

/**
 * The coins the connected account made or may mint, and what it can still do with them: make more
 * (TOKEN_MINT, to itself or anyone, within the cap), give that up for good (TOKEN_SET_AUTHORITY),
 * claim the ticker, or start a market.
 */
export function MyTokens({ launches }: { launches: Launch[] }) {
  const w = useWallet()
  const { apiBase } = useNet()
  const list = useApi<{ tokens?: TokenRow[] }>(w.trader ? `${apiBase}/assets?all=1` : null, 15_000)

  // Every form of the account: authorities are kept as given, in either address form.
  const mine = useMemo(() => {
    const ids = [w.account?.pqAddress, w.account?.address, w.account?.pqAccountId].filter(Boolean).map((a) => a!.toLowerCase())
    const isMe = (a: string | null) => !!a && ids.includes(a.toLowerCase())
    return (list.data?.tokens ?? []).filter((t) => isMe(t.mintAuthority) || isMe(t.creator)).map((t) => ({ ...t, canMint: isMe(t.mintAuthority), made: isMe(t.creator) }))
  }, [list.data, w.account])

  const balances = useApi<AccountResponse>(w.trader && mine.length ? `${apiBase}/accounts/${w.trader}?tokens=${mine.map((t) => t.address).join(',')}` : null, 10_000)
  const { refresh: refreshList } = list
  const { refresh: refreshBalances } = balances
  useOnLanded(() => {
    refreshList()
    refreshBalances()
  })

  if (!w.trader || !mine.length) return null
  const balanceOf = (a: string | null) => balances.data?.balances.find((b) => b.asset.address === a)?.balance ?? null

  return (
    <Section title="Yours" text="Coins you made, or may make more of.">
      <div className={cn('grid grid-cols-1 items-start gap-5', mine.length > 1 && 'lg:grid-cols-2')}>
        {mine.map((t) => (
          <TokenCard key={t.segment} t={t} balance={balanceOf(t.address)} market={launches.find((l) => l.token.address === t.address)?.market ?? null} />
        ))}
      </div>
    </Section>
  )
}

function TokenCard({ t, balance, market }: { t: TokenRow & { canMint: boolean; made: boolean }; balance: string | null; market: Launch['market'] }) {
  const w = useWallet()
  const { apiBase } = useNet()
  const { trading } = useFeatures()
  const { send, busy, error } = useSend()
  const [open, setOpen] = useState<'mint' | 'renounce' | 'ticker' | null>(null)
  const [amount, setAmount] = useState('')
  const [to, setTo] = useState('')
  const [sent, setSent] = useState(false)

  const ticker = t.symbol.toUpperCase()
  const auction = useApi<{ price: string; floor: string; reserved: string[] }>(trading && t.made && !t.ticker && /^[A-Z0-9]{1,12}$/.test(ticker) ? `${apiBase}/tickers` : null, 30_000)
  const canClaim = !!auction.data && !t.ticker && !auction.data.reserved.includes(ticker)

  const room = t.maxSupply ? dec(t.maxSupply) - dec(t.totalSupply) : null
  const problem = (() => {
    if (!isNumber(amount) || dec(amount) <= 0n) return 'Enter an amount'
    if (room !== null && dec(amount) > room) return `At most ${compact(str(room))} more can be made`
    if (to.trim() && !isAuthorityAddress(to.trim())) return 'Enter a 0x… or 0xPQ… address'
    return null
  })()

  const run = async (op: string, params: Record<string, unknown>, label: string) => {
    setSent(false)
    if (!(await send(op, op, params, label))) return
    setSent(true)
    setOpen(null)
    setAmount('')
  }
  const toggle = (k: typeof open) => (setSent(false), setOpen(open === k ? null : k))
  const [supply, held] = [Number(t.totalSupply), Number(balance ?? 0)]
  const cap = t.maxSupply ? Number(t.maxSupply) : null
  const whole = cap ?? supply
  const pct = (n: number) => (whole > 0 ? (n / whole) * 100 : 0)
  const said = (n: number) => `${n > 0 && n < 0.1 ? '<0.1' : n.toFixed(n < 10 && n % 1 ? 1 : 0)}%`

  return (
    <article className="rounded-2xl border bg-card p-5 sm:p-6" data-testid={`token-${t.symbol}`}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-5">
        <TokenBadge asset={t} size="xl" />
        <div className="min-w-0 flex-1 basis-40">
          <h3 className="truncate text-[17px] font-medium tracking-tight">{t.name}</h3>
          <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground/80">{t.symbol}</span>
            <span className="whitespace-nowrap font-mono text-xs">{shortAddress(t.address ?? '', 6)}</span>
            {t.address && <CopyIcon value={t.address} />}
          </p>
        </div>
        {market ? (
          <Pill variant="outline" href={market.path}>
            Trade
          </Pill>
        ) : (
          <Pill href={`/launch/new?token=${t.address}`}>Start its market</Pill>
        )}
      </div>

      <SplitBar
        tall
        className="mt-6"
        label="Who holds the supply"
        parts={[
          { key: 'you', label: 'You hold', value: pct(held), text: balance === null ? '—' : `${compact(balance)}, ${said(pct(held))}`, look: 'full' },
          { key: 'rest', label: 'Everyone else', value: pct(Math.max(0, supply - held)), text: balance === null ? '—' : compact(Math.max(0, supply - held)), look: 'half' },
          ...(cap ? [{ key: 'room', label: 'Not made yet', value: pct(Math.max(0, cap - supply)), text: compact(Math.max(0, cap - supply)), look: 'line' as const }] : []),
        ]}
      />
      <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-foreground/[0.07] pt-5 sm:grid-cols-3">
        <Fact k="Exist now">
          <span data-testid="supply">
            {compact(t.totalSupply)}
            {t.maxSupply ? ` / ${compact(t.maxSupply)} max` : ''}
          </span>
        </Fact>
        <Fact k="Who can make more">{t.mintAuthority ? (t.canMint ? 'You' : shortAddress(t.mintAuthority, 4)) : 'Nobody'}</Fact>
        {trading && <Fact k="Unique ticker">{t.ticker ?? 'Not claimed'}</Fact>}
      </dl>

      <div className="mt-6 flex flex-wrap gap-2">
        {t.canMint && (
          <Chip active={open === 'mint'} onClick={() => toggle('mint')}>
            Mint
          </Chip>
        )}
        {t.canMint && (
          <Chip active={open === 'renounce'} onClick={() => toggle('renounce')}>
            Give up minting
          </Chip>
        )}
        {canClaim && (
          <Chip active={open === 'ticker'} onClick={() => toggle('ticker')}>
            Claim {ticker}
          </Chip>
        )}
      </div>

      <Collapse open={open === 'mint'}>
        <div className="space-y-3 pt-4">
          <TextField
            id={`mint-${t.symbol}`}
            label="Make this many more"
            value={amount}
            onChange={(v) => setAmount(typedAmount(v))}
            placeholder={`Amount of ${t.symbol}`}
            inputMode="decimal"
            note={isNumber(amount) && supply > 0 && Number(amount) > 0 ? `${((Number(amount) / supply) * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}% more than there are now` : undefined}
          />
          <TextField mono id={`mint-to-${t.symbol}`} label="Send to" value={to} onChange={setTo} placeholder="You, unless you name someone" bad={!!to.trim() && !isAuthorityAddress(to.trim())} />
          <Button className="h-11 w-full" disabled={!!problem || !!busy || !w.rightNetwork} onClick={() => run('TOKEN_MINT', { token_address: t.address, amount, ...(to.trim() ? { to: to.trim() } : {}) }, `Mint ${amount} ${t.symbol}${to.trim() ? ` to ${shortAddress(to.trim(), 4)}` : ''}`)}>
            {busy ? 'Confirm in wallet…' : problem && amount ? problem : `Mint ${amount || ''} ${t.symbol}`}
          </Button>
        </div>
      </Collapse>
      <Collapse open={open === 'renounce'}>
        <div className="mt-4 rounded-xl border border-warn/40 bg-warn/[0.06] p-4">
          <p className="text-[13px] leading-relaxed">
            Nobody will ever be able to make more {t.symbol}. There will be {compact(t.totalSupply)}, for good. This cannot be undone, by you or anyone.
          </p>
          <Button variant="outline" className="mt-4 h-11 w-full" disabled={!!busy || !w.rightNetwork} onClick={() => run('TOKEN_SET_AUTHORITY', { token_address: t.address, authority: 'mint', new_authority: '' }, `Give up minting ${t.symbol}`)}>
            {busy ? 'Confirm in wallet…' : `Give up minting ${t.symbol} for good`}
          </Button>
        </div>
      </Collapse>
      {auction.data && (
        <Collapse open={open === 'ticker' && canClaim}>
          <div className="mt-4 rounded-xl bg-foreground/[0.035] p-4">
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              Many coins can be called {ticker}, but only one can hold it as its ticker. It costs <span className="num text-foreground">{compact(auction.data.price)} QRDX</span> now, burned. The price falls with time and doubles after each sale.
            </p>
            <Button
              className="mt-4 h-11 w-full"
              disabled={!!busy || !w.rightNetwork}
              // Allow 1 % of drift before the block; the node refuses above max_price.
              onClick={() => run('TICKER_CLAIM', { token_address: t.address, max_price: (Number(auction.data!.price) * 1.01).toFixed(6) }, `Claim ${ticker} as ${t.name}'s ticker`)}
            >
              {busy ? 'Confirm in wallet…' : `Claim ${ticker} for ${compact(auction.data.price)} QRDX`}
            </Button>
          </div>
        </Collapse>
      )}
      <SendError text={error} />
      {sent && <p className="mt-3 text-[13px] text-muted-foreground">Sent. It happens in the next block.</p>}
    </article>
  )
}
