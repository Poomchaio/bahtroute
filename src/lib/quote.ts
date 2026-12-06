import { bitkubBids } from "./bitkub";
import { onchainTokens, onchainTopPools, type OnchainPool } from "./coingecko";
import { BITKUB } from "./exchanges";
import { jupiterQuote, type JupiterQuote } from "./jupiter";
import { getMarkets, type MarketRow } from "./markets";
import { evaluateRoute, rankRoutes, type RouteCandidate, type RouteResult } from "./routes";
import { BadRequest, getMintInfo } from "./solana";
import { BRIDGES, SOL_MINT, fromBaseUnits, toBaseUnits } from "./tokens";

export interface QuoteRoute extends RouteResult {
  /** Exchange pair the route sells on, e.g. "USDT_THB". */
  pair: string;
  tradeUrl: string | null;
  /** Token address of the asset sent to the exchange. */
  sellMint: string;
  sellDecimals: number;
  /** The Solana swap, for routes that have one. */
  swap: { impactPct: number; quote: JupiterQuote } | null;
}

export interface Quote {
  token: { mint: string; symbol: string; name: string; decimals: number };
  amount: number;
  amountBase: string;
  /** What Coingecko's world price says the amount is worth, in baht. */
  worldValueThb: number | null;
  routes: QuoteRoute[];
  bestId: string | null;
  /**
   * The best route whose deposit is certain to arrive over Solana. Differs
   * from bestId when the top route sells a multi-chain coin (USDT, USDC)
   * that the exchange may only accept on other networks.
   */
  bestCertainId: string | null;
  /** Baht the best route pays over selling the token on the exchange as it is. */
  extraThb: number | null;
  extraPct: number | null;
  /** Deepest DEX pool for the token: the market the Solana swap trades against. */
  pool: OnchainPool | null;
  exchange: { id: string; name: string; tradeFeePct: number };
  asOf: string;
}

async function describeToken(mint: string, row: MarketRow | undefined) {
  const { decimals } = await getMintInfo(mint);
  if (mint === SOL_MINT) return { symbol: "SOL", name: "Solana", decimals, priceUsd: null };
  if (row) return { symbol: row.symbol, name: row.name, decimals, priceUsd: null };

  // Not listed on the exchange: any of Solana's long-tail tokens. Coingecko's
  // onchain data names and prices it from its DEX pools.
  const found = (await onchainTokens([mint]).catch(() => ({}) as Record<string, never>))[mint];
  return {
    symbol: found?.symbol ?? `${mint.slice(0, 4)}…`,
    name: found?.name ?? "Unlisted token",
    decimals,
    priceUsd: found?.priceUsd ?? null,
  };
}

/**
 * Prices every way of turning `amount` of a Solana token into baht in the
 * bank: selling it on the exchange as it is, or swapping to USDT, USDC or
 * SOL on Solana first and selling that.
 */
export async function getQuote(mint: string, amount: string): Promise<Quote> {
  const markets = await getMarkets();
  const row = markets.rows.find((r) => r.mint === mint);
  const token = await describeToken(mint, row);

  let amountBase: bigint;
  try {
    amountBase = toBaseUnits(amount, token.decimals);
  } catch {
    throw new BadRequest("Enter the amount as a number, for example 1500.");
  }
  if (amountBase <= 0n) throw new BadRequest("Enter an amount above zero.");
  const amountUi = fromBaseUnits(amountBase, token.decimals);

  type Draft = { candidate: RouteCandidate; row: MarketRow; mint: string; decimals: number; quote: JupiterQuote | null };

  const direct: Promise<Draft | null> = row
    ? bitkubBids(row.pair).then((bids) => ({
        candidate: {
          id: "direct",
          kind: "direct" as const,
          sellSymbol: row.symbol,
          sellQty: amountUi,
          sellQtyMin: amountUi,
          bids,
          minOrderThb: row.minOrderThb,
          frozen: row.frozen,
          deposit: row.deposit,
        },
        row,
        mint,
        decimals: token.decimals,
        quote: null,
      }))
    : Promise.resolve(null);

  const viaBridges = BRIDGES.filter((b) => b.mint !== mint).map(async (bridge): Promise<Draft | null> => {
    const bridgeRow = markets.rows.find((r) => r.symbol === bridge.symbol);
    if (!bridgeRow) return null;
    // No swap route for this pair on Solana just means one fewer option.
    const quote = await jupiterQuote(mint, bridge.mint, amountBase).catch(() => null);
    if (!quote) return null;
    const bids = await bitkubBids(bridgeRow.pair);
    const impactPct = Number(quote.priceImpactPct) * 100;
    return {
      candidate: {
        id: `via-${bridge.symbol}`,
        kind: "swap" as const,
        sellSymbol: bridge.symbol,
        sellQty: fromBaseUnits(quote.outAmount, bridge.decimals),
        sellQtyMin: fromBaseUnits(quote.otherAmountThreshold, bridge.decimals),
        bids,
        minOrderThb: bridgeRow.minOrderThb,
        frozen: bridgeRow.frozen,
        deposit: bridgeRow.deposit,
        swapImpactPct: Number.isFinite(impactPct) ? impactPct : 0,
      },
      row: bridgeRow,
      mint: bridge.mint,
      decimals: bridge.decimals,
      quote,
    };
  });

  const [drafts, pools] = await Promise.all([
    Promise.all([direct, ...viaBridges]),
    onchainTopPools(mint).catch(() => [] as OnchainPool[]),
  ]);
  const found = drafts.filter((d): d is Draft => d !== null);
  if (found.length === 0) {
    throw new BadRequest(
      `${token.symbol} is not listed on ${BITKUB.name} and has no swap route on Solana for this amount.`,
    );
  }

  const byId = new Map(found.map((d) => [d.candidate.id, d]));
  const ranking = rankRoutes(found.map((d) => evaluateRoute(d.candidate, BITKUB)));
  const routes: QuoteRoute[] = ranking.routes.map((r) => {
    const d = byId.get(r.id)!;
    return {
      ...r,
      pair: d.row.pair,
      tradeUrl: d.row.tradeUrl,
      sellMint: d.mint,
      sellDecimals: d.decimals,
      swap: d.quote ? { impactPct: d.candidate.swapImpactPct ?? 0, quote: d.quote } : null,
    };
  });

  const worldPerToken =
    row?.worldThb ?? (token.priceUsd !== null && markets.usdThb ? token.priceUsd * markets.usdThb : null);

  return {
    token: { mint, symbol: token.symbol, name: token.name, decimals: token.decimals },
    amount: amountUi,
    amountBase: amountBase.toString(),
    worldValueThb: worldPerToken === null ? null : worldPerToken * amountUi,
    routes,
    bestId: ranking.best?.id ?? null,
    bestCertainId: routes.find((r) => r.viable && r.deposit === "solana")?.id ?? null,
    extraThb: ranking.extraThb,
    extraPct: ranking.extraPct,
    pool: pools[0] ?? null,
    exchange: markets.exchange,
    asOf: new Date().toISOString(),
  };
}
