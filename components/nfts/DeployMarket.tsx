'use client'

import { useState } from 'react'
import { SendError, TextField } from '@/components/earn/bits'
import { Button } from '@/components/ui/button'
import { MARKET_ARTIFACT } from '@/lib/nft-market'
import { pqGas, waitForReceipt } from '@/lib/nft-client'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

/**
 * Shown while a network has no live market contract (none configured, or the configured one
 * lost its code to a network reset). On testnet the connected account can deploy
 * contracts/QRDXNFTMarket.sol itself; the site then registers it (POST /nfts/market, which
 * checks its code on chain) and trading opens for everyone, with no redeploy of the site. The
 * contract has no owner and no settings: any deployment of it is as good as another.
 */
export function DeployMarket({ onDeployed }: { onDeployed: () => void }) {
  const { slot, network, apiBase } = useNet()
  const w = useWallet()
  const [state, setState] = useState<{ busy?: string; address?: string; error?: string }>({})
  const [existing, setExisting] = useState('')

  const register = async (address: string) => {
    const res = await fetch(`${apiBase}/nfts/market`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address }) })
    const body = (await res.json().catch(() => null)) as { market?: string | null; error?: { message: string } } | null
    if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`)
    return body?.market ?? address
  }

  const deploy = async () => {
    setState({ busy: 'deploy' })
    try {
      const from = w.account?.pqAccountId
      if (!from) throw new Error('Connect the QRDX Wallet first.')
      const gas = await pqGas(network.rpcUrl, { from, to: null, data: MARKET_ARTIFACT.bytecode })
      const hash = await w.sendEvm({ to: null, data: MARKET_ARTIFACT.bytecode, label: 'Deploy the NFT market contract', gas })
      const r = await waitForReceipt(network.rpcUrl, hash, 120_000)
      if (!r.contractAddress) throw new Error('The deployment has no contract address')
      setState({ address: await register(r.contractAddress) })
      onDeployed()
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  const registerExisting = async () => {
    setState({ busy: 'existing' })
    try {
      setState({ address: await register(existing.trim()) })
      onDeployed()
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  return (
    <div className="rounded-2xl border border-dashed p-5 sm:p-7">
      <h2 className="text-[1.3rem] font-medium tracking-[-0.03em]">{state.address ? 'Trading is open' : `Trading is not open on ${network.name} yet`}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        {state.address ? (
          <>
            The market is <span className="break-all font-mono text-xs text-foreground">{state.address}</span>. Everyone can list and buy now.
          </>
        ) : (
          <>You can look at everything below. Buying and selling need the market contract, which this network does not have{slot === 'test' ? ' since it was reset' : ''}.</>
        )}
      </p>
      {slot === 'test' && !state.address && (
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <p className="text-[15px] font-medium tracking-tight">Open it yourself</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">One transaction, about 700,000 gas. The contract has no owner and no settings, so any copy is as good as another.</p>
            <Button className="mt-4 h-11 px-6" onClick={deploy} disabled={!!state.busy || !w.trader || !w.rightNetwork}>
              {state.busy === 'deploy' ? 'Deploying…' : w.trader ? 'Deploy the market' : 'Connect a wallet to deploy it'}
            </Button>
          </div>
          <div>
            <p className="text-[15px] font-medium tracking-tight">Or point to one that exists</p>
            <div className="mt-3 space-y-3">
              <TextField mono id="market-address" label="Its address" value={existing} onChange={setExisting} placeholder="0x…" note="Its code is checked on the chain first." />
              <Button variant="outline" className="h-11 px-6" disabled={!!state.busy || !/^0x[0-9a-fA-F]{40}$/.test(existing.trim())} onClick={() => void registerExisting()}>
                {state.busy === 'existing' ? 'Checking…' : 'Use it'}
              </Button>
            </div>
          </div>
        </div>
      )}
      <SendError text={state.error ?? null} />
    </div>
  )
}
