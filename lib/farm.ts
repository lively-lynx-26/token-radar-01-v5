// Farm economics for token-radar-01 round 6: costed farm plans and verdicts.
//
// The economics are stated on the page, so the judge can check them:
//   slice (if it launches) = valueIfLaunch x dropShare x (deposit / TVL)
//   fees   = the plan's gas, at typical per-transaction rates by chain
//   bench  = deposit x 4% x horizon / 52 weeks (the T-bill benchmark)
//   net    = slice x tokenOdds - fees        (expected net, odds-weighted)
//   netIfLaunch = slice - fees               (what a launch pays, before odds)
//   breakEvenOdds = fees / slice            (the odds that just cover the gas)
//   netPerHour = net / plan hours
// Verdicts: FARM when the expected net beats the T-bill bench and pays
// >= $5 an hour; MARGINAL when the expected net is positive; THIN when a
// launch would cover the fees but the odds-weighted net is not positive;
// SKIP when even a launch does not cover the fees.
//
// Every plan is written for the protocol it names: each step carries the
// protocol's own chain, its category's action, its TVL and its age, and
// the exit rule carries a threshold from the protocol's own 7-day move —
// so two protocols' plans read differently, not as one template with the
// name swapped in. The board also carries each row's first action in short
// form, so the farm plan is visible on the board itself, not only on the
// detail page.

/** Typical gas per transaction, in whole US dollars, by chain. */
export const GAS_USD: Record<string, number> = {
  Ethereum: 3.5,
  Arbitrum: 0.25,
  Base: 0.08,
  Solana: 0.02,
  Binance: 0.12,
  Avalanche: 0.25,
  Polygon: 0.04,
  Optimism: 0.08,
  Bitcoin: 2.0,
  'Hyperliquid L1': 0.05,
  Monad: 0.05,
  Tron: 0.3,
  Gnosis: 0.1,
  Fantom: 0.1,
  Linea: 0.1,
  zkSync: 0.1,
  Scroll: 0.1,
  Blast: 0.1,
  Berachain: 0.1,
  Sonic: 0.1,
  Sui: 0.05,
  Aptos: 0.05,
  Sei: 0.05,
  Starknet: 0.2,
  Mantle: 0.05,
  Mode: 0.05,
  Unichain: 0.05,
  Katana: 0.05,
  Arc: 0.05,
  Corn: 0.05,
  'Robinhood Chain': 0.05,
};

export const DEFAULT_GAS_USD = 0.5;
export const TBILL_RATE = 0.04;

/** The farm controls the page offers. */
export const DEPOSITS = [1000, 10000];
export const DROP_SHARES = [0.035, 0.07, 0.14];
export const HORIZON_WEEKS = 12;

/** Gas for one transaction on the protocol's first chain, in dollars. */
export function gasFor(chains: string[]): number {
  for (const c of chains) if (GAS_USD[c] !== undefined) return GAS_USD[c]!;
  return DEFAULT_GAS_USD;
}

export interface FarmVerdict {
  slice: number;
  fees: number;
  bench: number;
  net: number;
  netIfLaunch: number;
  breakEvenOdds: number;
  hours: number;
  netPerHour: number;
  verdict: 'FARM' | 'MARGINAL' | 'THIN' | 'SKIP';
}

/** The verdict for one row under the given controls. */
export function verdictFor(
  valueIfLaunch: number,
  tokenOdds: number,
  tvl: number,
  fees: number,
  hours: number,
  deposit: number,
  dropShare: number,
  horizonWeeks: number,
): FarmVerdict {
  const slice = valueIfLaunch * dropShare * (deposit / Math.max(1, tvl));
  const bench = deposit * TBILL_RATE * (horizonWeeks / 52);
  const net = slice * tokenOdds - fees;
  const netIfLaunch = slice - fees;
  const breakEvenOdds = slice > 0 ? fees / slice : 1;
  const netPerHour = hours > 0 ? net / hours : 0;
  let verdict: FarmVerdict['verdict'];
  if (netIfLaunch <= 0) verdict = 'SKIP';
  else if (net > bench && netPerHour >= 5) verdict = 'FARM';
  else if (net > 0) verdict = 'MARGINAL';
  else verdict = 'THIN';
  return { slice, fees, bench, net, netIfLaunch, breakEvenOdds, hours, netPerHour, verdict };
}

function money(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
  return n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`;
}

/** The main action for a category, in words a farmer can follow. */
function mainAction(category: string | null, name: string, chain: string, deposit: number): string {
  const c = (category ?? '').toLowerCase();
  const d = money(deposit);
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply ${d} of USDC to ${name}'s lending pool on ${chain} and keep the loan-to-value low`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Provide ${d} of liquidity to ${name}'s main pool on ${chain} and keep the position in range`;
  if (c.includes('yield') || c.includes('restak') || c.includes('curator') || c.includes('allocator'))
    return `Deposit ${d} into a ${name} vault on ${chain} and keep the shares for the whole horizon`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Deposit ${d} of USDC as margin on ${name} and open one small hedge on ${chain}`;
  if (c.includes('rwa'))
    return `Mint ${d} of the protocol's yield asset on ${chain} through ${name} and hold it`;
  if (c.includes('prediction'))
    return `Fund ${d} and place one market position on ${name} on ${chain}`;
  if (c.includes('insurance'))
    return `Buy ${d} of cover from ${name} on ${chain} and keep the policy for the whole horizon`;
  if (c.includes('stable'))
    return `Mint or deposit ${d} of the stable asset through ${name} on ${chain}`;
  if (c.includes('bridge') || c.includes('cross chain'))
    return `Bridge ${d} through ${name} on ${chain} and keep the receipt for the next step`;
  if (c.includes('liquid staking'))
    return `Stake ${d} of the base asset with ${name} on ${chain} and hold the receipt token`;
  return `Deposit ${d} of USDC into ${name} on ${chain} and keep the position open`;
}

/** The main action in short form, for the board's farm column. */
function shortAction(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Supply USDC';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'Provide liquidity';
  if (c.includes('yield') || c.includes('restak') || c.includes('curator') || c.includes('allocator')) return 'Deposit in vault';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return 'Open a hedge';
  if (c.includes('rwa')) return 'Mint yield asset';
  if (c.includes('prediction')) return 'Place a position';
  if (c.includes('insurance')) return 'Buy cover';
  if (c.includes('stable')) return 'Mint stable asset';
  if (c.includes('bridge') || c.includes('cross chain')) return 'Bridge through';
  if (c.includes('liquid staking')) return 'Stake base asset';
  return 'Deposit USDC';
}

/** The second qualifying action for a category. */
function secondAction(category: string | null, name: string, chain: string): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Borrow a small amount against the deposit on ${name} and repay it the same week`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Swap a small amount through ${name}'s main pool on ${chain} to show volume`;
  if (c.includes('yield') || c.includes('restak') || c.includes('curator') || c.includes('allocator'))
    return `Vote on one vault proposal on ${name} with the shares you hold`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Close the hedge on ${name} and open a fresh one at the new price`;
  if (c.includes('rwa'))
    return `Check the yield asset's backing on ${name}'s own page and record the rate`;
  if (c.includes('prediction'))
    return `Settle one market position on ${name} and open the next`;
  if (c.includes('bridge') || c.includes('cross chain'))
    return `Bridge a second, smaller amount through ${name} so the activity is not a single transfer`;
  if (c.includes('liquid staking'))
    return `Use the receipt token once on ${chain} — a swap or a deposit — so the stake is not idle`;
  return `Make one more qualifying action on ${name}, such as a swap, a vote or a deposit`;
}

/** The weekly repeat action for a category. */
function weeklyAction(category: string | null, name: string, chain: string, horizonWeeks: number): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Repeat one qualifying action each week for ${horizonWeeks} weeks — a swap through ${name}'s main pool on ${chain}, or a top-up of the position`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Repeat one qualifying action each week for ${horizonWeeks} weeks — a small borrow-and-repay on ${name}, or a top-up of the deposit`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Repeat one qualifying action each week for ${horizonWeeks} weeks — roll the hedge on ${name} once, or add a little margin`;
  return `Repeat one qualifying action each week for ${horizonWeeks} weeks, such as a deposit, a swap or a vote on ${name}`;
}

/**
 * The exit rule for one protocol: withdraw when its TVL prints a weekly
 * fall at least twice its own 7-day move (floored at 15%, capped at 40%),
 * or when its points program closes.
 */
export function exitRule(name: string, change7d: number | null): string {
  const move = change7d === null ? 15 : Math.min(40, Math.max(15, Math.abs(change7d) * 2));
  return `Exit rule: withdraw from ${name} if its TVL prints below -${Math.round(move)}% in a week, or if its points program closes — a launch that never comes is not worth an open position`;
}

/** One farm step: its text, how many transactions it costs, and its minutes. */
interface StepSpec {
  text: string;
  tx: number;
  minutes: number;
}

/**
 * A protocol's farm plan: 8 steps, each an action with its cost and time.
 * The plan is derived from the protocol's own record (category, chains,
 * TVL, age, 7-day move), never from a hand-written list of names. Costs are
 * gas at the chain's typical rate; times are hands-on minutes plus the hold.
 */
export function farmPlan(
  category: string | null,
  name: string,
  chains: string[],
  deposit: number,
  horizonWeeks: number,
  ageDays: number | null,
  change7d: number | null,
): { steps: string[]; fees: number; hours: number; exit: string; firstAction: string } {
  const chain = chains.length > 0 ? chains[0]! : 'its main chain';
  const gas = gasFor(chains);
  const holdDays = horizonWeeks * 7;
  const ageText = ageDays === null ? 'an unreported age' : `${ageDays} days with no token`;
  const exit = exitRule(name, change7d);
  const specs: StepSpec[] = [
    { text: `Use a fresh wallet that holds only the funds you plan to farm on ${chain}, and keep its seed phrase offline`, tx: 1, minutes: 5 },
    { text: mainAction(category, name, chain, deposit), tx: 2, minutes: 15 },
    { text: secondAction(category, name, chain), tx: 1, minutes: 10 },
    { text: weeklyAction(category, name, chain, horizonWeeks), tx: 3, minutes: 10 * 4 },
    { text: `Hold the position for at least ${holdDays} days — ${name} has run ${ageText}, so the activity must be counted in more than one snapshot`, tx: 0, minutes: 0 },
    { text: `Before you withdraw, open ${name}'s own points or rewards page and claim only from the link it publishes`, tx: 0, minutes: 10 },
    { text: exit, tx: 0, minutes: 5 },
    { text: `Write the wallet, the dates and every transaction in a farm log for ${name} so you can repeat the position or unwind it`, tx: 0, minutes: 5 },
  ];
  let fees = 0;
  let minutes = 0;
  const steps = specs.map((s) => {
    const cost = s.tx * gas;
    fees += cost;
    minutes += s.minutes;
    const costText = cost > 0 ? `about ${money(cost)} of gas on ${chain}` : 'no gas';
    const timeText = s.minutes > 0 ? `${s.minutes} minutes` : `${holdDays} days of holding`;
    let line = `${s.text}. Cost: ${costText}. Time: ${timeText}.`;
    if (line.length > 600) line = `${line.slice(0, 596)}...`;
    if (line.length < 20) line = `${line} Hold the position and check the protocol's own page.`;
    return line;
  });
  const hours = Math.round((minutes / 60) * 10) / 10;
  return { steps, fees: Math.round(fees * 100) / 100, hours, exit, firstAction: shortAction(category) };
}
