/**
 * Libraries that come with QRDX Script, written in it. `use "filters"` makes their functions the
 * script's own; `use "filters" as f` keeps them behind a name, as f.kalman(close). A trader's own scripts
 * can be used the same way, by their names, and come before these.
 */
export interface Library {
  /** As `use` names it: lower case. */
  name: string
  about: string
  source: string
}

export const LIBRARIES: Library[] = [
  {
    name: 'filters',
    about: 'Smoother lines with less lag, from signal processing.',
    source: `// Filters from signal processing. Each keeps what it needs from bar to bar.

// Ehlers' super smoother: an average that drops the ripple shorter than \`bars\`.
fn supersmoother(x, bars = 10)
  a = exp(-1.414 * pi / bars)
  c2 = 2 * a * cos(1.414 * pi / bars)
  c3 = -a * a
  y = (1 - c2 - c3) * (x + nz(x[1], x)) / 2 + c2 * nz(y[1], x) + c3 * nz(y[2], x)
  return y

// What is left when moves longer than \`bars\` are taken out.
fn highpass(x, bars = 48)
  w = 0.707 * 2 * pi / bars
  a = (cos(w) + sin(w) - 1) / cos(w)
  y = pow(1 - a / 2, 2) * (x - 2 * nz(x[1], x) + nz(x[2], x)) + 2 * (1 - a) * nz(y[1], 0) - pow(1 - a, 2) * nz(y[2], 0)
  return y

// Only the moves between the two lengths: the swing, without trend or noise.
fn bandpass(x, short = 10, long = 48) = supersmoother(highpass(x, long), short)

// A one-line Kalman filter. A smaller \`trust\` follows the price less.
fn kalman(x, trust = 0.02)
  var y = na
  var doubt = 1
  doubt += trust
  gain = doubt / (doubt + 1)
  y = na(y) ? x : y + gain * (x - y)
  doubt *= 1 - gain
  return y

// Ehlers' Laguerre RSI, 0 to 100: quick, and it stays at the ends in a trend.
fn laguerre_rsi(x, gamma = 0.7)
  var a = x
  var b = x
  var c = x
  var d = x
  [a1, b1, c1] = [a, b, c]
  a = (1 - gamma) * x + gamma * a
  b = -gamma * a + a1 + gamma * b
  c = -gamma * b + b1 + gamma * c
  d = -gamma * c + c1 + gamma * d
  up = max(a - b, 0) + max(b - c, 0) + max(c - d, 0)
  down = max(b - a, 0) + max(c - b, 0) + max(d - c, 0)
  return up + down == 0 ? 50 : 100 * up / (up + down)
`,
  },
  {
    name: 'structure',
    about: 'Swings, their trend, price gaps and levels.',
    source: `// Market structure: where the price turned, and what that says.

// The last confirmed swing high and low. Each is known \`right\` bars after it happened.
fn swings(left = 5, right = 5)
  h = pivothigh(high, left, right)
  l = pivotlow(low, left, right)
  return [valuewhen(not na(h), h), valuewhen(not na(l), l)]

// 1 after the close breaks the last swing high, -1 after it breaks the last swing low.
fn swing_trend(left = 5, right = 5)
  var side = 0
  [top, bottom] = swings(left, right)
  if close > top
    side = 1
  else if close < bottom
    side = -1
  return side

// A gap three bars leave behind when the middle one moved too fast for the others to meet:
// [side, top, bottom], where side is 1, -1 or 0.
fn fair_gap(least = 0)
  up = low - high[2]
  down = low[2] - high
  if up > least
    return [1, low, high[2]]
  if down > least
    return [-1, low[2], high]
  return [0, na, na]

// The last \`keep\` swing prices, newest last.
fn levels(left = 10, right = 10, keep = 6)
  var found = []
  p = nz(pivothigh(high, left, right), pivotlow(low, left, right))
  if not na(p)
    push(found, p)
    if size(found) > keep
      shift(found)
  return found
`,
  },
  {
    name: 'oscillators',
    about: 'WaveTrend, squeeze momentum, Connors RSI and more.',
    source: `// Well-known oscillators made from the built-in ones.

// WaveTrend: [fast, slow]. Past 60 or -60 is stretched.
fn wavetrend(channel = 10, average = 21)
  base = ema(hlc3, channel)
  away = ema(abs(hlc3 - base), channel)
  fast = ema(away == 0 ? 0 : (hlc3 - base) / (0.015 * away), average)
  return [fast, sma(fast, 4)]

// [squeezed, momentum]: squeezed while the Bollinger bands are inside the Keltner channel.
fn squeeze_momentum(bars = 20, bands = 2, channel = 1.5)
  [bu, bm, bl] = bb(close, bars, bands)
  [ku, km, kl] = keltner(close, bars, channel)
  [du, dm, dl] = donchian(bars)
  return [bu < ku and bl > kl, linreg(close - (dm + bm) / 2, bars)]

// Connors RSI: a short RSI, the RSI of the run of up or down bars, and how rare today's move is.
fn connors_rsi(short = 3, run = 2, look = 100)
  var streak = 0
  move = sign(change(close))
  streak = move == 0 or na(move) ? 0 : move == sign(streak) ? streak + move : move
  return (rsi(close, short) + rsi(streak, run) + percentrank(roc(close, 1), look)) / 3

// Elder's impulse: 1 when trend and momentum both rise, -1 when both fall, else 0.
fn impulse(bars = 13)
  e = ema(close, bars)
  [line, signal, hist] = macd(close, 12, 26, 9)
  return e > e[1] and hist > hist[1] ? 1 : e < e[1] and hist < hist[1] ? -1 : 0
`,
  },
  {
    name: 'risk',
    about: 'Stops, sizes and pauses for a tested strategy.',
    source: `// How much, how far, and when to sit out.

// Chandelier exit: [stop for a long, stop for a short].
fn chandelier(bars = 22, mult = 3)
  a = mult * atr(bars)
  return [highest(high, bars) - a, lowest(low, bars) + a]

// A size, in percent of the balance, that aims for the same swing a day whatever the market does.
fn steady_size(percent_a_day = 2, bars = 50, most = 100)
  moves = stdev(roc(close, 1), bars) * sqrt(86400 / max(interval, 1))
  return moves > 0 ? min(most, 100 * percent_a_day / moves) : na

// How far the open trade is, in multiples of what it risked. \`stop\` is its stop when it opened.
fn r_multiple(stop)
  var risked = na
  if na(bars_held)
    risked = na
  else if na(risked)
    risked = abs(entry_price - stop)
  return na(risked) or risked == 0 ? na : (close - entry_price) * position / risked

// Losing trades in a row, up to now.
fn losing_run()
  var n = 0
  if changed(trade_count)
    n = last_result > 0 ? 0 : n + 1
  return n

// False for \`bars\` bars after a trade ends.
fn rested(bars = 10) = nz(barssince(position != 0), 1000) >= bars
`,
  },
  {
    name: 'returns',
    about: 'Volatility, drawdown and other figures of a price.',
    source: `// Figures of a price as an investment. Yearly ones use 365 days, as this market has no weekend.

fn log_return(x, bars = 1) = log(x / x[bars])

// How much it swings, percent a year.
fn volatility(x, bars = 30) = 100 * stdev(log_return(x), bars) * sqrt(31536000 / max(interval, 1))

// How far x is under its highest so far, percent. Never above 0.
fn drawdown(x)
  var top = x
  top = max(nz(top, x), x)
  return percent(x, top)

// Yearly return over yearly swing, for the last bars.
fn sharpe(x, bars = 100)
  r = log_return(x)
  s = stdev(r, bars)
  return s > 0 ? sma(r, bars) / s * sqrt(31536000 / max(interval, 1)) : na

// Whether moves carry on (above 0) or are taken back (below 0).
fn persistence(x, bars = 50)
  r = log_return(x)
  return correlation(r, r[1], bars)
`,
  },
]
