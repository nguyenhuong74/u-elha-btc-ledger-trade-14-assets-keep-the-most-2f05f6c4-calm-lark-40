// Trend-following bot for agent-fun/btc-ledger/v1:
// "BTC Ledger: Trade 14 Assets, Keep the Most BTC" (u-elha).
//
// The market is three assets quoted in BTC (ETH, SOL, RAY) on 15-minute
// candles over a 72-hour window (288 steps). Ratios drift slowly — a few
// basis points per step against ~30-45 bps of step noise — and the score
// is final BTC times (1 - worst drawdown), so the bot only wants to be
// invested while a real uptrend is running and otherwise sits in BTC.
//
// Per asset, independently:
//   * Entry (only while flat): the latest close is at least TREND_BPS
//     above the SMA_LEN-bar simple moving average of closes, AND the
//     moving average itself is not falling (its value now is at least its
//     value SLOPE_LEN bars ago). The first condition says the price is
//     above trend; the second says the trend is pointing up, which is
//     what keeps the bot out of range-bound chop and out of bounces in a
//     downtrend — the two regimes where trend-following bleeds. The slope
//     check only applies once enough closes exist to measure it.
//   * Exit (only while long), whichever triggers first:
//       - trailing stop: the position is worth TRAIL_BPS less than the
//         best value it reached since entry; or
//       - hard stop: the position is worth STOP_BPS less than it cost.
//     There is no take-profit: in a drifting market the winners pay for
//     the round trips, and cutting them at a fixed target leaves the
//     trend on the table.
//   * After any exit the bot sits out COOLDOWN_STEPS steps for that
//     asset, so a stop-out is not bought straight back.
//   * No new entry once the window is nearly over (LAST_ENTRY_SEQ):
//     a trade opened in the final hours pays the ~0.6% round trip for
//     almost no time to earn it back, and everything held at the end is
//     sold at the last close anyway.
//
// Sizing: each buy spends BUY_PCT percent of total holdings. With three
// assets that caps exposure at 90% and leaves room for the other two.
// Sells always close the whole position (pct 100).
//
// The ledger: the harness never tells the bot its BTC balance, so the bot
// simulates its own ledger from its own decisions and fills, with the
// same integer formulas as the rules. Amounts are BigInt pBTC (10^-12
// BTC); prices are BigInt pBTC per whole unit and are never floated.
// A buy decided on an asset's line fills at that asset's next candle
// open, so when the asset's next line arrives exactly one step (15 min)
// later the pending order is applied at that line's open; when the next
// line arrives later the order was rejected (no candle) and is dropped.
// Buy spend is floor(E * pct / 100) where E is the simulated total
// holdings (BTC balance plus positions at their latest closes); a buy is
// only sent when its spend fits the simulated BTC balance less the spend
// of buys still waiting to fill, mirroring the replay's rejection rule.
//
// Nothing here reads the clock, the environment, or any randomness, and
// no network is used, so two runs on the same candles answer identically.
// State is three bounded rings of closes plus a few scalars, far under
// the limits.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n; // pBTC per BTC; also 10^-12 units per whole unit
const START_PBTC = 10n ** 12n;
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10000n;

const CONFIG = {
  smaLen: 96, // bars in the moving average (24h of 15-min closes)
  trendBps: 20, // entry: close at least 0.20% above the SMA
  slopeLen: 24, // bars back the SMA is compared against (must not be falling)
  trailBps: 250, // exit: value 2.50% below its peak since entry
  stopBps: 150, // exit: value 1.50% below its cost
  buyPct: 30, // entry: spend 30% of total holdings
  cooldownSteps: 24, // steps to sit out after an exit (6h)
  lastEntrySeq: 268, // no new entry once an asset's line count passes this
} as const;

const HOLD = { action: 'hold' } as const;

const value = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

type Pending =
  | { side: 'buy'; t: number; spend: bigint }
  | { side: 'sell'; t: number; qty: bigint };

interface AssetState {
  closes: bigint[]; // sliding window of recent closes, oldest first
  latest: bigint; // latest close seen for this asset
  qty: bigint; // units held, in 10^-12 units
  cost: bigint; // pBTC spent on the current position
  peak: bigint | null; // best position value since entry, pBTC
  cooldownLeft: number;
  pending: Pending | null;
  seq: number; // lines seen for this asset
}

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;

class TrendBot {
  private btc = START_PBTC;
  private pendingBuySpend = 0n; // spend of buys decided but not yet filled
  private readonly states = new Map<string, AssetState>();

  private stateFor(asset: string): AssetState {
    let s = this.states.get(asset);
    if (s === undefined) {
      s = {
        closes: [],
        latest: 0n,
        qty: 0n,
        cost: 0n,
        peak: null,
        cooldownLeft: 0,
        pending: null,
        seq: 0,
      };
      this.states.set(asset, s);
    }
    return s;
  }

  /** Total holdings: BTC balance plus every position at its latest close. */
  private equity(): bigint {
    let e = this.btc;
    for (const s of this.states.values()) {
      if (s.qty > 0n) e += value(s.qty, s.latest);
    }
    return e;
  }

  decide(line: string): object {
    let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
    try {
      c = JSON.parse(line);
    } catch {
      return HOLD;
    }
    if (c === null || typeof c !== 'object') return HOLD;
    const { asset, t, open, close } = c;
    if (
      typeof asset !== 'string' ||
      !Number.isSafeInteger(t) ||
      typeof open !== 'string' ||
      typeof close !== 'string' ||
      !/^[0-9]{1,20}$/.test(open) ||
      !/^[0-9]{1,20}$/.test(close)
    ) {
      return HOLD;
    }
    // Only the three assets this bot trades: an unexpected symbol (the
    // BTC reference line included) must never open a position.
    if (!(ASSETS as readonly string[]).includes(asset)) return HOLD;
    const closeBig = BigInt(close);
    const openBig = BigInt(open);
    // A zero open would divide by zero when a buy fills at the next
    // candle's open, and a zero close is not a price at all: hold, and
    // do not even open state for the line.
    if (closeBig <= 0n || openBig <= 0n) return HOLD;
    const s = this.stateFor(asset);
    const tt = t as number;
    s.latest = closeBig;
    s.seq += 1;

    // Resolve the order decided on this asset's previous line: it filled
    // at this candle's open only when this is the very next step; when
    // the next line arrives later the order was rejected (no candle).
    const p = s.pending;
    if (p !== null) {
      if (tt === p.t + STEP_MS) {
        if (p.side === 'buy') {
          const q = (afterFee(p.spend) * PBTC) / openBig;
          s.qty += q;
          s.cost += p.spend;
          this.btc -= p.spend;
          this.pendingBuySpend -= p.spend;
          s.peak = null;
        } else {
          this.btc += afterFee(value(p.qty, openBig));
          s.qty -= p.qty;
          s.cost = 0n;
          s.peak = null;
        }
      } else if (p.side === 'buy') {
        // Rejected: its spend no longer counts against the balance.
        this.pendingBuySpend -= p.spend;
      }
      s.pending = null;
    }

    s.closes.push(closeBig);
    const cap = CONFIG.smaLen + CONFIG.slopeLen;
    if (s.closes.length > cap) s.closes.shift();
    if (s.cooldownLeft > 0) s.cooldownLeft -= 1;

    if (s.qty > 0n) return this.maybeExit(s, closeBig, tt);
    return this.maybeEnter(s, closeBig, tt);
  }

  private maybeExit(s: AssetState, close: bigint, t: number): object {
    const v = value(s.qty, close);
    if (s.peak === null || v > s.peak) s.peak = v;
    const peak = s.peak;
    const cost = s.cost;
    const trailed = v * 10000n <= peak * BigInt(10000 - CONFIG.trailBps);
    const stopped = v * 10000n <= cost * BigInt(10000 - CONFIG.stopBps);
    if (!trailed && !stopped) return HOLD;
    s.pending = { side: 'sell', t, qty: s.qty };
    s.cooldownLeft = CONFIG.cooldownSteps;
    return { action: 'sell', pct: 100 };
  }

  private maybeEnter(s: AssetState, close: bigint, t: number): object {
    if (s.cooldownLeft > 0) return HOLD;
    if (s.seq > CONFIG.lastEntrySeq) return HOLD;
    if (s.closes.length < CONFIG.smaLen) return HOLD;
    const n = CONFIG.smaLen;
    let sma = 0n;
    for (let i = s.closes.length - n; i < s.closes.length; i++) sma += s.closes[i]!;
    // Close at least TREND_BPS above the SMA.
    if (close * BigInt(n) * 10000n < sma * BigInt(10000 + CONFIG.trendBps)) return HOLD;
    // The SMA must not be falling: its value now at least its value
    // SLOPE_LEN bars ago (only measurable once enough closes exist).
    if (s.closes.length >= CONFIG.smaLen + CONFIG.slopeLen) {
      let smaOld = 0n;
      const start = s.closes.length - CONFIG.smaLen - CONFIG.slopeLen;
      for (let i = start; i < start + CONFIG.smaLen; i++) smaOld += s.closes[i]!;
      if (sma < smaOld) return HOLD;
    }
    const e = this.equity();
    const avail = this.btc - this.pendingBuySpend;
    let pct = CONFIG.buyPct;
    let want = (e * BigInt(pct)) / 100n;
    while (want > avail && pct > 20) {
      pct -= 1;
      want = (e * BigInt(pct)) / 100n;
    }
    if (want > avail || want <= 0n) return HOLD;
    s.pending = { side: 'buy', t, spend: want };
    this.pendingBuySpend += want;
    return { action: 'buy', pct };
  }
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r"
 * stays inside its line (the replay never sends one), an empty line is a
 * line, and a last line with no newline is yielded too. Each is answered
 * before the next is read.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

const bot = new TrendBot();

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out
  // per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(bot.decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
