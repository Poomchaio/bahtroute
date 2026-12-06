import { fetchJson } from "./http";

/** Jupiter Swap API: quotes and swap transactions for the Solana leg. */
const base = () => process.env.JUPITER_API_BASE?.trim() || "https://lite-api.jup.ag/swap/v1";

/** Slippage allowed on the Solana swap: 0.5%. */
export const SLIPPAGE_BPS = 50;

/** The quote object Jupiter returns. Passed back unchanged to build the swap. */
export interface JupiterQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  /** Smallest output the swap will accept after slippage. */
  otherAmountThreshold: string;
  slippageBps: number;
  /** Price impact as a fraction: "0.0288" means 2.88%. */
  priceImpactPct: string;
  [key: string]: unknown;
}

export function jupiterQuote(
  inputMint: string,
  outputMint: string,
  amountBase: bigint,
): Promise<JupiterQuote> {
  const q = new URLSearchParams({
    inputMint,
    outputMint,
    amount: amountBase.toString(),
    slippageBps: String(SLIPPAGE_BPS),
    swapMode: "ExactIn",
  });
  return fetchJson<JupiterQuote>(`${base()}/quote?${q}`, { service: "Jupiter", retries: 1 });
}

/** An unsigned swap transaction for `user`, base64-encoded. */
export async function jupiterSwapTransaction(quote: JupiterQuote, user: string): Promise<string> {
  const res = await fetchJson<{ swapTransaction: string }>(`${base()}/swap`, {
    service: "Jupiter",
    method: "POST",
    retries: 1,
    body: {
      quoteResponse: quote,
      userPublicKey: user,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: {
        priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: "high" },
      },
    },
  });
  return res.swapTransaction;
}
