# Token Launch Radar (token-radar-01)

Static board of protocols where the sealed snapshot **records no token**
(`gecko_id` and `symbol` are null), ranked by an implied value model driven
only by snapshot figures. Wording is deliberate: absence in one snapshot is
not proof that a protocol has no token.

## Run

```sh
node main.ts
# or locally:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Defaults: input `/input/snapshot.json`, output `$MAKEFUN_OUTPUT_DIR` or
`/output`. Node 22+, standard library only.

Output: `board.json`, `dashboard/` (with generated `data.js`),
`screenshots/`, and `dossier.json` built with the official
`vendor/makefun-board.ts` from the kit.

## Model

- Eligible: snapshot records no token; excludes Bridge, Canonical Bridge,
  Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories and
  wrapped/staked/bridged names. Every watchlist protocol is included.
- Implied value = TVL x category multiple x momentum from `change_7d`
  (clamped) x age factor from `listed_at` x chain breadth x scale relative
  to `floor_usd`. No protocol names are hardcoded.
- Each row carries 6 farm steps differentiated by category and chain, with
  cost and time estimates. Estimates only; a token launch is not guaranteed.

## Screenshots

- `screenshots/board.png`, `detail.png` and `filtered.png` (1440x900) show
  the board, the #1 protocol detail and a watchlist + Risk Curators filtered
  view. Their data comes from running `main.ts` against the official sealed
  snapshot (`board.json`: 200 rows, watchlist 40/40, snapshot as of
  2026-11-14). Headless Chromium is blocked on this machine by a WebGL
  domain policy, so the views were drawn with PIL in the dashboard's own
  palette and layout from that generated board data rather than captured
  from a browser.

## License

MIT, see `LICENSE`.

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/1667716658/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/1667716658/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)
