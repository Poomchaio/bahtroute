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

export function rankOpportunities(rows: RankableRow[]): RankedOpportunity[] {
  const bridges = rows.filter((r) => BRIDGE_SYMBOLS.has(r.symbol) && r.gapPct != null);
  const ranked: RankedOpportunity[] = [];

  for (const row of rows) {
    if (row.gapPct == null) continue;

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

    if (best && (best.gapPct ?? 0) > row.gapPct + 0.05) {
      ranked.push({
        row,
        sellSymbol: best.symbol,
        action: "swap",
        effectiveGapPct: best.gapPct!,
        edgePct: best.gapPct! - row.gapPct,
        checkDeposit: best.deposit === "check" || best.symbol === "USDT" || best.symbol === "USDC",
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
      b.effectiveGapPct - a.effectiveGapPct ||
      a.row.symbol.localeCompare(b.row.symbol),
  );
  return ranked;
}
