import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LaunchHome } from '@/components/launch/LaunchHome'

export const metadata: Metadata = { title: 'Launch · QRDX Trade' }

export default async function Launch({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  // The form was here before it had a page of its own.
  const { token } = await searchParams
  if (typeof token === 'string') redirect(`/launch/new?token=${encodeURIComponent(token)}`)
  return <LaunchHome />
}
