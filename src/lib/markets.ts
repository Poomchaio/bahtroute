import { bitkubSymbols, bitkubTickers } from "./bitkub";
import { cached } from "./cache";
import { exchangeTickers, simplePrices, solanaCoins } from "./coingecko";
import { BITKUB } from "./exchanges";
import type { DepositStatus } from "./routes";
import { BRIDGES, SOL_MINT } from "./tokens";

/** One baht pair on the exchange whose coin exists as a token on Solana. */
export interface MarketRow {
  symbol: string;
  /** Exchange pair name, e.g. "JUP_THB". */
  pair: string;
  coinId: string;
  name: string;
  mint: string;
  deposit: DepositStatus;
  /** Baht a seller gets per coin right now (best buy order). */
  bid: number;
  ask: number;
  /** Coingecko's world price in baht. */
  worldThb: number | null;
  /** How far the exchange's buying price sits from the world price, in percent. */
  gapPct: number | null;
  spreadPct: number;
  /** US dollars of selling that would push the price down 2% (Coingecko depth). */
  depthDownUsd: number | null;
  volumeThb: number;
  /** True for pairs the exchange routes to a liquidity provider rather than its own book. */
  routed: boolean;
  frozen: boolean;
  minOrderThb: number;
  tradeUrl: string | null;
}

export interface Markets {
  exchange: { id: string; name: string; tradeFeePct: number };
  asOf: string;
  /** Baht per US dollar implied by Coingecko's USDT price. */
  usdThb: number | null;
  rows: MarketRow[];
}

/**
 * The exchange's baht pairs that can be reached from a Solana wallet, each
 * compared with the world price.
 *
 * Coingecko supplies which pairs exist, the coin behind each one, its Solana
 * address, the world price and the depth. The exchange's own ticker supplies
 * the live bid and ask.
 */
export function getMarkets(): Promise<Markets> {
  return cached("markets_bitkub", 15_000, async () => {
    const [tickers, coins, live, symbols] = await Promise.all([
      exchangeTickers(BITKUB.id),
      solanaCoins(),
      bitkubTickers(),
      bitkubSymbols(),
    ]);

    const listed = tickers.flatMap((t) => {
      if (t.target !== BITKUB.quote) return [];
      const coin =
        t.coinId === "solana"
          ? { name: "Solana", mint: SOL_MINT, solanaNative: true }
          : coins[t.coinId];
      const pair = `${t.base}_${BITKUB.quote}`;
      const now = live[pair];
      const meta = symbols[pair];
      if (!coin || !now || !meta || !(now.bid > 0) || !(now.ask > 0)) return [];
      // Keep tokens issued on Solana, plus the bridge assets. A coin from
      // another chain that merely has a wrapped copy on Solana (STRK, WLFI)
      // is not what the exchange accepts as a deposit.
      const isBridge = BRIDGES.some((b) => b.symbol === t.base);
      if (!coin.solanaNative && !isBridge) return [];
      return [{ t, coin, pair, now, meta }];
    });

    const prices = await simplePrices(["tether", ...listed.map((l) => l.t.coinId)]);
    const usdt = prices.tether;
    const usdThb = usdt?.thb && usdt.usd ? usdt.thb / usdt.usd : null;

    const rows: MarketRow[] = listed.map(({ t, coin, pair, now, meta }) => {
      const worldThb = prices[t.coinId]?.thb ?? null;
      return {
        symbol: t.base,
        pair,
        coinId: t.coinId,
        name: coin.name,
        mint: coin.mint,
        deposit:
          coin.solanaNative || BITKUB.solanaDepositConfirmed.includes(t.base) ? "solana" : "check",
        bid: now.bid,
        ask: now.ask,
        worldThb,
        gapPct: worldThb ? (now.bid / worldThb - 1) * 100 : null,
        spreadPct: (now.ask / now.bid - 1) * 100,
        depthDownUsd: t.depthDownUsd,
        volumeThb: now.volumeThb,
        routed: meta.source !== "exchange",
        frozen: !meta.active || meta.freezeSell,
        minOrderThb: meta.minOrderThb,
        tradeUrl: t.tradeUrl,
      };
    });
    rows.sort((a, b) => b.volumeThb - a.volumeThb);

    return {
      exchange: { id: BITKUB.id, name: BITKUB.name, tradeFeePct: BITKUB.tradeFeePct },
      asOf: new Date().toISOString(),
      usdThb,
      rows,
    };
  });
}
