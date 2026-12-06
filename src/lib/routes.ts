/**
 * The route engine: pure arithmetic, no network. Given what would arrive at
 * the exchange on each route and that exchange's buy orders, it works out
 * the baht that would reach the user's bank and ranks the routes.
 */

/** One price level of an order book: [price in baht, quantity]. */
export type Level = readonly [price: number, qty: number];

export interface Fill {
  /** Baht received for the quantity that found buyers. */
  proceeds: number;
  filled: number;
  avgPrice: number;
  /** False when the book ran out of buyers before the whole quantity sold. */
  complete: boolean;
}

/** Sells `qty` into buy orders, best price first, as a market order would. */
export function fillSell(bids: readonly Level[], qty: number): Fill {
  let remaining = qty;
  let proceeds = 0;
  for (const [price, available] of bids) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, available);
    proceeds += take * price;
    remaining -= take;
  }
  const filled = qty - Math.max(remaining, 0);
  return {
    proceeds,
    filled,
    avgPrice: filled > 0 ? proceeds / filled : 0,
    // Tolerate float dust so an exactly matching order still counts as filled.
    complete: remaining <= qty * 1e-9,
  };
}

export interface FeeSchedule {
  /** Trading fee as a percentage of the sale. */
  tradeFeePct: number;
  /** Flat fee for withdrawing this many baht to a bank. */
  withdrawFeeThb(amountThb: number): number;
}

/**
 * Whether the asset can reach the exchange over Solana.
 *   solana  yes: it is SOL, or a token issued on Solana
 *   check   the exchange lists it, but the token lives on several chains,
 *           so the user must confirm the deposit page offers Solana
 */
export type DepositStatus = "solana" | "check";

export type WarningCode =
  | "thin-book" // not enough buy orders for this size
  | "below-minimum" // sale is under the exchange's minimum order
  | "frozen" // the exchange has paused selling this pair
  | "swap-impact" // the swap on Solana moves the price by 1% or more
  | "check-network"; // deposit network must be confirmed by the user

export interface RouteCandidate {
  id: string;
  kind: "direct" | "swap";
  /** The asset that is sold for baht on the exchange. */
  sellSymbol: string;
  /** Quantity expected to arrive at the exchange. */
  sellQty: number;
  /** Quantity guaranteed after swap slippage. Equals sellQty when there is no swap. */
  sellQtyMin: number;
  bids: readonly Level[];
  minOrderThb: number;
  frozen: boolean;
  deposit: DepositStatus;
  /** Price impact of the swap on Solana, in percent. */
  swapImpactPct?: number;
}

export interface RouteResult {
  id: string;
  kind: "direct" | "swap";
  sellSymbol: string;
  sellQty: number;
  sellQtyMin: number;
  avgPrice: number;
  grossThb: number;
  tradeFeeThb: number;
  withdrawFeeThb: number;
  /** Baht expected in the bank. */
  netThb: number;
  /** Baht in the bank if the swap lands at its slippage limit. */
  netThbMin: number;
  /** False when the sale cannot complete as quoted. */
  viable: boolean;
  deposit: DepositStatus;
  warnings: WarningCode[];
}

export const SWAP_IMPACT_WARN_PCT = 1;

function netOf(gross: number, fees: FeeSchedule) {
  const tradeFeeThb = (gross * fees.tradeFeePct) / 100;
  const afterTrade = gross - tradeFeeThb;
  const withdrawFeeThb = afterTrade > 0 ? fees.withdrawFeeThb(afterTrade) : 0;
  return { tradeFeeThb, withdrawFeeThb, netThb: Math.max(afterTrade - withdrawFeeThb, 0) };
}

export function evaluateRoute(c: RouteCandidate, fees: FeeSchedule): RouteResult {
  const fill = fillSell(c.bids, c.sellQty);
  const fillMin = c.sellQtyMin === c.sellQty ? fill : fillSell(c.bids, c.sellQtyMin);
  const net = netOf(fill.proceeds, fees);

  const warnings: WarningCode[] = [];
  if (c.frozen) warnings.push("frozen");
  if (!fill.complete) warnings.push("thin-book");
  if (fill.complete && fill.proceeds < c.minOrderThb) warnings.push("below-minimum");
  if ((c.swapImpactPct ?? 0) >= SWAP_IMPACT_WARN_PCT) warnings.push("swap-impact");
  if (c.deposit === "check") warnings.push("check-network");

  return {
    id: c.id,
    kind: c.kind,
    sellSymbol: c.sellSymbol,
    sellQty: c.sellQty,
    sellQtyMin: c.sellQtyMin,
    avgPrice: fill.avgPrice,
    grossThb: fill.proceeds,
    ...net,
    netThbMin: netOf(fillMin.proceeds, fees).netThb,
    viable: !c.frozen && fill.complete && fill.proceeds >= c.minOrderThb,
    deposit: c.deposit,
    warnings,
  };
}

export interface Ranking {
  /** Viable routes first, most baht first. */
  routes: RouteResult[];
  best: RouteResult | null;
  /** The no-swap route, when the exchange lists the token. */
  direct: RouteResult | null;
  /** Baht the best route pays over the direct route. Null without a viable direct route. */
  extraThb: number | null;
  extraPct: number | null;
}

export function rankRoutes(results: RouteResult[]): Ranking {
  const routes = [...results].sort(
    (a, b) => Number(b.viable) - Number(a.viable) || b.netThb - a.netThb,
  );
  const best = routes.find((r) => r.viable) ?? null;
  const direct = results.find((r) => r.kind === "direct") ?? null;

  let extraThb: number | null = null;
  let extraPct: number | null = null;
  if (best && direct?.viable && direct.netThb > 0) {
    extraThb = best.netThb - direct.netThb;
    extraPct = (extraThb / direct.netThb) * 100;
  }
  return { routes, best, direct, extraThb, extraPct };
}
