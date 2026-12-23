/** When things on the chain happened: a block's time never changes, so each is read once an isolate. */

import { cached } from './cache'
import type { Net } from './net'
import { mapLimit } from './util'

const FOR_GOOD = 86_400_000

/** The time of each of these blocks (unix seconds), by height; those the node does not answer are left out. */
export async function blockTimes(net: Net, heights: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  await mapLimit([...new Set(heights)], 6, async (h) => {
    const t = await cached(net.key(`block-time:${h}`), FOR_GOOD, async () => net.node.blockTime(h)).catch(() => null)
    if (t) out.set(h, t)
  })
  return out
}
