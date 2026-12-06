import { readBody, respond } from "@/lib/api";
import { BadRequest, buildTransfer, getMintInfo, parseAddress, simulate } from "@/lib/solana";
import { toBaseUnits } from "@/lib/tokens";

/**
 * POST { from, to, mint, amount } → an unsigned transfer of SOL or a token to
 * an exchange deposit address, already dry-run against the chain.
 */
export function POST(request: Request) {
  return respond(async () => {
    const body = await readBody(request);
    const from = parseAddress(body.from, "Wallet address");
    const to = parseAddress(body.to, "Deposit address");
    const mint = parseAddress(body.mint, "Token address").toBase58();
    if (typeof body.amount !== "string") throw new BadRequest("Enter the amount to send.");

    const { decimals } = await getMintInfo(mint);
    let amountBase: bigint;
    try {
      amountBase = toBaseUnits(body.amount, decimals);
    } catch {
      throw new BadRequest("Enter the amount to send as a number.");
    }
    const transaction = await buildTransfer({ from, to, mint, amountBase });
    return { transaction, simulation: await simulate(transaction) };
  });
}
