import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { cached } from "./cache";
import { SOL_MINT } from "./tokens";

/** An input the user can fix. API routes answer these with HTTP 400. */
export class BadRequest extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadRequest";
  }
}

let conn: Connection | undefined;
export function connection(): Connection {
  conn ??= new Connection(
    process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com",
    "confirmed",
  );
  return conn;
}

export function parseAddress(value: unknown, label: string): PublicKey {
  if (typeof value !== "string" || value.trim() === "") {
    throw new BadRequest(`${label} is missing.`);
  }
  try {
    return new PublicKey(value.trim());
  } catch {
    throw new BadRequest(`${label} is not a valid Solana address.`);
  }
}

// ── Mints ───────────────────────────────────────────────────────────────────

export interface MintInfo {
  decimals: number;
  /** The token program that owns the mint: classic SPL Token or Token-2022. */
  programId: string;
}

export function getMintInfo(mint: string): Promise<MintInfo> {
  if (mint === SOL_MINT) {
    return Promise.resolve({ decimals: 9, programId: TOKEN_PROGRAM_ID.toBase58() });
  }
  return cached(`mint_${mint}`, 30 * 24 * 60 * 60_000, async () => {
    const pk = parseAddress(mint, "Token address");
    const info = await connection().getParsedAccountInfo(pk);
    const data = info.value?.data;
    if (!info.value || !data || !("parsed" in data) || data.parsed?.type !== "mint") {
      throw new BadRequest("That address is not a Solana token.");
    }
    return {
      decimals: data.parsed.info.decimals as number,
      programId: info.value.owner.toBase58(),
    };
  });
}

// ── Holdings ────────────────────────────────────────────────────────────────

export interface Holding {
  mint: string;
  decimals: number;
  /** Balance in the token's smallest unit, as a string to keep full precision. */
  amountBase: string;
  amount: number;
}

/** SOL plus every fungible token balance in a wallet. */
export async function getHoldings(owner: PublicKey): Promise<Holding[]> {
  const c = connection();
  const [lamports, classic, token2022] = await Promise.all([
    c.getBalance(owner),
    c.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
    c.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }),
  ]);

  const byMint = new Map<string, { decimals: number; base: bigint }>();
  for (const { account } of [...classic.value, ...token2022.value]) {
    const info = account.data.parsed?.info;
    if (!info || info.state === "frozen") continue;
    const base = BigInt(info.tokenAmount.amount as string);
    const decimals = info.tokenAmount.decimals as number;
    // Zero balances are noise; a supply-of-one token with no decimals is an NFT.
    if (base === 0n || (decimals === 0 && base === 1n)) continue;
    const mint = info.mint as string;
    const seen = byMint.get(mint);
    byMint.set(mint, { decimals, base: (seen?.base ?? 0n) + base });
  }

  const holdings: Holding[] = [
    { mint: SOL_MINT, decimals: 9, amountBase: String(lamports), amount: lamports / 1e9 },
  ];
  for (const [mint, { decimals, base }] of byMint) {
    if (mint === SOL_MINT) continue; // wrapped SOL is rare and would double up the SOL row
    holdings.push({ mint, decimals, amountBase: base.toString(), amount: Number(base) / 10 ** decimals });
  }
  return holdings;
}

// ── Transactions ────────────────────────────────────────────────────────────

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

const SYSTEM_PROGRAM = SystemProgram.programId.toBase58();

/**
 * Builds an unsigned transfer of SOL or a token from the user's wallet to an
 * exchange deposit address.
 *
 * It is a plain top-level transfer on purpose. Exchanges credit deposits by
 * watching for exactly this; a swap that pays out straight to the exchange
 * moves the funds inside another program's instruction, which some deposit
 * scanners miss.
 */
export async function buildTransfer(args: {
  from: PublicKey;
  to: PublicKey;
  mint: string;
  amountBase: bigint;
}): Promise<string> {
  const { from, to, mint, amountBase } = args;
  const c = connection();

  if (amountBase <= 0n) throw new BadRequest("The amount to send must be more than zero.");
  if (to.equals(from)) throw new BadRequest("The deposit address is your own wallet.");
  if (!PublicKey.isOnCurve(to.toBytes())) {
    throw new BadRequest(
      "That is not a wallet address. Copy the deposit address shown by the exchange.",
    );
  }
  const destination = await c.getAccountInfo(to);
  if (destination && destination.owner.toBase58() !== SYSTEM_PROGRAM) {
    throw new BadRequest(
      "That address is a token account or a program, not a wallet. Copy the deposit address shown by the exchange.",
    );
  }

  const instructions: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: mint === SOL_MINT ? 5_000 : 120_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
  ];

  if (mint === SOL_MINT) {
    instructions.push(
      SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: amountBase }),
    );
  } else {
    const info = await getMintInfo(mint);
    const programId = new PublicKey(info.programId);
    const mintKey = new PublicKey(mint);
    const source = getAssociatedTokenAddressSync(mintKey, from, false, programId);
    const target = getAssociatedTokenAddressSync(mintKey, to, false, programId);
    instructions.push(
      // Creates the exchange's token account if this is the first deposit of
      // this token to that address; does nothing when it already exists.
      createAssociatedTokenAccountIdempotentInstruction(from, target, to, mintKey, programId),
      createTransferCheckedInstruction(source, mintKey, target, from, amountBase, info.decimals, [], programId),
    );
  }

  const { blockhash } = await c.getLatestBlockhash();
  const message = new TransactionMessage({
    payerKey: from,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();
  return toBase64(new VersionedTransaction(message).serialize());
}

export interface Simulation {
  ok: boolean;
  /** Why the transaction would fail, in the chain's own words. */
  error: string | null;
  logs: string[];
}

/** Dry-runs an unsigned transaction so a failure shows up before the wallet prompt. */
export async function simulate(txBase64: string): Promise<Simulation> {
  const tx = VersionedTransaction.deserialize(fromBase64(txBase64));
  const { value } = await connection().simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
  });
  return {
    ok: value.err === null,
    error: value.err === null ? null : JSON.stringify(value.err),
    logs: (value.logs ?? []).slice(-8),
  };
}

export async function sendSigned(txBase64: string): Promise<string> {
  return connection().sendRawTransaction(fromBase64(txBase64), { maxRetries: 5 });
}

export interface TxStatus {
  state: "pending" | "confirmed" | "failed";
  error: string | null;
  /** Units of `mint` the owner's balance grew by, once confirmed. */
  received: number | null;
}

/**
 * Where a sent transaction stands. With `owner` and `mint` it also reports
 * how much of that token the wallet gained, read from the transaction's own
 * before and after balances: the real output of a swap, not the quote.
 */
export async function txStatus(signature: string, owner?: PublicKey, mint?: string): Promise<TxStatus> {
  const c = connection();
  const { value } = await c.getSignatureStatuses([signature], { searchTransactionHistory: true });
  const status = value[0];
  if (!status) return { state: "pending", error: null, received: null };
  if (status.err) return { state: "failed", error: JSON.stringify(status.err), received: null };
  if (status.confirmationStatus === "processed") return { state: "pending", error: null, received: null };

  let received: number | null = null;
  if (owner && mint) {
    const tx = await c.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 });
    const meta = tx?.meta;
    if (tx && meta) {
      if (mint === SOL_MINT) {
        const i = tx.transaction.message.accountKeys.findIndex((k) => k.pubkey.equals(owner));
        const pre = meta.preBalances[i];
        const post = meta.postBalances[i];
        if (pre !== undefined && post !== undefined) received = (post - pre) / 1e9;
      } else {
        const who = owner.toBase58();
        const total = (rows: typeof meta.postTokenBalances) =>
          (rows ?? [])
            .filter((b) => b.owner === who && b.mint === mint)
            .reduce((sum, b) => sum + (b.uiTokenAmount.uiAmount ?? 0), 0);
        received = total(meta.postTokenBalances) - total(meta.preTokenBalances);
      }
    }
  }
  return { state: "confirmed", error: null, received };
}
