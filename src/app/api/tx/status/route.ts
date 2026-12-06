import { respond } from "@/lib/api";
import { BadRequest, parseAddress, txStatus } from "@/lib/solana";

/** GET /api/tx/status?sig=…[&owner=…&mint=…] */
export function GET(request: Request) {
  return respond(() => {
    const params = new URL(request.url).searchParams;
    const sig = params.get("sig");
    if (!sig || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) {
      throw new BadRequest("The transaction signature is missing.");
    }
    const owner = params.get("owner");
    const mint = params.get("mint");
    return txStatus(
      sig,
      owner ? parseAddress(owner, "Wallet address") : undefined,
      mint ? parseAddress(mint, "Token address").toBase58() : undefined,
    );
  });
}
