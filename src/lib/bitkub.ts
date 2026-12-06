import { cached } from "./cache";
import { fetchJson } from "./http";
import type { Level } from "./routes";

/**
 * Bitkub public market API. Coingecko tells us which pairs exist and how the
 * exchange compares with the world; this gives the live order book, so a
 * quote reflects the baht a sale of this exact size would fetch.
 */
const BASE = "https://api.bitkub.com/api/v3/market";

const get = <T>(path: string) => fetchJson<T>(`${BASE}${path}`, { service: "Bitkub" });

export interface BitkubTicker {
  bid: number;
  ask: number;
  last: number;
  /** Baht traded in the past 24 hours. */
  volumeThb: number;
}

interface RawTicker {
  symbol: string;
  highest_bid: string;
  lowest_ask: string;
  last: string;
  quote_volume: string;
}

/** Best bid and ask for every pair, keyed like "USDT_THB". */
export function bitkubTickers(): Promise<Record<string, BitkubTicker>> {
  return cached("bitkub_tickers", 10_000, async () => {
    const rows = await get<RawTicker[]>("/ticker");
    const out: Record<string, BitkubTicker> = {};
    for (const r of rows) {
      out[r.symbol] = {
        bid: Number(r.highest_bid),
        ask: Number(r.lowest_ask),
        last: Number(r.last),
        volumeThb: Number(r.quote_volume),
      };
    }
    return out;
  });
}

export interface BitkubSymbol {
  active: boolean;
  freezeSell: boolean;
  /** "exchange" pairs trade on Bitkub's own book; "broker" pairs are routed. */
  source: string;
  /** Smallest order the pair accepts, in baht. */
  minOrderThb: number;
}

interface RawSymbol {
  symbol: string;
  status: string;
  freeze_sell: boolean;
  source: string;
  min_quote_size: number;
}

export function bitkubSymbols(): Promise<Record<string, BitkubSymbol>> {
  return cached(
    "bitkub_symbols",
    60 * 60_000,
    async () => {
      const res = await get<{ result: RawSymbol[] }>("/symbols");
      const out: Record<string, BitkubSymbol> = {};
      for (const s of res.result) {
        out[s.symbol] = {
          active: s.status === "active",
          freezeSell: s.freeze_sell,
          source: s.source,
          minOrderThb: s.min_quote_size,
        };
      }
      return out;
    },
    { disk: true },
  );
}

const DEPTH_LEVELS = 200;

/** Buy orders for a pair, best price first: [price in baht, quantity]. */
export function bitkubBids(symbol: string): Promise<Level[]> {
  return cached(`bitkub_bids_${symbol}`, 5_000, async () => {
    const res = await get<{ error: number; result?: { bids: [number, number][] } }>(
      `/depth?sym=${symbol.toLowerCase()}&lmt=${DEPTH_LEVELS}`,
    );
    return res.result?.bids ?? [];
  });
}
