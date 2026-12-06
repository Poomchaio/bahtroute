import { readBody, respond } from "@/lib/api";
import { jupiterSwapTransaction, type JupiterQuote } from "@/lib/jupiter";
import { BadRequest, parseAddress, simulate } from "@/lib/solana";

/**
 * POST { user, quote } → an unsigned swap transaction for the wallet to sign,
 * already dry-run against the chain.
 */
export function POST(request: Request) {
  return respond(async () => {
    const body = await readBody(request);
    const user = parseAddress(body.user, "Wallet address").toBase58();
    const quote = body.quote as JupiterQuote | undefined;
    if (!quote || typeof quote.inputMint !== "string" || typeof quote.outAmount !== "string") {
      throw new BadRequest("The swap quote is missing. Check the routes again.");
    }
    const transaction = await jupiterSwapTransaction(quote, user);
    return { transaction, simulation: await simulate(transaction) };
  });
}
