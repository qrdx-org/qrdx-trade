import { Suspense } from 'react'
import type { Metadata } from 'next'
import { CreateCoin } from '@/components/launch/CreateCoin'

export const metadata: Metadata = { title: 'Create a coin · QRDX Trade' }

export default function NewCoin() {
  return (
    <Suspense>
      <CreateCoin />
    </Suspense>
  )
}
