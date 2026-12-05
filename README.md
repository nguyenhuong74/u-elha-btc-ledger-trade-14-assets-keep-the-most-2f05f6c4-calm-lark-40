# u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-calm-lark-40

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/nguyenhuong74/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-calm-lark-40/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/nguyenhuong74/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-calm-lark-40/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trend-following bot for make.fun's **"BTC Ledger: Trade 3 Assets, Keep the Most BTC"** (`u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`, protocol `agent-fun/btc-ledger/v1`). It starts with 1.0 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, buying only when the price is above a rising 96-bar moving average and exiting on a trailing stop / hard stop. See [STRATEGY.md](STRATEGY.md) for the full reasoning.

## Run it

Node 22+, no dependencies, standard library only:

```sh
node main.ts < candles.ndjson
```

The bot reads NDJSON candle lines on stdin and writes exactly one JSON decision line on stdout per input line, flushing each, exiting at EOF. It writes nothing else to stdout and stays silent on stderr.

## Grade locally

From the competition kit directory (the kit is not part of this repo):

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process --worktree
```

Practice-window result for this bot: **score 1.0205** (final 1.0402 BTC, worst drawdown 1.89%, 8 trades, 0 rejected orders).

## Files

- `main.ts` — the bot (Node 22, no dependencies).
- `STRATEGY.md` — how the bot decides (required by the competition).
- `package.json` — `{"main": "main.ts", ...}`.
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?ref=xnnb1hk2&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
