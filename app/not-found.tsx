import TradingLayout from './(trading)/layout'
import { PageHeader, Pill } from '@/components/motion'

export const metadata = { title: 'Page not found' }

/** Unmatched addresses fall outside the trading group, so the page brings the app's chrome with it. */
export default function NotFound() {
  return (
    <TradingLayout>
      <PageHeader
        eyebrow="Error 404"
        title={[{ text: 'There is no market' }, { text: 'here', serif: true }]}
        text="This address does not lead to a page. The market may have been renamed, or the link may be cut short."
        actions={
          <>
            <Pill href="/trade" variant="outline">
              All markets
            </Pill>
            <Pill href="/swap" arrow>
              Swap
            </Pill>
          </>
        }
      />
    </TradingLayout>
  )
}
