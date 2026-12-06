import { cached } from "./cache";
import { fetchJson } from "./http";

/**
 * Coingecko API client.
 *
 * Three ways to run, chosen by environment:
 *   pro   COINGECKO_API_KEY set (hackathon Analyst key or any paid plan)
 *   demo  COINGECKO_API_KEY set and COINGECKO_API_TIER=demo
 *   none  no key: keyless public endpoints with strict rate limits. Onchain
 *         data then comes from the public GeckoTerminal API, which is the
 *         same Coingecko dataset in the same JSON shape.
 */
type Tier = "pro" | "demo" | "none";

function config() {
  const key = process.env.COINGECKO_API_KEY?.trim() ?? "";
  const tier: Tier = !key ? "none" : process.env.COINGECKO_API_TIER === "demo" ? "demo" : "pro";
  const core =
    tier === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const onchain = tier === "none" ? "https://api.geckoterminal.com/api/v2" : `${core}/onchain`;
  const headers: Record<string, string> =
    tier === "pro"
      ? { "x-cg-pro-api-key": key }
      : tier === "demo"
        ? { "x-cg-demo-api-key": key }
        : {};
  return { tier, core, onchain, headers };
}

export function coingeckoTier(): Tier {
  return config().tier;
}

function core<T>(path: string): Promise<T> {
  const { core, headers } = config();
  return fetchJson<T>(`${core}${path}`, { service: "Coingecko", headers });
}

function onchain<T>(path: string): Promise<T> {
  const { onchain, headers, tier } = config();
  return fetchJson<T>(`${onchain}${path}`, {
    service: tier === "none" ? "GeckoTerminal" : "Coingecko onchain",
    headers: { ...headers, accept: "application/json;version=20230302" },
  });
}

// ── Exchange tickers ────────────────────────────────────────────────────────

export interface ExchangeTicker {
  base: string;
  target: string;
  coinId: string;
  last: number;
  /** Bid-ask spread as a percentage of price. */
  spreadPct: number | null;
  /** US dollars of selling needed to push the price down 2%. */
  depthDownUsd: number | null;
  volumeUsd: number;
  stale: boolean;
  anomaly: boolean;
  tradeUrl: string | null;
}

interface RawTicker {
  base: string;
  target: string;
  coin_id: string;
  last: number;
  bid_ask_spread_percentage: number | null;
  cost_to_move_down_usd?: number | null;
  converted_volume?: { usd?: number };
  is_stale: boolean;
  is_anomaly: boolean;
  trade_url: string | null;
}

const TICKERS_PER_PAGE = 100;
const MAX_TICKER_PAGES = 8;

/** Every trading pair Coingecko tracks on one exchange, with spread and depth. */
export function exchangeTickers(exchangeId: string): Promise<ExchangeTicker[]> {
  return cached(
    `cg_tickers_${exchangeId}`,
    60 * 60_000,
    async () => {
      const all: ExchangeTicker[] = [];
      for (let page = 1; page <= MAX_TICKER_PAGES; page++) {
        const res = await core<{ tickers: RawTicker[] }>(
          `/exchanges/${exchangeId}/tickers?depth=true&page=${page}`,
        );
        for (const t of res.tickers) {
          all.push({
            base: t.base,
            target: t.target,
            coinId: t.coin_id,
            last: t.last,
            spreadPct: t.bid_ask_spread_percentage,
            depthDownUsd: t.cost_to_move_down_usd ?? null,
            volumeUsd: t.converted_volume?.usd ?? 0,
            stale: t.is_stale,
            anomaly: t.is_anomaly,
            tradeUrl: t.trade_url,
          });
        }
        if (res.tickers.length < TICKERS_PER_PAGE) break;
      }
      return all;
    },
    { disk: true },
  );
}

// ── Coin list with Solana addresses ─────────────────────────────────────────

export interface SolanaCoin {
  id: string;
  symbol: string;
  name: string;
  mint: string;
  /**
   * True when Solana is the first platform Coingecko lists for the coin,
   * which is how it marks the chain a token was issued on. A Solana-issued
   * token can only be deposited to an exchange over Solana.
   */
  solanaNative: boolean;
}

interface RawCoin {
  id: string;
  symbol: string;
  name: string;
  platforms: Record<string, string | null>;
}

/** Coingecko coin id → Solana token address, for every listed coin that has one. */
export function solanaCoins(): Promise<Record<string, SolanaCoin>> {
  return cached(
    "cg_solana_coins",
    24 * 60 * 60_000,
    async () => {
      const list = await core<RawCoin[]>("/coins/list?include_platform=true");
      const out: Record<string, SolanaCoin> = {};
      for (const c of list) {
        const mint = c.platforms?.solana;
        if (!mint) continue;
        out[c.id] = {
          id: c.id,
          symbol: c.symbol.toUpperCase(),
          name: c.name,
          mint,
          solanaNative: Object.keys(c.platforms)[0] === "solana",
        };
      }
      return out;
    },
    { disk: true },
  );
}

// ── Prices ──────────────────────────────────────────────────────────────────

export type PriceMap = Record<string, { thb?: number; usd?: number }>;

const PRICE_CHUNK = 120;

/** World price of each coin in Thai baht and US dollars. */
export async function simplePrices(ids: string[]): Promise<PriceMap> {
  const unique = [...new Set(ids)].sort();
  const out: PriceMap = {};
  for (let i = 0; i < unique.length; i += PRICE_CHUNK) {
    const chunk = unique.slice(i, i + PRICE_CHUNK);
    const part = await cached(`cg_price_${chunk.join(",")}`, 30_000, () =>
      core<PriceMap>(`/simple/price?ids=${chunk.join(",")}&vs_currencies=thb,usd&precision=full`),
    );
    Object.assign(out, part);
  }
  return out;
}

// ── Onchain tokens and pools ────────────────────────────────────────────────

export interface OnchainToken {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  coinId: string | null;
  priceUsd: number | null;
  /** US dollars sitting in all of the token's DEX pools. */
  reserveUsd: number | null;
  imageUrl: string | null;
}

interface RawOnchainToken {
  attributes: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    coingecko_coin_id: string | null;
    price_usd: string | null;
    total_reserve_in_usd: string | null;
    image_url: string | null;
  };
}

const num = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const TOKENS_PER_CALL = 30;

/** Name, price and pool depth for any Solana token, listed on Coingecko or not. */
export async function onchainTokens(mints: string[]): Promise<Record<string, OnchainToken>> {
  const out: Record<string, OnchainToken> = {};
  for (let i = 0; i < mints.length; i += TOKENS_PER_CALL) {
    const chunk = mints.slice(i, i + TOKENS_PER_CALL);
    const res = await cached(`cg_onchain_tokens_${chunk.join(",")}`, 60_000, () =>
      onchain<{ data: RawOnchainToken[] }>(`/networks/solana/tokens/multi/${chunk.join(",")}`),
    );
    for (const { attributes: a } of res.data) {
      out[a.address] = {
        mint: a.address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        coinId: a.coingecko_coin_id,
        priceUsd: num(a.price_usd),
        reserveUsd: num(a.total_reserve_in_usd),
        imageUrl: a.image_url,
      };
    }
  }
  return out;
}

export interface OnchainPool {
  name: string;
  address: string;
  reserveUsd: number;
  volume24hUsd: number;
}

interface RawPool {
  attributes: {
    name: string;
    address: string;
    reserve_in_usd: string | null;
    volume_usd?: { h24?: string | null };
  };
}

/**
 * The token's top DEX pools: the market a swap on Solana trades against.
 *
 * Kept in Coingecko's own ranking, not re-sorted by reserve: a few junk pools
 * report reserves in the billions with almost no trading. Those are dropped:
 * a pool that did not trade today, or whose stated reserve is more than a
 * thousand times its daily volume, is not a market anyone can sell into.
 */
const MAX_RESERVE_TO_VOLUME = 1000;

export function onchainTopPools(mint: string): Promise<OnchainPool[]> {
  return cached(`cg_onchain_pools_${mint}`, 60_000, async () => {
    const res = await onchain<{ data: RawPool[] }>(`/networks/solana/tokens/${mint}/pools?page=1`);
    return res.data
      .map(({ attributes: a }) => ({
        name: a.name,
        address: a.address,
        reserveUsd: num(a.reserve_in_usd) ?? 0,
        volume24hUsd: num(a.volume_usd?.h24) ?? 0,
      }))
      .filter(
        (p) =>
          p.volume24hUsd > 0 &&
          p.reserveUsd > 0 &&
          p.reserveUsd <= p.volume24hUsd * MAX_RESERVE_TO_VOLUME,
      )
      .slice(0, 3);
  });
}
