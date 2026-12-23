'use client'

import Link from 'next/link'
import { useLayoutEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { SendError } from '@/components/earn/bits'
import type { LaunchJob } from '@/components/launch/job'
import { PageHeader, Pill, TxMark, WRAP } from '@/components/motion'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { Button } from '@/components/ui/button'
import { compact } from '@/lib/format'
import { cn } from '@/lib/utils'

type State = 'done' | 'active' | 'yours' | 'todo' | 'failed'
interface StepRow {
  title: string
  text: string
  state: State
  tx?: string
}

/** A launch under way: what has happened, what is happening, and the one thing left for you to do. */
export function LaunchProgress({ job, busy, msg, onDeposit, onReset, onStartMarket }: { job: LaunchJob; busy: boolean; msg: string | null; onDeposit: () => void; onReset: () => void; onStartMarket: () => void }) {
  // It takes the place of a long form, so begin at its top and not wherever the form was left.
  useLayoutEffect(() => {
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [])
  const s = job.stage
  const [done, failed] = [s === 'done', s === 'failed']
  const quote = job.quote?.symbol ?? ''
  const at = (isDone: boolean, active: State | false, failedHere: boolean | undefined): State => (isDone ? 'done' : failedHere ? 'failed' : active || 'todo')
  const pool = !!job.poolId
  // Launches saved before the step was recorded say only that they failed.
  const failedAt = !failed ? null : (job.failedAt ?? (pool ? 'curve' : job.kind === 'market' ? 'pool' : 'token'))
  const when = (now: boolean): State | false => (now ? 'active' : false)
  const steps: StepRow[] = [
    ...(job.kind !== 'market'
      ? [{ title: `${job.symbol} is made`, text: 'The coins arrive in your wallet.', state: at(pool || done || !!job.made, when(s === 'waiting-token' || s === 'waiting-pool' || failedAt === 'pool'), failedAt === 'token'), tx: job.deployTx }]
      : []),
    ...(job.kind !== 'token'
      ? [
          { title: `The ${job.symbol}/${quote} pool opens`, text: 'Empty at first, at the price you chose.', state: at(pool, when(s === 'waiting-pool'), failedAt === 'pool'), tx: job.poolTx },
          { title: 'Your coins go on the curve', text: `${compact(job.curveAmount ?? '0')} ${job.symbol}, for anyone to buy.`, state: at(done, s === 'ready-curve' ? 'yours' : when(s === 'waiting-curve'), failedAt === 'curve'), tx: job.curveTx },
        ]
      : []),
  ]
  const trade = job.quote ? `/trade/${job.tokenAddress}/${job.quote.segment}` : null
  const title = done
    ? job.kind === 'token'
      ? [{ text: `${job.symbol}` }, { text: 'exists', serif: true }]
      : [{ text: `${job.symbol} is` }, { text: 'live', serif: true }]
    : failed
      ? [{ text: `${job.symbol} got` }, { text: 'stuck', serif: true }]
      : [{ text: 'Launching' }, { text: job.symbol, serif: true }]
  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/launch', label: 'Launch' }}
        title={title}
        text={
          done
            ? job.kind === 'token'
              ? `All of it is in your wallet. It has no market yet: start one with a curve, or open a plain pool and add your own liquidity.`
              : 'People can buy it now. It is in the list of community coins, on its own chart, and in every swap.'
            : failed
              ? 'Nothing more was signed. Here is how far it came.'
              : s === 'ready-curve'
                ? 'One signature left: put the coins on their curve.'
                : 'Each step takes about a block. You can leave this page and come back.'
        }
      />
      <div className={cn(WRAP, 'mt-10 lg:mt-14')}>
        <div className="mx-auto max-w-[620px]">
          <ol>
            {steps.map((x, i) => (
              <li key={x.title} className="relative flex gap-5 pb-9 last:pb-0">
                {i < steps.length - 1 && <span aria-hidden className={cn('absolute bottom-0 left-[17px] top-9 w-px', x.state === 'done' ? 'bg-foreground' : 'bg-foreground/15')} />}
                <span className={cn('relative grid h-9 w-9 shrink-0 place-items-center rounded-full border bg-background', x.state === 'done' || x.state === 'yours' ? 'border-foreground' : x.state === 'failed' ? 'border-ask' : 'border-foreground/20')}>
                  {x.state === 'todo' ? <span className="num text-[13px] text-muted-foreground">{i + 1}</span> : x.state === 'yours' ? <span className="pulse-dot h-2 w-2 rounded-full bg-foreground" /> : <TxMark status={x.state === 'done' ? 'success' : x.state === 'failed' ? 'failed' : 'pending'} size={18} />}
                </span>
                <div className={cn('min-w-0 pt-1', x.state === 'todo' && 'opacity-55')}>
                  <p className="flex items-center gap-2 text-[17px] font-medium tracking-tight">
                    {x.title} {x.tx && <ExplorerLink kind="tx" id={x.tx} />}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{x.state === 'active' ? 'Waiting for the block.' : x.text}</p>
                </div>
              </li>
            ))}
          </ol>
          {failed && <p className="mt-8 rounded-xl border border-ask/30 bg-ask/5 px-4 py-3 text-[13px] leading-relaxed text-ask">{job.error}</p>}
          <div className="mt-10 space-y-2.5">
            {s === 'ready-curve' && (
              <Button className="h-12 w-full text-[15px]" disabled={busy} onClick={onDeposit}>
                {busy ? 'Confirm in wallet…' : `Deposit ${compact(job.curveAmount ?? '0')} ${job.symbol} on the curve`}
              </Button>
            )}
            {done && trade && (
              <Button className="h-12 w-full text-[15px]" asChild>
                <Link href={trade}>Trade {job.symbol}</Link>
              </Button>
            )}
            {done && job.kind === 'token' && (
              <Button className="h-12 w-full text-[15px]" onClick={onStartMarket}>
                Start its market
              </Button>
            )}
            {failedAt === 'pool' && job.kind !== 'market' && job.made && (
              <Button className="h-12 w-full text-[15px]" onClick={onStartMarket}>
                Start a market for {job.symbol}
              </Button>
            )}
            <SendError text={failed ? null : msg} />
            {(done || failed) && (
              <div className="flex flex-wrap justify-center gap-2.5 pt-3">
                {job.poolId && (
                  <Pill variant="outline" href={`/pools/${job.poolId}`}>
                    Its pool
                  </Pill>
                )}
                {done && job.kind === 'token' && (
                  <Pill variant="outline" href={`/pools/new?token=${job.tokenAddress}`}>
                    Open a plain pool
                  </Pill>
                )}
                <Pill variant="outline" onClick={onReset}>
                  Create another
                </Pill>
              </div>
            )}
          </div>
          {failedAt !== 'token' && <Address value={job.tokenAddress} />}
        </div>
      </div>
    </main>
  )
}

function Address({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(value)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
      className="press mt-10 flex w-full items-center justify-between gap-4 rounded-xl border px-4 py-3 text-left hover:border-foreground/30"
    >
      <span className="min-w-0">
        <span className="block text-xs text-muted-foreground">{copied ? 'Copied' : 'The coin’s address, the only thing that tells it from a copy'}</span>
        <span className="block truncate font-mono text-[13px]">{value}</span>
      </span>
      {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </button>
  )
}
