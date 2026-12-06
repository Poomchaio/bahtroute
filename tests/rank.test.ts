import { describe, expect, it } from "vitest";
import { rankOpportunities } from "../src/lib/rank";

describe("rankOpportunities", () => {
  it("puts swap-first edges above sell-as-is when a bridge gap is richer", () => {
    const ranked = rankOpportunities([
      { symbol: "USDT", name: "Tether", mint: "u", bid: 34.5, worldThb: 34, gapPct: 1.5, spreadPct: 0.1 },
      { symbol: "SOL", name: "Solana", mint: "s", bid: 2100, worldThb: 2060, gapPct: 1.9, spreadPct: 0.1, deposit: "solana" },
      { symbol: "JUP", name: "Jupiter", mint: "j", bid: 7.2, worldThb: 7.3, gapPct: -1.4, spreadPct: 2, deposit: "solana" },
      { symbol: "BONK", name: "Bonk", mint: "b", bid: 1, worldThb: 1, gapPct: 0.1, spreadPct: 2, deposit: "solana" },
    ]);
    expect(ranked[0]?.row.symbol).toBe("JUP");
    expect(ranked[0]?.action).toBe("swap");
    expect(ranked[0]?.sellSymbol).toBe("SOL");
    expect(ranked[0]?.edgePct).toBeCloseTo(3.3, 5);
    expect(ranked.find((r) => r.row.symbol === "BONK")?.action).toBe("swap");
  });

  it("keeps direct when the token already matches the richest bridge", () => {
    const ranked = rankOpportunities([
      { symbol: "SOL", name: "Solana", mint: "s", bid: 1, worldThb: 1, gapPct: 1.5, spreadPct: 0.1, deposit: "solana" },
      { symbol: "RAY", name: "Raydium", mint: "r", bid: 1, worldThb: 1, gapPct: 1.6, spreadPct: 2, deposit: "solana" },
    ]);
    const ray = ranked.find((r) => r.row.symbol === "RAY");
    expect(ray?.action).toBe("direct");
    expect(ray?.edgePct).toBe(0);
  });
});
