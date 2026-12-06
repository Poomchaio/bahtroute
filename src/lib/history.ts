import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Markets } from "./markets";

/**
 * A local record of the exchange's prices against the world price.
 *
 * Coingecko serves live exchange tickers but no history of them, so the only
 * way to show whether today's gap is normal is to write it down. One line of
 * JSON per snapshot:  { t, rows: { SYMBOL: [bid, worldThb] } }
 */
const FILE = path.join(process.cwd(), "data", "gap-log.jsonl");
/** Bundled snapshots for demos / Vercel (read-only FS cannot append gap-log). */
const SEED = path.join(process.cwd(), "data", "gap-seed.jsonl");

interface Snapshot {
  t: string;
  rows: Record<string, [bid: number, worldThb: number]>;
}

export async function appendSnapshot(markets: Markets): Promise<number> {
  const rows: Snapshot["rows"] = {};
  for (const r of markets.rows) {
    if (r.worldThb !== null) rows[r.symbol] = [r.bid, r.worldThb];
  }
  await mkdir(path.dirname(FILE), { recursive: true });
  await appendFile(FILE, `${JSON.stringify({ t: markets.asOf, rows } satisfies Snapshot)}\n`);
  return Object.keys(rows).length;
}

export interface GapPoint {
  t: string;
  /** Exchange buying price against the world price, in percent. */
  gapPct: number;
  /** The same for USDT at that moment: what swapping first would have earned. */
  usdtGapPct: number | null;
}

const gap = (pair: [number, number] | undefined) => (pair ? (pair[0] / pair[1] - 1) * 100 : null);

async function readJsonl(file: string): Promise<Snapshot[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  const out: Snapshot[] = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as Snapshot);
    } catch {
      // A line cut short by a crash mid-write is skipped, not fatal.
    }
  }
  return out;
}

/** The recorded gap for one symbol, oldest first. Seed fills the chart on deploy. */
export async function readHistory(symbol: string): Promise<GapPoint[]> {
  const snaps = [...(await readJsonl(SEED)), ...(await readJsonl(FILE))];
  snaps.sort((a, b) => a.t.localeCompare(b.t));
  const points: GapPoint[] = [];
  for (const snap of snaps) {
    const gapPct = gap(snap.rows[symbol]);
    if (gapPct !== null) points.push({ t: snap.t, gapPct, usdtGapPct: gap(snap.rows.USDT) });
  }
  return points;
}
