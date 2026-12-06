import type { FeeSchedule } from "./routes";

export interface ExchangeConfig extends FeeSchedule {
  /** Coingecko exchange id. */
  id: string;
  name: string;
  quote: "THB";
  /** Symbols whose Solana deposit has been confirmed by hand on the exchange. */
  solanaDepositConfirmed: readonly string[];
}

/**
 * Bitkub fees, from bitkub.com/fee (checked 7 Dec 2026):
 *   trading   0.25% on baht pairs
 *   withdraw  ฿20 up to ฿100,000, ฿75 up to ฿500,000, ฿200 above
 *             (some banks stay at ฿20 for any amount; this is the higher schedule)
 *   deposits  free
 */
export const BITKUB: ExchangeConfig = {
  id: "bitkub",
  name: "Bitkub",
  quote: "THB",
  tradeFeePct: 0.25,
  withdrawFeeThb(amountThb) {
    if (amountThb <= 100_000) return 20;
    if (amountThb <= 500_000) return 75;
    return 200;
  },
  // SOL can only arrive over Solana. Add "USDT" or "USDC" here once you have
  // seen the Solana network offered on Bitkub's deposit page for that coin.
  solanaDepositConfirmed: ["SOL"],
};
