import { Feature, PageHeader, WRAP, type Title } from '@/components/motion'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { cn } from '@/lib/utils'

/** A page that belongs to a wallet, before one is connected: what it will show, and the way in. */
export function Welcome({ eyebrow, title, text, points }: { eyebrow: string; title: Title; text: string; points: [string, string][] }) {
  return (
    <main>
      <PageHeader eyebrow={eyebrow} title={title} text={text}>
        <ConnectButton className="h-11 px-6 text-sm" />
      </PageHeader>
      <div className={cn(WRAP, 'grid gap-x-8 gap-y-6 pt-10 sm:grid-cols-2', points.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
        {points.map(([t, d]) => (
          <Feature key={t} title={t}>
            {d}
          </Feature>
        ))}
      </div>
    </main>
  )
}
