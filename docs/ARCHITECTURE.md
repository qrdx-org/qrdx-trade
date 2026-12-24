# QRDX Trade — Architecture

QRDX Trade (`trade.qrdx.org`) is the trading frontend for the QRDX chain's native
exchange: spot order books, AMM swaps, liquidity pools and perpetuals, in a
Hyperliquid-style interface. It holds no keys and runs no matching engine. Every
order is matched and settled by the chain; every signature comes from the QRDX
Wallet.

```
 browser ──────────────────────────────────────────────────────────────────────────
   trade.qrdx.org pages (React)                     QRDX Wallet extension
     │  reads: /api/v1/*                               window.qrdx / EIP-6963
     │  writes: provider.request(qrdx_sendExchangeTransaction) ──▶ approval window
     ▼                                                   │ signs with ML-DSA-65
 trade.qrdx.org/api/v1  (Next.js route handlers, Worker) │
     │  exchange_* / perp_* JSON-RPC, /get_blocks          ▼
     ├──────────────────────────────────────────────▶  QRDX node  ◀── exchange_sendTransaction
     │  index prices, reference candles
     └──────────────────────────────────────────────▶  Coinbase → Kraken → CoinGecko
```

## 1. Rules for market data

The previous build generated random prices, books and trades. The rules that
replace it:

1. **Order books, swap quotes, pool prices, positions and balances come only from
   the node.** They are what a trade will execute against. Nothing is
   interpolated, padded or invented. An empty book shows as empty.
2. **External prices are reference data, labelled as such.** Public APIs supply
   the USD *index price* of major assets (BTC, ETH, SOL, …) and their candle
   history. They are never shown as a QRDX order book or as a fill.
3. **Every number carries its source.** API responses include `source`
   (`node`, `coinbase`, `kraken`, `coingecko`) and `asOf`. The UI labels index
   prices and shows "node unreachable" rather than stale or fake values.
4. **Prices are decimal strings end to end.** The node's amounts are 18-dp
   decimals. The API passes them through as strings; the UI formats them without
   converting through floating point for anything that gets signed.

### Sources

| Data | Source | Notes |
|---|---|---|
| Spot order book | `exchange_getOrderBook(pair, depth)` | Canonical pair is the address-sorted `token0:token1`; prices are token1 per token0. The API re-orients to the URL's base/quote (inverting prices and swapping sides when needed). |
| Spot pools | `exchange_getPools`, `exchange_getPool` | Price, liquidity, ticks, positions, TWAP. |
| Swap quote | `exchange_quoteSwap` | The exact fill the next block gives if nothing trades first. |
| Spot and perps trades, candles, 24 h stats | the node's market data: `market_getTrades`, `market_getCandles`, `market_getMarkets` (qrdx-node docs/PERPS_API.md §8) | Every trade by block time: book fills, pool swaps, perps fills. The node lists only candle intervals with trades; the API carries the close through quiet ones. |
| Same, on nodes without market data | trade API indexer over `/get_blocks` (local only), else the history worker (§12) | Fallbacks (`lib/server/market-data.ts` returns null and the old paths run). |
| Pool history: candles, 24 h change and volume | market history recorder (§12): `exchange_getPools` sampled every minute | Used when there is no trade tape, which is the case on the public nodes. |
| USD price of any token | index price of a verified anchor, routed through pools (§12) | `source: "route"`, with the route and pools it went through. |
| Perp markets, book, trades | `perp_getMarkets`, `perp_getOrderBook`, `perp_getTrades`, `perp_getEvents` | Oracle, mark, funding, OI come from the node. |
| Accounts | `perp_getAccount`, `exchange_getOpenOrders`, `exchange_getPositions`, `exchange_getTokenBalance` | |
| Index price (USD) | Coinbase Exchange → Kraken → CoinGecko | First healthy source wins; the response names it. Binance is not used: it returns HTTP 451 from US edge locations. |
| Reference candles | Coinbase `/products/{id}/candles` → Kraken `OHLC` | Used for the chart of verified assets until the market has its own history. The chart says which it is showing. |

The API caches node reads for 1–2 s and external reads for 10–60 s per isolate,
and collapses concurrent identical requests into one upstream call.

## 2. URLs and pair resolution

Trading is always in pairs:

| URL | Meaning |
|---|---|
| `/trade` | Markets list (spot and perps). |
| `/trade/{base}/{quote}` | Spot market, e.g. `/trade/qrdx/btc`, `/trade/eth/usdc`. |
| `/trade/{base}` | Redirects to the base's default pair: the first quote that has a live market, else `usdc`. |
| `/perps/{base}/{quote}` | Perpetual, e.g. `/perps/btc/usd` → node market `BTC-USD-PERP`. |
| `/swap` | Swap form (`?from=&to=` use the same segments). |
| `/pools`, `/pools/{poolId}` | Your liquidity and every pool; one pool: its range chart, adding and taking out. |
| `/pools/new` | Create a pool for any two tokens (`?token=0x…` preselects one). |
| `/launch` | Every community coin, yours first, and how the price curve works (§10). |
| `/launch/new` | Make a coin (`?token=0x…`: start a market for one that exists). A launch under way takes this page over until it is done. |
| `/nfts`, `/nfts/{collection}`, `/nfts/create` | What is for sale and every collection; one collection (`?item=7` opens a piece); make one. |
| `/leaderboard` | Who made and lost the most: `?market=spot\|perps`, `&window=day\|week\|month\|all`, `&by=pnl\|volume`. |
| `/vaults`, `/vaults/{vault}` | Follow a trader, or lead a vault; one vault: its record, positions, owners, putting in and taking out. |
| `/stake` | Stake QRDX with a validator, and get it back. |
| `/portfolio` | What the account is worth, holds, has open and has done. `?view=holdings\|open\|performance\|activity\|account`, `&day=YYYY-MM-DD` (activity), `?address=0x…` for any account, read only. |
| any page `?network=testnet` | Opens on testnet when no wallet decides otherwise (§9). |

A pair segment is either:

- **a verified asset slug** — lower-case ticker of a major asset from the verified
  registry (`qrdx`, `btc`, `eth`, `usdc`, …). Case-insensitive.
- **a token address** — `0x` + 40 hex, for any token that is not verified.
  `/trade/0x9f3c…41ab/usdc` is how an unverified token trades.

Resolution:

1. Slug in the registry → that asset.
2. Address → if it is the address of a verified asset on this network, the page
   **redirects (308) to the slug URL**; otherwise it resolves as an unverified
   token from `exchange_getToken`, and the page shows an "unverified token"
   banner with the address, creator and authorities.
3. Anything else (including the *symbol* of an unverified token) → 404 page that
   lists node tokens with that symbol, by address. Symbols are not unique and
   anyone can deploy a token called `USDC`, so a symbol never resolves to an
   unverified token.

### The verified registry

`lib/assets.ts` lists the major assets. Each entry has a slug, display symbol,
name, decimals, its external price identifiers (Coinbase product, Kraken pair,
CoinGecko id), and how to find its token on each network:

- a pinned address per network (`addresses.mainnet`), or
- a match rule: on-chain symbol (e.g. `qBTC`) **and** creator in the network's
  verified-issuer list (the bridge / foundation accounts, `QRDX_{MAIN,TEST}_VERIFIED_ISSUERS`).

QRC-20 addresses are derived at deploy time (`blake2b(sender:nonce:symbol)`), so
pinning is only possible once a network's tokens exist; the issuer rule covers
fresh testnets. A token matched neither way is unverified, whatever its symbol.

**Native QRDX on spot.** Spot trades native QRDX directly, under the name `QRDX`
(see "Pairing with QRDX" in §10); the registry's `qrdx` is native QRDX on every
network and needs no token. Perps use `QRDX` natively as collateral when the node
is configured that way.

## 3. Trading page layout

Modelled on Hyperliquid, in qrdx.org's type and motion: one dense screen, no page scroll on
desktop. `components/terminal/Terminal.tsx` lays it out: panels divided by hairlines, the dividers
drag (sizes are kept per browser), the dock collapses, and the chart can take the whole screen.

```
┌ nav: Spot · Perps · Swap · Portfolio · Earn ▾ · Discover ▾   [Search ⌘K] network · theme · wallet ┐
├ ticker: starred, then most-traded markets · NEW community coins · perps · USD index (labelled) ┤
├ header: ☆ [QRDX/BTC ▾]  price (flashes on change) ≈ $  │ 24h Δ · vol · USD · index · bid/ask · fees ┤
├──────────────────────────────────────┬──────────────────────┬─────────────────────┤
│ chart: 1m…1d, tick bars · indicators │ Order book | Trades  │ order form          │
│  scripts · drawings · trade lines    │  both / bids / asks  │  Buy | Sell         │
│  market history (trades or recorded  │  rows fit the panel  │  Limit | Market     │
│  pool prices), else the labelled     │  mid ↑↓ · spread     │  bid/mid/ask, %     │
│  reference index                     │  click a level →     │  your balances      │
│                                      │  fills the price     │  (frosted behind a  │
├──────────────────────────────────────┴──────────────────────┤   wallet gate when  │
│ Positions · Open orders · TP / SL · Balances · Scripts · Info │   not connected)    │
├──────────────────────────────────────────────────────────────┴─────────────────────┤
│ status: ● Operational · ms · network · chain · #height · seen Xs ago   API · Docs · Explorer │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Wallet gate** (`TradeGate`): without a wallet, or on the wrong network, the
  order form stays visible but blurred and inert under a card that connects or
  switches. The launch, collection and perps-listing forms use the same gate (`page`: a long form
  fades out under the card).
- **Favorites** (`lib/hooks/useFavorites.ts`) are per browser; they lead the
  ticker and have their own tab in the market search.
- **Status bar** reads `/api/{v}/status` (`/get_status`, which the node does not
  cost-limit) every 5 s.
- **Themes:** monochrome, the same tokens as qrdx.org, the explorer and the
  wallet: white on near-black in dark mode, ink on white in light, greys
  between, no accent colour. Green/red mark buys/sells, amber warns. Tokens
  live in `app/globals.css`; verified assets show their logo in greyscale
  (`public/tokens`, `.logo-mono`), anything else an initials disc with a
  dashed warning ring.

Phones get one panel at a time (Chart · Order book · Trades), then the form
and the account panel below.

### Trading from the chart

`components/chart/Chart.tsx` draws the candles (lightweight-charts); everything you can act on is HTML
over it, placed with the chart's own scales (`useChartFrame.ts`).

- **Trade lines** (`TradeLines.tsx`): the position (or a spot holding with its average cost), its
  liquidation price, take profits, stop losses, resting orders, and the order being written in the
  form. Each says what it means in money: a TP or SL shows the profit or loss it would realize, and
  the figure moves as the line is dragged. The arithmetic is in `lib/chart/levels.ts`, on decimal strings.
- **Dragging** a line asks the wallet for one change when it is let go, never while it moves: perps
  `PERP_MODIFY`; a spot limit `MODIFY_ORDER`; a spot TP/SL has no modify on the node, so a `BATCH` of
  `CANCEL_ORDER` + `PLACE_ORDER`, all or nothing, for the size it already had. A price on the side the
  node would refuse (a long's stop above the mark) is refused before anything is sent. The line then
  reads *Confirm in wallet*, *On its way*, and settles when the account shows the change.
- **Pulling a TP or SL** out of a position or a new order's entry adds one. Clicking a level types it
  as a price, a percentage or an amount; Close on the position takes a share of it.
- **On a spot limit order** a TP or SL makes it a market order, which can carry them on any pair and
  either side. Out of the limit being written, the form switches to Market for the same size; out of
  one resting on the book, the form gets a market order in its place, and sending it is one `BATCH`
  of `CANCEL_ORDER` + `SWAP` + `PLACE_ORDER`. Nothing is sent by the drag, and Escape puts the form
  back. (A perps limit carries them as it is.)
- **A spot holding** is what was bought on that market and not sold since (`held` in
  `/accounts/{a}/pnl`), so coins sold from elsewhere never hide it.
- **What a new market order's TP and SL are judged against** is the price it fills at: the swap in
  the same batch makes that the pair's last price before the node looks at them. Until a quote
  arrives the form uses the last one's price, or the better of the pools and the book (`fillsAbout`).
- **What a page can do** is a `ChartTrading` (`chart/types.ts`), built by
  `trade/trading/usePerpTrading.ts` and `useSpotTrading.ts`; the chart itself knows no market type.
- **An OCO's target**: `perp_getTriggers` reports its stop but not its `tp_price`, so the site shows
  the target only for an OCO placed from this browser (`lib/oco.ts`), or once a node reports it.
- **The order form's draft** (`trade/ticket/store.tsx`) is shared: the book, the chart and a script
  can fill the form in; only the form sends.
- **Wicks far outside the bodies** are left off the automatic scale and counted in a button that
  brings them back (`withoutSpikes`); no candle is changed or hidden.

### Indicators, drawings and scripts

Indicators are in `lib/chart/indicators.ts`, drawings in `lib/chart/drawings.ts` (kept per market and
browser). **QRDX Script** (`lib/script`) is a small language for a trader's own indicators, alerts and
strategies. It has no access to the page, the network or the wallet.

| File | What it does |
| --- | --- |
| `lang.ts` | Parses a script |
| `core.ts` | What a built-in is made of, and what one may ask of the run |
| `fn/*.ts` | The built-ins, a file for each few groups |
| `run.ts` | Settles every name, then runs the script bar by bar |
| `sim.ts` | The account its signals are tested on |
| `feeds.ts` | Longer bars and other markets: names, API paths, putting bars together |
| `library.ts`, `examples.ts` | Libraries and examples, written in QRDX Script |
| `assist.ts`, `highlight.ts` | Completion, argument help and colours for an editor |
| `sweep.ts` | One test over a range of a setting |
| `share.ts`, `worker.ts` | Scripts in links; running off the main thread, with a work limit |

A strategy's test fills at the next bar's open, less slippage and fees, and a bar that reaches
both stop and target counts as the stop; `sim.ts` lists every such rule. A live signal is shown, can
raise an alert, and can be copied into the order form. **A script never places an order**: every order
is sent from the form and signed in the wallet. Keep it that way.

`higher("4h", x)` and `market("ETH", x)` read candles the chart does not hold. The run only lists them
(`needs`); the page fetches them from this site's own API (`chart/useFeeds.ts`), says where each comes
from, and runs the script again. Until then, and if they do not exist, they are missing, never guessed.
Only bars that have closed are read, so a script cannot see ahead.

A script can be shared as a link: `#script=` on a market's page carries its text and its author's
libraries it uses, compressed (`lib/script/share.ts`). Opening one puts it in the editor beside the
reader's own scripts, for them to read first; it goes on the chart only when they switch it on. The
docs' script playgrounds open their scripts here the same way, and the docs site keeps a copy of
`lib/script` (its `pnpm script:sync`), so a change to the language needs that run too.

### Adding a function to QRDX Script

A built-in is one entry in a file of `lib/script/fn`:

```ts
{
  name: 'midrange',
  sig: 'midrange(bars, shift = 0)',
  about: 'The middle of the last bars’ range',
  run: (c) => {
    const w = c.recent(c.span(0))
    const shift = c.num(1, 0)
    return w && shift !== null ? (most(w.map((b) => b.h)) + least(w.map((b) => b.l))) / 2 + shift : null
  },
},
```

That is all: the reference, completion, argument help, colours, warnings and the docs' finder read the
entry. What to know when writing one:

- **`sig` is read by the runner.** A name followed by `:` is an option, `= 0` can be left out, and a
  value may be given by its place or its name, so choose names a trader would type.
- **`keeps: true`** (or `define(group, true, …)`) says it remembers earlier bars. A script that calls it
  inside an `if` is then warned that it misses bars. Keep things with `c.keep`, `c.trail`, `c.tail`,
  `c.ema`: each place in a script has its own memory.
- **Read every argument exactly once a bar**, with `c.num`, `c.arg`, `c.span`, `c.list` or `c.opt`, before
  any early return. An argument is an expression that may remember too.
- **Give `null` until there is enough to go on.** Never a zero or a guess.
- Loops over a window call `c.m.spend(n, c.line)`, so that a script stays within its work limit.
- Old scripts keep working: a script's own function or name wins over a new built-in's.
- Add its values to `tests/unit/script-functions.test.ts`, checked against another library.

A group is a line in `GROUPS` and one in `fn/index.ts`. A function that can be written in QRDX Script
itself may belong in `library.ts` instead: `use "name"` brings it in.

### Behaviour that follows from the chain

- **A block every 250 ms** (one a slot; the chain spec's `SLOT_DURATION_MS`). A
  submitted order is *pending* until a block includes it, usually within a second. The Pending tab tracks each transaction hash and checks
  `exchange_getTransactionReceipt` as blocks arrive, then shows fills, the order id, or the
  error. The book does not change optimistically.
- **The node's stream drives the screens** (`lib/hooks/useNodeStream.ts`). The
  browser opens one WebSocket to the network's node (`/ws`) and subscribes to
  what the page shows: `spot_book:<pair>` and the market's `spot_pools:<id>` for a
  spot book, `trades:<market>` and `tickers:<market>` for its tape and header,
  `perp_book:<id>`, `perp_events:<id>` and `perp_markets:<id>` for perps,
  `spot_account:<address>` and `perp_account:<address>` for the connected account,
  `tickers` for market lists and `blocks` for the status bar's height and pending
  receipts. An event is a signal to re-read the API (which owns orientation, slugs
  and USD values), throttled per view (400 ms for books, 1–2 s for tapes and headers,
  3–5 s for lists). `orderbook:<market>` is not used: the node republishes it every
  block whether or not it changed. While the stream is down the views poll (books
  every 1.5 s); while it is up they poll only as a slow backstop. Server caches are
  sized for the same rate (books 750 ms, trades 1 s, pools and perps lists 1 s).
- **The price chart is live per trade** (`lib/live-candles.ts`). When the candles
  are the node's own (`market_getCandles`), the API marks them `live` with the
  market key, the orientation and `throughSeq`, the newest trade seq they include
  (read before and after the candles, and only given when both agree). The chart
  then takes each trade from the `trades:<market>` frames and folds it in the way
  the node does (bucket = block time less its remainder of the interval; an
  inverted pair takes 1/price and the quote amount as volume), skipping seqs up to
  `throughSeq`. Trades that arrive before a read are buffered and applied after it.
  A one-second clock opens the next candle when a quiet interval starts, and a
  read every minute keeps the series honest. USD candles stay live only for a
  stablecoin quote (a fixed rate of 1). Other series (pool history, the indexer)
  are read again, at most once a second, when the market trades. The view is
  fitted only when the market, interval or unit changes.
  Tick bars (`10t 50t 100t`) group the node's last 1,000 trades on the market N
  to a bar, and the stream fills the last bar and opens the next the same way.
  Bars are placed by trade (each bar's time is its first trade's seq, since
  several trades share a block time) and the axis labels them with block times.
  They are not read again while the stream is up: a new read would regroup them.
- **Market orders** are limit orders with `tif: "ioc"` (perps) or swaps (spot).
  Spot market buys/sells use `SWAP` with `venue: auto` and
  `min_amount_out = quote × (1 − slippage)`, so the node routes to the better of
  the book and the pools.
- **Fees.** Every executed exchange operation burns gas (≈0.00004–0.00015 QRDX),
  even when it fails, except in the free trading lane of nodes from 2026-10: a trading
  operation (order, cancel, modify, trigger, TWAP, swap, leverage, a batch of those) signed at
  gas price 0 pays nothing while the account has free actions left (`exchange_getFreeActions`;
  the wallet decides, and its approval says which). Book fees follow the account's 14-day
  volume tier (`perp_getFeeSchedule`; 0.02 % maker / 0.05 % taker at the bottom); pool fees are
  the pool's tier.
- **Escrow.** A resting spot order escrows its funds (quote for buys, base for
  sells); the balance panel shows available vs. in orders.

Rules for what the site signs (`lib/orders.ts`, the order forms):

- **Inverted pairs.** On `/trade/eth/usdc` where ETH is the node's `token1`,
  "buy 0.5 ETH at 2,642.77" is placed as the node-side order "sell 1,321.385
  USDC at 1/2,642.77". The inverse price is rarely exact at 18 places, so it is
  rounded toward the user: up for a node-side sell (a minimum), down for a buy
  (a maximum). The order can then never fill worse than the price typed.
- **Swaps sign the typed amount.** A quote's `amountIn` is what the route
  consumes (AMM rounding leaves dust, e.g. `999.999999999999931…` of 1000), so
  `amount_in` is the user's amount and only `min_amount_out` comes from the
  quote. The form will not submit until the quote matches the current input.
- **Deadlines** are block time + 30 minutes, generous because blocks are
  minutes apart.

### Portfolio

One page of six views (`components/portfolio`); the view is in the address, so Back works and a view
can be linked to. `usePortfolio` reads the data for all of them, and `lib/portfolio.ts` (pure,
unit-tested) does the sums.

- **The total** is tokens, liquidity positions with their uncollected fees, perps equity and staked
  QRDX, at today's prices. A holding with no price is left out and the page says how many are. Vault
  deposits and NFTs are not counted. The account switcher counts balances and perps only.
- **The PnL line** steps at each trade and is dashed from the last trade to now. A range is counted
  from its own start, and nothing is drawn between trades that the node did not report.
- **The calendar** counts closed trades on the day they closed, in the viewer's time zone. A day opens
  Activity filtered to it.
- **Rails** (positions, liquidity ranges) put real prices in proportion on one line; labels that would
  meet are moved apart, the marks are not.
- **Hide amounts** blurs everything with the `money` class and is kept in this browser. Never put
  `money` on an element with `rise-in`: that animation ends on its own `filter`.

### Pools, vaults and staking

Three places to put money to work, built from the same parts (`components/earn/bits.tsx`): `AmountField`,
`Submit` (connect, then the network, then what is missing, then the thing itself), `SplitBar`, `Ring`, `How`,
`useSend` (sign and send; the toast follows it) and `useOnLanded` (read again when it is in a block).

- **What is signed** comes from the node's quote or from decimal strings. The sums in `lib/liquidity.ts` and
  `lib/earn.ts` are floats, for reading only, and are unit-tested (`tests/unit/earn.test.ts`).
- **The range chart** (`components/pools/RangeChart.tsx`) has the price's history on the left and the pool's real
  liquidity on the right, over one price axis. A range is held in ticks and snapped to the pool's spacing. Bars are
  scaled to those in view of the range; a taller one fades out and says so.
- **A liquidity quote is used only if it is for what is on screen**: the same range and amount.
- **A vault's return** is `shareValue − 1`. Its line is the PnL of its own account (`/accounts/{vault}/pnl`), and its
  positions are read like any account's.
- **Projections are labelled**: the staking curve is today's rate after commission, the vault example is made-up
  amounts, and "If the price moves" leaves out fees.
- **The epoch clock** counts on from the last block read, for at most a minute.

### The leaderboard

The perps board is the node's. The spot one is counted here (`lib/server/leaders.ts`) from the node's trade
history, which names both sides of every fill: the latest 5,000 trades of each pair are read once, then
only what is new. `lib/leaders.ts` does the sums and is unit-tested (`tests/unit/leaders.test.ts`): each
fill is worth its amounts at today's prices, so nobody's starting balance is needed and a trade's two
sides cancel out. The field ("Everyone at once") is one dot for each trader on a symmetric log scale,
packed without overlap (`swarm`); a row opens to the account's own `/pnl` curve, one step per trade.

### Zoom on phones

Pages do not zoom on touch screens, so a stray pinch or double tap cannot leave one half off the screen:
`viewport` in `app/layout.tsx`, `touch-action: pan-x pan-y` for coarse pointers in `app/globals.css`, and
`components/chrome/NoZoom.tsx` for Safari on iOS, which ignores the first. One finger still scrolls, the
price chart still pinches itself, and a computer's zoom and the phone's own text size still work.

### Content pages

Every page outside the terminals is built from `components/motion/page.tsx`: `PageHeader` (one or two
words in the serif), `Stats`, `Block`, `Pill`, `Nothing` (an empty state), `Feature`; `chrome/Welcome.tsx`
is a wallet's page before one is connected. Controls are in `components/motion/controls.tsx`, over the
React Bits components in `components/reactbits` (their licence is in its README: fine in this site, not
to be republished as components). Animation stops under reduced motion.

## 4. Wallet integration

The site talks to the **QRDX Wallet extension** through its injected provider
(`qrdx-wallet/docs/DAPP_INTEGRATION.md`). Discovery is EIP-6963
(`rdns: org.qrdx.wallet`), falling back to `window.qrdx`.

| Step | Call |
|---|---|
| Connect | `qrdx_requestAccounts` → `[{ address, pqAddress, pqAccountId, … }]`. Trading uses `pqAddress`: every exchange operation is signed by the account's ML-DSA-65 key. |
| Network | `qrdx_chainInfo`; `wallet_switchEthereumChain` if the wallet is on a different QRDX network from the site. |
| Place / cancel / swap / LP / perps | `qrdx_sendExchangeTransaction({ op, params })` → `{ txHash }` |
| Track | `exchange_getTransactionReceipt` (through the API, so it works for read-only visitors too). |
| Events | `accountsChanged`, `chainChanged`, `disconnect` re-scope the page. |

Operation parameters (from the node's `docs/PERPS_API.md`):

| UI action | op | params |
|---|---|---|
| Spot limit | `PLACE_ORDER` | `pair` (`base:quote` addresses), `side`, `order_type: "limit"`, `price`, `amount` (base) |
| Spot cancel | `CANCEL_ORDER` | `order_id`, `pair` |
| Spot market / swap | `SWAP` | `token_in`, `token_out`, `amount_in`, `min_amount_out`, `venue`, optional `deadline` |
| Add liquidity | `ADD_LIQUIDITY` | `pool_id`, `tick_lower`, `tick_upper`, `amount` (L, from `exchange_quoteLiquidity`) |
| Remove liquidity | `REMOVE_LIQUIDITY` | `pool_id`, `position_id`, optional `amount` |
| Perp deposit / withdraw | `PERP_DEPOSIT` / `PERP_WITHDRAW` | `amount` |
| Perp leverage | `PERP_SET_LEVERAGE` | `market_id`, `leverage`, `mode` |
| Perp order | `PERP_ORDER` | `market_id`, `side`, `size`, `price`, `reduce_only`, `tif`; on newer nodes also `hidden`, `display_size`, `tp` / `sl` (`{trigger_price}`) |
| Perp cancel | `PERP_CANCEL` | `market_id`, `order_id` (a trigger's id too) |

Operations of nodes from 2026-10 (qrdx-node docs/TRADING_FEATURES.md), offered only where
`/api/{v}/features` says `trading` (`lib/hooks/useFeatures.ts`):

| UI action | op | params |
|---|---|---|
| Perp stop / take profit (form's Stop tab, a position's TP/SL, a chart level) | `PERP_TRIGGER` | `market_id`, `side`, `kind` (`sl` / `tp`, from where the trigger sits against the mark), `trigger_price`, `size` or `position: true`, optional `limit_price`, `reduce_only` |
| Spot stop (form's Stop tab) | `PLACE_ORDER` | `order_type` `stop_loss` / `take_profit`, `trigger_price`, `amount`, optional `price` (its limit); inverted like a limit order (`spotTriggerParams`) |
| Time in force, hidden, iceberg | `PLACE_ORDER` / `PERP_ORDER` | `tif` `gtc` / `alo` / `ioc` / `fok`, `hidden: true`, `display_size` (in token0 for spot) |
| Spot buy with TP / SL | `PLACE_ORDER` | `tp` / `sl` `{trigger_price}`: one sell trigger holding exactly what the buy bought (uninverted pairs only) |
| Market buy or sell with TP / SL | `BATCH` | `SWAP`, then `PLACE_ORDER` `stop_loss` / `take_profit` / `oco` over the least it may return: a buy's sells again (`spotProtect`), a sale's buys back with the proceeds (`spotBuyBack`) |
| Edit an order | `PERP_MODIFY` / `MODIFY_ORDER` | `order_id`, the size or amount that should be left, `price` (a trigger: `trigger_price`) |
| Several at once (cancel all, deposit + order, replace a TP/SL) | `qrdx_sendExchangeBatch` | the wallet sends them as one `BATCH`, all or nothing, up to 20 |
| Multi-hop swap | `SWAP` | `path` (the route's tokens), `amount_in`, final `min_amount_out` |
| TWAP | `TWAP_ORDER` / `TWAP_CANCEL` | `market_id`, `side`, `size`, `duration`, `slices`, `reduce_only` / `twap_id`; gas prepaid per slice (`twapPlan`) |
| Isolated margin | `PERP_ISOLATED_MARGIN` | `market_id`, `amount` (negative removes) |

**Trading account and one-click trading** (`lib/wallet/WalletContext.tsx`). `trader` is the wallet
account's own address (staking, launches, NFTs and EVM calls are always its own). `tradingAccount` is
what the trading screens read and trade: `trader`, or a sub-account or vault it leads, chosen in the
top bar's account switcher, above the order forms, or on `/accounts`. Trading operations and perps deposits are then sent with `sender` that
account, and the wallet signs as `signer` (the node checks it may). One-click trading (`lib/agent.ts`)
keeps an ML-DSA key in this browser's storage per network and account, approved once by the wallet as
an agent for 7 days; operations an agent may sign (`AGENT_SCOPE`) are then signed here
(`lib/exchange-sign.ts`, the wallet's bytes, tested against the node's) and sent to the node's RPC
directly, in the free lane where the account has free actions. Turning it off has the agent revoke
itself. An agent can trade the account's funds but never move them out.

**Accounts** (`components/accounts`). One `AccountsProvider` in the trading layout reads
`/accounts/{trader}/family` (the wallet account, its sub-accounts and the vaults it leads, each with
balances, its QRDX and perps summary) for the top bar's switcher, the picker above the order forms,
`/accounts` and Portfolio, and owns the two dialogs that change it. Transfers are
`SUBACCOUNT_TRANSFER` from the wallet account (`to_sub` / `from_sub`); one sub-account to another is
two of them through the wallet account, sent as one `sendExchangeBatch` (one approval; the node does
not batch them, so the wallet signs consecutive nonces). A sub-account's address is known before it
exists (`lib/subaccounts.ts`, qrdx-node `subaccount_address`, tested against the node's), so creating
one can fund it in the same approval; the derivation is used only once it reproduces the existing
sub-accounts. A sub-account pays its own gas in QRDX: the screens warn when one holds funds but no
QRDX, and offer the transfer that fixes it.

**NFT market contract** (`lib/server/nfts.ts nftMarket`). The configured address, else the one the
relay's registry holds (`relay/src/profiles-do.ts`, `POST /api/{v}/nfts/market`), in either case only
while its code on chain is the market's: a network reset leaves the market read-only rather than
pointed at nothing, and a new deployment from the NFTs page opens trading without a site redeploy.

**Reading a collection within the call budget.** The node allows a caller 50 calls a second, 100 at once,
and charges a JSON-RPC batch by the call, so one `exchange_getNft` for each piece is refused at about a
hundred pieces. `exchange_getNftsOf(owner, collection)` returns all of an account's pieces for one call:
`members()` asks the accounts known to hold some, then reads what is missing by id, 40 at a time and
paced, at most 400. What is for sale is read the same way, by seller. The page says "No such collection"
only when the node says so; when it does not answer, the page says that and keeps asking.

Perp prices and sizes sit on the market's grid (`szDecimals`: 5 significant figures, whole
lots; `lib/perps.ts gridPrice`): the form says when an input is off it, and computed prices (a
market order's limit, a chart level) are rounded onto it.

### Wallet changes made for trading

1. **Pending exchange nonces.** `exchange_getNonce` returns the next nonce after
   *committed* state only. A second order before the next block (then 180 s
   away; now a fraction of a second, but a fast double click still does it) reused the same nonce and the node refused it (`nonce N already
   queued`). The wallet now tracks nonces it has submitted and not yet seen
   committed, signs with the first free nonce at or above the node's (the node
   includes a sender's operations only as a gap-free run), and on an "already
   queued" / "too low" refusal marks that nonce taken and re-signs the same
   approved operation with the next one.
2. **Readable approvals.** The approval window decodes each exchange operation
   ("Buy 0.01 qBTC at 84,058.6 qUSDC", "Swap 1,000 qUSDC for at least 0.0117
   qBTC", "Close-only sell 1 BTC-USD-PERP at up to 64,000") and resolves
   token addresses to symbols via `exchange_getToken`, flagging tokens it cannot
   resolve. The raw parameters remain visible below.
   Every order is also shown from the other token's side ("Same as: Buy 0.5
   qETH at 2,642.77 qUSDC"), because the wallet cannot know which orientation
   the site displayed, and node amounts lose their trailing zeros
   (`1000.000000000000000000` → `1,000`).
3. **`from` may be either credential.** `qrdx_sendExchangeTransaction` accepted
   only the classic `0x` address as `from`; it now also accepts the account's
   own `0xPQ` address. The site sends the classic one.
4. **More reads pass through**: `perp_getEvents`, `exchange_getStateRoot`.
5. **Launch approvals.** `TOKEN_DEPLOY` shows the name, ticker, supply and
   whether anyone can mint more or freeze balances; `CREATE_POOL` shows the
   pair, starting price, fee, and the QRDX it burns or stakes. A token deployed
   earlier in the same block is shown as "not created yet" rather than flagged
   as unknown.

### Phone wallet: QRDX Connect

Without the extension, the site connects to the QRDX Wallet on a phone (the
iPhone PWA) or in another browser by QR code: **QRDX Connect**
([CONNECT.md](CONNECT.md)). Connect → "QRDX Wallet on your phone" shows a code;
the wallet scans it (or opens its link) and runs the same `ProviderRouter` as
the extension, so the site sees the same EIP-1193 provider and the user sees
the same approvals, on the phone. Messages go through an end-to-end encrypted
relay (`relay/`, a Cloudflare Durable Object, WebSocket with HTTP long-poll
fallback) that also attests which site opened the session. The site shows when
the phone app is closed; requests wait for it.

## 5. Public API — `trade.qrdx.org/api/v1` (testnet: `/api/v1-test`)

Read-only, JSON, CORS-open, no key. Full reference: [API.md](API.md). Both
prefixes serve the same endpoints, each against its own network's node (§9).

```
GET /api/v1                                   endpoint index + network
GET /api/v1/assets                            verified registry + node tokens
GET /api/v1/assets/{asset}                    one asset (slug or address)
GET /api/v1/markets                           every spot pair and perp market, with tickers
GET /api/v1/markets/{base}/{quote}            spot market summary
GET /api/v1/markets/{base}/{quote}/orderbook  ?depth=
GET /api/v1/markets/{base}/{quote}/trades     ?limit=
GET /api/v1/markets/{base}/{quote}/candles    ?interval=&limit=
GET /api/v1/perps                             every perp market
GET /api/v1/perps/{base}/{quote}              perp market (+ /orderbook, /trades, /candles)
GET /api/v1/pools                             ?base=&quote=  ?detail=1
GET /api/v1/pools/{poolId}                    ticks, positions, ?twap=
GET /api/v1/quote                             ?from=&to=&amount=&sender=&venue=
GET /api/v1/quote/liquidity                   ?pool=&tickLower=&tickUpper=&amount0=&amount1=
GET /api/v1/accounts/{address}                balances, spot orders, LP positions, perp account
GET /api/v1/receipts/{txHash}                 exchange receipt
GET /api/v1/prices                            ?assets=btc,eth  index prices
GET /api/v1/markets/{base}                    default pair for /trade/{base}
GET /api/v1/launches                          newest community tokens and their markets
```

Errors are `{ "error": { "code", "message" } }` with HTTP 400 / 404 / 502
(`bad_request`, `not_found`, `ambiguous_symbol`, `node_unavailable`). An
external price source that fails yields `null` prices, not an error. Successful
responses carry
`source` and `asOf`.

The API deliberately has no write endpoints. Writes are signed by the wallet and
go to the node; proxying them would add a party that could reorder or drop them.

## 6. Code map

```
app/
  page.tsx                              → /trade
  (trading)/layout.tsx                  compact nav (AppNav) for the trading app
  (trading)/trade/page.tsx              markets list + index prices
  (trading)/trade/[base]/page.tsx       → /trade/{base}/{default quote}
  (trading)/trade/[base]/[quote]/       spot trading (SpotTradeView)
  (trading)/perps/…                     /perps → first market; perps trading (PerpTradeView)
  (trading)/swap/  pools/  pools/[poolId]/  pools/new/  launch/  launch/new/  portfolio/
  api/[version]/**/route.ts             public API; [version] is v1 (mainnet) or v1-test (testnet)
  (trading)/stake/  vaults/  vaults/[vault]/  nfts/  nfts/[collection]/  nfts/create/  leaderboard/
  analytics/ partner/ wallets/          older pages, still sample data (banner says so)
components/
  AppNav.tsx                            nav, network badge, wrong-network banner
  trade/                                MarketSelector, OrderBookPanel, DepthChart, TradesPanel,
                                        SpotOrderForm, PerpOrderForm, PerpTables, AccountPanel,
                                        SpotTradeView, PerpTradeView, MarketsTable, TokenBadge;
                                        ticket/ (the form's shared draft), trading/ (what a chart may do)
  terminal/Terminal.tsx                 the trading screen's panels, dividers and dock
  chart/                                Chart, toolbar, trade lines, drawings, scripts
  motion/  reactbits/                   type, controls and page parts in qrdx.org's style
  notify/                               toasts, and one for each transaction's progress
  swap/SwapCard.tsx
  earn/bits.tsx                         what pools, vaults and staking share (amounts, submit, bars, rings)
  pools/                                PoolsList, PoolDetail, RangeChart, AddLiquidity, PositionCard, WhatIf, CreatePool
  vaults/                               VaultsView, VaultDetail, Example, bits (cards, owners, lock)
  stake/                                StakeView, GrowthCurve, EpochClock, useStakeHistory
  launch/                               LaunchHome, CoinCard, CreateCoin, CurveChart, LaunchProgress, MyTokens;
                                        job.ts (a launch under way, kept in the browser)
  nfts/                                 MarketHome, CollectionView, ItemDialog, CreateCollection, MintPanel,
                                        DeployMarket, NftMedia, bits (tiles, price line, sales); useNftActions
  leaderboard/                          Leaderboard, Field (one dot for each trader)
  portfolio/                            Portfolio (header, views), Overview, Holdings, Open, Performance,
                                        Activity, AccountTools; PnlCurve, DotMap, bits (rails, marks)
  routing/NetworkRedirect.tsx           redirects that depend on the network shown
  wallet/ConnectButton.tsx
lib/
  config.ts                             networks, the main/test slots, per-slot node and verification config
  launch.ts                             token address derivation, launch curve placement and sums, pool costs
  leaders.ts                            the spot board's sums, its log scale and dot packing
  assets.ts                             verified registry (shared client/server)
  decimal.ts                            exact 18-place decimal arithmetic on strings
  pairs.ts                              canonical pair ↔ URL orientation, book inversion
  orders.ts                             order parameters in node terms
  chart/                                indicators, line arithmetic, drawings, the chart's colours
  portfolio.ts                          the portfolio's sums: shares, days, ranges, ticks
  liquidity.ts                          a range's amounts, share of fees and what-ifs (for reading)
  earn.ts                               vault exits and room, staking growth, waiting times
  script/                               QRDX Script: parser, runner, built-ins, test account, libraries, editor help
  oco.ts                                targets of OCO orders placed from this browser
  format.ts  types.ts
  hooks/useApi.ts                       polling reads of /api/v1
  hooks/useNodeStream.ts                the node's WebSocket stream: per-market and per-account refresh signals, live height
  wallet/provider.ts                    EIP-6963 discovery, EIP-1193 types
  wallet/WalletContext.tsx              connection (extension or phone), account, the network shown (useNet), sendExchange
  wallet/remote.ts                      QRDX Connect: the phone wallet as an EIP-1193 provider
  connect/                              QRDX Connect protocol: encryption, pairing links, relay client
  wallet/pending.ts                     submitted transactions → receipts
  server/net.ts                         per-network context (config, node client, cache namespace)
  server/node.ts                        typed exchange_* / perp_* / REST client, one per network
  server/launches.ts                    the launch feed
  server/leaders.ts                     the spot leaderboard, from the trade history
  server/nfts.ts                        collections, listings and sales
  server/blocks.ts                      when a block was made
  server/resolve.ts                     segment → asset / token, redirects
  server/markets.ts                     spot + perp market assembly, stats, candles
  server/accounts.ts                    accounts, pools, quotes
  server/reference.ts                   index prices + reference candles
  server/indexer.ts                     spot trades from blocks
  server/cache.ts  server/http.ts
relay/                                  QRDX Connect relay: Worker + Durable Object (CONNECT.md)
scripts/local-node/                     local exchange node for development (§11)
tests/unit/                             vitest: decimals, orientation, orders, indexing, stats
tests/e2e/trade-wallet.mjs              wallet extension + site + local node, end to end
tests/e2e/trade-phone.mjs               phone wallet (web app) + relay + site + local node, end to end
```

`lib/assets.ts`, `lib/decimal.ts`, `lib/pairs.ts`, `lib/orders.ts` and `lib/launch.ts` are pure
and shared by the API and the UI. Everything under `lib/server` is fetch-only; the site runs as a Cloudflare
Worker through the OpenNext adapter (`wrangler.jsonc`, `open-next.config.ts`).

## 7. Node gaps (reference only; not changed here)

The trade site works within what `qrdx-node` exposes today. These are the
limits, and what the node would need to lift them:

| Gap | Effect here | Node change that fixes it |
|---|---|---|
| ~~Spot order-book fills are not journaled.~~ Resolved: the node's market data (`market_getTrades`, PERPS_API.md §8) records every trade, book fills and pool swaps alike. | The trade tape and candles include book fills where the node serves market data; on older nodes, swaps only (the indexer). | — |
| ~~No native QRDX on spot.~~ Resolved: spot trades native QRDX directly (named `QRDX`, sorting after every token address). | `qrdx` is native QRDX on every network. | — |
| Perps collateral is a node setting (`QRDX_PERP_COLLATERAL_TOKEN`): a token address (production: the USD stablecoin), `QRDX` for native QRDX (the node marks it development-only), or empty, which refuses every deposit. Testnet runs with it empty, and its validators vote no oracle prices (`QRDX_ORACLE_FEED`). | Perps on testnet cannot take deposits or trade; the API reports `collateralToken` and the perps screen says so. | Set `QRDX_PERP_COLLATERAL_TOKEN` (the same on every node: it is a consensus parameter) and `QRDX_ORACLE_FEED=exchanges` on validators. |
| `exchange_getNonce` ignores the mempool. | Handled in the wallet (§4). | A `pending` flag on `exchange_getNonce`. |
| Streams (`/ws`) are opt-in per node (`QRDX_ENABLE_STREAMING`). | The site polls (book 2 s, account 5 s). | Enable streaming on public nodes; the client already has the channel names. |
| The node rate-limits each caller (`QRDX_RPC_CLIENT_RPS`, 50 calls a second) and counts this Worker, which reaches it from Cloudflare's addresses, as one caller for every visitor. Refused reads used to turn a live market into "node unavailable" and the chart into a fallback series. | `lib/server/node.ts` asks again (three tries over about half a second) when refused with -32005 or HTTP 429. `useApi`'s `keep` holds a view's last good answer through a downgrade for up to 30 s (the spot market, the chart), and a stream refresh never cancels a read in flight. | Raise `QRDX_RPC_CLIENT_RPS` on the public nodes, or give the Worker a budget of its own. |
| Spot books exist only for pairs that have a pool (`CREATE_POOL` creates both). | A pair with no pool has no book. | — (by design) |
| ~~No spot trade history endpoint.~~ Resolved by `market_getTrades` / `market_getCandles` / `market_getMarkets`. | Used first; the in-isolate indexer and the history worker remain the fallback for nodes without them. | — |
| `/get_blocks` is cost-limited per IP (`offset/100 + limit/50` per call, 1000 per hour), so reading recent blocks at a real height costs more than the budget. | The trade tape is off on the public nodes (`QRDX_{SLOT}_INDEX_BLOCKS`); charts, 24 h change and volume come from the history recorder (§12) instead, and the trades panel says no tape is available. | Exempt recent-block reads from the cost, or the trades endpoint in the first row. |
| Pools keep 64 TWAP observations, and pool `volume` counts only what was paid in per token. | History is recorded by sampling (§12); the side not paid in is valued at the pool price. | Per-swap events (`exchange_getTrades`), or a longer observation buffer. |

## 8. Phases

1. **Foundation** — done: this document, the API reference, config, verified
   registry, node client, reference prices, `/api/v1`, pair routing.
2. **Trading** — done: wallet connection, spot trading page, pending tracker,
   wallet nonce fix and readable approvals.
3. **Perps, swap, pools** — done: perps page (leverage, reduce-only, IOC market
   orders, collateral, positions), swap, pools with add / remove liquidity,
   portfolio.
4. **Indexer and streams** — in part: the market history recorder (§12)
   gives every pool durable candles, 24 h change and volume. Next: a durable
   trade tape with block-hash reorg detection once the node serves trades or
   cheap block reads; WebSocket streams where nodes enable them, replacing
   polling.
5. **Phone wallet** — done: QRDX Connect, so the web wallet and iPhone PWA
   can trade by QR code (CONNECT.md).
6. **The older pages** (analytics, stake, partner, wallets) still show sample
   data and the old navigation; rebuild them on the API or remove them.

## 9. Networks: mainnet and testnet

One deployment serves both. Each network is a **slot** with its own API prefix,
node, and asset verification:

| Slot | API | Network (default) | Node |
|---|---|---|---|
| main | `/api/v1` | QRDX Mainnet, chain 1337 | `rpc.qrdx.org`, `node.qrdx.org` |
| test | `/api/v1-test` | QRDX Testnet, chain 31337 | `test.qrdx.org/rpc`, `test.qrdx.org` |

The pages decide which network to show:

1. **A connected wallet on mainnet or testnet wins.** Switch the wallet to QRDX
   Testnet and the site shows testnet markets, balances and transactions; switch
   back and it shows mainnet. Nothing is mixed: pending transactions, launch
   progress and caches are kept per network.
2. **Otherwise the visitor's choice**: the Mainnet / Testnet selector in the
   nav (remembered), or `?network=testnet` in a link.
3. **Choosing in the nav with a wallet connected asks the wallet to switch**
   (`wallet_switchEthereumChain`), so the wallet and the site never disagree
   about where an order goes. A wallet on any other chain gets a banner.

A testnet strip under the nav names the network and the API prefix.

Server side, every `lib/server` function takes a `Net` (`lib/server/net.ts`):
the slot's config, a node client bound to its endpoints, and a cache namespace.
The indexer keeps separate state per network. Configuration per slot:

```
NEXT_PUBLIC_QRDX_MAIN_NETWORK   mainnet          which network the main slot serves
NEXT_PUBLIC_QRDX_TEST_NETWORK   testnet          …and the test slot (local for development)
QRDX_MAIN_RPC_URL / QRDX_TEST_RPC_URL            node JSON-RPC overrides
QRDX_MAIN_NODE_URL / QRDX_TEST_NODE_URL          node REST overrides
QRDX_MAIN_VERIFIED_ISSUERS / QRDX_TEST_…          creators whose tokens can be the verified assets
QRDX_MAIN_ASSET_ADDRESSES / QRDX_TEST_…           pinned verified-asset addresses (JSON)
```

## 10. Launchpad: community coins

`/launch/new` creates a coin with a market in two blocks, pump.fun style, for coins
that are **not** major assets: they are unverified, trade by address, and carry
the unverified banner everywhere.

**What a launch is.** Three exchange operations, all from the creator's PQ key:

1. `TOKEN_DEPLOY` — name, ticker, 18 decimals, the whole initial supply to the
   creator, and **no freeze authority**, so no one can lock a holder's coins.
   By default there is **no mint authority** either and the supply is fixed
   forever; the creator may instead make it mintable by themselves or another
   address, with an optional max supply. The feed and the approval say so.
2. `CREATE_POOL` — the coin against a verified asset (QRDX first, like SOL on
   pump.fun), 1 % fee by default, opening just outside the launch curve.
3. `ADD_LIQUIDITY` — the **launch curve**: the coin alone, deposited in a price
   range from the starting price up to 10×, 100× or 1000× it.

Steps 1 and 2 go into the same block. TOKEN_DEPLOY's address is
`blake2b-160("sender:nonce:symbol")` (node `derive_token_address`); the wallet
returns the nonce it signed with, so the site computes the address and signs
the pool right away. The node includes a sender's operations in nonce order, so
the pool sees the token. Step 3 needs the pool's id, which comes from a global
counter, so it waits for that block. The progress page (`LaunchProgress`, state in
`job.ts`) tracks receipts, checks the token landed at the computed address, and
survives a reload; `/launch` shows a banner while a launch still needs you.

**Why a curve on an ordinary pool.** A concentrated-liquidity position that
holds only the coin, above the current price, is a bonding curve: each buy
swaps the quote asset in and moves the price up the range, and selling moves it
back down. Because it is a normal pool, the coin is immediately on the order
book, routable by swaps, and open to anyone else's liquidity. The pool opens
half a tick outside the range so the deposit needs none of the quote asset
(token0 coins sit above the price, token1 coins below; `lib/launch.ts`).

**Costs and trust.** The node charges for pools (`amm.py`
`POOL_STAKE_REQUIREMENTS`): burn 5,000 QRDX for a permanent community pool
(the default), or stake 10,000 QRDX, refundable only after every position in
the pool is withdrawn. The form reads the creator's QRDX balance from the
wallet and refuses to start without enough. The curve is the creator's own
liquidity position, and they can withdraw it; the launch page says so.
Creators choose how much of the supply to keep ("Keep for yourself"); the rest
goes on the curve. The feed shows each coin's supply
flags, creator, age, price, market cap (in USD when the quote has an index
price), 24 h change and volume, and how much of its curve is bought: read from
the creator's own position in the pool, so a coin whose creator took it out
shows none. The curve drawn in the form is what the deposit will really do, for
the supply, price and range chosen; the one on `/launch` is a made-up coin, and
says so.

**Gaps.** Images and descriptions come from the profile service, once the creator
publishes them (docs/PROFILES.md), not from the form. No "graduation": the
curve simply runs out at its top price, after which the coin trades on
whatever liquidity others added.

**Token only, market later.** The form's "Token only" mode sends just the
`TOKEN_DEPLOY` (gas only, no QRDX for a pool). Once the token exists, "Start its
market" opens `/launch/new?token=0x…` (the older `/launch?token=` goes there), which runs the market half for an existing
token: `CREATE_POOL`, then the curve from a share of the holder's balance. Any
holder can do this for any token, and coins in the feed without a market link
to it. On a network with no verified asset to pair against, token-only is the
only mode offered.

**Pairing with QRDX.** Spot trades **native QRDX** directly (qrdx-node
docs/PERPS_API.md §7): the node names it `QRDX` (any casing on input), it sorts
after every token address so QRDX pairs are quoted in QRDX, and its side settles
in account balances (the API reads it with `eth_getBalance`). The verified `qrdx`
asset is native QRDX on every network (`native: true` in `lib/assets.ts`) and the
default quote for launches. Testnet USDC is
`0xb945b8f08aa5c90d8ebfe7d13bf6bbba0a4c03b6` (18 decimals), pinned in
`lib/assets.ts`; USD prices route through its pools. (Each testnet genesis mints
a new USDC: the address changes with every reset, most recently with the
node 3.1.0 genesis of 2026-12.)

**Perps collateral** is whatever the node settles perps in (`collateral_token`:
native QRDX, a token, or none). Margin counts only what is deposited into the
clearinghouse; the order form shows the wallet's balance of the collateral asset
beside it, and when an order needs more margin than is free, offers to deposit
the difference (plus 1 % for fees) with it: a `PERP_DEPOSIT` and the order in one
block window, the deposit's nonce first.

**Your tokens** (on `/launch`) lists tokens the connected account created or
may mint, with its balance: **Mint** (`TOKEN_MINT`, to itself or any address,
within the cap), **Give up minting** (`TOKEN_SET_AUTHORITY` to nobody; this
cannot be undone), and links to start a market or a pool.

`/pools/new` creates a pool for any two tokens, for anyone who wants a market
without the launch curve.

## 11. Developing and testing

`scripts/local-node/node_harness.py` serves the subset of the node's JSON-RPC
and REST surface this site and the wallet use, backed by **qrdx-node's real
exchange engine** (imported read-only). It seeds wQRDX, qBTC, qUSDC, qETH and an
unverified PEPE with pools, resting orders, a day of swaps and a BTC perp,
produces a block every `BLOCK_SECONDS`, and has a faucet (`POST /faucet`). In
place of liboqs it uses dilithium-py (pure-Python FIPS 204 ML-DSA-65), so the
node's own verification checks the wallet's real signatures.

```bash
python3 -m venv .venv && .venv/bin/pip install -r scripts/local-node/requirements.txt
BLOCK_SECONDS=8 PYTHONDONTWRITEBYTECODE=1 .venv/bin/python scripts/local-node/node_harness.py
NEXT_PUBLIC_QRDX_TEST_NETWORK=local pnpm dev   # the local node serves as testnet
```

- `pnpm test` — unit tests (decimal arithmetic, book inversion, order
  conversion and rounding, swap indexing, 24 h stats, candles).
- `node tests/e2e/trade-wallet.mjs` — loads the built wallet extension in
  Chromium, imports a wallet, connects to the site, switches network, places
  two orders in one block window, an inverted-pair order, cancels, swaps,
  opens a perp position, and launches a coin and buys on its curve, checking
  each against the node.

The harness differs from a node in what it leaves out: no consensus, balances in
memory, oracle prices set by the harness. Run against a real testnet node
before trusting anything about those.

To try the history recorder locally, run the worker against the harness and
point the site at it; `POST …/sample` records immediately instead of waiting
for the cron. `QRDX_TEST_INDEX_BLOCKS=0` turns the trade tape off, as on the
public nodes.

```bash
npx wrangler dev --config relay/wrangler.jsonc --port 8787 --ip 127.0.0.1 \
  --var 'NETWORKS:{"local":"http://127.0.0.1:3007/rpc"}'
curl -X POST http://127.0.0.1:8787/api/history/v1/local/sample
NEXT_PUBLIC_QRDX_TEST_NETWORK=local QRDX_TEST_INDEX_BLOCKS=0 \
  QRDX_HISTORY_URL=http://127.0.0.1:8787/api/history pnpm dev
```

## 12. Market history and USD prices

### Why

The public nodes serve no trade history: spot fills are not journaled, and
`/get_blocks` is cost-limited per IP, so the indexer cannot read recent blocks
at a real chain height (§7). Unverified coins have no outside market either,
so before this a launched coin's chart and 24 h change were blank.

### The recorder

The `relay/` worker (the same one that runs QRDX Connect) has a cron that
runs every minute. It calls `exchange_getPools` on each network in its `NETWORKS`
variable and writes one row per pool to a SQLite Durable Object per network
(`MarketHistory`, `relay/src/history-do.ts`): `(pool, minute, price, v0, v1)`,
where `v0`/`v1` are the pool's cumulative amounts paid in. A row is stored only
when something changed, plus an hourly heartbeat, and kept 90 days.

A pool's state changes only at a block, and blocks arrive four times a second,
so this records each minute's closing pool price, not each block's: the price
path inside a minute is not kept (the last block in a minute wins).

`relay/src/history.ts` (pure, unit-tested) turns rows into candles: OHLC from
the stored prices, the previous close carried into quiet buckets so the line is
continuous. Volume counts both directions: what was paid in of each token, plus
the other side of each step valued at the mean of the pool price before and
after it. 24 h stats compare the price now with the price at or before 24 h
ago (or the first recorded, for a younger pool).

The recorder runs in the site's own Worker (`worker.ts`). The app's server code
reaches it through the `WORKER_SELF_REFERENCE` binding (`wrangler.jsonc`): a
Worker cannot `fetch()` its own routes over the network. Without the binding
(`next dev`) it uses `QRDX_HISTORY_URL`. Failures are logged once per isolate.

When a pair has no trades, no recorded history and no public price, its chart
shows the pool's current price as one labelled point rather than nothing.

Served by the worker at `trade.qrdx.org/api/history/v1/{network}/`:
`candles?market=pool:<id>&interval=<sec>&limit=`, `stats?markets=pool:<a>,…`,
and `POST sample`. `lib/server/history.ts` reads it (`QRDX_HISTORY_URL`).

Where it is used: a spot market with no trade tape takes its 24 h change and
volume from its reference pool's history, and its chart from the pool's
candles (`source: "history"`, labelled "· pool price"). With a tape, the tape
wins.

### USD prices through pools

`lib/server/usd.ts` prices every token in USD. Anchors are verified assets with
a USD index price (BTC, ETH, USDC, …). Every other token is reached from the
anchors by breadth-first search over unpaused pools with liquidity: the fewest
hops win, then stablecoin anchors, then deeper pools. A memecoin trading only
against QRDX is priced as `MEME → QRDX → BTC`: MEME's QRDX price × QRDX's BTC
price × Coinbase BTC-USD.

The routed 24 h change is the product of each hop's 24 h ratio (from history)
and the anchor's own, so it is exactly the change of the routed price. It is
`null` when any hop lacks history or the anchor's change is unknown (Kraken
gives no rolling 24 h open).

A token with no pool path to an anchor has no USD price; the API returns
`null`/404 rather than a guess. QRDX itself is priced this way until it has an
index price, which needs a QRDX pool against an anchored asset (BTC, ETH,
USDC, …) on that network.

## 13. Listing token perpetuals (testnet)

`/perps/new` lists a perpetual on a token that already trades on the chain with
`CREATE_MARKET {token, liquidity, max_leverage}` (node 3.0.0; the earlier
`base_token` listings and bonded deployer markets are gone). The site offers it
on the test network only (on mainnet the page offers to switch), and links to it
from the perps header, the market search and `/perps` when no market exists yet.

- **Identity.** The market is `{token address}-USD-PERP`, one per token, and
  never the settlement asset itself. The API serves it at
  `/perps/{address-or-slug}/usd`; its `symbol` is the token's symbol and
  unverified tokens are labelled as such, since anyone can reuse a symbol.
- **Price.** The node prices it from the token's own pools (`oracleSource:
  "spot"`): the deepest path to the settlement asset, direct or through QRDX,
  averaged over `SPOT_ORACLE_TWAP_SECONDS`. No vote and no key sets it. Below
  `SPOT_ORACLE_MIN_DEPTH` of depth the price stops updating and the market takes
  only reducing orders; open interest is capped at `SPOT_OI_DEPTH_BPS` of depth.
  `GET /api/{v}/perps/check?token=` reports whether the market exists and which
  pools would price it, so the form can refuse before anything is signed.
- **Leverage and margin.** `max_leverage` 1 to `PERP_SPOT_MAX_LEVERAGE`; token
  perpetuals take isolated margin only, so the order form hides cross.
- **Seed liquidity.** The lister seeds the market's liquidity vault with at
  least `PERP_MARKET_MIN_LIQUIDITY` of collateral, locked for
  `PERP_MARKET_LIQUIDITY_LOCKUP_SECONDS`, and pays `PERP_MARKET_LISTING_FEE`.
  When the perps account is short, the form bundles a `PERP_DEPOSIT` in the same
  batch.
- **Validator-priced markets** (BTC, ETH, SOL: `oracleSource: "validators"`)
  come from genesis (`PERP_GENESIS_MARKETS`) or a governance listing; the form
  does not create them.
- **After signing** the page follows the receipt and links to the new market.

## 14. The fee reserve and deferred execution (node 3.0.0)

- **Fee reserve.** With `two_block_deferral` active the node refuses a
  transaction that would leave its sender with less than `FEE_RESERVE_QRDX` of
  native QRDX, unless the transaction sets `params.spend_reserve`. The site
  never sets it: `lib/reserve.ts` `spendable()` takes the reserve off every
  "available" and Max amount of native QRDX (swap, spot orders, perps deposits,
  staking, listings), and `explainNodeError()` turns the node's refusal into a
  sentence. `/features` reports the reserve as `costs.feeReserveQrdx`.
- **Binary transactions in blocks.** Blocks carry exchange transactions as
  base64 wire bytes (`binary_exchange_txs`). `lib/server/exchange-wire.ts`
  decodes them for the indexer; receipts are still read from the node.
- **Multi-hop swaps.** One `SWAP` with a `path` settles every hop; its receipt
  lists `hops`, and the indexer records one trade per hop on that hop's market
  (`tradesFromSwap`).
