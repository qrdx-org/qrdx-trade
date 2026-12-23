'use client'

import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowRight, Check, Copy, ExternalLink, Layers, LogOut, PieChart, Puzzle, Smartphone, Wallet } from 'lucide-react'
import { Collapse, Eyebrow, Menu, MenuItem, spotlight, TxMark } from '@/components/motion'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { shortAddress } from '@/lib/assets'
import { explorerLink } from '@/lib/config'
import { cn } from '@/lib/utils'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

export const WALLET_INSTALL_URL = 'https://wallet.qrdx.org'

/** Copies text, and says so for a moment. */
function useCopy() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 1_400)
    return () => clearTimeout(id)
  }, [copied])
  return [copied, (text: string) => (void navigator.clipboard?.writeText(text), setCopied(true))] as const
}

export function ConnectButton({ className }: { className?: string }) {
  const w = useWallet()
  const { network } = useNet()
  const [dialog, setDialog] = useState(false)
  const [copied, copy] = useCopy()

  // Close the dialog once a wallet is connected.
  useEffect(() => {
    if (w.status === 'connected' && !w.pairing) setDialog(false)
  }, [w.status, w.pairing])

  if (w.status === 'detecting') return <span aria-hidden className={cn('sheen h-8 w-24 rounded-full', className)} />

  if (w.status !== 'connected' || !w.account) {
    const asking = w.status === 'connecting' && !w.pairing
    return (
      <>
        <button
          type="button"
          onClick={() => setDialog(true)}
          className={cn('press inline-flex h-8 items-center justify-center gap-2 rounded-full bg-primary px-4 text-[13px] font-medium text-primary-foreground hover:shadow-[0_0_0_4px_hsl(var(--signal)/0.16)]', className)}
        >
          {asking ? <TxMark status="pending" size={14} /> : <Wallet className="h-3.5 w-3.5" />}
          {asking ? 'Check your wallet…' : 'Connect'}
        </button>
        <ConnectDialog open={dialog} onOpenChange={setDialog} />
      </>
    )
  }

  const pq = w.account.pqAddress
  const remote = w.connection === 'remote'
  const reachable = !remote || !!w.phone?.peerOnline
  return (
    <Menu
      label="Wallet"
      align="end"
      trigger={
        <button type="button" className={cn('press inline-flex h-8 items-center gap-2 rounded-full border border-foreground/10 px-3 hover:border-foreground/25', className)}>
          <span className={cn('h-1.5 w-1.5 rounded-full', !w.rightNetwork ? 'bg-warn' : reachable ? 'bg-bid' : 'bg-muted-foreground')} />
          {remote && <Smartphone className="h-3.5 w-3.5" />}
          <span className="font-mono text-xs">
            <span className="hidden sm:inline">{shortAddress(pq, 5)}</span>
            <span className="sm:hidden">{shortAddress(pq, 3)}</span>
          </span>
        </button>
      }
    >
      {(close) => (
        <div className="w-72">
          <div className="px-2.5 pb-3 pt-2">
            <Eyebrow>Trading account</Eyebrow>
            <button type="button" onClick={() => copy(pq)} aria-label="Copy address" className="group mt-2 flex w-full items-start gap-2 text-left">
              <span className="break-all font-mono text-[11px] leading-relaxed text-foreground/90">{pq}</span>
              <span className="mt-0.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground">{copied ? <Check className="h-3.5 w-3.5 text-bid" /> : <Copy className="h-3.5 w-3.5" />}</span>
            </button>
            <dl className="mt-3 space-y-1.5 border-t pt-3 text-xs">
              <Row k="Through">
                {remote ? (
                  <>
                    Your phone, <span className={reachable ? 'text-bid' : 'text-warn'}>{reachable ? 'online' : 'app closed'}</span>
                  </>
                ) : (
                  'QRDX Wallet extension'
                )}
              </Row>
              <Row k="Network">{w.chain?.name ?? 'Unknown'}</Row>
              <Row k="Signature">ML-DSA-65</Row>
            </dl>
          </div>
          <div className="border-t pt-1.5">
            <Link href="/portfolio" onClick={close} className="block">
              <MenuItem icon={<PieChart />}>Portfolio</MenuItem>
            </Link>
            <Link href="/accounts" onClick={close} className="block">
              <MenuItem icon={<Layers />}>Accounts and trading keys</MenuItem>
            </Link>
            <a href={explorerLink(network, 'address', pq)} target="_blank" rel="noopener noreferrer" className="block">
              <MenuItem icon={<ExternalLink />}>Open in the explorer</MenuItem>
            </a>
            <MenuItem icon={<LogOut />} onClick={() => (close(), void w.disconnect())}>
              Disconnect
            </MenuItem>
          </div>
        </div>
      )}
    </Menu>
  )
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

/** Extension, or QRDX Wallet on a phone through a QR code (QRDX Connect, docs/CONNECT.md). */
export function ConnectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const w = useWallet()
  const [copied, copy] = useCopy()
  const close = (o: boolean) => {
    if (!o && w.pairing) w.cancelPairing()
    onOpenChange(o)
  }
  const joined = !!w.pairing && !!w.phone?.peerOnline

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[25rem] gap-0 overflow-hidden rounded-2xl border-foreground/10 p-0">
        <div className="px-6 pb-5 pt-7">
          <DialogTitle className="text-2xl font-medium tracking-[-0.03em]">
            {w.pairing ? (
              <>
                Scan with your <span className="serif">phone</span>
              </>
            ) : (
              <>
                Connect your <span className="serif">wallet</span>
              </>
            )}
          </DialogTitle>
          <DialogDescription className="mt-2 text-[13px] leading-relaxed">
            {w.pairing ? 'In QRDX Wallet choose Connect to a site, or point the camera at the code.' : 'QRDX Trade never holds your funds or keys. Your wallet signs every order with a post-quantum key.'}
          </DialogDescription>
        </div>
        {w.pairing ? (
          <div className="border-t px-6 pb-6 pt-5">
            <div className="pop relative mx-auto w-fit rounded-2xl border bg-white p-4">
              <QRCodeSVG value={w.pairing} size={224} level="M" className={cn('transition-[opacity,filter] duration-700', joined && 'opacity-15 blur-[3px]')} />
              {joined && (
                <span className="pop absolute inset-0 flex items-center justify-center text-black">
                  <TxMark status="success" size={56} />
                </span>
              )}
            </div>
            <p className={cn('mt-4 flex items-center justify-center gap-2 text-sm', joined ? 'text-foreground' : 'text-muted-foreground')} data-testid="pairing-status">
              {!joined && <TxMark status="pending" size={14} />}
              {joined ? 'Phone connected: approve on your phone.' : 'Waiting for your phone…'}
            </p>
            <div className="mt-5 flex w-full gap-2">
              <button type="button" data-testid="pairing-link" data-link={w.pairing} onClick={() => copy(w.pairing!)} className="press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border text-[13px] font-medium hover:border-foreground/40">
                {copied ? <Check className="h-3.5 w-3.5 text-bid" /> : <Copy className="h-3.5 w-3.5" />}
                Copy link
              </button>
              <button type="button" onClick={() => close(false)} className="press flex h-10 flex-1 items-center justify-center rounded-full border text-[13px] font-medium hover:border-foreground/40">
                Cancel
              </button>
            </div>
            <p className="mt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
              The code holds the key that encrypts this connection. Anyone who scans it can ask your wallet to connect, so keep it to yourself; your wallet still asks before sharing anything or signing.
            </p>
          </div>
        ) : (
          <div className="border-t">
            {w.extension ? (
              <Option icon={<Puzzle />} title="QRDX Wallet extension" detail="Found in this browser" onClick={() => void w.connect()} testId="connect-extension" />
            ) : (
              <Option icon={<Puzzle />} title="Get the browser extension" detail="QRDX Wallet for Chrome and Firefox" href={WALLET_INSTALL_URL} />
            )}
            <Option icon={<Smartphone />} title="QRDX Wallet on your phone" detail="Scan a code, approve each order there" onClick={() => void w.connectPhone()} testId="connect-phone" />
            <Collapse open={!!w.error}>
              <p className="border-t px-6 py-3 text-xs text-ask">{w.error}</p>
            </Collapse>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Option({ icon, title, detail, onClick, href, testId }: { icon: ReactNode; title: string; detail: string; onClick?: () => void; href?: string; testId?: string }) {
  const cls = 'spot group flex w-full items-center gap-4 px-6 py-4 text-left transition-colors focus-visible:-outline-offset-2 [&:not(:first-child)]:border-t'
  const body = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors group-hover:border-foreground/40 [&_svg]:h-[18px] [&_svg]:w-[18px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
      </span>
      <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:translate-x-1 group-hover:text-foreground" />
    </>
  )
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" onPointerMove={spotlight} className={cls}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={onClick} data-testid={testId} onPointerMove={spotlight} className={cls}>
      {body}
    </button>
  )
}
