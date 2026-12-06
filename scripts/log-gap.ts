/**
 * Records the exchange's prices against the world price every five minutes,
 * to data/gap-log.jsonl. The page charts this file.
 *
 *   pnpm log          run until stopped
 *   pnpm log --once   record one snapshot and exit
 */
import { appendSnapshot } from "../src/lib/history";
import { getMarkets } from "../src/lib/markets";

try {
  process.loadEnvFile();
} catch {
  // No .env file: run on the keyless endpoints.
}

const INTERVAL_MS = 5 * 60_000;

async function snapshot() {
  const stamp = new Date().toISOString();
  try {
    const markets = await getMarkets();
    const count = await appendSnapshot(markets);
    const usdt = markets.rows.find((r) => r.symbol === "USDT");
    console.log(`${stamp}  ${count} pairs  USDT gap ${usdt?.gapPct?.toFixed(2) ?? "?"}%`);
  } catch (err) {
    // One missed snapshot is fine; keep the logger alive for the next one.
    console.error(`${stamp}  snapshot failed: ${err instanceof Error ? err.message : err}`);
  }
}

await snapshot();
if (!process.argv.includes("--once")) setInterval(snapshot, INTERVAL_MS);
