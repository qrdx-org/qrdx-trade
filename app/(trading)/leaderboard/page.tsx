import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Leaderboard } from '@/components/leaderboard/Leaderboard'

export const metadata: Metadata = { title: 'Leaderboard · QRDX Trade' }

export default function LeaderboardPage() {
  return (
    <Suspense>
      <Leaderboard />
    </Suspense>
  )
}
