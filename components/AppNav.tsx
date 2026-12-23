'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertTriangle, ArrowUpRight, Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AccountSwitcher } from '@/components/accounts/AccountSwitcher'
import { Wordmark } from '@/components/chrome/Logo'
import { Collapse, Eyebrow, Menu, Tip } from '@/components/motion'
import { ThemeToggle } from '@/components/theme-toggle'
import { MarketSearch, openMarketSearch } from '@/components/trade/MarketSelector'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { SLOTS, slotNetwork } from '@/lib/config'
import { cn } from '@/lib/utils'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

interface Item {
  href: string
  label: string
  text: string
}
const TRADE: Item[] = [
  { href: '/trade', label: 'Spot', text: 'Order books and pools, one price' },
  { href: '/perps', label: 'Perps', text: 'Long or short, with leverage' },
  { href: '/swap', label: 'Swap', text: 'One token for another, best route' },
]
/** Behind a word each: what the money does while it waits, and what there is to find. */
const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: 'Earn',
    items: [
      { href: '/pools', label: 'Pools', text: 'Provide liquidity, collect the fees' },
      { href: '/vaults', label: 'Vaults', text: 'Follow a trader, share the result' },
      { href: '/stake', label: 'Stake', text: 'Delegate QRDX to a validator' },
    ],
  },
  {
    label: 'Discover',
    items: [
      { href: '/launch', label: 'Launch', text: 'Create a coin with its own market' },
      { href: '/nfts', label: 'NFTs', text: 'Collections and listings' },
      { href: '/leaderboard', label: 'Leaderboard', text: 'Traders by profit and volume' },
    ],
  },
]
const YOU: Item[] = [
  { href: '/portfolio', label: 'Portfolio', text: 'What you hold, and how it has done' },
  { href: '/accounts', label: 'Accounts', text: 'Sub-accounts, transfers, trading keys' },
]
const LINK = 'relative z-[1] flex h-9 items-center gap-1 rounded-md px-3 text-sm transition-colors duration-200 focus-visible:-outline-offset-2'
const at = (path: string, href: string) => path === href || path.startsWith(`${href}/`)

/** The app's top bar. The only <nav> on the page (tests find the Connect button inside it). */
export function AppNav() {
  const path = usePathname() ?? ''
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [path])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open])

  return (
    <>
      <nav className="frost relative z-40 flex h-14 shrink-0 items-center gap-1 border-b border-foreground/10 px-3 sm:px-4">
        <Link href="/trade" className="press -ml-1 mr-2 flex items-center rounded-md p-1 sm:mr-4" aria-label="QRDX Trade">
          <Wordmark />
        </Link>
        <Links path={path} />

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={openMarketSearch}
            className="press group hidden h-8 w-48 items-center gap-2 rounded-full border border-foreground/10 bg-foreground/[0.03] px-3 text-[13px] text-muted-foreground hover:border-foreground/25 hover:text-foreground xl:flex 2xl:w-60"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search markets</span>
            <kbd className="ml-auto font-mono text-[10px] tracking-wide opacity-70">⌘K</kbd>
          </button>
          <Tip text="Search markets" keys="/">
            <button type="button" onClick={openMarketSearch} className="press flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground xl:hidden" aria-label="Search markets">
              <Search className="h-4 w-4" />
            </button>
          </Tip>
          <NetworkMenu className="hidden sm:flex" />
          <ThemeToggle className="hidden sm:inline-flex" />
          <AccountSwitcher className="hidden sm:block" />
          <ConnectButton />
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label="Menu"
            aria-expanded={open}
            className="press relative flex h-9 w-9 items-center justify-center rounded-md hover:bg-foreground/[0.07] lg:hidden"
          >
            {/* Two rules that cross. */}
            <span className={cn('absolute h-[1.5px] w-[18px] bg-foreground transition-transform duration-500 ease-out-expo', open ? 'rotate-45' : '-translate-y-[3.5px]')} />
            <span className={cn('absolute h-[1.5px] w-[18px] bg-foreground transition-transform duration-500 ease-out-expo', open ? '-rotate-45' : 'translate-y-[3.5px]')} />
          </button>
        </div>
      </nav>

      <div className={cn('absolute inset-x-0 top-14 z-[39] lg:hidden', !open && 'pointer-events-none')}>
        <div aria-hidden onClick={() => setOpen(false)} className={cn('fixed inset-0 top-14 bg-background/60 transition-opacity duration-300', open ? 'opacity-100' : 'opacity-0')} />
        <div className="relative bg-background">
          <Collapse open={open} className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b px-5 pb-6">
            {[{ label: 'Trade', items: TRADE }, { label: 'You', items: YOU }, ...GROUPS].map((g) => (
              <div key={g.label} className="pt-5">
                <Eyebrow>{g.label}</Eyebrow>
                {g.items.map((i) => (
                  <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className="flex items-baseline justify-between gap-4 border-b py-3 text-[15px]">
                    <span className={cn('flex items-center gap-2', at(path, i.href) && 'font-medium')}>
                      {at(path, i.href) && <span className="h-1.5 w-1.5 rounded-full bg-signal" />}
                      {i.label}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{i.text}</span>
                  </Link>
                ))}
              </div>
            ))}
            <div className="mt-5 flex items-center justify-between gap-2 sm:hidden">
              <NetworkMenu />
              <AccountSwitcher named />
              <ThemeToggle />
            </div>
          </Collapse>
        </div>
      </div>

      <MarketSearch />
      <NetworkBanner />
      <PhoneStrip />
    </>
  )
}

/**
 * The bar's words. A soft plate slides under the pointer from one to the next, and an ink line under
 * the bar marks where you are. Groups open on hover, on click and from the keyboard.
 */
function Links({ path }: { path: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState<{ x: number; w: number } | null>(null)
  const [line, setLine] = useState<{ x: number; w: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const el = box.current?.querySelector<HTMLElement>('[data-here]')
      setLine(el?.offsetWidth ? { x: el.offsetLeft, w: el.offsetWidth } : null)
    }
    place()
    const ro = new ResizeObserver(place)
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [path])
  const enter = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-top]')
    if (el && box.current?.contains(el)) setOver({ x: el.offsetLeft, w: el.offsetWidth })
  }
  const top = (i: Item) => (
    <Link key={i.href} href={i.href} data-top data-here={at(path, i.href) || undefined} aria-current={at(path, i.href) ? 'page' : undefined} className={cn(LINK, at(path, i.href) ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
      {i.label}
    </Link>
  )
  return (
    <div ref={box} onPointerOver={enter} onPointerLeave={() => setOver(null)} className="relative hidden h-full items-center lg:flex">
      <span
        aria-hidden
        className={cn('absolute left-0 h-8 rounded-md bg-foreground/[0.06] transition-[transform,width,opacity] duration-500 ease-out-expo motion-reduce:transition-none', over ? 'opacity-100' : 'opacity-0')}
        style={over ? { width: over.w, transform: `translateX(${over.x}px)` } : undefined}
      />
      {TRADE.map(top)}
      {top(YOU[0])}
      {GROUPS.map((g) => (
        <Group key={g.label} {...g} path={path} />
      ))}
      <span
        aria-hidden
        className={cn('absolute -bottom-px left-0 h-[1.5px] bg-foreground transition-[transform,width,opacity] duration-700 ease-out-expo motion-reduce:transition-none', line ? 'opacity-100' : 'opacity-0')}
        style={line ? { width: Math.max(0, line.w - 24), transform: `translateX(${line.x + 12}px)` } : undefined}
      />
    </div>
  )
}

function Group({ label, items, path }: { label: string; items: Item[]; path: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const here = items.find((i) => at(path, i.href))
  useEffect(() => setOpen(false), [path])
  useEffect(() => () => clearTimeout(timer.current), [])
  // The mouse opens it at once and may cut a corner on its way to the panel.
  const hover = (to: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    if (to) setOpen(true)
    else timer.current = setTimeout(() => setOpen(false), 140)
  }
  return (
    <div
      ref={box}
      data-top
      data-here={here ? '' : undefined}
      onPointerEnter={hover(true)}
      onPointerLeave={hover(false)}
      onBlur={(e) => !box.current?.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          box.current?.querySelector('button')?.focus()
        }
      }}
      className="relative"
    >
      <button type="button" onPointerDown={(e) => e.pointerType !== 'mouse' && setOpen((o) => !o)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') && (e.preventDefault(), setOpen(e.key === 'ArrowDown' || !open))} aria-expanded={open} className={cn(LINK, here || open ? 'text-foreground' : 'text-muted-foreground')}>
        {here?.label ?? label}
        <ChevronDown className={cn('h-3.5 w-3.5 opacity-70 transition-transform duration-500 ease-out-expo', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 pt-2">
          <div className="menu pop pop-up w-72 p-1.5">
            {items.map((i) => (
              <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className={cn('group/i block rounded-lg px-3 py-2.5 transition-colors hover:bg-foreground/[0.06] focus-visible:-outline-offset-2', at(path, i.href) && 'bg-foreground/[0.06]')}>
                <span className="flex items-center justify-between text-sm font-medium">
                  {i.label}
                  <ArrowUpRight className="h-3.5 w-3.5 -translate-x-1 translate-y-1 text-muted-foreground opacity-0 transition-[transform,opacity] duration-300 ease-out-expo group-hover/i:translate-x-0 group-hover/i:translate-y-0 group-hover/i:opacity-100" />
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{i.text}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const netName = (s: (typeof SLOTS)[number]) => (s === 'main' ? 'Mainnet' : slotNetwork(s).id === 'local' ? 'Local' : 'Testnet')

/**
 * Mainnet / Testnet. With a wallet connected the site follows the wallet's network, so choosing here
 * asks the wallet to switch.
 */
function NetworkMenu({ className }: { className?: string }) {
  const { slot, setSlot } = useNet()
  const w = useWallet()
  return (
    <Menu
      label="Network"
      align="end"
      trigger={
        <button
          type="button"
          aria-label={`Network: ${netName(slot)}`}
          className={cn('press flex h-8 items-center gap-1.5 rounded-full border border-foreground/10 pl-2.5 pr-2 text-xs font-medium hover:border-foreground/25', className)}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', slot === 'main' ? 'bg-bid' : 'bg-warn')} />
          {netName(slot)}
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      }
    >
      {(close) => (
        <div className="w-64">
          {SLOTS.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={netName(s)}
              aria-pressed={slot === s}
              onClick={() => (setSlot(s), close())}
              className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-foreground/[0.06] focus-visible:-outline-offset-2"
            >
              <span className={cn('mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full', s === 'main' ? 'bg-bid' : 'bg-warn')} />
              <span className="flex-1">
                <span className="block text-sm font-medium">{netName(s)}</span>
                <span className="block text-xs text-muted-foreground">
                  Chain {slotNetwork(s).chainId}
                  {s === 'test' ? '. Test tokens have no value.' : ''}
                </span>
              </span>
              <Check className={cn('mt-0.5 h-4 w-4 transition-opacity', slot === s ? 'opacity-100' : 'opacity-0')} />
            </button>
          ))}
          {w.status === 'connected' && <p className="border-t px-2.5 pb-1 pt-2 text-[11px] leading-relaxed text-muted-foreground">Follows your wallet: choosing another asks the wallet to switch.</p>}
        </div>
      )}
    </Menu>
  )
}

const STRIP = 'rise-in flex min-h-9 shrink-0 items-center justify-center gap-3 border-b px-3 py-1.5 text-center text-xs'

function NetworkBanner() {
  const w = useWallet()
  const { network } = useNet()
  if (w.status !== 'connected' || w.rightNetwork) return w.error ? <div className={cn(STRIP, 'border-ask/30 bg-ask/10 text-ask')}>{w.error}</div> : null
  return (
    <div className={cn(STRIP, 'border-warn/30 bg-warn/10')}>
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" />
      Your wallet is on {w.chain?.name ?? 'another network'}. This site trades on {network.name}.
      <button type="button" onClick={w.switchNetwork} className="press h-6 rounded-full bg-foreground px-3 text-[11px] font-medium text-background">
        Switch network
      </button>
    </div>
  )
}

/** Connected through a phone whose app is closed: requests wait until it is opened. */
function PhoneStrip() {
  const w = useWallet()
  if (w.connection !== 'remote' || w.status !== 'connected' || w.phone?.peerOnline !== false) return null
  return <div className={cn(STRIP, 'border-warn/30 bg-warn/10')}>QRDX Wallet on your phone is closed. Open it to approve orders; anything you submit waits for it.</div>
}
