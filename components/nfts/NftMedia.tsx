'use client'

import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { resolveUri, type NftMetadata } from '@/lib/nft-market'
import { cn } from '@/lib/utils'

/** A link straight to an image, rather than to a file that describes one. */
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)(\?.*)?$/i

const cache = new Map<string, Promise<NftMetadata | null>>()

/** The JSON a metadata URI points at (https, ipfs, ar or data:), fetched once per page. */
export function loadMetadata(uri: string | null | undefined): Promise<NftMetadata | null> {
  const url = resolveUri(uri)
  if (!url) return Promise.resolve(null)
  let p = cache.get(url)
  if (!p) {
    p = fetch(url, { referrerPolicy: 'no-referrer' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && typeof j === 'object' ? (j as NftMetadata) : null))
      .catch(() => null)
    cache.set(url, p)
  }
  return p
}

export function useMetadata(uri: string | null | undefined): NftMetadata | null | undefined {
  const [state, setState] = useState<{ uri: string | null | undefined; meta: NftMetadata | null } | null>(null)
  useEffect(() => {
    let live = true
    loadMetadata(uri).then((meta) => live && setState({ uri, meta }))
    return () => {
      live = false
    }
  }, [uri])
  // No state yet means not loaded, even when the uri is undefined too (the NFT is still loading).
  return state && state.uri === uri ? state.meta : undefined
}

/** An NFT's or a collection's image from its metadata; its name's initials while loading or without one. */
export function NftImage({ uri, name, className, rounded = 'rounded-lg' }: { uri: string | null | undefined; name: string; className?: string; rounded?: string }) {
  const meta = useMetadata(uri)
  // A URI that is itself an image (no JSON) is shown directly.
  const direct = uri && IMAGE.test(uri) ? resolveUri(uri) : null
  const src = direct ?? resolveUri(meta?.image)
  const [broken, setBroken] = useState<string | null>(null)
  if (src && broken !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={meta?.name ?? name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className={cn('aspect-square w-full bg-muted object-cover', rounded, className)} />
    )
  }
  return (
    <div className={cn('flex aspect-square w-full items-center justify-center bg-gradient-to-br from-muted to-accent text-muted-foreground', rounded, className)} aria-label={name}>
      {meta === undefined && uri ? (
        <span className="h-4 w-4 animate-pulse rounded-full bg-muted-foreground/30" />
      ) : src ? (
        <ImageOff className="h-5 w-5" />
      ) : (
        <span className="text-lg font-medium uppercase tracking-tight">{name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2) || '#'}</span>
      )}
    </div>
  )
}

/** Under a link to a metadata file: what was found there, so a wrong link is seen before it is signed. */
export function MetadataNote({ uri }: { uri: string }) {
  const meta = useMetadata(uri || null)
  if (!uri) return <>A JSON file with a name, a description and an image, at https://, ipfs:// or ar://. At most 256 characters.</>
  if (!resolveUri(uri)) return <span className="text-warn">Start it with https://, ipfs:// or ar://.</span>
  if (IMAGE.test(uri)) return <>An image: it is shown as it is, without a description.</>
  if (meta === undefined) return <>Looking…</>
  if (!meta) return <span className="text-warn">Nothing readable there yet. You can still use it, if the file comes later.</span>
  const found = [meta.name && 'a name', meta.description && 'a description', meta.image && 'an image', !!meta.attributes?.length && `${meta.attributes.length} traits`].filter(Boolean)
  return <>{found.length ? `Found ${found.join(', ')}.` : 'A file is there, but without a name or an image.'}</>
}

export const shortAddr = (a: string | null | undefined) => (!a ? '—' : a.length > 20 ? `${a.slice(0, a.startsWith('0xPQ') ? 8 : 6)}…${a.slice(-4)}` : a)
