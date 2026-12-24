/**
 * A script in a link: `/trade/qrdx/usdc#script=…`. The text is deflated and put after the `#`, so it
 * goes from page to page without any server seeing it. Opening one only puts it in the editor: what a
 * script can do is what the language can do (lib/script/lang.ts), which is compute, plot and signal.
 */
import { librariesOf } from './lang'
import { LIBRARIES } from './library'

export interface SharedScript {
  name: string
  source: string
  /** The author's own libraries it uses, by name in lower case, so it runs for whoever opens it. */
  libs?: Record<string, string>
}

const KEY = 'script='
const MAX_SOURCE = 20_000
const MAX_NAME = 60
const MAX_LIBS = 12
/** Everything a link holds, unpacked. */
const MAX_ALL = 100_000

/** Of `own` scripts, those `source` uses, and those they use in turn. */
export function librariesFor(source: string, own: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  const look = (src: string) => {
    for (const n of librariesOf(src).map((x) => x.toLowerCase())) {
      if (n in out || !Object.prototype.hasOwnProperty.call(own, n) || Object.keys(out).length >= MAX_LIBS) continue
      // The built-in one of the same text needs no copy.
      if (LIBRARIES.some((l) => l.name === n && l.source === own[n])) continue
      out[n] = own[n]
      look(own[n])
    }
  }
  look(source)
  return out
}

async function through(data: Uint8Array, by: GenericTransformStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(by as TransformStream<Uint8Array, Uint8Array>).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    // A few bytes can unpack to a great many: stop at what a script may be.
    if (size > limit) {
      void reader.cancel()
      throw new Error('Too long')
    }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** The part of a link after its `#`. */
export async function toHash(s: SharedScript): Promise<string> {
  const packed = await through(new TextEncoder().encode(JSON.stringify([s.name.slice(0, MAX_NAME), s.source, ...(s.libs && Object.keys(s.libs).length ? [Object.entries(s.libs)] : [])])), new CompressionStream('deflate-raw'))
  let bin = ''
  for (const b of packed) bin += String.fromCharCode(b)
  return `#${KEY}${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

/** The script a link carries, or null if it carries none, or one that cannot be read. */
export async function fromHash(hash: string): Promise<SharedScript | null> {
  const packed = hash.replace(/^#/, '').split('&').find((p) => p.startsWith(KEY))?.slice(KEY.length)
  if (!packed) return null
  try {
    const bin = atob(packed.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = await through(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'), MAX_ALL * 4)
    const got: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!Array.isArray(got) || typeof got[0] !== 'string' || typeof got[1] !== 'string' || !got[1].trim() || got[1].length > MAX_SOURCE) return null
    const libs = (Array.isArray(got[2]) ? got[2] : []).filter((l): l is [string, string] => Array.isArray(l) && typeof l[0] === 'string' && typeof l[1] === 'string' && !!l[0].trim() && l[0].length <= MAX_NAME && l[1].length <= MAX_SOURCE).slice(0, MAX_LIBS)
    return { name: got[0].trim().slice(0, MAX_NAME) || 'Shared script', source: got[1], ...(libs.length ? { libs: Object.fromEntries(libs.map(([n, src]) => [n.trim().toLowerCase(), src])) } : {}) }
  } catch {
    return null
  }
}
