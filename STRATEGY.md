# Strategy

## The market

Three assets quoted in BTC (ETH, SOL, RAY) on 15-minute candles over a
72-hour window (288 steps). The ratios drift slowly — a few basis points
per step against roughly 30–45 bps of step noise — and the score is
**final BTC × (1 − worst drawdown)**. So the bot only wants to be
invested while a real uptrend is running, and otherwise sits in BTC,
which neither gains nor loses.

## Entry (per asset, only while flat)

1. The latest close is at least **20 bps above the 96-bar SMA** of
   closes (24 hours of 15-minute bars). The price is above trend.
2. The SMA itself is **not falling**: its value now is at least its
   value 24 bars ago. The trend is pointing up.

The second condition is what keeps the bot out of the two regimes
where trend-following bleeds: range-bound chop (the SMA wobbles flat)
and bounces inside a downtrend (the SMA is falling). A dip that has
already turned can also pass condition 1, but only when the slow trend
is up — no catching falling knives.

No new entry once an asset's line count passes 268 (the last ~20
steps): a trade opened in the final hours pays the ~0.6% round trip
for almost no time to earn it back, and everything held at the end is
sold at the last close anyway.

## Exit (per asset, only while long)

Whichever triggers first:

- **Trailing stop, 250 bps**: the position is worth 2.50% less than
  the best value it reached since entry.
- **Hard stop, 150 bps**: the position is worth 1.50% less than it
  cost.

There is **no take-profit**. In a drifting market the winners pay for
the round trips, and cutting them at a fixed target leaves the trend
on the table. After any exit the bot sits out **24 steps (6 hours)**
for that asset, so a stop-out is not bought straight back.

## Sizing

Each buy spends **30% of total holdings**. With three assets that
caps exposure at 90% and leaves room for the other two. Sells always
close the whole position (pct 100).

## The ledger

The harness never tells the bot its BTC balance, so the bot simulates
its own ledger from its own decisions and fills, using the same
integer formulas as the rules. All amounts are `BigInt` pBTC
(10⁻¹² BTC); prices are `BigInt` pBTC per whole unit and are never
floated. A buy decided on an asset's line fills at that asset's next
candle open, so when the asset's next line arrives exactly one step
(15 minutes) later the pending order is applied at that line's open;
when the next line arrives later the order was rejected (no candle)
and is dropped. A buy is only sent when its spend
(floor(E × pct / 100)) fits the simulated BTC balance less the spend
of buys still waiting to fill, mirroring the replay's rejection rule.

## Tuning

Thresholds were picked by grading neighbours on the practice window
with the kit's local grader (and an exact offline replica of the
house engine for the wide sweep), choosing plateau values rather
than spikes:

| Parameter | Value |
|---|---|
| SMA length | 96 bars |
| Entry above SMA | 20 bps |
| SMA slope window | 24 bars (must not fall) |
| Trailing stop | 250 bps |
| Hard stop | 150 bps |
| Buy size | 30% of holdings |
| Cooldown after exit | 24 steps |
| Last entry | line 268 of 288 |

Neighbouring values grade nearly identically (SMA 72–96, trend
10–30 bps, trail 250–300 bps, stop 150–200 bps all score within
~0.005 of each other), while the unfiltered variant (no slope
check, short cooldown) scores higher on the practice window but
bleeds badly on choppy or down-trending synthetic windows. The
chosen values trade a little practice score for that robustness:
on the practice window the bot scores **1.0205** (final 1.0402 BTC,
worst drawdown 1.89%, 8 trades); on a time-reversed (down-trending)
practice window it scores 0.976, and on zero-drift random-walk
windows it averages 0.870 versus 0.693 unfiltered — it stays
close to 1.0 BTC when there is no trend to ride instead of
churning itself away.

## Determinism

Nothing reads the clock, the environment, or any randomness, and no
network is used, so two runs on the same candles answer identically.
State is three bounded rings of closes plus a few scalars.
