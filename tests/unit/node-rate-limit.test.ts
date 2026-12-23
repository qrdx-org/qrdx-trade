/**
 * The node's per-caller rate limit (qrdx-node rpc/server.py RPCRateLimiter, -32005): every
 * visitor's reads reach it from the Worker's addresses, as one caller. A refused call ran
 * nothing, so the client asks again a moment later instead of reporting the node down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNodeClient } from '@/lib/server/node'
import type { ServerConfig } from '@/lib/config'

const cfg = { rpcUrl: 'http://node.test/rpc' } as ServerConfig
const limited = () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32005, message: 'Rate limit exceeded' } }))
const answer = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }))

afterEach(() => vi.unstubAllGlobals())

describe('rate-limited node calls', () => {
  it('are asked again until the node answers', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(limited()).mockResolvedValueOnce(limited()).mockResolvedValueOnce(answer({ trades: [], last_seq: 7 }))
    vi.stubGlobal('fetch', fetch)
    expect(await createNodeClient(cfg).marketTrades('A:B', 1)).toEqual({ trades: [], last_seq: 7 })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('give up after three tries', async () => {
    const fetch = vi.fn().mockImplementation(async () => limited())
    vi.stubGlobal('fetch', fetch)
    await expect(createNodeClient(cfg).marketTrades('A:B', 1)).rejects.toThrow(/Rate limit/)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('other errors are not retried', async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } })))
    vi.stubGlobal('fetch', fetch)
    await expect(createNodeClient(cfg).marketTrades('A:B', 1)).rejects.toThrow(/boom/)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
