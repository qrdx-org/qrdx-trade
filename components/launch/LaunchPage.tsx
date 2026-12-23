'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { LaunchFeed } from '@/components/launch/LaunchFeed'
import { LaunchForm } from '@/components/launch/LaunchForm'
import { MyTokens } from '@/components/launch/MyTokens'
import { TradeGate } from '@/components/trade/TradeGate'
import { PageHeader } from '@/components/motion'
import { isTokenAddress } from '@/lib/assets'
import { useNet } from '@/lib/wallet/WalletContext'

export function LaunchPage() {
  const { network } = useNet()
  const [refresh, setRefresh] = useState(0)
  const param = useSearchParams().get('token')
  // ?token=0x… starts a market for an existing token instead of creating a new one.
  const existingToken = param && isTokenAddress(param) ? param.toLowerCase() : null
  return (
    <main>
      <PageHeader
        eyebrow={`Launchpad, ${network.name}`}
        title={[{ text: 'Launch a' }, { text: 'coin', serif: true }]}
        text="Create a coin and start its market in two blocks, or create just the token and start its market later. A market puts the coin on a launch curve: buyers swap in and push the price up the curve, and it trades on the order book and through swaps like any other pair."
      />
      <div className="mx-auto mt-10 grid w-full max-w-[1200px] grid-cols-1 gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="order-2 lg:order-1">
          <LaunchFeed refreshKey={refresh} />
        </div>
        <div className="order-1 lg:order-2 lg:sticky lg:top-4 lg:self-start">
          <TradeGate page action="launch a coin">
            <LaunchForm key={existingToken ?? 'new'} existingToken={existingToken} onLaunched={() => setRefresh((r) => r + 1)} />
          </TradeGate>
          <MyTokens />
        </div>
      </div>
    </main>
  )
}
