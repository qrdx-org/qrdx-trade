'use client'

import { useEffect, useState } from 'react'
import { ConnectDialog } from '@/components/wallet/ConnectButton'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

/**
 * Wraps an order form. Without a wallet (or on the wrong network) the form stays
 * visible, so you can see what trading here looks like, but frosted and inert
 * under a card that says what to do next. On a `page`, a long form fades out below the card, so the
 * card is on screen where the form starts.
 */
export function TradeGate({ children, action = 'trade', page = false }: { children: React.ReactNode; action?: string; page?: boolean }) {
  const w = useWallet()
  const { network } = useNet()
  const [dialog, setDialog] = useState(false)
  // Close our connect dialog once a wallet is connected.
  useEffect(() => {
    if (w.status === 'connected' && !w.pairing) setDialog(false)
  }, [w.status, w.pairing])
  const detecting = w.status === 'detecting'
  const gate: 'connect' | 'network' | null = detecting ? null : !w.trader ? 'connect' : !w.rightNetwork ? 'network' : null

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', page && gate && 'max-h-[560px] overflow-hidden [mask-image:linear-gradient(#000_70%,transparent)]')}>
      <div className={cn('flex min-h-0 flex-1 flex-col transition-[filter,opacity] duration-700 ease-out-expo', gate && 'pointer-events-none select-none opacity-40 blur-[6px]')} aria-hidden={!!gate} inert={gate ? true : undefined}>
        {children}
      </div>
      {gate && (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-5">
          <div className="menu rise-in w-full max-w-[272px] p-6 text-center">
            {gate === 'connect' ? (
              <>
                <h3 className="text-xl font-medium leading-tight tracking-[-0.03em]">
                  Connect to <span className="serif">{action}</span>
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Every order is signed by your QRDX Wallet with a post-quantum key. Nothing leaves it without your approval.</p>
                <button type="button" onClick={() => setDialog(true)} className="press mt-5 h-11 w-full rounded-full bg-foreground text-sm font-medium text-background hover:shadow-[0_0_0_4px_hsl(var(--foreground)/0.12)]">
                  Connect wallet
                </button>
                <p className="mt-3 text-[11px] text-muted-foreground">Browser extension, or your phone by QR code</p>
              </>
            ) : (
              <>
                <h3 className="text-xl font-medium leading-tight tracking-[-0.03em]">
                  Another <span className="serif">network</span>
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Your wallet is on {w.chain?.name ?? 'another network'}. This market is on {network.name}.
                </p>
                <button type="button" onClick={() => void w.switchNetwork()} className="press mt-5 h-11 w-full rounded-full bg-foreground text-sm font-medium text-background hover:shadow-[0_0_0_4px_hsl(var(--foreground)/0.12)]">
                  Switch to {network.name}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <ConnectDialog open={dialog} onOpenChange={setDialog} />
    </div>
  )
}
