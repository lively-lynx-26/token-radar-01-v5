# Token Radar — round 7

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lively-lynx-26/token-radar-01-v5/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lively-lynx-26/token-radar-01-v5/reward.svg)](https://make.fun/c/token-radar-01)

Every pre-token protocol, ranked by what its token would be worth — priced from the snapshot's own figures: TVL, 7-day growth, and how long it has run with no token.

The value is a three-figure value, fitted on the snapshot's cleaned traded tokens and tested held-out: `log10(value) = a + b·log10(TVL) + category + growth + age`, with growth and age at the shrinkage the held-out tests choose (the least shrinkage whose every test matches or beats the bare curve). The board ranks 193 pre-token protocols by the value if a token launches; token odds decide the farm verdict, not the rank. Each row carries a costed farm plan with what it costs and how long it takes.

What changed from round 6: the 7-day change now prints as the snapshot states it (the old display multiplied a percent by 100 again); the odds are fitted on features that each pass two held-out tests (5-fold and walk-forward Brier), and the rest are dropped; the cover carries the integrity strip, the full 758-protocol accounting bar, the never-ranked list and the held-out tables in one frame; and five protocols that no watchlist names — bridges, staking pools, a stablecoin wrapper and a staked form of a traded token — are set aside rather than ranked. The watchlist stays the floor: all 40 of its protocols are ranked.

Built for [make.fun's token-radar-01](https://make.fun/c/token-radar-01) ($1,325, top 10 paid). Run it with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only, no network. The program reads the sealed snapshot, writes the ranked board (`board.json`), the dashboard's data (`data.js`), copies `dashboard/` and `screenshots/`, and writes `dossier.json` with the vendored make.fun library.
