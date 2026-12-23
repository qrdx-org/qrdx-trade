/**
 * The sums behind vaults and staking, for reading: what a depositor gets out, how much room a vault
 * has, how a stake grows, and when things that wait are over. The rules are the node's
 * (qrdx-node clearinghouse.py user vaults, docs/STAKING.md).
 */

/** A leader holds at least this share of a vault while anyone else is in it (USER_VAULT_LEADER_MIN_SHARE). */
export const LEADER_MIN = 0.05
/** What a vault starts with at least (USER_VAULT_MIN_DEPOSIT), and the most a leader may keep of gains. */
export const VAULT_MIN = 100
export const VAULT_MAX_CUT = 0.5

/** Shares cost exactly 1 when a vault starts, and deposits and withdrawals are at value: so what one is worth now is the return. */
export const vaultReturn = (shareValue: string | null) => (shareValue === null ? null : Number(shareValue) - 1)

export interface Exit {
  /** Into the depositor's collateral. */
  paid: number
  /** To the leader: their share of the gain, nothing of a loss. */
  cut: number
  gain: number
}

/** Leaving a vault: shares at value, less the leader's part of what they gained over their cost. */
export function vaultExit(value: number, cost: number, profitShare: number, isLeader = false): Exit {
  const gain = value - cost
  const cut = !isLeader && gain > 0 ? gain * profitShare : 0
  return { paid: value - cut, cut, gain }
}

/** The most others may still put in before the leader's shares fall under the minimum; null when it cannot be told. */
export function vaultRoom(v: { nav: string; totalShares: string; leaderShares: string }): number | null {
  const [nav, total, leader] = [Number(v.nav), Number(v.totalShares), Number(v.leaderShares)]
  if (!(total > 0) || !(nav > 0)) return null
  return Math.max(0, leader / LEADER_MIN - total) * (nav / total)
}

/** What a delegator earns a year, in basis points: the staking rate less the validator's commission. */
export const delegatorBps = (rateBps: number, commissionBps: number) => (rateBps * (10_000 - commissionBps)) / 10_000

/** QRDX after `years` at a yearly rate that is paid, and compounds, every epoch. */
export function stakeAfter(amount: number, bps: number, years: number, epochsPerYear: number): number {
  const n = Math.max(1, epochsPerYear)
  return amount * Math.exp(n * years * Math.log1p(bps / 10_000 / n))
}

const YEAR_MS = 365.25 * 86_400_000
export const epochsPerYear = (epochMs: number | undefined) => (epochMs ? YEAR_MS / epochMs : 365)

/** A span as a person says it: two figures at most. */
export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 90) return `${s} seconds`
  const m = Math.round(s / 60)
  if (m < 90) return `${m} minutes`
  const h = s / 3600
  if (h < 36) return `${trim(h)} hours`
  return `${trim(s / 86_400)} days`
}
const trim = (n: number) => (n >= 10 ? String(Math.round(n)) : String(+n.toFixed(1)))

/** How far along something that waits is, 0 to 1. */
export const along = (from: number, to: number, now: number) => (to <= from ? 1 : Math.min(1, Math.max(0, (now - from) / (to - from))))
