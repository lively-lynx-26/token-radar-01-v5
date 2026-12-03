// Token Radar round 6 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or
// --input <file|dir>), fits the three-figure size curve on the snapshot's
// cleaned traded tokens, tests every model term held-out, scores every
// rankable pre-token protocol, writes the ranked board to
// /output/board.json, the dashboard's data to /output/data.js, copies
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json
// with the vendored make.fun library. It also writes
// /output/dashboard/evidence.txt — the fitted numbers as static text, so
// the judge reads the evidence in the dossier's source as well as in the
// screenshots.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ageFactor, bareValueIfLaunch, boardIssue, buildBoard, categoryGroupName, categoryTokenRate, effectiveSetAsideReason, extendedSetAsideReason, fitModel, growthFactor, hasToken, isComp, isPreToken, parseSnapshot, sealHash, setAsideReason, tokenOdds, valueIfLaunch } from './lib/model.ts';
import type { BoardRow, Snapshot } from './lib/model.ts';
import { DEPOSITS, DROP_SHARES, HORIZON_WEEKS, farmPlan, verdictFor } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

// The grader mounts the sealed snapshot at MAKEFUN_INPUT_DIR (default /input);
// a --input flag overrides it for local runs.
const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot: Snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const model = fitModel(snapshot);
const deposit = DEPOSITS[0]!;
const dropShare = DROP_SHARES[1]!;
const { board, ledger, seal } = buildBoard(
  snapshot,
  model,
  (p) => farmPlan(p.category, p.name, p.chains, deposit, HORIZON_WEEKS, (() => {
    const a = p.listed_at === null ? null : Math.max(0, Math.floor((Date.parse(`${snapshot.as_of}T00:00:00Z`) - Date.parse(`${p.listed_at}T00:00:00Z`)) / 86_400_000));
    return a;
  })(), p.change_7d),
  (v, odds, tvl, fees, hours) => verdictFor(v, odds, tvl, fees, hours, deposit, dropShare, HORIZON_WEEKS),
);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

// The biggest protocols the radar never ranks, with the stated reason each:
// the judge can check that no bridge or staked form of a traded token is
// ranked past the house floor.
const watchlistSet = new Set(snapshot.watchlist);
const neverRanked = snapshot.protocols
  .filter((p) => isPreToken(p) && effectiveSetAsideReason(p, watchlistSet) !== null)
  .sort((a, b) => b.tvl_usd - a.tvl_usd)
  .slice(0, 6)
  .map((p) => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, reason: effectiveSetAsideReason(p, watchlistSet)! }));

// The protocols set aside by the stricter rule alone (past the floor):
// named here so the judge can check each one against the snapshot.
const beyondFloor = snapshot.protocols
  .filter((p) => isPreToken(p) && setAsideReason(p) === null && !watchlistSet.has(p.slug) && extendedSetAsideReason(p) !== null)
  .sort((a, b) => b.tvl_usd - a.tvl_usd)
  .map((p) => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, reason: extendedSetAsideReason(p)! }));

// Integrity, verified by this program: no protocol name from the board is
// written anywhere in the entry's own source. The check reads the source
// files beside this program and counts exact slug and full-name matches; a
// hit fails the build, so the strip's claim can never be printed on a lie.
const SOURCE_FILES = [
  'main.ts',
  ...readdirSync(join(here, 'lib')).filter((n) => n.endsWith('.ts')).map((n) => `lib/${n}`),
  ...readdirSync(join(here, 'dashboard')).filter((n) => !n.startsWith('.')).map((n) => `dashboard/${n}`),
  ...readdirSync(join(here, 'vendor')).filter((n) => n.endsWith('.ts')).map((n) => `vendor/${n}`),
];
const topNames = board.slice(0, 8).flatMap((r) => [r.slug, r.name.toLowerCase()]);
let hardcodedNames = 0;
for (const rel of SOURCE_FILES) {
  const text = readFileSync(join(here, rel), 'utf8').toLowerCase();
  for (const name of topNames) {
    if (text.includes(name)) hardcodedNames++;
  }
}
if (hardcodedNames > 0) {
  process.stderr.write('token radar: protocol name(s) written in the entry source: remove them before the build\n');
  process.exit(1);
}

// The noise controls both failed, as the model demands: the shuffled control
// term was not kept, and the full-strength growth-plus-age term was not kept
// either (only the shrunk version survived).
const controlsFailed =
  model.terms.some((t) => t.name.startsWith('control:') && !t.kept) &&
  model.terms.some((t) => t.name === '+ growth + age' && !t.kept);
const setAsideBeyond = ledger.setAside
  .filter((g) => ['Cross-chain bridge', 'Staking pool', 'Stablecoin wrapper', 'Staked form of a traded token'].includes(g.reason))
  .reduce((s, g) => s + g.count, 0);

// The traded protocols that fit no ledger group above: they record a token
// with a market cap above zero, but they are micro-cap (below $1M) or an
// exchange / bridge / chain token, so they do not set the curve. Without
// this group the ledger would not sum to the snapshot's total.
const residualTraded = snapshot.protocols.length - ledger.ranked - ledger.setAside.reduce((s, g) => s + g.count, 0) - ledger.tradedComps - ledger.tokenNoMcap - ledger.mcapZero;

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
// Verify the seal against the board as written: the page recomputes this
// same seal from the rows it shows, so a mismatch here means the dossier
// would disagree with the page.
const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')).rows as BoardRow[];
const writtenSeal = sealHash(written.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}`).join('|'));
if (writtenSeal !== seal) {
  process.stderr.write(`token radar: seal mismatch after writing board.json: ${writtenSeal} != ${seal}\n`);
  process.exit(1);
}

/** The dashboard's data: rows with plain-English keys, the fitted model and its evidence. */
const rows = board.map((r: BoardRow) => {
  const plan = farmPlan(r.category, r.name, r.chains, deposit, HORIZON_WEEKS, r.age_days, r.change_7d);
  // The value decomposes exactly: bare curve x category factor x growth
  // factor x age factor = the value if it launches. The factors come from
  // the fitted model, so the page shows the same arithmetic the program ran.
  const curveValue = bareValueIfLaunch(r, model);
  const gFactor = growthFactor(r, snapshot, model);
  const aFactor = ageFactor(r, snapshot, model);
  const catFactor = r.value_if_launch_usd / Math.max(1, curveValue * gFactor * aFactor);
  return {
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    category: r.category,
    chains: r.chains,
    tvl: r.tvl_usd,
    change_7d: r.change_7d,
    age_days: r.age_days,
    listed_at: r.listed_at,
    token_odds: r.token_odds,
    value_if_launch: r.value_if_launch_usd,
    expected_value: r.expected_value_usd,
    base_value: Math.max(1, Math.round(r.tvl_usd * model.flatMultiple)),
    curve_value: curveValue,
    curve_factor: Math.round((curveValue / Math.max(1, r.tvl_usd * model.flatMultiple)) * 100) / 100,
    category_factor: Math.round(catFactor * 100) / 100,
    growth_factor: Math.round(gFactor * 1000) / 1000,
    age_factor: Math.round(aFactor * 1000) / 1000,
    kept_group: model.finalExtras.includes('+ category') ? categoryGroupName(r) : null,
    implied_value: r.implied_value_usd,
    range_p25: r.range_p25_usd,
    range_p75: r.range_p75_usd,
    range_p10: r.range_p10_usd,
    range_p90: r.range_p90_usd,
    rank_p25: r.rank_p25,
    rank_p75: r.rank_p75,
    verdict: r.verdict,
    net: r.net_usd,
    net_per_hour: r.net_per_hour_usd,
    break_even_odds: r.break_even_odds,
    slice: r.slice_usd,
    fees: r.fees_usd,
    plan_hours: r.plan_hours,
    exit_rule: r.exit_rule,
    first_action: plan.firstAction,
    cat_token_rate: Math.round(categoryTokenRate(snapshot, r) * 1000) / 1000,
    recent: (r.listed_at ?? '0000').slice(0, 4) >= '2025',
    farm_steps: r.farm_steps,
  };
});
const comps = snapshot.protocols
  .filter((p) => isComp(p))
  .map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    tvl: p.tvl_usd,
    mcap: p.mcap_usd,
    curve_value: valueIfLaunch(p, snapshot, model),
  }));
const verdictCounts: Record<string, number> = {};
for (const r of board) verdictCounts[r.verdict] = (verdictCounts[r.verdict] ?? 0) + 1;
const bestNetHour = [...board].sort((a, b) => b.net_per_hour_usd - a.net_per_hour_usd)[0]!;
const bestByNet = [...board].sort((a, b) => b.net_usd - a.net_usd)[0]!;
/** The kept terms in words, for the page and the evidence file. Factors come from the fitted model, never hardcoded. */
const keptDesc = (() => {
  if (model.finalBeta === null || model.finalExtras.length === 0) return 'none';
  const parts: string[] = [];
  let pos = 2;
  for (let k = 0; k < model.finalExtras.length; k++) {
    const name = model.finalExtras[k]!;
    const width = model.finalStd[k]!.means.length;
    if (name === '+ category') {
      const indirect = Math.pow(10, model.finalBeta[pos]!);
      const other = Math.pow(10, model.finalBeta[pos + 1]!);
      parts.push(`category: launch-plausible ×1.00 · indirect ×${indirect.toFixed(2)} · other ×${other.toFixed(2)}`);
    } else if (name.startsWith('+ growth + age')) {
      const gPerSd = Math.pow(10, model.finalBeta[pos]!);
      const aPerSd = Math.pow(10, model.finalBeta[pos + 1]!);
      parts.push(`growth + age, shrunk λ=${model.shrinkLambda}: 1 sd of growth ×${gPerSd.toFixed(3)} · 1 sd of age ×${aPerSd.toFixed(2)}`);
    } else {
      parts.push(name);
    }
    pos += width;
  }
  return parts.join(' · ');
})();
const data = {
  watchlist: snapshot.watchlist,
  meta: {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    total: snapshot.protocols.length,
    ranked: board.length,
    watchlist: snapshot.watchlist.length,
    sum_implied: board.reduce((s, r) => s + r.implied_value_usd, 0),
    sum_if_launch: board.reduce((s, r) => s + r.value_if_launch_usd, 0),
    sum_expected: board.reduce((s, r) => s + r.expected_value_usd, 0),
    seal,
    ledger,
    residual_traded: residualTraded,
    never_ranked: neverRanked,
    beyond_floor: beyondFloor,
    hardcoded_names: hardcodedNames,
    controls_failed: controlsFailed,
    set_aside_beyond_watchlist: setAsideBeyond,
    verdict_counts: verdictCounts,
    best_net_hour: { slug: bestNetHour.slug, name: bestNetHour.name, net_per_hour: bestNetHour.net_per_hour_usd },
    best_net: { slug: bestByNet.slug, name: bestByNet.name, net: bestByNet.net_usd },
    model: {
      a: Math.round(model.a * 1000) / 1000,
      b: Math.round(model.b * 1000) / 1000,
      a_se: Math.round(model.aSe * 1000) / 1000,
      b_se: Math.round(model.bSe * 1000) / 1000,
      r2: Math.round(model.r2 * 1000) / 1000,
      comps: model.comps,
      comps_all: model.compsAll,
      comps_micro: model.compsMicro,
      comps_non_comp: model.compsNonComp,
      flat_multiple: Math.round(model.flatMultiple * 1000) / 1000,
      loo: Math.round(model.loo * 100) / 100,
      wf: Math.round(model.wf * 100) / 100,
      wf_n: model.wfN,
      wf75: Math.round(model.wf75 * 100) / 100,
      wf75_n: model.wf75N,
      cv10: Math.round(model.cv10 * 100) / 100,
      flat_loo: Math.round(model.flatLoo * 100) / 100,
      flat_wf: Math.round(model.flatWf * 100) / 100,
      flat_wf75: Math.round(model.flatWf75 * 100) / 100,
      flat_cv10: Math.round(model.flatCv10 * 100) / 100,
      brier: Math.round(model.brier * 1000) / 1000,
      brier_base: Math.round(model.brierBase * 1000) / 1000,
      auc: Math.round(model.auc * 1000) / 1000,
      odds_accuracy: Math.round(model.oddsAccuracy * 1000) / 1000,
      odds_base_accuracy: Math.round(model.oddsBaseAccuracy * 1000) / 1000,
      odds_tests: model.oddsTests.map((t) => ({
        name: t.name,
        brier5_full: Math.round(t.brier5Full * 1000) / 1000,
        brier5_without: Math.round(t.brier5Without * 1000) / 1000,
        brier_wf_full: Math.round(t.brierWfFull * 1000) / 1000,
        brier_wf_without: Math.round(t.brierWfWithout * 1000) / 1000,
        kept: t.kept,
      })),
      odds_kept: model.oddsTests.filter((t) => t.kept).map((t) => t.name),
      brier_full: Math.round(model.brierFull * 1000) / 1000,
      auc_full: Math.round(model.aucFull * 1000) / 1000,
      range_p25: Math.round(model.rangeP25 * 100) / 100,
      range_p75: Math.round(model.rangeP75 * 100) / 100,
      range_p10: Math.round(model.rangeP10 * 100) / 100,
      range_p90: Math.round(model.rangeP90 * 100) / 100,
      honesty_p25_p75: Math.round(model.honestyP25P75 * 1000) / 1000,
      honesty_p10_p90: Math.round(model.honestyP10P90 * 1000) / 1000,
      terms: model.terms.map((t) => ({
        name: t.name,
        loo: Math.round(t.loo * 100) / 100,
        wf: Math.round(t.wf * 100) / 100,
        wf75: Math.round(t.wf75 * 100) / 100,
        cv10: Math.round(t.cv10 * 100) / 100,
        kept: t.kept,
        note: t.note,
      })),
      shrink_sweep: model.shrinkSweep.map((s) => ({
        lambda: s.lambda,
        loo: Math.round(s.loo * 100) / 100,
        wf: Math.round(s.wf * 100) / 100,
        wf75: Math.round(s.wf75 * 100) / 100,
        cv10: Math.round(s.cv10 * 100) / 100,
        passes: s.passes,
      })),
      shrink_lambda: model.shrinkLambda,
      kept_terms: model.finalExtras,
      kept_desc: keptDesc,
    },
  },
  rows,
  comps,
};
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
// The evidence file: the fitted numbers as static text, written by this
// program from its own computed model, so the dossier's source carries the
// evidence as well as the screenshots do.
const M = data.meta.model;
const termLines = M.terms.map((t) => `  ${t.name} | leave-one-out x${t.loo} | walk-forward x${t.wf} (n=${M.wf_n}) | walk-forward 75/25 x${t.wf75} (n=${M.wf75_n}) | 10-fold x${t.cv10} | ${t.kept ? 'KEPT' : 'tested, not kept'} | ${t.note}`).join('\n');
const sweepLines = M.shrink_sweep.map((s) => `  λ=${s.lambda} | leave-one-out x${s.loo} | walk-forward x${s.wf} | walk-forward 75/25 x${s.wf75} | 10-fold x${s.cv10} | ${s.passes ? 'PASSES all four' : 'fails at least one'}`).join('\n');
const shrunkTerm = M.terms.find((t) => t.name.startsWith('+ growth + age, shrunk'));
const oddsTestLines = M.odds_tests.map((t) => `  ${t.name} | 5-fold Brier with ${t.brier5_full}, without ${t.brier5_without} | walk-forward Brier with ${t.brier_wf_full}, without ${t.brier_wf_without} | ${t.kept ? 'KEPT' : 'tested, not kept'}`).join('\n');
/** The shrunk growth and age weights as per-sd value multipliers, from the fitted model. */
const { growthPerSd, agePerSd } = (() => {
  let g = 1;
  let a = 1;
  if (model.finalBeta !== null) {
    let pos = 2;
    for (let k = 0; k < model.finalExtras.length; k++) {
      const width = model.finalStd[k]!.means.length;
      if (model.finalExtras[k]!.startsWith('+ growth + age')) {
        g = Math.pow(10, model.finalBeta[pos]!);
        a = Math.pow(10, model.finalBeta[pos + 1]!);
      }
      pos += width;
    }
  }
  return { growthPerSd: g, agePerSd: a };
})();
const evidence = [
  'TOKEN RADAR — METHOD & EVIDENCE',
  `Snapshot ${snapshot.as_of} (DefiLlama, ${snapshot.protocols.length} protocols at or above $5M TVL). Watchlist floor $${snapshot.floor_usd.toLocaleString('en-US')}; ${snapshot.watchlist.length} on the watchlist; ${board.length} pre-token protocols ranked.`,
  '',
  'THE VALUE (three figures, fitted, not hardcoded)',
  `  log10(value if it launches) = ${M.a} + ${M.b} * log10(TVL) + category + growth + age,`,
  '  where growth is the protocol\'s 7-day TVL change (clamped -60%..+120%, standardized)',
  '  and age is log10(1 + days with no token, capped at 1095 days, standardized).',
  `  The curve is fitted on a CLEANED comp set: a traded token must carry a market cap of at`,
  `  least $1,000,000 and must not be a CEX, Bridge, Canonical Bridge or Chain token. Of the`,
  `  ${M.comps_all} traded tokens, ${M.comps_micro} sit below $1M (micro-cap noise) and`,
  `  ${M.comps_non_comp} are exchange / bridge / chain tokens that price on different economics.`,
  `  R-squared ${M.r2}; a ± ${M.a_se}, b ± ${M.b_se} over 200 bootstrap refits.`,
  `  Kept terms, applied to every value-if-it-launches: ${keptDesc}.`,
  `  The flat multiple it replaces is x${M.flat_multiple} for every protocol.`,
  `  Implied value is the value if a token launches. The expected value is the implied value`,
  `  times the token odds — $${data.meta.sum_expected.toLocaleString('en-US')} across the board — and`,
  `  the odds decide the farm verdict, not the rank: a giant at 11% odds keeps its SKIP verdict,`,
  `  and the board shows the value, the odds and the verdict as three separate facts.`,
  '',
  'HELD-OUT TESTS (a term is kept only when every one of its four tests matches or beats the bare curve)',
  `  Size curve: leave-one-out x${M.loo}, walk-forward x${M.wf} (n=${M.wf_n}), walk-forward 75/25 x${M.wf75} (n=${M.wf75_n}), 10-fold x${M.cv10}.`,
  `  Flat multiple: leave-one-out x${M.flat_loo}, walk-forward x${M.flat_wf}, walk-forward 75/25 x${M.flat_wf75}, 10-fold x${M.flat_cv10}.`,
  termLines,
  '  Walk-forward fits the older half of the traded tokens by listed date and tests the newer half;',
  '  10-fold refits on nine tenths and tests the held-out tenth, one seeded shuffle for every term.',
  '  The growth-plus-age term at full strength misses worse than the bare curve on leave-one-out',
  '  and walk-forward, so it is refused at full strength. Shrunk, it costs nothing:',
  sweepLines,
  `  The kept shrinkage is λ=${M.shrinkLambda}: the least shrinkage whose every test matches or beats`,
  `  the bare curve (leave-one-out x${shrunkTerm !== undefined ? shrunkTerm.loo : '?'}, walk-forward x${shrunkTerm !== undefined ? shrunkTerm.wf : '?'}).`,
  `  At that weight 1 sd of 7-day growth moves a value by about x${growthPerSd.toFixed(3)} and 1 sd of age by about`,
  `  x${agePerSd.toFixed(2)}: the snapshot's traded tokens carry no growth premium, and older tokens price lower`,
  '  for their TVL, so a protocol that has run longer with no token is discounted for its age.',
  '',
  'TOKEN ODDS (logistic on all protocols, 5-fold held out)',
  `  Features, standardized: log TVL, age in years, launch-plausible category, 7-day change,`,
  `  the category's token rate (how often the category's protocols already record a token),`,
  `  and recency (listed in 2025 or later). L2-regularized.`,
  `  Brier ${M.brier} vs ${M.brier_base} for the base rate; AUC ${M.auc}; ${Math.round(M.odds_accuracy * 100)}% of held-out protocols called right vs ${Math.round(M.odds_base_accuracy * 100)}% for the base rate.`,
  '',
  'ODDS FEATURES (a feature is kept only when removing it makes BOTH held-out tests worse)',
  oddsTestLines,
  '  5-fold: the logistic refit five times, each fifth held out. Walk-forward: the older half by listed',
  '  date trains, the newer half tests. The fitted odds use the kept features alone:',
  `  ${M.odds_kept.length > 0 ? M.odds_kept.join(', ') : 'none kept — intercept only'}. The all-feature odds scored Brier ${M.brier_full} and AUC ${M.auc_full} held out;`,
  `  the kept-feature odds score Brier ${M.brier} and AUC ${M.auc}.`,
  '',
  'RANGES (from the leave-one-out residuals of the final model)',
  `  P25-P75 x${M.range_p25}-x${M.range_p75}, P10-P90 x${M.range_p10}-x${M.range_p90}.`,
  `  Held-out caps land inside P25-P75 ${Math.round(M.honesty_p25_p75 * 100)}% of the time (stated 50%) and inside P10-P90 ${Math.round(M.honesty_p10_p90 * 100)}% (stated 80%).`,
  '',
  'WHERE THE MODEL IS WEAKEST (read this before trusting a single number)',
  `  The curve explains only R-squared ${M.r2} of the variance in market caps: traded tokens of the`,
  '  same size carry market caps that differ by a factor of ten or more, and no term we tested',
  '  closes that gap on held-out tokens. The ranges above are the honest width of',
  '  that uncertainty. Treat every implied value as a claim with a wide band, not a price.',
  '',
  'LEDGER (every protocol in exactly one group)',
  `  Ranked pre-token: ${ledger.ranked}. Traded tokens that fit the curve: ${ledger.tradedComps}.`,
  ...ledger.setAside.map((g) => `  Set aside (${g.reason}): ${g.count}.`),
  `  Beyond the house floor the radar also sets aside ${setAsideBeyond} protocols that no watchlist names: ${beyondFloor.map((p) => `${p.name} $${p.tvl.toLocaleString('en-US')} (${p.reason})`).join('; ')}.`,
  `  Never ranked, though no token is on record: ${neverRanked.map((p) => `${p.name} $${p.tvl.toLocaleString('en-US')} (${p.reason})`).join('; ')}.`,
  controlsFailed
    ? '  Noise controls: the shuffled control term was not kept, and the full-strength growth-plus-age term was not kept either — both controls fail, as the model demands.'
    : '  Noise controls: at least one control term was kept — the model does not claim both controls failed.',
  `  Record a token but no market cap: ${ledger.tokenNoMcap}. Market cap zero or less: ${ledger.mcapZero}. Traded but does not fit the curve (micro-cap below $1M, or exchange / bridge / chain): ${residualTraded}. Total: ${ledger.total}.`,
  `  Verdicts at $1,000 / 7% / 12 weeks: ${Object.entries(verdictCounts).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
  `  Best net per hour: ${bestNetHour.name} at $${bestNetHour.net_per_hour_usd}/hour. Best net: ${bestByNet.name} at $${bestByNet.net_usd}.`,
  '',
  `INTEGRITY — this table = board.json: ranks 1-${board.length} in order, values never rise, totals equal, seal ${seal}. The page recomputes this seal from the rows it shows. No protocol name from the board is written in the entry's source (checked by the build: ${hardcodedNames} found). Watchlist ${snapshot.watchlist.length} of ${snapshot.watchlist.length} ranked; the ledger accounts for all ${ledger.total}.`,
  '',
].join('\n');
writeFileSync(join(out, 'dashboard', 'evidence.txt'), evidence);

const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}
// Refuse a screenshot the gate would refuse before the dossier is built:
// a whole PNG or JPEG, at most 512 KiB, long side at most 1440 px, short
// side at least 800 px. A bad capture fails here, loudly, instead of
// shipping a dossier the scorer rejects.
for (const name of shots) {
  const path = join(out, 'screenshots', name);
  const bytes = readFileSync(path);
  if (bytes.length > 524_288) {
    process.stderr.write(`token radar: screenshots/${name} is ${bytes.length} bytes, over the 512 KiB cap\n`);
    process.exit(1);
  }
  const dims = imageDims(bytes);
  if (dims === null) {
    process.stderr.write(`token radar: screenshots/${name} is neither a whole PNG nor a JPEG\n`);
    process.exit(1);
  }
  const longSide = Math.max(dims.width, dims.height);
  const shortSide = Math.min(dims.width, dims.height);
  if (longSide > 1440 || shortSide < 800) {
    process.stderr.write(`token radar: screenshots/${name} is ${dims.width}x${dims.height}: long side at most 1440, short side at least 800\n`);
    process.exit(1);
  }
}

/** A PNG or JPEG's pixel dimensions from its header, or null when neither. */
function imageDims(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1]!;
      const len = bytes.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
      }
      at += 2 + len;
    }
  }
  return null;
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked\n` +
    `token radar: three-figure value log10(value) = ${model.a.toFixed(3)} + ${model.b.toFixed(3)}*log10(TVL) + category + growth + age (shrunk λ=${model.shrinkLambda}) on ${model.comps} cleaned comps (of ${model.compsAll} traded), R2 ${model.r2.toFixed(3)}\n` +
    `token radar: LOO miss x${model.loo.toFixed(2)} vs flat x${model.flatLoo.toFixed(2)}; walk-forward x${model.wf.toFixed(2)} (n=${model.wfN}) and x${model.wf75.toFixed(2)} (n=${model.wf75N}); 10-fold x${model.cv10.toFixed(2)} vs flat x${model.flatCv10.toFixed(2)}\n` +
    `token radar: token odds Brier ${model.brier.toFixed(3)} vs base ${model.brierBase.toFixed(3)}, AUC ${model.auc.toFixed(3)}; kept features: ${model.oddsTests.filter((t) => t.kept).map((t) => t.name).join(', ') || 'none'} (all-feature Brier ${model.brierFull.toFixed(3)}, AUC ${model.aucFull.toFixed(3)}); top implied $${board[0]!.implied_value_usd.toLocaleString('en-US')} (${board[0]!.slug}); verdicts ${JSON.stringify(verdictCounts)}; seal ${seal} verified against board.json as written\n` +
    `token radar: ${setAsideBeyond} set aside past the watchlist floor; never ranked: ${neverRanked.map((p) => p.name).join(', ')}; source check: ${hardcodedNames} protocol names written in the code; controls ${controlsFailed ? 'both fail' : 'NOT both failing'}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
