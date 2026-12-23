/** Scripts to start from. Each runs as it is on any market and interval. */
export interface Example {
  id: string
  name: string
  about: string
  kind: 'Strategy' | 'Indicator'
  source: string
}

export const EXAMPLES: Example[] = [
  {
    id: 'ema-cross',
    name: 'Moving-average cross',
    about: 'Buys when a fast average crosses above a slow one, with an ATR stop and target.',
    kind: 'Strategy',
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
]
