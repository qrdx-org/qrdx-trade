/** Scripts to start from. Each runs as it is on any market and interval. */
export const USES = ['Trend', 'Reversal', 'Volatility', 'Volume', 'Levels', 'Time', 'Other bars and markets', 'Risk', 'At a glance', 'Building blocks'] as const
export interface Example {
  id: string
  name: string
  about: string
  kind: 'Strategy' | 'Indicator'
  use: (typeof USES)[number]
  source: string
}

export const EXAMPLES: Example[] = [
  {
    id: 'ema-cross',
    name: 'Moving-average cross',
    about: 'Buys when a fast average crosses above a slow one, with an ATR stop and target.',
    kind: 'Strategy',
    use: 'Trend',
    source: `// Buys when the fast average crosses above the slow one.
fast = ema(close, input("Fast", 9, min: 1, max: 200))
slow = ema(close, input("Slow", 21, min: 2, max: 400))
risk = atr(14)

plot(fast, "Fast")
plot(slow, "Slow", color: "muted")

if crossover(fast, slow)
  buy("Cross up", stop: close - input("Stop, ATRs", 2) * risk, target: close + input("Target, ATRs", 4) * risk)

if crossunder(fast, slow)
  sell("Cross down")
`,
  },
  {
    id: 'rsi-revert',
    name: 'RSI dip',
    about: 'Buys a dip once momentum turns back up, but only above the long average.',
    kind: 'Strategy',
    use: 'Reversal',
    source: `// Buys pullbacks in an uptrend: RSI turning back up from its low.
// In a trend RSI rarely gets to 30, so the low is 40.
length = input("RSI length", 14, min: 2, max: 100)
floor_at = input("Pullback", 40, min: 5, max: 50)
trend = ema(close, input("Trend", 100, min: 10, max: 400))
r = rsi(close, length)
risk = atr(14)

plot(trend, "Trend", color: "muted")
plot(r, "RSI", pane: "rsi")
hline(floor_at, "Pullback", pane: "rsi")
hline(70, "Overbought", pane: "rsi")

if crossover(r, floor_at) and close > trend
  buy("Dip", stop: close - 2 * risk)

if crossunder(r, 70)
  exit("Overbought")
`,
  },
  {
    id: 'breakout',
    name: 'Range breakout',
    about: 'Buys a close above the recent range and trails a volatility stop.',
    kind: 'Strategy',
    use: 'Levels',
    source: `// Buys a close above the range of the last bars; the stop only ever moves up.
bars = input("Range, bars", 20, min: 2, max: 200)
top = highest(high, bars)[1]
risk = atr(14)

plot(top, "Range high", color: "muted", style: "dash")

var trail = 0
trail = position > 0 ? max(trail, close - 3 * risk) : close - 3 * risk
plot(position > 0 ? trail : na, "Trailing stop", color: "red")

if close > top
  buy("Breakout", stop: trail)

protect(stop: trail)
`,
  },
  {
    id: 'squeeze',
    name: 'Volatility squeeze',
    about: 'Marks where the bands are tightest: quiet markets that tend to move next.',
    kind: 'Indicator',
    use: 'Volatility',
    source: `// Where the Bollinger bands are the narrowest they have been in a while.
n = input("Length", 20, min: 5, max: 100)
look = input("Look back", 100, min: 20, max: 400)

mid = sma(close, n)
dev = 2 * stdev(close, n)
width = 200 * dev / mid
tightest = lowest(width, look)

plot(mid + dev, "Upper", color: "muted")
plot(mid - dev, "Lower", color: "muted")
plot(width, "Width %", pane: "width")

squeeze = width <= tightest
mark(squeeze and not squeeze[1], "Squeeze", above: true, color: "orange")
alert(squeeze and not squeeze[1], "Bands at their tightest")
`,
  },
  {
    id: 'vwap-bands',
    name: 'VWAP with bands',
    about: 'The day’s average price, and how far the market usually strays from it.',
    kind: 'Indicator',
    use: 'Volume',
    source: `// The day's volume-weighted price, with bands one and two deviations away.
base = vwap()
n = input("Deviation bars", 50, min: 5, max: 300)
dev = stdev(close - base, n)

plot(base, "VWAP", color: "orange", width: 2)
plot(base + dev, "+1", color: "muted")
plot(base - dev, "-1", color: "muted")
plot(base + 2 * dev, "+2", color: "muted", style: "dash")
plot(base - 2 * dev, "-2", color: "muted", style: "dash")
`,
  },
  {
    id: 'ribbon',
    name: 'Average ribbon',
    about: 'Eight averages in one loop, coloured by which way they fan out.',
    kind: 'Indicator',
    use: 'Trend',
    source: `// One line in the loop, eight on the chart: each turn keeps its own average.
first = input("Shortest", 8, min: 2, max: 50)
gap = input("Gap", 6, min: 1, max: 30)
kind = input("Average", "ema", options: ["sma", "ema", "wma", "hma", "rma"])

short = ma(close, first, kind)
long = ma(close, first + 7 * gap, kind)
tone = short > long ? "green" : "red"

for k = 0 to 7
  plot(ma(close, first + k * gap, kind), "Average " + (first + k * gap), color: tone)

fill(short, long, color: tone, opacity: 0.08)
`,
  },
  {
    id: 'trend-strength',
    name: 'Trend with strength',
    about: 'Follows the directional lines, but only while ADX says there is a trend.',
    kind: 'Strategy',
    use: 'Trend',
    source: `// Up and down pressure, and how strong the winner is.
bars = input("Length", 14, min: 3, max: 60)
strong = input("Strong from", 22, min: 10, max: 50)
[plus, minus, strength] = dmi(bars)
trail = supertrend(input("Stop, ranges", 3, min: 1, max: 8), 10)

plot(trail, "Trailing stop", color: close > trail ? "green" : "red", style: "step")
plot(plus, "Up", pane: "dmi", color: "green")
plot(minus, "Down", pane: "dmi", color: "red")
plot(strength, "ADX", pane: "dmi", width: 2)
hline(strong, pane: "dmi")

trending = strength > strong
shade(trending, opacity: 0.05)

if crossover(plus, minus).barssince() <= 5 and trending and close > trail
  buy("Up", stop: trail)
if crossover(minus, plus).barssince() <= 5 and trending and close < trail
  sell("Down", stop: trail)

protect(stop: trail)
`,
  },
  {
    id: 'cloud',
    name: 'Ichimoku cloud',
    about: 'The five lines, with the cloud filled and shifted to where it belongs.',
    kind: 'Indicator',
    use: 'Trend',
    source: `// The cloud drawn over a bar was worked out 26 bars earlier.
[fast, base, a, b] = ichimoku()
shift_by = 26
lead_a = a[shift_by]
lead_b = b[shift_by]
rising_cloud = lead_a > lead_b

plot(fast, "Conversion", color: "blue")
plot(base, "Base", color: "orange")
plot(lead_a, "Cloud A", color: "green")
plot(lead_b, "Cloud B", color: "red")
plot(close, "Lagging", color: "muted", back: shift_by)
fill(lead_a, lead_b, color: rising_cloud ? "green" : "red")

above = close > max(lead_a, lead_b)
mark(starts(above) and fast > base, "Above the cloud", color: "green", shape: "up")
`,
  },
  {
    id: 'band-limit',
    name: 'Buy the lower band',
    about: 'Waits at the Bollinger band with a limit order, and leaves at the middle.',
    kind: 'Strategy',
    use: 'Reversal',
    source: `// The order waits at the band and moves with it. It fills without slippage, or not at all.
bars = input("Length", 20, min: 5, max: 100)
wide = input("Deviations", 2, min: 1, max: 4, step: 0.1)
[upper, middle, lower] = bb(close, bars, wide)
quiet = adx(14) < input("Only while ADX is under", 30, min: 10, max: 60)

plot(upper, "Upper", color: "muted")
plot(middle, "Middle", color: "muted", style: "dash")
plot(lower, "Lower", color: "muted")
fill(upper, lower, opacity: 0.05)

if quiet
  buy("Band", limit: lower, stop: lower - 2 * (middle - lower), expires: 1)
if position > 0
  protect(target: middle)
`,
  },
  {
    id: 'divergence',
    name: 'Divergence',
    about: 'Joins the swings where the price and RSI disagree.',
    kind: 'Indicator',
    use: 'Reversal',
    source: `// A lower low in price that RSI does not confirm, and the other way round.
bars = input("RSI length", 14, min: 2, max: 50)
side = input("Bars each side", 5, min: 2, max: 20)
r = rsi(close, bars)
d = divergence(r, side, side)

plot(r, "RSI", pane: "rsi")
hline(30, pane: "rsi")
hline(70, pane: "rsi")

// The swing itself was \`side\` bars ago: it is only known now.
low_here = not na(pivotlow(low, side, side))
high_here = not na(pivothigh(high, side, side))
at = bar_index - side
low_bar = valuewhen(low_here, at, 1)
high_bar = valuewhen(high_here, at, 1)
low_price = valuewhen(low_here, low[side], 1)
high_price = valuewhen(high_here, high[side], 1)
low_r = valuewhen(low_here, r[side], 1)
high_r = valuewhen(high_here, r[side], 1)

if d > 0
  line(low_bar, low_price, at, low[side], color: "green", width: 2)
  line(low_bar, low_r, at, r[side], color: "green", width: 2, pane: "rsi")
if d < 0
  line(high_bar, high_price, at, high[side], color: "red", width: 2)
  line(high_bar, high_r, at, r[side], color: "red", width: 2, pane: "rsi")

mark(d > 0, "Bullish", color: "green", shape: "up", back: side)
mark(d < 0, "Bearish", color: "red", shape: "down", above: true, back: side)
alert(d != 0, d > 0 ? "Bullish divergence" : "Bearish divergence")
`,
  },
  {
    id: 'squeeze-fire',
    name: 'Squeeze and release',
    about: 'Trades the first move out of a quiet spell, in the direction of momentum.',
    kind: 'Strategy',
    use: 'Volatility',
    source: `// The "oscillators" library does the sums: bands inside the channel are a squeeze.
use "oscillators"
[squeezed, push] = squeeze_momentum(input("Length", 20, min: 5, max: 60))
risk = atr(14)

plot(push, "Momentum", pane: "squeeze", style: "histogram", color: push > 0 ? "green" : "red")
plot(squeezed ? 0 : na, "Squeeze", pane: "squeeze", style: "dots", color: "orange", width: 2)
shade(squeezed, color: "orange", opacity: 0.07, pane: "price")

fired = ends(squeezed)
if fired and push > 0
  buy("Release up", stop: close - 2 * risk, trail: 3 * risk)
if fired and push < 0
  sell("Release down", stop: close + 2 * risk, trail: 3 * risk)
if position > 0 and push < push[1] and push[1] < push[2]
  exit("Fading")
if position < 0 and push > push[1] and push[1] > push[2]
  exit("Fading")
`,
  },
  {
    id: 'profile',
    name: 'Volume profile',
    about: 'How much traded at each price over the last bars, drawn behind the newest candles.',
    kind: 'Indicator',
    use: 'Volume',
    source: `// Each bar's volume is spread over the prices it crossed, then drawn as rows.
bars = input("Bars", 120, min: 20, max: 250)
rows = input("Rows", 30, min: 10, max: 60)
width = input("Width, bars", 30, min: 5, max: 80)

highs = last(high, bars)
lows = last(low, bars)
volumes = last(volume, bars)
[busiest, area_top, area_bottom] = valuearea(bars, rows)

if last_bar and size(highs) == bars
  top = max(highs)
  bottom = min(lows)
  step = (top - bottom) / rows
  sums = list(rows, 0)
  for k = 0 to bars - 1
    a = floor((lows[k] - bottom) / step)
    z = min(rows - 1, floor((highs[k] - bottom) / step))
    for row = a to max(a, z)
      sums[min(row, rows - 1)] += volumes[k] / (max(a, z) - a + 1)
  most = max(sums)
  edge = bar_index + 5
  for row = 0 to rows - 1
    foot = bottom + row * step
    inside_area = between(foot + step / 2, area_bottom, area_top)
    box(edge - ceil(width * sums[row] / most), foot + 0.9 * step, edge, foot, color: inside_area ? "fg" : "muted", opacity: inside_area ? 0.45 : 0.25)

hline(busiest, "Busiest", color: "orange")
hline(area_top, "70% area")
hline(area_bottom)
`,
  },
  {
    id: 'anchored',
    name: 'VWAP from the last swing',
    about: 'What buyers have paid on average since the last low, and sellers since the last high.',
    kind: 'Indicator',
    use: 'Volume',
    source: `// The average starts again at each confirmed swing.
side = input("Bars each side", 10, min: 3, max: 40)
new_low = not na(pivotlow(low, side, side))
new_high = not na(pivothigh(high, side, side))

plot(vwapsince(new_low), "Since the low", color: "green", width: 2)
plot(vwapsince(new_high), "Since the high", color: "red", width: 2)
mark(new_low, "", color: "green", back: side)
mark(new_high, "", color: "red", above: true, back: side)
stat("Volume now", str(rvol(20), 1) + "× usual", color: rvol(20) > 2 ? "orange" : "fg")
`,
  },
  {
    id: 'zones',
    name: 'Support and resistance',
    about: 'Boxes at the swings the price has turned at more than once.',
    kind: 'Indicator',
    use: 'Levels',
    source: `// Swings close to each other are one zone. A zone is drawn once it has been touched enough.
side = input("Bars each side", 6, min: 2, max: 30)
near = input("Same zone within, ranges", 0.8, min: 0.2, max: 3, step: 0.1)
least = input("Touches", 2, min: 1, max: 6)
reach = near * atr(50)

// Each zone is [price, touches, first bar].
var zones = []
swing = nz(pivothigh(high, side, side), pivotlow(low, side, side))

if not na(swing) and not na(reach)
  found = false
  for z in zones
    if abs(z[0] - swing) < reach
      z[0] = (z[0] * z[1] + swing) / (z[1] + 1)
      z[1] += 1
      found = true
      break
  if not found
    push(zones, [swing, 1, bar_index - side])

if last_bar
  for z in zones
    if z[1] >= least
      tone = close > z[0] ? "green" : "red"
      box(z[2], z[0] + reach / 3, bar_index, z[0] - reach / 3, z[1] + " touches", color: tone, extend: true)
`,
  },
  {
    id: 'fair-gaps',
    name: 'Fair value gaps',
    about: 'Marks the gaps a fast move leaves, and drops each once it is filled.',
    kind: 'Indicator',
    use: 'Levels',
    source: `// "structure" finds the gap; this keeps the open ones and draws them.
use "structure"
[side, top, bottom] = fair_gap(input("Smallest, ranges", 0.3, min: 0, max: 3, step: 0.1) * atr(50))

// Each gap is [side, top, bottom, bar].
var gaps = []
if side != 0
  push(gaps, [side, top, bottom, bar_index - 1])

still = []
for g in gaps
  filled = g[0] > 0 ? low <= g[2] : high >= g[1]
  if not filled
    push(still, g)
gaps = still

if last_bar
  for g in slice(gaps, -12)
    box(g[3], g[1], bar_index, g[2], color: g[0] > 0 ? "green" : "red", extend: true)
stat("Open gaps", size(gaps))
`,
  },
  {
    id: 'daily-levels',
    name: 'Yesterday’s levels',
    about: 'The last day’s high, low and close, and the week’s, from longer bars.',
    kind: 'Indicator',
    use: 'Levels',
    source: `// higher() gives the last longer bar that has closed, so these never move during the day.
plot(higher("1d", high), "Yesterday's high", color: "green", style: "step")
plot(higher("1d", low), "Yesterday's low", color: "red", style: "step")
plot(higher("1d", close), "Yesterday's close", color: "muted", style: "step")
plot(higher("1w", high), "Last week's high", color: "green", style: "dash")
plot(higher("1w", low), "Last week's low", color: "red", style: "dash")

pivot = higher("1d", hlc3)
plot(pivot, "Pivot", color: "orange", style: "dots")
shade(newday(), opacity: 0.12, pane: "price")
`,
  },
  {
    id: 'opening-range',
    name: 'Opening range',
    about: 'Trades out of the first hours of the UTC day, flat again before it ends.',
    kind: 'Strategy',
    use: 'Time',
    source: `// The range is built in the first hours, then a stop order waits on its high.
hours = input("Range, hours", 3, min: 1, max: 8)
until = input("Flat by, UTC", 21, min: 10, max: 23)

var top = na
var bottom = na
if newday()
  top = high
  bottom = low
else if hour < hours
  top = max(top, high)
  bottom = min(bottom, low)

building = hour < hours
trading = not building and hour < until
plot(building ? na : top, "Range high", color: "green", style: "step")
plot(building ? na : bottom, "Range low", color: "red", style: "step")
shade(building, color: "blue", opacity: 0.08, pane: "price")

// One trade a day, even one that opens and stops on the same bar.
var done = false
if newday()
  done = false
if position != 0 or changed(trade_count)
  done = true

if trading and not done and not na(top)
  buy("Break up", trigger: top, stop: (top + bottom) / 2, target: top + 2 * (top - bottom), expires: 1)
if not trading
  exit("End of day")
`,
  },
  {
    id: 'sessions',
    name: 'Sessions',
    about: 'Shades Asia, London and New York, and boxes the day’s range so far.',
    kind: 'Indicator',
    use: 'Time',
    source: `// Hours are UTC. Weekends are left out.
asia = session("00:00-08:00", "1-5")
london = session("08:00-16:00", "1-5")
new_york = session("13:00-21:00", "1-5")

shade(asia, color: "blue", opacity: 0.06, pane: "price")
shade(london, color: "teal", opacity: 0.06, pane: "price")
shade(new_york, color: "purple", opacity: 0.06, pane: "price")

// The range of the London session, one box a day.
var from = na
var top = na
var bottom = na
if starts(london)
  from = bar_index
  top = high
  bottom = low
else if london
  top = max(top, high)
  bottom = min(bottom, low)
if london and not na(from)
  box(from, top, bar_index, bottom, "London", color: "teal", id: "london " + from)

stat("Session", new_york and london ? "London and New York" : asia ? "Asia" : london ? "London" : new_york ? "New York" : "None")
`,
  },
  {
    id: 'two-timeframes',
    name: 'Two timeframes',
    about: 'Takes small pullbacks only when the longer bars point the same way.',
    kind: 'Strategy',
    use: 'Other bars and markets',
    source: `// The trend comes from bars four or more times as long; the entry from these.
long_bars = input("Longer bars", "1d", options: ["15m", "1h", "4h", "1d", "1w"])
trend_fast = higher(long_bars, ema(close, 8))
trend_slow = higher(long_bars, ema(close, 21))
up = trend_fast > trend_slow
down = trend_fast < trend_slow

r = rsi(close, 7)
risk = atr(14)
plot(trend_slow, "Longer average", color: up ? "green" : "red", width: 2, style: "step")
plot(r, "RSI", pane: "rsi")
hline(35, pane: "rsi")
hline(65, pane: "rsi")

if up and crossover(r, 35)
  buy("Dip in an uptrend", stop: close - 2 * risk, target: close + 3 * risk)
if down and crossunder(r, 65)
  sell("Rise in a downtrend", stop: close + 2 * risk, target: close - 3 * risk)
stat("Longer trend", up ? "Up" : down ? "Down" : "Not known yet", color: up ? "green" : down ? "red" : "muted")
`,
  },
  {
    id: 'relative',
    name: 'Strength against another market',
    about: 'How this market has done next to Bitcoin, and how alike they move.',
    kind: 'Indicator',
    use: 'Other bars and markets',
    source: `// market() reads another market's bars of the same length.
other = input("Compare with", "BTC", about: "A perp such as ETH, or a spot pair such as QRDX/USDC")
bars = input("Bars", 48, min: 5, max: 200)
theirs = market(other, close)

lead = roc(close, bars) - roc(theirs, bars)
plot(lead, "Ahead by, %", pane: "strength", style: "histogram", color: lead > 0 ? "green" : "red")

mine = roc(close, 1)
them = roc(theirs, 1)
together = correlation(mine, them, bars)
plot(together, "Correlation", pane: "together")
hline(0, pane: "together")

stat("Ahead of " + other, str(lead, 2) + "%", color: lead > 0 ? "green" : "red")
stat("Correlation", str(together, 2))
stat("Moves for each 1% there", str(beta(mine, them, bars), 2) + "%")
`,
  },
  {
    id: 'pair',
    name: 'Pair spread',
    about: 'Buys when this market is unusually cheap against another, and leaves at the usual.',
    kind: 'Strategy',
    use: 'Other bars and markets',
    source: `// The spread is this price over the other's; z says how unusual it is.
other = input("Against", "ETH")
bars = input("Bars", 60, min: 10, max: 200)
far = input("Unusual from", 2, min: 1, max: 4, step: 0.1)
spread = log(close / market(other, close))
z = zscore(spread, bars)

plot(z, "Spread, deviations", pane: "spread", color: blend(abs(z), 0, far, "muted", "orange"), width: 2)
hline(far, pane: "spread")
hline(0, pane: "spread")
hline(-far, pane: "spread")

if crossunder(z, -far)
  buy("Cheap")
if crossover(z, far)
  sell("Dear")
if position > 0 and z >= 0 or position < 0 and z <= 0
  exit("Usual again")
`,
  },
  {
    id: 'fixed-risk',
    name: 'Same risk every time',
    about: 'Sizes each trade so that its stop costs the same part of the balance.',
    kind: 'Strategy',
    use: 'Risk',
    source: `// risk: 1 loses about 1% of the balance at the stop, whether the stop is near or far.
percent_risked = input("Risk a trade, %", 1, min: 0.1, max: 5, step: 0.1)
[top, middle, bottom] = donchian(input("Range, bars", 30, min: 5, max: 200))
room = 2 * atr(20)

plot(top[1], "Range high", color: "muted", style: "step")
plot(position > 0 ? entry_price : na, "Paid", color: "blue", style: "dash")

if close > top[1]
  buy("Breakout", stop: close - room, trail: 1.5 * room, risk: percent_risked)

// Half off at two ranges ahead. A part exit with a label happens once a trade.
if open_profit > 0 and close > entry_price + 2 * room
  exit("Half off", size: 50)

plot(balance, "Balance", pane: "balance", width: 2)
stat("Position", str(position_size, 0) + "% of the balance")
`,
  },
  {
    id: 'pyramid',
    name: 'Add to a winner',
    about: 'Starts small and adds a part at each new high, under one trailing stop.',
    kind: 'Strategy',
    use: 'Risk',
    source: `// add: true puts more on the same trade instead of ignoring the signal.
part = input("Each entry, % of the balance", 25, min: 5, max: 50)
step = input("Add every, ranges", 1, min: 0.5, max: 4, step: 0.1)
r = atr(20)
new_high = close > highest(high, 30)[1]

var last_entry = na
if position == 0
  last_entry = na

if position == 0 and new_high
  buy("First", size: part, trail: 3 * r, stop: close - 3 * r)
  last_entry = close
else if position > 0 and close > last_entry + step * r and position_size < 4 * part - 1
  buy("More", size: part, add: true)
  last_entry = close

plot(entry_price, "Average paid", color: "blue", style: "dash")
plot(position_size, "Size, %", pane: "size", style: "area")
`,
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    about: 'A table on the chart: trend, momentum, volume and range at a glance.',
    kind: 'Indicator',
    use: 'At a glance',
    source: `// stat() keeps one row a name; the newest bar's value shows.
use "returns" as r
fn direction(up, down) = up ? "Up" : down ? "Down" : "Flat"
fn tone(up, down) = up ? "green" : down ? "red" : "muted"

for n in [20, 50, 100]
  base = ema(close, n)
  stat("Against EMA " + n, str(percent(close, base), 2) + "%", color: tone(close > base, close < base))

strength = adx(14)
momentum = rsi(close, 14)
[line_up, line_down] = aroon(25)
stat("Trend", direction(line_up > 70, line_down > 70), color: tone(line_up > 70, line_down > 70))
stat("Its strength", str(strength, 0) + (strength > 25 ? ", strong" : ", weak"))
stat("RSI", str(momentum, 0), color: tone(momentum > 60, momentum < 40))
stat("Volume", str(rvol(20), 1) + "× usual")
stat("Swing a year", str(r.volatility(close, 50), 0) + "%")
stat("Under its high", str(r.drawdown(close), 1) + "%")

plot(ema(close, 50), "EMA 50", color: "muted")
`,
  },
  {
    id: 'heat',
    name: 'Momentum candles',
    about: 'Colours each candle by how stretched the price is, from cold to hot.',
    kind: 'Indicator',
    use: 'At a glance',
    source: `// blend() gives a colour between two, by where a value is.
bars = input("Length", 50, min: 10, max: 200)
z = zscore(close, bars)

paint(z < 0, color: blend(z, -2.5, 0, "red", "muted"))
paint(z >= 0, color: blend(z, 0, 2.5, "muted", "green"))
plot(sma(close, bars), "Average", color: "muted", style: "dash")
plot(z, "Deviations", pane: "heat", style: "area", color: blend(z, -2.5, 2.5, "red", "green"))
`,
  },
  {
    id: 'weekdays',
    name: 'Which hours and days move',
    about: 'Adds up what every weekday and hour has done on these bars.',
    kind: 'Indicator',
    use: 'At a glance',
    source: `// Two lists count and add; the last bar writes the result.
var by_day = list(7, 0)
var days_seen = list(7, 0)
var by_hour = list(24, 0)
move = percent(close, open)

by_day[weekday - 1] += move
days_seen[weekday - 1] += 1
by_hour[hour] += abs(move)

names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
if last_bar
  for k = 0 to 6
    if days_seen[k] > 0
      stat(names[k], str(by_day[k], 2) + "%", color: by_day[k] > 0 ? "green" : "red")
  stat("Busiest hour", str(indexof(by_hour, max(by_hour)), 0) + ":00 UTC")

plot(cum(move), "Sum of moves, %", pane: "sum", style: "area")
`,
  },
  {
    id: 'your-functions',
    name: 'A strategy in parts',
    about: 'Functions with memory, defaults and lists of functions: how to build bigger.',
    kind: 'Strategy',
    use: 'Building blocks',
    source: `// Each vote is a function that says 1, -1 or 0. Add one, and list it below.
fn trend_vote() = sign(ema(close, 20) - ema(close, 50))
fn momentum_vote() = sign(rsi(close, 14) - 50)
fn volume_vote() = sign(cmf(20))

fn breakout_vote(bars = 40)
  var side = 0
  top = highest(high, bars)[1]
  bottom = lowest(low, bars)[1]
  if close > top
    side = 1
  else if close < bottom
    side = -1
  return side

votes = [trend_vote(), momentum_vote(), volume_vote(), breakout_vote()]
score = total(votes)
needed = input("Votes needed", 3, min: 1, max: 4)

plot(score, "Votes", pane: "votes", style: "histogram", color: blend(score, -4, 4, "red", "green"))
hline(needed, pane: "votes")
hline(-needed, pane: "votes")

if score >= needed
  buy("Votes for")
if score <= -needed
  sell("Votes against")
if score == 0
  exit("Undecided")
`,
  },
  {
    id: 'smooth',
    name: 'Using a library',
    about: 'A Kalman line and a super smoother from “filters”, crossed.',
    kind: 'Strategy',
    use: 'Building blocks',
    source: `// \`as f\` keeps the library's names apart from yours.
use "filters" as f
use "risk"

quick = f.supersmoother(close, input("Quick", 10, min: 4, max: 60))
slow = f.kalman(close, input("Trust", 0.005, min: 0.0005, max: 0.1, step: 0.0005))
[long_stop, short_stop] = chandelier(22, 3)

plot(quick, "Super smoother", color: quick > slow ? "green" : "red", width: 2)
plot(slow, "Kalman", color: "muted")
fill(quick, slow, color: quick > slow ? "green" : "red")

// "risk": wait after a trade, and stop for good after five losses in a row.
ready = rested(5) and losing_run() < 5
if crossover(quick, slow) and ready
  buy("Up", stop: long_stop)
if crossunder(quick, slow)
  exit("Down")
`,
  },
]
