'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Bell, BellRing, X } from 'lucide-react'
import { iconButton, Menu, Segment } from '@/components/motion'
import { addAlert, onAlertsChange, readAlerts, removeAlert, type PriceAlert } from '@/lib/alerts'
import { percent, price as fmtPrice } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useNet } from '@/lib/wallet/WalletContext'

/**
 * Set a price alert on this market (lib/alerts.ts): above or below a price in the market's
 * quote units. Asks for notification permission when the first one is set.
 */
export function AlertBell({ path, label, unit, priceRaw }: { path: string; label: string; unit: string; priceRaw: string | null }) {
  const { slot } = useNet()
  // Rendered only once the market has loaded in the browser, so storage can be read up front.
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => (typeof window === 'undefined' ? [] : readAlerts()))
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [price, setPrice] = useState('')
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  useEffect(() => onAlertsChange(() => setAlerts(readAlerts())), [])

  const mine = alerts.filter((a) => a.path === path && a.slot === slot)
  const valid = /^\d*\.?\d+$/.test(price) && Number(price) > 0
  const away = valid && Number(priceRaw) > 0 ? (Number(price) / Number(priceRaw) - 1) * 100 : null
  const add = async () => {
    if (!valid) return
    addAlert({ path, label, slot, direction, price })
    setPrice('')
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') setPermission(await Notification.requestPermission().catch(() => 'default' as const))
  }

  return (
    <Menu
      label="Price alerts"
      onOpenChange={(o) => o && priceRaw && !price && setPrice(String(Number(Number(priceRaw).toPrecision(6))))}
      trigger={
        <button
          type="button"
          className={iconButton()}
          aria-label={mine.length ? `Price alerts (${mine.length})` : 'Set a price alert'}
          title={mine.length ? `${mine.length} price alert${mine.length === 1 ? '' : 's'}` : 'Set a price alert'}
        >
          {mine.length ? <BellRing className="text-foreground" /> : <Bell />}
        </button>
      }
    >
      <form className="w-72 p-1.5 text-xs" onSubmit={(e) => (e.preventDefault(), void add())}>
        <p className="mb-3 flex items-baseline justify-between px-0.5">
          <span className="text-sm font-medium">Alert on {label}</span>
          {priceRaw && <span className="num text-[11px] text-muted-foreground">now {fmtPrice(priceRaw)}</span>}
        </p>
        <Segment
          fill
          label="Alert when the price goes"
          value={direction}
          onChange={(d) => setDirection(d as 'above' | 'below')}
          options={[
            { value: 'above', label: 'Goes above' },
            { value: 'below', label: 'Goes below' },
          ]}
        />
        <div className="mt-2 flex gap-1.5">
          <label className="field flex h-9 min-w-0 flex-1 items-center gap-2 px-2.5">
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ''))}
              inputMode="decimal"
              aria-label={`Alert price in ${unit}`}
              placeholder="Price"
              className="num min-w-0 flex-1 bg-transparent text-[13px]"
            />
            <span className="shrink-0 text-muted-foreground">{unit}</span>
          </label>
          <button type="submit" disabled={!valid} className="press h-9 rounded-full bg-primary px-4 font-medium text-primary-foreground disabled:opacity-40">
            Add
          </button>
        </div>
        <p className="num mt-1.5 h-4 px-0.5 text-[11px] text-muted-foreground">{away !== null && Math.abs(away) >= 0.005 ? `${percent(String(away))} from here` : ''}</p>
        {mine.length > 0 && (
          <ul className="mt-1 border-t">
            {mine.map((a) => (
              <li key={a.id} className="rise-in flex items-center gap-2 border-b py-2 pl-0.5">
                {a.direction === 'above' ? <ArrowUp className="h-3 w-3 text-bid" /> : <ArrowDown className="h-3 w-3 text-ask" />}
                <span className="num flex-1">
                  {fmtPrice(a.price)} <span className="text-muted-foreground">{unit}</span>
                </span>
                <button type="button" onClick={() => removeAlert(a.id)} aria-label="Remove alert" className={cn(iconButton(), 'h-6 w-6')}>
                  <X />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">
          {permission === 'denied'
            ? 'Notifications are blocked for this site, so alerts show on the page only.'
            : permission === 'unsupported'
              ? 'This browser cannot show notifications; alerts show on the page.'
              : 'Checked while a QRDX Trade tab is open. An alert fires once.'}
        </p>
      </form>
    </Menu>
  )
}
