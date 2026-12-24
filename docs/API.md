# QRDX Trade API

A read-only market data API over the QRDX chain's native exchange. It serves the
trade site and anyone else; there is no key and CORS is open.

| Network | Base URL | Node |
|---|---|---|
| Mainnet | `https://trade.qrdx.org/api/v1` | `node.qrdx.org` |
| Testnet | `https://trade.qrdx.org/api/v1-test` | `test.qrdx.org` |

Both prefixes serve the same endpoints with the same shapes; everything below is
written against `/api/v1`. Testnet tokens have no value, and testnet asset
verification is configured separately, so the same slug can resolve to a
different token address on each network. Any other version is `404`.

Placing orders is **not** done here. Orders are exchange transactions signed by
the trader's post-quantum key and submitted to a QRDX node
(`exchange_sendTransaction`), normally through the QRDX Wallet
(`qrdx_sendExchangeTransaction`). See [ARCHITECTURE.md](ARCHITECTURE.md) §4.

## Conventions

- **Amounts and prices are decimal strings**, as the node reports them (up to 18
  decimal places; some quote fields carry more). Do not parse them to floats for
  anything you sign.
- **Times** are Unix seconds.
- **Assets in paths** are a verified slug (`btc`, `eth`, `usdc`, `qrdx`, …) or a
  token address (`0x` + 40 hex) for unverified tokens. Using the address of a
  verified token returns `308` to the same path with the slug.
- **Pair orientation** follows the path: in `/markets/eth/usdc` prices are USDC
  per ETH and sizes are in ETH, whatever the node's canonical (address-sorted)
  order is.
- Success bodies carry `source` (`node`, `indexer`, `coinbase`, `kraken`,
  `coingecko`) and `asOf`.
- Node-derived objects that are passed through unchanged (pool detail, LP
  positions, the perps account, receipts, liquidity quotes) keep the node's
  `snake_case` field names; everything assembled here is `camelCase`.
- Errors: `{ "error": { "code": "…", "message": "…" } }`.

| HTTP | code | when |
|---|---|---|
| 400 | `bad_request` | invalid parameter |
| 404 | `not_found` | unknown asset, market, pool or receipt |
| 404 | `ambiguous_symbol` | a symbol that is not a verified slug; `candidates` lists node tokens with that symbol, by address |
| 502 | `node_unavailable` | the QRDX node did not answer |

Responses are cached for 1–2 s (node data) or 10–60 s (external prices).

### The asset object

Used wherever an asset appears (`base`, `quote`, `from`, `to`, `asset`):

```json
{ "segment": "btc", "slug": "btc", "symbol": "BTC", "name": "Bitcoin",
  "verified": true, "address": "0x0e35…5658", "onChainSymbol": "qBTC",
  "decimals": 8, "color": "#f7931a", "listed": true, "image": null }
```

`segment` is what goes in a URL. An unverified token has `slug: null`,
`segment` equal to its address, and the node's symbol and name. `listed: false`
means a verified asset with no token on this network yet (`address: null`).
`image` is the image the token's creator published (docs/PROFILES.md), as the
profile service's proxied copy; `null` when there is none and for verified assets,
which have their own logos. It is the creator's claim, not verification.

---

## Index

### `GET /api/v1`

```json
{ "name": "QRDX Trade API", "version": "v1", "network": "mainnet", "networkName": "QRDX Mainnet",
  "chainId": 1337, "node": "https://node.qrdx.org", "docs": "…",
  "networks": { "mainnet": "/api/v1", "testnet": "/api/v1-test" },
  "endpoints": ["/api/v1/assets", "…"] }
```

---

## Assets

### `GET /api/v1/assets[?all=1]`

```json
{ "assets": [ <asset>, … ],
  "tokens": [ { …<asset>, "totalSupply": "1000000000", "maxSupply": null,
                "creator": "0xPQ…", "mintAuthority": null, "freezeAuthority": null,
                "createdHeight": 7 } ],
  "nodeOk": true, "source": "node", "asOf": 1790898900 }
```

`assets` is the verified registry resolved against the node. `tokens` (only with
`?all=1`) is every other native token on the node.

### `GET /api/v1/assets/{asset}`

The asset object plus `token` (supply and authorities, or `null`), `index`
(its USD index ticker, or `null`) and `profile`: what an unverified token's
creator published (`description`, `website`, `x`, `telegram`, `github`,
`discord`, `signer`, `updatedAt`; docs/PROFILES.md), or `null`.

---

## Spot markets

A spot market exists for a pair when the node has a pool for it (creating a pool
also creates the pair's order book).

### `GET /api/v1/markets`

```json
{ "spot": [ <spot market>, … ], "perps": [ <perp market>, … ],
  "nodeOk": true, "source": "node", "asOf": 1790898900 }
```

Every pair with a pool, oriented by quote preference (USDC, USDT, BTC, ETH,
QRDX, then verified over unverified).

### `GET /api/v1/markets/{base}`

The pair a bare `/trade/{base}` opens: `{ "base": "qrdx", "quote": "usdc",
"path": "/trade/qrdx/usdc" }`. The quote is that of the base's most active live
market, else USDC. Resolves `base` like any pair segment (308 for a verified
token's address, `ambiguous_symbol` for an unverified symbol).

### `GET /api/v1/markets/{base}/{quote}`

A spot market:

```json
{ "type": "spot", "id": "btc/usdc", "path": "/trade/btc/usdc", "status": "live",
  "base": <asset>, "quote": <asset>,
  "pair": "0x0e35…:0x2a8f…", "inverted": false,
  "last": "84732.49", "lastSource": "trade",
  "bestBid": "84907.71", "bestAsk": "85043.67", "mid": "84975.69", "spread": "135.96",
  "change24h": "-0.02", "volume24h": "111123.56",
  "pools": [ { "poolId": "d3ad94d15acad6e4", "feeTier": 3000, "feeRate": "0.003",
               "tickSpacing": 60, "price": "84975.7", "liquidity": "377626.07",
               "positions": 1, "paused": false, "token0": "0x0e35…", "token1": "0x2a8f…",
               "holderAddress": "0xPOOL…" } ],
  "indexPrice": "85448.79", "baseIndex": <index ticker>, "quoteIndex": <index ticker>,
  "source": "node", "asOf": 1790898900 }
```

| field | meaning |
|---|---|
| `status` | `live` (has a pool), `no_market` (both tokens exist, no pool), `unlisted` (a verified asset has no token on this network), `node_unavailable` |
| `pair` | the node's canonical `token0:token1` |
| `inverted` | the path's base is the node's `token1`, so the API inverts the node's prices |
| `change24h`, `volume24h` | from the trade tape, else from the reference pool's recorded history (ARCHITECTURE.md §12); `volume24h` is in the quote |
| `baseUsd` | the base's USD price (see Prices: an index price, or a route through pools), or `null` |
| `last` / `lastSource` | the most recent indexed trade (`trade`), else the deepest pool's price (`pool`) |
| `change24h` | percent, against the last trade at or before 24 h ago; `null` without history |
| `volume24h` | quote units over the last 24 h of indexed trades |
| `pools[].price` | oriented to the path (quote per base) |
| `indexPrice` | base/quote implied by USD index prices; `null` unless both have one |

### `GET /api/v1/markets/{base}/{quote}/orderbook?depth=20`

`depth` 1–500. Levels are `[price, size, cumulativeSize]`, best first, price in
quote per base and size in base.

```json
{ "market": "btc/usdc",
  "bids": [["84907.71", "0.0235", "0.0235"], ["84890.72", "0.0235", "0.047"]],
  "asks": [["85043.67", "0.0235", "0.0235"]],
  "bestBid": "84907.71", "bestAsk": "85043.67", "mid": "84975.69",
  "spread": "135.96", "spreadBps": "16.00", "escrowAddress": "0xBOOK…",
  "source": "node", "asOf": 1790898900 }
```

### `GET /api/v1/markets/{base}/{quote}/trades?limit=50`

Executed trades, newest first. `side` is the taker's side in the path's
orientation.

```json
{ "market": "btc/usdc",
  "trades": [ { "id": "ca12…:0", "time": 1790898720, "price": "84732.49",
                "size": "0.1798", "side": "sell", "venue": "amm",
                "txHash": "ca12…", "blockHeight": 116 } ],
  "source": "indexer", "coverage": { "fromBlock": 0, "toBlock": 309 }, "asOf": … }
```

Trades come from the node's market data (`source: "node"`): book fills and
pool swaps alike, `venue` `clob` or `amm`. On a node without it, the indexer
serves swaps only (`source: "indexer"`). `coverage` is the block
range the indexer has read. `available: false` means this deployment does not
index blocks for this network (the public nodes cost-limit block reads), so
there is no tape; charts and 24 h stats then come from pool history.

### `GET /api/v1/markets/{base}/{quote}/candles?interval=1h&limit=300`

`interval`: `1m 5m 15m 1h 4h 1d`, or tick bars `10t 50t 100t` (a bar every N trades); `limit` up to 500.

Node candles (`source: "node"`) carry `live: { market, inverted, throughSeq }`: the node's
market key (its stream channel is `trades:<market>`), whether the URL's pair is the node's
turned around (prices inverted, sizes from `quote_amount`), and the newest trade seq the
candles include. Later trades on the stream extend them (lib/live-candles.ts).

Tick bars come from the node's last 1,000 trades on the market and add `ticks` (trades a bar).
Each bar's `t` is its first trade's seq, not a time (several trades share a block time),
`at` that trade's block time and `n` the trades in it; the last bar may hold fewer than
`ticks`. With no node trades, `kind` is `none`.

```json
{ "market": "btc/usdc", "interval": "1h", "kind": "market", "exact": true,
  "label": "BTC/USDC · QRDX swaps",
  "candles": [ { "t": 1790895600, "o": "84900", "h": "85020", "l": "84870", "c": "84990", "v": "12.4" } ],
  "source": "indexer", "asOf": … }
```

| `kind` | candles from |
|---|---|
| `market` | this market's indexed trades (`source: "indexer"`, `v` in base units), or, with no trade tape, its reference pool's recorded price (`source: "history"`, `label` ends "· pool price"; one point per block, `v` in base units, both directions) |
| `index` | public exchanges, when the market has no trades and both assets have USD prices. `label` names the series and provider. With a USD-stable quote the series is the base's USD candles; otherwise it is a base/quote ratio whose `h`/`l` are bounds (`exact: false`) |
| `none` | nothing available |

---

## Perpetuals

### `GET /api/v1/perps`

`{ "perps": [ <perp market>, … ], "nodeOk": true, … }`

Perp markets include `collateralToken`: what perps settle in on this network
(a token address, `"QRDX"` for native QRDX, `""` when the nodes configure none
and refuse deposits, or `null` if unknown). `markPrice` / `oraclePrice` are
`null` until validators have priced the market.

### `GET /api/v1/perps/check?token=0x…`

Before listing a token perpetual (ARCHITECTURE.md §13): whether the token's market exists, and
whether the node could price it from the token's own spot pools. `token` is a token address, a
verified slug or `QRDX`.

```json
{ "token": "0x4f…", "asset": <asset>, "quote": "USD",
  "marketId": "0x4f…-USD-PERP", "exists": false, "path": "/perps/0x4f…/usd", "nodeOk": true,
  "collateral": "QRDX", "collateralAsset": <asset>, "isCollateral": false,
  "spot": { "route": "direct", "pools": [ <pool summary>, … ] } }
```

`spot.route` is `"direct"` when the token has a pool against the settlement asset, `"via-qrdx"`
when its price goes through a QRDX pool, and `null` when it has no pool path (the node refuses the
listing). `isCollateral` is true for the settlement asset itself, which cannot have a perpetual.
The node, not this check, decides: it also needs `spotOracleTwapSeconds` of price history and
`spotOracleMinDepth` of depth (`/features` `costs`).

### `GET /api/v1/perps/{base}/{quote}`

`/perps/btc/usd` is the node market whose base is `BTC` and quote `USD`
(`BTC-USD-PERP`).

```json
{ "type": "perp", "id": "BTC-USD-PERP", "path": "/perps/btc/usd",
  "base": "BTC", "quote": "USD", "baseAsset": <asset>,
  "markPrice": "84876.58", "oraclePrice": "85041.99", "oracleTime": 1790898895,
  "lastTradePrice": "85085.0", "openInterest": "0.2",
  "bestBid": "84957.5", "bestAsk": "85085.0",
  "fundingRate": "0.0000125", "fundingTime": 1790895300, "nextFundingTime": 1790898900,
  "maxLeverage": "20", "maintenanceRate": "0.025",
  "szDecimals": 4, "liquidityVault": null,
  "symbol": "BTC", "oracleSource": "validators", "token": null,
  "spotPools": [], "spotDepth": null, "externalPerpPrice": null, "settledPrice": null,
  "change24h": "0.05", "volume24h": "17012.4",
  "indexPrice": "85440.25", "indexSource": "coinbase", "source": "node", "asOf": … }
```

`indexPrice` is the external reference for comparison; the node's own oracle is
`oraclePrice` (the validators' stake-weighted median).

`szDecimals` is the market's order grid (nodes from 2026-10; `null` before): sizes are whole
lots of 10^-szDecimals, and prices have at most 5 significant figures and 6 − szDecimals
decimals (an integer always fits). The node refuses an order, trigger or modify off the grid.
`liquidityVault` is the vault the protocol quotes on the market's book, when it has one.

`oracleSource` says who prices the market: `"validators"` (a genesis or governance listing,
priced by the committee's stake-weighted median) or `"spot"` (a token perpetual, priced by the
node from the token's own pools: `token` is its address, `spotPools` the pools on its price path
and `spotDepth` their depth in the settlement asset). A token perpetual's `base` is the token's
address and its `symbol` the token's symbol; it takes isolated margin only. `settledPrice` is set
once a market has been settled and closed. `externalPerpPrice` is reference data when the node
reports one.

### `GET /api/v1/perps/{base}/{quote}/orderbook?depth=20`

As the spot book, plus `markPrice` and `oraclePrice`.

### `GET /api/v1/perps/{base}/{quote}/trades?limit=50`

From the node's fill events. Liquidation fills have `"liquidation": true`.

### `GET /api/v1/perps/{base}/{quote}/candles?interval=1h`

Built from fills; falls back to the reference index series like spot. Takes the same
`interval` values, tick bars included, and carries `live` the same way.

---

## Pools

### `GET /api/v1/pools[?base=&quote=][&detail=1]`

Every pool, or one pair's.

```json
{ "pools": [ {
    "poolId": "d3ad94d15acad6e4", "token0": <asset>, "token1": <asset>,
    "market": { "base": <asset>, "quote": <asset>, "path": "/trade/btc/usdc" },
    "feeTier": 3000, "feeRate": "0.003", "tickSpacing": 60, "poolType": "STANDARD",
    "price": "84975.7", "marketPrice": "84975.7", "tick": 113509,
    "liquidity": "377626.07", "positions": 1, "volume": ["0.8664", "73611.2"],
    "protocolFees": ["0.0001", "6.6"], "paused": false,
    "holderAddress": "0xPOOL…", "creator": "0xPQ…" } ],
  "source": "node", "asOf": … }
```

`price` is token1 per token0 as the node reports it; `marketPrice` is quote per
base of `market`. `volume` is cumulative, per token.

With `detail=1` each pool also has what a list of them shows. The 24 pools with the most positions are read in full;
the rest, and anything the node does not answer for, have `null`:

| Field | |
|---|---|
| `tokens` | what is in the pool's positions, `[token0, token1]` |
| `shape` | that value by price, in even steps from half of today's price to double it (the market's way round) |
| `volume24h`, `change24h` | the pool's last 24 h: volume in the market's quote, price change in percent |

### `GET /api/v1/pools/{poolId}?twap=3600`

The node's pool detail (`snake_case`, including `ticks` and `position_list`)
plus `token0Asset` / `token1Asset`, and `market`: `{ base, quote, path, inverted }`,
the pair the way its market is quoted. `price`, `ticks` and `twap` stay the node's
(token1 per token0): with `inverted`, the market's price is 1 ÷ that. `twap`
(seconds) adds the time-weighted price. `volume24h` and `change24h` are as above.

---

## Quotes

### `GET /api/v1/quote?from=&to=&amount=&sender=&venue=auto&pool=`

The exact fill a `SWAP` of `amount` gets against the current state, from the
node's router. `from` / `to` are asset segments, `amount` is in `from` units,
`venue` is `auto`, `amm` or `clob`.

```json
{ "from": <asset>, "to": <asset>,
  "amountIn": "999.999999999999931552495424051", "amountOut": "0.011758664",
  "unfilledIn": "0.000000000000000068447504575949", "fee": "3",
  "executionPrice": "85043.9", "venue": "amm", "poolId": "d3ad94d15acad6e4",
  "priceImpact": "0.0002", "priceBefore": "84975.7", "priceAfter": "84992.6",
  "source": "node", "asOf": … }
```

- `executionPrice` is `from` paid per `to` received.
- `amountIn` is what the route consumes, which can differ from `amount` by
  rounding dust (or by a lot when liquidity runs out: see `unfilledIn`). Sign
  the **amount you asked for** as `amount_in`, and set `min_amount_out` from
  `amountOut` less your slippage tolerance.
- `404 not_found` when nothing can fill it.

### `GET /api/v1/quote/route?from=&to=&amount=&sender=`

The best way from one token to another through up to three markets (pools, or books with
resting orders), each hop quoted by the node's router for what the hop before it delivers:

```json
{ "from": <asset>, "to": <asset>, "amountIn": "100", "amountOut": "0.0316",
  "executionPrice": "3164.6", "priceImpact": "0.0021",
  "hops": [ { "from": <asset>, "to": <asset>, "amountIn": "100", "amountOut": "0.0371",
              "fee": "0.3", "venue": "amm", "poolId": "9bf3…", "priceImpact": "0.0011" }, … ],
  "directAmountOut": null, "source": "node", "asOf": … }
```

To sign it on a node with multi-hop swaps (`/features` `trading`), send **one** `SWAP` with
`path` = the hops' tokens in order (`[from, …each hop's to]`), `amount_in` and the final
`min_amount_out`: each hop spends exactly what the one before bought, and the whole swap is
undone unless the last hop delivers the minimum (lib/routing.ts `routePathOp`). On an older node
each hop is its own `SWAP` (`routeOps`), and a failed later hop leaves the earlier ones done.

### `GET /api/v1/quote/liquidity?pool=&tickLower=&tickUpper=&amount0=&amount1=` (or `&liquidity=`)

The node's liquidity quote: the liquidity `L` the amounts buy and the exact
deposit (`amount0`, `amount1`). A missing amount is unlimited. Send `liquidity`
as `ADD_LIQUIDITY`'s `amount`. Ticks must be multiples of the pool's spacing.

---

## Accounts

### `GET /api/v1/accounts/{address}[?tokens=0x…,0x…]`

`address` is the trader's `0xPQ…` address (the one that signs exchange
transactions).

```json
{ "address": "0xPQ…",
  "balances": [ { "asset": <asset>, "balance": "0.51", "inOrders": "0.02" } ],
  "spotOrders": [ { "market": "btc/usdc", "path": "/trade/btc/usdc",
                    "pair": "0x0e35…:0x2a8f…", "orderId": "3f9a…",
                    "side": "buy", "price": "84058.6", "amount": "0.01",
                    "filled": "0", "remaining": "0.01",
                    "base": <asset>, "quote": <asset> } ],
  "lpPositions": [ <node position> ],
  "perp": <node perps account>,
  "exchangeNonce": 7,
  "triggers": [ { "kindOf": "perp", "orderId": "2c48…e529.sl", "market": "BTC-USD-PERP",
                  "path": null, "pair": null, "side": "sell", "kind": "sl",
                  "triggerPrice": "79953", "size": "position", "limitPrice": null,
                  "tpPrice": null, "reduceOnly": true, "base": null, "quote": null } ],
  "twaps": [ { "twapId": "422f…c204", "perp": true, "market": "BTC-USD-PERP", "side": "buy",
               "tokenIn": null, "tokenOut": null, "total": "0.02", "done": "0.006",
               "received": "0", "slices": 10, "slicesDone": 3, "interval": "30",
               "nextTime": "1792955629.27", "reduceOnly": false } ],
  "fees": { "volume": "850.85", "taker": "0.0005", "maker": "0.0002",
            "referrer": null, "referralCode": null },
  "freeActions": { "budget": 10850, "used": 10, "remaining": 10840,
                   "freeNow": true, "whyNot": null },
  "source": "node", "asOf": … }
```

- `balances` covers verified assets, tokens of the account's open orders, and
  any `?tokens=`. `balance` is spendable; `inOrders` is escrowed by resting
  orders.
- `spotOrders` are oriented to each pair's market (`market`, `side`, `price`,
  `amount`); `pair` and `orderId` are what `CANCEL_ORDER` takes.
- `exchangeNonce` counts committed operations only.
- `triggers`, `twaps`, `fees` and `freeActions` come from a node with the trading features of
  2026-10 (qrdx-node docs/TRADING_FEATURES.md, TOKENOMICS.md), and are `null` on an older one.
  - `triggers` are the waiting stop-loss / take-profit orders: perps ones (`PERP_TRIGGER`, on the
    mark price; cancel with `PERP_CANCEL`) and spot ones (`PLACE_ORDER` of `stop_loss`,
    `take_profit` or `oco`, on the pair's last trade; cancel with `CANCEL_ORDER` and `pair`). A
    spot one is oriented to its market like `spotOrders`. `size: "position"` is a position's
    TP/SL, which closes the whole position. An `oco` waits on two prices: `triggerPrice` is its
    stop and `tpPrice` its target, or `null` while the node does not report one (qrdx-node 3.1's
    `perp_getTriggers` leaves it out).
  - `fees` are the account's 14-day perps volume and the rates it earns.
  - `freeActions.freeNow` says whether its next trading operation goes in the free lane (gas
    price 0); `whyNot` says why not.

### `GET /api/v1/accounts/{address}/pnl`

Trading PnL, rebuilt from the node's market data (cached 3 s).

```json
{ "address": "0xPQ…",
  "totals": { "realizedUsd": "182.4", "unrealizedUsd": "-12.9", "pnlUsd": "169.5",
              "volumeUsd": "10420.0", "trades": 41, "wins": 7, "losses": 3,
              "unpriced": [] },
  "series": [ { "time": 1791219332, "realizedUsd": "-0.29", "pnlUsd": "4.10" }, … ],
  "trades": [ { "time": 1791219332, "market": "CLAV/QRDX", "side": "buy", "amount": "1000",
                "price": "0.0001", "base": "CLAV", "quote": "QRDX" }, … ],
  "markets": [ { "kind": "spot", "market": "CLAV/QRDX", "path": "/trade/0x…/qrdx",
                 "unit": "QRDX", "trades": 12, "wins": 2, "losses": 1,
                 "volume": "183040.1", "volumeUsd": "…",
                 "realized": "69721.97", "realizedUsd": "…",
                 "unrealized": "68512.4", "unrealizedUsd": "…",
                 "position": "748785125", "positionSymbol": "CLAV",
                 "avgCost": "0.00011957", "last": "0.0002",
                 "held": { "size": "748785125", "avgCost": "0.00011957",
                           "unrealized": "68512.4", "realized": "69721.97" } } ],
  "perpUnit": "QRDX",
  "window": { "from": 1791219332, "truncated": false },
  "source": "node", "asOf": … }
```

- **Spot**: the account's own trades (`history_getTrades`: book fills and pool
  swaps, up to 5,000; on a node without the trading history, its fills among each
  market's recent `market_getTrades`), each market replayed as the site shows it
  (`/trade/{base}/{quote}`) on a signed average-cost basis in its quote token
  (`unit`). Buying adds to `position`; selling reduces it and realizes
  `(price − average cost) × amount`; selling more than was bought (coins held
  from before, or received) leaves `position` negative, measured against holding
  them and realized when bought back. What is open is marked at `last`.
  - `held` (spot; `null` when nothing is left, and for perps) follows only the coins bought on
    that market and not sold since, at their average cost: a sale comes out of them first, and
    selling more than was bought there does not count against what is bought later. It is what
    the site shows as a holding, on the chart and in the portfolio. `position` nets every trade,
    so an account that sold coins it was sent and then bought some has a negative `position`
    and a `held` of what it bought. The totals and the series use the signed figures.
- **Perps**: every fill the account was in (`perp_getEvents`) with the PnL the
  clearinghouse realized on it, in collateral units (`perpUnit`); open
  positions' unrealized PnL at mark.
- `series` has a point at each spot trade and perps realization: `realizedUsd`
  so far, and `pnlUsd`, that plus every spot market's open position marked at
  its latest trade then. `trades` are the newest 300 spot trades, for markers.
- USD values use **today's** USD prices (`/prices`), not the price at the time;
  markets whose quote has no USD price are listed in `unpriced` and left out of
  the USD totals.
- Bounded by what is read: 5,000 spot trades and 1000 perps events
  (`window.truncated`).

### `GET /api/v1/receipts/{txHash}`

The node's exchange receipt (`success`, `error`, `block_height`, `data` with
fills / order id / amounts, `fee`), or `404` while the transaction is pending
or unknown to this node. Poll after submitting; a block comes every 250 ms, so
a receipt usually exists within a second or two.

---

## Launches

### `GET /api/v1/launches?limit=50`

The newest community tokens (anything that is not a verified asset), newest
first, with the market each trades on.

```json
{ "launches": [ {
    "token": <asset>, "creator": "0xPQ…", "createdHeight": 812, "createdAt": 1797985478,
    "description": "A frog in two ponds at once.",
    "totalSupply": "1000000000",
    "fixedSupply": true, "freezable": false,
    "market": { "quote": <asset>, "path": "/trade/0x7c1e…/qrdx", "poolId": "…",
                "feeRate": "0.01", "price": "0.00000598", "marketCap": "5983.09",
                "priceUsd": "0.00000508", "marketCapUsd": "5085.63", "liquidity": "1843.2",
                "change24h": "19.66", "volume24h": "1000",
                "curve": { "from": 6.2e-9, "to": 6.2e-7, "sold": 0.68, "raised": 9.1 } } } ],
  "height": 830, "source": "node", "asOf": … }
```

- `fixedSupply`: the token has no mint authority, so its supply can never grow.
  `freezable`: it has a freeze authority that can lock a holder's balance.
- `market` is the token's deepest unpaused pool against a verified asset, or
  `null`. `price` is quote per token (the last indexed trade, else the pool
  price); `marketCap` is `price × totalSupply` in the quote. `priceUsd` is the
  token's USD price (see Prices; usually a route through its pool), and
  `marketCapUsd` is `priceUsd × totalSupply`; both `null` with no route.
  `change24h` and `volume24h` come from the pool's recorded history.
- `createdAt` is when that block was made (unix seconds), `null` when the node did not say.
  `description` is what the creator published about the coin (docs/PROFILES.md): their claim, not a
  check; `null` when there is none.
- `curve` is the creator's launch curve in that pool: its first and last price (quote per token), the
  part of it that is bought (0 to 1) and what buyers have paid in (quote). For reading only: these are
  floats worked out from the position and the price. `null` when the creator holds no position there;
  read for the 40 newest coins with a market.

---

## Staking

Delegation pools (qrdx-node docs/STAKING.md). Delegating and undelegating are
exchange transactions the wallet signs: `STAKE_DELEGATE {validator, amount}`
(QRDX, at least `params.min_delegation`, whole wei) and `STAKE_UNDELEGATE
{validator, shares}` (`shares` a number or `"all"`). Both spend from and pay to
the post-quantum account.

### `GET /api/v1/staking`

Every validator in the set at the chain's tip, with its pool, and the staking
parameters and epoch clock. Read from the node at most every 5 s.

```json
{ "validators": [ {
    "address": "0xPQ…", "status": "active", "stake": "100000",
    "effective_stake": "100085.03", "delegated": "250", "weight": "100335.03",
    "earned": "0.41", "activation_epoch": 0, "exit_epoch": null, "slashed": false,
    "pool": { "validator": "0xPQ…", "commission_bps": 1000, "next_commission_bps": null,
              "value": "250", "total_shares": "250", "share_price": "1",
              "delegators": 1, "warming_up": "0" },
    "commissionBps": 1000 } ],
  "params": { "reward_rate_bps_per_year": 500, "default_commission_bps": 1000,
              "min_delegation": "1", "min_validator_stake": "100000", "warmup_epochs": 4,
              "unbonding_epochs": 40320, "withdrawal_delay_epochs": 2048, … },
  "clock": { "slotMs": 250, "slotsPerEpoch": 32, "epochMs": 8000 },
  "height": 12345, "epoch": 389, "slotInEpoch": 17, "asOf": … }
```

- `weight` is the validator's own effective stake plus its pool's value: what it
  is selected to propose with and votes with.
- `pool` is `null` until the validator's first delegation; `commissionBps` is
  then the default commission a new pool starts with.
- A delegator earns `reward_rate_bps_per_year × (1 − commission)` a year, for
  every epoch the validator's vote is carried on chain.
- `epoch` is the head block's epoch: a delegation made now joins the pool at
  `epoch + warmup_epochs + 1`; an undelegation is paid after `unbonding_epochs +
  withdrawal_delay_epochs`. `slotInEpoch` is how many of its slots that block had behind it.

### `GET /api/v1/staking/{address}`

One address's stake (pass the `0xPQ` address):

```json
{ "address": "0xPQ…",
  "stakes": [ { "validator": "0xPQ…", "shares": "250", "value": "250.01",
                "warming_up": [ { "amount": "10", "active_from_epoch": 394 } ] } ],
  "payouts": [ { "id": 7, "kind": "undelegate", "amount": "100.2", "due_epoch": 42760,
                 "validator": "0xPQ…" } ],
  "balance": "1234.5", "asOf": … }
```

`balance` is the account's spendable native QRDX (what a delegation spends);
`null` when the node does not answer for it.

---

## NFTs

QRDX's native NFTs (qrdx-node docs/NATIVE_TOKENS.md §8) and the fixed-price market on top of them,
`contracts/QRDXNFTMarket.sol`: a sale moves the NFT, the payment (QRDX or a native token) and the
collection's royalty in one EVM transaction, and nothing is escrowed. The market contract per network is
`nftMarket` in lib/config.ts (`NEXT_PUBLIC_QRDX_MAIN_NFT_MARKET` / `NEXT_PUBLIC_QRDX_TEST_NFT_MARKET` override
it), else the deployment registered with the relay (below), and in either case only while its code on chain is
`QRDXNFTMarket`'s (`lib/nft-market-code.ts`): an address a network reset left empty is ignored. None is
deployed on testnet since its regenesis of 2026-10-25. `market` is `null` where there is none, and the reads
below still list collections and NFTs.

A listing comes from the contract's logs. It is **live** while its seller still owns the NFT and the market
may move it (an operator approval for the collection, or the NFT's own approval); otherwise it is **stale**:
buying it would revert, and anyone may clear it with `delist`. Prices are in the currency's base units
(`price`) and in its display units (`priceDisplay`).

### `GET /api/v1/nfts/market`, `POST /api/v1/nfts/market`

`GET`: `{ market, codeHash }`, the market in use (or `null`) and the keccak256 of the runtime code a market
must have. `POST { address }` registers a deployment as the network's market, for everyone and without
redeploying the site: accepted only if the address has that code on chain, and only while the network has
no live market. The NFTs page deploys the contract from the connected account and registers it.

### `GET /api/v1/nfts`

Every collection (`exchange_getNftCollections`) with `stats` (`listed`, `floor` and `volume` in QRDX,
`sales`) and `samples` (the metadata URIs of its first four NFTs, for the 12 largest collections);
`forSale`, the NFTs that can be bought now, newest listing first (from the 60 newest; empty without a
market contract); and the 100 most recent `sales`. The newest 24 sales have `time` (unix seconds), the
rest only their `block`.

### `GET /api/v1/nfts/{collection}`

A collection, its NFTs (up to 2,000; `truncated` when some are missing), each with `owner`, `ownerId`
(the 20-byte account the EVM sees) and `listing`, the collection's `stats` (with `owners`) and its sales.
The node keeps no list of a collection's members, only of an account's NFTs, so they are read from the
accounts known to hold some (its creator, its mint authority, everyone who has listed, bought or sold),
and whatever is left by id: 1 up to the number minted, plus ids its mint authority and creator chose at
mint, at most 400 of them a read.

### `GET /api/v1/nfts/{collection}/{tokenId}`

One NFT with its listing, `mintedAt` (unix seconds or `null`) and its market history (listed, delisted,
sold), each with `time`.

### `GET /api/v1/nfts/accounts/{address}`

The NFTs an account owns (0x or 0xPQ form), each with its listing and `marketApproved` (whether the
market may move it), and `staleListings`: listings the account left on NFTs it no longer owns.

### Writing

| What | How |
| --- | --- |
| Create a collection, mint | `NFT_CREATE_COLLECTION`, `NFT_MINT` exchange operations |
| Let the market sell your NFTs | `NFT_SET_APPROVAL_FOR_ALL {collection, operator: <market>}` (or `NFT_APPROVE` for one) |
| List, re-price | `list(collection, tokenId, currency, price)` on the market; `currency` 0x0 is QRDX |
| Cancel | `delist(collection, tokenId)`: the seller, or anyone once the listing is stale |
| Buy | `buy(collection, tokenId, currency, price)`, with `price` as the call's value in QRDX, or after `approve(market, price)` on the token |

The site sends the EVM calls from the trading account as type-0x51 transactions
(`qrdx_sendPQTransaction`) and runs each against the latest block first. `contracts/test` runs the
contract on the node's own EVM and NFT registry; `pnpm nft-market:compile` rebuilds
`lib/nft-market/artifact.json`.

## Status

### `GET /api/v1/features`

What this network's node runs and what the protocol charges on it, cached for a minute:

```json
{ "trading": true, "history": false,
  "costs": { "poolBurnSubsidized": "10", "poolStakeStandard": "25",
             "perpListingFee": "25", "exchangeMinGasPriceWei": "100000000" },
  "source": "node", "asOf": … }
```

- `trading`: the node has the trading features of qrdx-node's 2026-10 release (trigger orders,
  `MODIFY_ORDER` / `PERP_MODIFY`, `CANCEL_ALL`, `BATCH`, multi-hop `SWAP` by `path`, TWAPs, time
  in force `fok` / `alo`, hidden and iceberg orders, the free trading lane, QNS). The site offers
  them only where it is true.
- `history`: the node keeps the trading history database (`history_*`).
- `costs`: QRDX a pool costs to create (burned for a subsidized one, staked for a standard one;
  constants of the node release), and from the chain spec (`null` where the node does not report
  them): the perp listing fee (`perpListingFee`) and the liquidity a new market seeds its book
  with (`perpMinLiquidity`, locked for `perpLiquidityLockupSeconds`), a token perpetual's leverage
  cap (`perpSpotMaxLeverage`), the pool depth and price history its oracle needs
  (`spotOracleMinDepth`, `spotOracleTwapSeconds`) and its open-interest cap as a multiple of that
  depth (`spotOiDepthMultiple`), the smallest perp order (`perpMinOrderValue`), the gas price
  floors (`exchangeMinGasPriceWei`, `evmMinGasPriceWei`), the QRDX every account keeps for fees
  (`feeReserveQrdx`, `null` on a node without the reserve) and when an oracle goes stale
  (`oracleStaleSeconds`).

## Trading features

On a node with them (`/features` `trading`, or `history` for the history reads); each answers
`501 not_implemented` on one without.

### `GET /api/v1/accounts/{address}/control`

Who may trade for an account and what it pays: `{ agents: [{ agent, name, valid_until,
max_notional_per_day?, placed_today? }], subaccounts: [{ subaccount, index, name }], vaults: [<vault>],
fees: <perp_getFeeSchedule for the address> }`. `vaults` are those it leads.

### `GET /api/v1/accounts/{address}/family[?tokens=0x…,0x…]`

The wallet account (`0xPQ…`) and every account it signs for, in one read: `{ master, maxSubaccounts,
accounts: [{ address, kind: "main"|"sub"|"vault", index, name, balances: [<balance>], qrdx, perp: {
collateralToken, equity, collateral, withdrawable, unrealizedPnl, positions, orders } | null,
spotOrders, triggers }] }`. Balances (non-zero only) cover the verified assets, the tokens of the
account's orders and `tokens` (at most 100); `qrdx` is what the account pays gas with. Move funds with
`SUBACCOUNT_TRANSFER {subaccount, asset, amount, direction: "to_sub"|"from_sub"}`, signed by the
wallet account.

### `GET /api/v1/accounts/{address}/history?kind=trades|orders&market=&limit=100&cursor=`

The account's trades (with its role, side, fee and realized PnL) or order events (placed, modified,
cancelled, triggered, filled…) from the node's trading history, newest first: `{ kind, items,
nextCursor }`; pass `nextCursor` back as `cursor`.

Rows are the node's own, in its pair order. Each also has `shown`, the market as the site shows it:
`{ base, quote, path, inverted }`, and on a trade `side`, `price` and `amount` turned to match. It is
`null` for a market that is not a known spot pair (a perp).

### `GET /api/v1/leaderboard?market=perps|spot&window=day|week|month|all&metric=pnl|volume&limit=50`

`{ market, window, metric, rows: [{ account, pnl, volume, trades }] }`, `limit` up to 500.

- `market=perps` (the default): accounts ranked by realized PnL net of fees, or by volume, by the node.
  In units of the perps collateral.
- `market=spot`: everyone in the spot trades of the window, in dollars. `pnl` is what they bought, less
  what they sold, at today's prices, plus what they were paid and less what they paid; `null` for an
  account with a trade in a coin that has no dollar price, and those come last. It leaves out pool
  deposits, fees and transfers. Counted from the latest 5,000 trades of each of 12 pairs: `traders` is
  how many there are in all, `trades` how many trades were counted, `from` the oldest one's time, and
  `truncated` says the window holds more than that. `501` on a node without the trading history.

### `GET /api/v1/vaults`, `GET /api/v1/vaults/{vault}`, both `[?holder=0xPQ…]`

User vaults (copy trading) and markets' liquidity vaults, largest first: `{ vault, leader, name,
profitShare, created, marketMakerFor, nav, totalShares, shareValue, leaderShares, holders,
withdrawable, lockupSeconds, positions, holding }`. With `holder`, `holding` is its `{ shares, cost,
value, unlock }` (in the list: for the 60 largest vaults). `collateral`, beside them, is the asset vaults
are in; `null` on a network whose perps have no collateral set, where the node refuses every deposit, and
absent when it could not be read. A share costs 1 when a vault starts, so `shareValue − 1` is its return. Join with `VAULT_DEPOSIT {vault, amount}`, leave with `VAULT_WITHDRAW {vault,

shares}`; the leader trades the vault by signing for it (`sender` the vault).

### `GET /api/v1/tickers`

The unique-ticker auction (`TICKER_CLAIM`): `{ price, floor, openingPrice, auctionSeconds, lastSale,
claimed, reserved }`. `/assets?all=1` rows carry each token's `ticker`.

### Acting for another account, and one-click trading

Accounts `0xSUBA…` (sub-accounts) and `0xUVLT…` (vaults) are read like any (`/accounts/{address}`). To
trade as one, send `qrdx_sendExchangeTransaction` / `qrdx_sendExchangeBatch` with `sender` the account:
the wallet signs as `signer`, and its approval names the account. One-click trading signs in the
browser with an agent key the wallet approved (`AGENT_APPROVE`), sending to the node directly
(`lib/agent.ts`).

### `GET /api/v1/status`

Node health, for the site's status bar: `{ network, networkName, chainId,
blockTimeSec, nodeOk, height, lastBlockHash, latencyMs, asOf }`. Read from the
node's `/get_status` at most every 3 s; `nodeOk: false` with null fields when
the node does not answer.

---

## Prices

### `GET /api/v1/prices[?assets=btc,qrdx,0x7c1e…]`

USD prices for any assets: verified slugs or token addresses, up to 100 (all
verified assets by default).

```json
{ "prices": {
    "btc": { "price": "85382.3", "change24h": "0.76", "high24h": "85568.99",
             "low24h": "84537.72", "volume24h": "1675.17",
             "source": "coinbase", "asOf": 1790898905, "route": [], "pools": [] },
    "0x7c1e…": { "price": "0.00000508", "change24h": "12.5", "high24h": null,
                 "low24h": null, "volume24h": null, "source": "route",
                 "asOf": 1790898905, "route": ["0x7c1e…", "qrdx", "btc"],
                 "pools": ["a1…", "b2…"] },
    "sol": null },
  "asOf": 1790898905 }
```

- Verified assets with an outside market use their index ticker. Sources are
  tried in order: Coinbase Exchange, Kraken, CoinGecko. `change24h` is a
  rolling 24 h change (`null` from Kraken, whose open is the UTC day's).
- Everything else, including launched coins and QRDX itself, is priced through
  the network's pools (`source: "route"`): `route` lists the assets from this
  one to the anchor whose index price was used, and `pools` the pools along the
  way. `change24h` is the change of the routed price from pool history, `null`
  until every hop has history.
- An asset with neither is `null`: no public price and no pool path to one.
- A verified asset's token address is priced as its slug, keyed by the address
  as requested.

### `GET /api/v1/prices/{asset}`

One asset's USD price, the same object plus `asset`:

```json
{ "asset": <asset>, "price": "0.00000508", "change24h": "12.5", "source": "route",
  "route": ["0x7c1e…", "qrdx", "btc"], "pools": ["a1…", "b2…"], … }
```

404 when the asset is unknown on this network, or has no USD price.
