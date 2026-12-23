'use client'

import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { RiseText } from '@/components/motion'
import { ApiRequestError } from '@/lib/hooks/useApi'
import type { ApiAsset } from '@/lib/types'

/** Shown above a market whose base or quote is an unverified token. */
export function UnverifiedBanner({ assets }: { assets: ApiAsset[] }) {
  const unverified = assets.filter((a) => !a.verified)
  if (!unverified.length) return null
  return (
    <div className="flex items-start gap-2 border-b border-warn/25 bg-warn/[0.07] px-4 py-2 text-xs leading-relaxed">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
      <span>
        {unverified.map((a) => (
          <span key={a.segment} className="mr-2">
            <b>{a.symbol}</b> is an unverified token at <span className="font-mono break-all">{a.address}</span>.
          </span>
        ))}
        Anyone can create a token with any name. Check the address before you trade.
      </span>
    </div>
  )
}

/** Not-found / ambiguous-symbol page body for a pair URL. */
export function PairError({ error, kind }: { error: Error; kind: 'spot' | 'perp' }) {
  const e = error as ApiRequestError
  const candidates = e.body?.candidates ?? []
  const missing = e.status === 404
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-5 py-20 text-center">
      <h1 className="text-[2.2rem] font-medium leading-[1.05] tracking-[-0.04em] sm:text-5xl">
        <RiseText parts={missing ? [{ text: 'No such' }, { text: 'market', serif: true }] : [{ text: 'Out of' }, { text: 'reach', serif: true }]} />
      </h1>
      <p className="rise-in mt-4 max-w-md text-[15px] leading-relaxed text-muted-foreground" style={{ '--d': '240ms' } as React.CSSProperties}>
        {e.message}
      </p>
      {candidates.length > 0 && (
        <div className="rise-in mt-8 w-full overflow-hidden rounded-xl border text-left" style={{ '--d': '320ms' } as React.CSSProperties}>
          <p className="border-b px-4 py-3 text-xs leading-relaxed text-muted-foreground">Unverified tokens with that symbol. Symbols are not unique, so these trade by address:</p>
          {candidates.map((c) => (
            <Link key={c.address} href={`/trade/${c.address}`} className="block px-4 py-3 text-sm transition-colors hover:bg-foreground/[0.05] [&:not(:last-child)]:border-b">
              <span className="font-medium">{c.symbol}</span> <span className="text-muted-foreground">{c.name}</span>
              <span className="block break-all font-mono text-xs text-muted-foreground">{c.address}</span>
            </Link>
          ))}
        </div>
      )}
      <Link href={kind === 'spot' ? '/trade' : '/perps'} className="press rise-in mt-8 inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground" style={{ '--d': '400ms' } as React.CSSProperties}>
        Browse markets
      </Link>
    </div>
  )
}
