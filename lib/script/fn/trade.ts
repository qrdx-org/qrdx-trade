/** Signals. They are tested (lib/script/sim.ts) and shown; none of them places an order. */
import { define, number, type Call, type FnDef } from '../core'

const positive = (c: Call, name: string, unit = 'a price') => {
  const v = c.optNum(name)
  if (v !== null && v <= 0) c.fail(`${c.def.name}: “${name}” is ${unit} above 0.`)
  return v
}

/** What buy, sell and exit have in common. `part`: what is closed when it closes, in percent. */
function signal(c: Call, side: 1 | -1 | 0, or: string) {
  const { account, opts } = c.m
  const label = c.label(c.count ? c.arg(0) : c.opt('label'), or)
  const [stop, target, trail] = [number(c.opt('stop') ?? null), number(c.opt('target') ?? null), number(c.opt('trail') ?? null)]
  const [size, risk] = [positive(c, 'size', 'a percent'), positive(c, 'risk', 'a percent')]
  const [limit, trigger] = [positive(c, 'limit'), positive(c, 'trigger')]
  const expires = positive(c, 'expires', 'a number of bars')
  const add = side !== 0 && !!c.opt('add')
  if (limit !== null && trigger !== null) c.fail(`${c.def.name} waits for a limit or a trigger, not both.`)
  if (risk !== null && !c.has('stop')) c.fail(`${c.def.name}: “risk” sizes the trade by its stop, so it needs a “stop”.`)
  // A price that is not there yet: the order cannot wait for it.
  if ((c.has('limit') && limit === null) || (c.has('trigger') && trigger === null)) return false
  if (opts.forming && c.m.i === c.m.last) {
    account.used = true
    return true
  }
  // On spot there is nothing to be short of: a sale closes what is held.
  const closes = side === 0 || (side < 0 && !opts.shorts)
  const held = account.next ? account.next.side : (account.pos?.side ?? 0)
  const order = { side: closes ? (0 as const) : side, label, stop, target, trail, size: closes ? null : size, risk: closes ? null : risk, limit, trigger, until: expires === null ? Infinity : c.m.i + Math.round(expires), add, part: closes ? Math.min(100, size ?? 100) : 100 }
  if (!account.signal(order, { stop: c.has('stop'), target: c.has('target'), trail: c.has('trail') })) return false
  const bar = c.m.bars[c.m.i]
  c.m.out.signals.push({
    t: bar.t,
    bar: c.m.i,
    side: closes ? 'close' : side > 0 ? 'buy' : 'sell',
    label,
    price: limit ?? trigger ?? bar.c,
    stop,
    target,
    ...(closes ? { closes: held < 0 ? ('short' as const) : ('long' as const) } : {}),
    ...(limit !== null ? { waits: 'limit' as const } : trigger !== null ? { waits: 'trigger' as const } : {}),
    ...(closes ? (order.part < 100 ? { size: order.part } : {}) : size !== null ? { size } : {}),
  })
  return true
}

export const trading: FnDef[] = define('Trading', false, [
  { name: 'buy', sig: 'buy("Label", stop:, target:, trail:, size:, risk:, limit:, trigger:, expires:, add:)', about: 'Signals a long, with an optional stop and target', run: (c) => signal(c, 1, 'Buy') },
  { name: 'sell', sig: 'sell("Label", stop:, target:, trail:, size:, risk:, limit:, trigger:, expires:, add:)', about: 'Signals a short on perps; on spot, closes the long', run: (c) => signal(c, -1, 'Sell') },
  { name: 'exit', sig: 'exit("Label", size:, limit:, trigger:, expires:)', about: 'Closes whatever is open, or a part of it', run: (c) => signal(c, 0, 'Exit') },
  {
    name: 'protect',
    sig: 'protect(stop:, target:, trail:)',
    about: 'Moves the open trade’s stop or target',
    run: (c) => {
      const [stop, target, trail] = [c.opt('stop'), c.opt('target'), c.opt('trail')]
      const of = (v: typeof stop) => (v === undefined ? undefined : number(v))
      return c.m.account.protect(of(stop), of(target), of(trail))
    },
  },
  { name: 'cancel', sig: 'cancel("Label")', about: 'Takes back a waiting order, or all of them without a label', run: (c) => c.m.account.cancel(c.count ? c.label(c.arg(0)) : null) > 0 },
])
