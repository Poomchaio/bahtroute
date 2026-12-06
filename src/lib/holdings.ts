import type { PublicKey } from "@solana/web3.js";
import { onchainTokens, type OnchainToken } from "./coingecko";
import { getMarkets } from "./markets";
import { getHoldings } from "./solana";
import { SOL_MINT } from "./tokens";

export interface WalletToken {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  amount: number;
  amountBase: string;
  /** Value at Coingecko's world price, in baht. Null when the token has no price. */
  valueThb: number | null;
  /** True when the exchange has a baht pair for this token. */
  listed: boolean;
}

/** Wallets collect junk tokens; look up at most this many unlisted ones. */
const MAX_LOOKUPS = 60;
const MAX_SHOWN = 40;

/** A wallet's balances, named and valued in baht, most valuable first. */
export async function getWalletTokens(owner: PublicKey): Promise<WalletToken[]> {
  const [holdings, markets] = await Promise.all([getHoldings(owner), getMarkets()]);
  const rows = new Map(markets.rows.map((r) => [r.mint, r]));

  const unlisted = holdings.filter((h) => !rows.has(h.mint)).slice(0, MAX_LOOKUPS);
  const onchain: Record<string, OnchainToken> = unlisted.length
    ? await onchainTokens(unlisted.map((h) => h.mint)).catch(() => ({}))
    : {};

  const tokens = holdings.flatMap((h): WalletToken[] => {
    const row = rows.get(h.mint);
    const base = { mint: h.mint, decimals: h.decimals, amount: h.amount, amountBase: h.amountBase };
    if (row) {
      return [
        {
          ...base,
          symbol: row.symbol,
          name: row.name,
          valueThb: row.worldThb === null ? null : row.worldThb * h.amount,
          listed: true,
        },
      ];
    }
    const found = onchain[h.mint];
    if (!found && h.mint !== SOL_MINT) return []; // unnamed and unpriced: nothing useful to show
    const priceThb = found?.priceUsd && markets.usdThb ? found.priceUsd * markets.usdThb : null;
    return [
      {
        ...base,
        symbol: found?.symbol ?? "SOL",
        name: found?.name ?? "Solana",
        valueThb: priceThb === null ? null : priceThb * h.amount,
        listed: false,
      },
    ];
  });

  tokens.sort((a, b) => (b.valueThb ?? -1) - (a.valueThb ?? -1));
  return tokens.slice(0, MAX_SHOWN);
}
