import { AccountsProvider } from '@/components/accounts/AccountsContext'
import { AppNav } from '@/components/AppNav'
import { PageFooter } from '@/components/chrome/PageFooter'
import { StatusBar } from '@/components/chrome/StatusBar'
import { TickerBar } from '@/components/chrome/TickerBar'
import { AlertWatcher } from '@/components/alerts/AlertWatcher'
import { Toaster } from '@/components/notify/toast'
import { TxToasts } from '@/components/notify/TxToasts'

/**
 * Every app page: nav and the featured ticker on top, the status bar at the
 * bottom, and the page scrolling between them. Trading terminals fill that space
 * exactly; content pages scroll and end with the site footer. The shell clips, so nothing in it can
 * make the window itself scroll (the bar's rolling digits reach below it). Accounts (components/accounts)
 * are shared by the bar's switcher, the order forms and the Accounts page.
 */
export default function TradingLayout({ children }: { children: React.ReactNode }) {
  return (
    <AccountsProvider>
      <div className="flex h-dvh flex-col overflow-clip bg-background">
        <AppNav />
        <TickerBar />
        <main id="main" className="relative min-h-0 flex-1 overflow-y-auto">
          {children}
          <PageFooter />
        </main>
        <StatusBar />
        <AlertWatcher />
        <TxToasts />
        <Toaster />
      </div>
    </AccountsProvider>
  )
}
