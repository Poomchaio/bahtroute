/**
 * Live end-to-end check of the data path, no browser needed:
 *   pnpm tsx scripts/smoke.ts [mint] [amount]
 * Prints the market board, a full route comparison, and dry-runs both
 * transactions against mainnet for a real holder of the token.
 */
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { jupiterSwapTransaction } from "../src/lib/jupiter";
import { getMarkets } from "../src/lib/markets";
import { getQuote } from "../src/lib/quote";
import { buildTransfer, connection, getMintInfo, simulate } from "../src/lib/solana";
import { SOL_MINT, toBaseUnits } from "../src/lib/tokens";

try {
  process.loadEnvFile();
} catch {
  // keyless
}

const mint = process.argv[2] ?? "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const amount = process.argv[3] ?? "5000";

const markets = await getMarkets();
console.log(`\n${markets.exchange.name}: ${markets.rows.length} Solana-reachable baht pairs, USD/THB ${markets.usdThb?.toFixed(3)}`);
for (const r of markets.rows.slice(0, 12)) {
  console.log(
    `  ${r.symbol.padEnd(7)} bid ${String(r.bid).padEnd(12)} gap ${(r.gapPct ?? NaN).toFixed(2).padStart(6)}%  spread ${r.spreadPct.toFixed(2)}%  ${r.deposit}${r.routed ? "  routed" : ""}`,
  );
}

const quote = await getQuote(mint, amount);
console.log(`\n${quote.amount} ${quote.token.symbol}: world value ฿${quote.worldValueThb?.toFixed(2)}`);
for (const r of quote.routes) {
  console.log(
    `  ${r.id.padEnd(9)} sell ${r.sellQty.toFixed(4)} ${r.sellSymbol.padEnd(5)} net ฿${r.netThb.toFixed(2)} (min ฿${r.netThbMin.toFixed(2)}) viable=${r.viable} ${r.warnings.join(",")}`,
  );
}
console.log(`  best ${quote.bestId}, certain ${quote.bestCertainId}, extra ฿${quote.extraThb?.toFixed(2)} (${quote.extraPct?.toFixed(2)}%)`);
console.log(`  pool ${quote.pool?.name} $${quote.pool?.reserveUsd.toFixed(0)}`);

// Dry-run the transactions as a wallet that really holds the token. Nothing
// is signed or sent. The default is a large exchange wallet, which holds
// most listed tokens; pass another address as the third argument.
const holder = new PublicKey(process.argv[4] ?? "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9");
const mintInfo = await getMintInfo(mint);
const held =
  mint === SOL_MINT
    ? (await connection().getBalance(holder)) / 1e9
    : await connection()
        .getTokenAccountBalance(
          getAssociatedTokenAddressSync(new PublicKey(mint), holder, false, new PublicKey(mintInfo.programId)),
        )
        .then((b) => b.value.uiAmount ?? 0)
        .catch(() => 0);
if (held < quote.amount) {
  console.log(`\n${holder.toBase58()} holds ${held} ${quote.token.symbol}: too little to dry-run ${quote.amount}.`);
} else {
  console.log(`\nDry-run as holder ${holder.toBase58()} (${held} ${quote.token.symbol})`);
  const swapRoute = quote.routes.find((r) => r.swap);
  if (swapRoute?.swap) {
    const tx = await jupiterSwapTransaction(swapRoute.swap.quote, holder.toBase58());
    const sim = await simulate(tx);
    console.log(`  swap ${swapRoute.id}: ${sim.ok ? "would succeed" : `would fail ${sim.error}`}`);
    if (!sim.ok) console.log(sim.logs.join("\n"));
  }
  // A fresh, empty address stands in for the exchange deposit address, which
  // also exercises the "first deposit creates the token account" path.
  const deposit = process.argv[5] ? new PublicKey(process.argv[5]) : Keypair.generate().publicKey;
  const transfer = await buildTransfer({
    from: holder,
    to: deposit,
    mint,
    amountBase: toBaseUnits(amount, quote.token.decimals),
  });
  const sim = await simulate(transfer);
  console.log(`  transfer: ${sim.ok ? "would succeed" : `would fail ${sim.error}`}`);
  if (!sim.ok) console.log(sim.logs.join("\n"));
}
