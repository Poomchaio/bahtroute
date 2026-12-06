/** Wrapped SOL mint. Stands in for native SOL wherever a token address is needed. */
export const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface BridgeAsset {
  symbol: "USDT" | "USDC" | "SOL";
  mint: string;
  decimals: number;
  /** Coingecko coin id. */
  coinId: string;
}

/**
 * Assets worth swapping into before sending to the exchange: the deepest
 * markets on both sides. Every route is "sell the token as it is" or "swap
 * to one of these on Solana first".
 */
export const BRIDGES: readonly BridgeAsset[] = [
  { symbol: "USDT", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6, coinId: "tether" },
  { symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6, coinId: "usd-coin" },
  { symbol: "SOL", mint: SOL_MINT, decimals: 9, coinId: "solana" },
];

/** Converts a decimal string such as "12.5" to integer base units without float error. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const clean = amount.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(clean) || clean === "" || clean === ".") {
    throw new Error(`"${amount}" is not a number`);
  }
  const [whole = "0", frac = ""] = clean.split(".");
  const padded = frac.slice(0, decimals).padEnd(decimals, "0");
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
}

export function fromBaseUnits(amount: bigint | string, decimals: number): number {
  return Number(BigInt(amount)) / 10 ** decimals;
}
