import { respond } from "@/lib/api";
import { getQuote } from "@/lib/quote";
import { BadRequest, parseAddress } from "@/lib/solana";

/** GET /api/quote?mint=<token address>&amount=<decimal amount> */
export function GET(request: Request) {
  return respond(() => {
    const params = new URL(request.url).searchParams;
    const mint = parseAddress(params.get("mint"), "Token address").toBase58();
    const amount = params.get("amount");
    if (!amount) throw new BadRequest("Enter an amount.");
    return getQuote(mint, amount);
  });
}
