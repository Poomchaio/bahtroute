import { describe, expect, it } from "vitest";
import {
  evaluateRoute,
  fillSell,
  rankRoutes,
  type FeeSchedule,
  type Level,
  type RouteCandidate,
} from "../src/lib/routes";

const fees: FeeSchedule = {
  tradeFeePct: 0.25,
  withdrawFeeThb: (amount) => (amount <= 100_000 ? 20 : 75),
};

const candidate = (over: Partial<RouteCandidate>): RouteCandidate => ({
  id: "direct",
  kind: "direct",
  sellSymbol: "JUP",
  sellQty: 1000,
  sellQtyMin: 1000,
  bids: [[7, 100_000]],
  minOrderThb: 10,
  frozen: false,
  deposit: "solana",
  ...over,
});

describe("fillSell", () => {
  const bids: Level[] = [
    [10, 100],
    [9, 100],
    [8, 100],
  ];

  it("sells inside the best level at that price", () => {
    expect(fillSell(bids, 50)).toEqual({ proceeds: 500, filled: 50, avgPrice: 10, complete: true });
  });

  it("walks down the book when the order is larger than the best level", () => {
    const fill = fillSell(bids, 250);
    expect(fill.proceeds).toBe(100 * 10 + 100 * 9 + 50 * 8);
    expect(fill.avgPrice).toBeCloseTo(9.2);
    expect(fill.complete).toBe(true);
  });

  it("reports an incomplete fill when buyers run out", () => {
    const fill = fillSell(bids, 400);
    expect(fill.filled).toBe(300);
    expect(fill.proceeds).toBe(2700);
    expect(fill.complete).toBe(false);
  });

  it("fills an order that exactly empties the book", () => {
    expect(fillSell(bids, 300).complete).toBe(true);
  });

  it("returns nothing for an empty book", () => {
    expect(fillSell([], 10)).toEqual({ proceeds: 0, filled: 0, avgPrice: 0, complete: false });
  });
});

describe("evaluateRoute", () => {
  it("takes the trading fee, then the bank withdrawal fee", () => {
    const r = evaluateRoute(candidate({ sellQty: 1000, sellQtyMin: 1000, bids: [[10, 5000]] }), fees);
    expect(r.grossThb).toBe(10_000);
    expect(r.tradeFeeThb).toBe(25);
    expect(r.withdrawFeeThb).toBe(20);
    expect(r.netThb).toBe(9955);
    expect(r.viable).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it("uses the higher withdrawal tier for a large sale", () => {
    const r = evaluateRoute(candidate({ sellQty: 20_000, sellQtyMin: 20_000, bids: [[10, 50_000]] }), fees);
    expect(r.withdrawFeeThb).toBe(75);
    expect(r.netThb).toBe(200_000 - 500 - 75);
  });

  it("prices the slippage floor separately from the expected amount", () => {
    const r = evaluateRoute(
      candidate({ id: "via-USDT", kind: "swap", sellSymbol: "USDT", sellQty: 100, sellQtyMin: 99.5, bids: [[34, 10_000]] }),
      fees,
    );
    expect(r.netThb).toBeCloseTo(3400 * 0.9975 - 20);
    expect(r.netThbMin).toBeCloseTo(99.5 * 34 * 0.9975 - 20);
  });

  it("marks a sale the book cannot absorb as not viable", () => {
    const r = evaluateRoute(candidate({ sellQty: 500, sellQtyMin: 500, bids: [[10, 100]] }), fees);
    expect(r.viable).toBe(false);
    expect(r.warnings).toContain("thin-book");
  });

  it("marks a sale under the exchange minimum as not viable", () => {
    const r = evaluateRoute(candidate({ sellQty: 1, sellQtyMin: 1, bids: [[10, 100]], minOrderThb: 200 }), fees);
    expect(r.viable).toBe(false);
    expect(r.warnings).toEqual(["below-minimum"]);
  });

  it("marks a frozen pair as not viable", () => {
    const r = evaluateRoute(candidate({ frozen: true }), fees);
    expect(r.viable).toBe(false);
    expect(r.warnings).toContain("frozen");
  });

  it("warns about swap impact and unconfirmed deposit networks without blocking the route", () => {
    const r = evaluateRoute(
      candidate({ id: "via-USDT", kind: "swap", deposit: "check", swapImpactPct: 2.5 }),
      fees,
    );
    expect(r.viable).toBe(true);
    expect(r.warnings).toEqual(["swap-impact", "check-network"]);
  });

  it("never reports negative baht when fees exceed a tiny sale", () => {
    const r = evaluateRoute(candidate({ sellQty: 1, sellQtyMin: 1, bids: [[5, 100]], minOrderThb: 0 }), fees);
    expect(r.netThb).toBe(0);
  });
});

describe("rankRoutes", () => {
  // Figures from the live reading of 7 Dec 2026: Bitkub bought USDT 1.5% over
  // the world price and JUP 0.2% under it.
  const direct = evaluateRoute(candidate({ sellQty: 5000, sellQtyMin: 5000, bids: [[7.3558, 50_000]] }), fees);
  const viaUsdt = evaluateRoute(
    candidate({ id: "via-USDT", kind: "swap", sellSymbol: "USDT", sellQty: 1085, sellQtyMin: 1079.6, bids: [[34.48, 13_000]], deposit: "check" }),
    fees,
  );
  const viaSol = evaluateRoute(
    candidate({ id: "via-SOL", kind: "swap", sellSymbol: "SOL", sellQty: 17.45, sellQtyMin: 17.36, bids: [[2140.57, 200]] }),
    fees,
  );

  it("puts the route that pays the most baht first", () => {
    const ranking = rankRoutes([direct, viaSol, viaUsdt]);
    expect(ranking.routes.map((r) => r.id)).toEqual(["via-USDT", "via-SOL", "direct"]);
    expect(ranking.best?.id).toBe("via-USDT");
  });

  it("reports what the best route pays over selling directly", () => {
    const ranking = rankRoutes([direct, viaSol, viaUsdt]);
    expect(ranking.extraThb).toBeCloseTo(viaUsdt.netThb - direct.netThb);
    expect(ranking.extraPct).toBeGreaterThan(1);
    expect(ranking.extraPct).toBeLessThan(3);
  });

  it("reports zero extra when selling directly is the best route", () => {
    const cheapSwap = evaluateRoute(
      candidate({ id: "via-USDT", kind: "swap", sellSymbol: "USDT", sellQty: 1000, sellQtyMin: 995, bids: [[34.48, 13_000]] }),
      fees,
    );
    const ranking = rankRoutes([direct, cheapSwap]);
    expect(ranking.best?.id).toBe("direct");
    expect(ranking.extraThb).toBe(0);
  });

  it("ranks a route that cannot complete below every route that can", () => {
    const rich = evaluateRoute(candidate({ id: "via-USDC", kind: "swap", sellQty: 9000, sellQtyMin: 9000, bids: [[99, 10]] }), fees);
    const ranking = rankRoutes([rich, direct]);
    expect(ranking.best?.id).toBe("direct");
    expect(ranking.routes.at(-1)?.id).toBe("via-USDC");
  });

  it("has no comparison when the exchange does not list the token", () => {
    const ranking = rankRoutes([viaUsdt, viaSol]);
    expect(ranking.direct).toBeNull();
    expect(ranking.extraThb).toBeNull();
  });

  it("has no best route when nothing is viable", () => {
    const ranking = rankRoutes([evaluateRoute(candidate({ frozen: true }), fees)]);
    expect(ranking.best).toBeNull();
  });
});
