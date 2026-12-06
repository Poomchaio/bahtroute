import { respond } from "@/lib/api";
import { getWalletTokens } from "@/lib/holdings";
import { parseAddress } from "@/lib/solana";

/** GET /api/holdings?address=<wallet address> */
export function GET(request: Request) {
  return respond(async () => {
    const address = new URL(request.url).searchParams.get("address");
    return { tokens: await getWalletTokens(parseAddress(address, "Wallet address")) };
  });
}
