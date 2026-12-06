import { readBody, respond } from "@/lib/api";
import { BadRequest, sendSigned } from "@/lib/solana";

/** POST { transaction } → submits a wallet-signed transaction, returns its signature. */
export function POST(request: Request) {
  return respond(async () => {
    const { transaction } = await readBody(request);
    if (typeof transaction !== "string") throw new BadRequest("The signed transaction is missing.");
    try {
      return { signature: await sendSigned(transaction) };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/blockhash not found|block height exceeded/i.test(message)) {
        throw new BadRequest("The transaction expired before it was signed. Start the step again.");
      }
      throw new BadRequest(`Solana rejected the transaction: ${message.split("\n")[0]}`);
    }
  });
}
