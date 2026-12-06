/**
 * Ranks Solana→baht opportunities from live market gaps alone (no Jupiter call).
 *
 * For each listed token, compares its Bitkub-vs-world gap with the gaps of
 * USDT / USDC / SOL. If a bridge pays a richer gap, swapping first is the tip
 * and `edgePct` is how much richer. Rows sort by that edge, then by gap.
 */

export interface RankableRow {
  symbol: string;
  name: string;
  mint: string;
  bid: number;
  worldThb: number | null;
  gapPct: number | null;
  spreadPct: number;
  /** 24h baht volume on the exchange; thin books inflate fake edges. */
  volumeThb?: number;
  deposit?: "solana" | "check" | "no";
}

export type RankAction = "direct" | "swap";

export interface RankedOpportunity {
  row: RankableRow;
  /** Sell this on the exchange after any Solana swap. */
  sellSymbol: string;
  action: RankAction;
  /** Bitkub-vs-world gap of the asset you would sell. */
  effectiveGapPct: number;
  /** Extra percentage points vs selling the token as it is. Zero when direct. */
  edgePct: number;
  /** True when the tip sells a multi-chain asset that needs a Solana deposit check. */
  checkDeposit: boolean;
}

const BRIDGE_SYMBOLS = new Set(["USDT", "USDC", "SOL"]);
/** Ignore swap edges on books this quiet — world gap is often stale. */
const MIN_VOLUME_THB = 80_000;
/** Caps how negative a token gap can be before we treat the edge as unreliable. */
const MAX_UNDERPAY_PCT = 3.5;

export function rankOpportunities(rows: RankableRow[]): RankedOpportunity[] {
  const bridges = rows.filter((r) => BRIDGE_SYMBOLS.has(r.symbol) && r.gapPct != null);
  const ranked: RankedOpportunity[] = [];

  for (const row of rows) {
    if (row.gapPct == null) continue;
    const volume = row.volumeThb ?? 0;

    if (BRIDGE_SYMBOLS.has(row.symbol)) {
      ranked.push({
        row,
        sellSymbol: row.symbol,
        action: "direct",
        effectiveGapPct: row.gapPct,
        edgePct: 0,
        checkDeposit: row.deposit === "check",
      });
      continue;
    }

    // Prefer the richest bridge gap; break ties toward SOL (certain Solana deposit).
    let best = bridges[0];
    for (const b of bridges) {
      if (!best || (b.gapPct ?? -Infinity) > (best.gapPct ?? -Infinity) + 0.01) best = b;
      else if (
        best &&
        Math.abs((b.gapPct ?? 0) - (best.gapPct ?? 0)) <= 0.01 &&
        b.symbol === "SOL"
      ) {
        best = b;
      }
    }

    const liquidEnough = volume >= MIN_VOLUME_THB;
    const gapBelievable = row.gapPct >= -MAX_UNDERPAY_PCT;
    const canTrustEdge = liquidEnough && gapBelievable;

    if (canTrustEdge && best && (best.gapPct ?? 0) > row.gapPct + 0.05) {
      // Prefer certain Solana deposit when within 0.15pp of the richest bridge.
      let tip = best;
      const sol = bridges.find((b) => b.symbol === "SOL");
      if (
        sol?.gapPct != null &&
        best.gapPct != null &&
        best.symbol !== "SOL" &&
        best.gapPct - sol.gapPct <= 0.15
      ) {
        tip = sol;
      }
      ranked.push({
        row,
        sellSymbol: tip.symbol,
        action: "swap",
        effectiveGapPct: tip.gapPct!,
        edgePct: tip.gapPct! - row.gapPct,
        checkDeposit: tip.deposit === "check" || tip.symbol === "USDT" || tip.symbol === "USDC",
      });
    } else {
      ranked.push({
        row,
        sellSymbol: row.symbol,
        action: "direct",
        effectiveGapPct: row.gapPct,
        edgePct: 0,
        checkDeposit: false,
      });
    }
  }

  ranked.sort(
    (a, b) =>
      b.edgePct - a.edgePct ||
      (b.row.volumeThb ?? 0) - (a.row.volumeThb ?? 0) ||
      b.effectiveGapPct - a.effectiveGapPct ||
      a.row.symbol.localeCompare(b.row.symbol),
  );
  return ranked;
}
