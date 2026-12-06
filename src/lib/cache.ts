import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

interface Entry {
  value: unknown;
  expires: number;
}

// Kept on globalThis so the cache survives Next.js dev-mode module reloads.
const store = globalThis as typeof globalThis & {
  __bahtCache?: Map<string, Entry>;
  __bahtInflight?: Map<string, Promise<unknown>>;
};
const mem = (store.__bahtCache ??= new Map());
const inflight = (store.__bahtInflight ??= new Map());

const DISK_DIR = path.join(process.cwd(), ".cache");

function diskPath(key: string): string {
  return path.join(DISK_DIR, `${key.replace(/[^a-z0-9_-]+/gi, "_")}.json`);
}

async function readDisk(key: string): Promise<Entry | null> {
  try {
    return JSON.parse(await readFile(diskPath(key), "utf8")) as Entry;
  } catch {
    return null;
  }
}

async function writeDisk(key: string, entry: Entry): Promise<void> {
  try {
    await mkdir(DISK_DIR, { recursive: true });
    await writeFile(diskPath(key), JSON.stringify(entry));
  } catch {
    // A read-only filesystem only costs us the warm start.
  }
}

/**
 * Returns a cached value, loading it when missing or expired. Concurrent
 * callers share one load. If a reload fails and an older value exists, the
 * older value is returned: a slightly stale price list beats an error page.
 *
 * `disk` also persists the value under .cache/ so slow, rarely changing
 * lists survive restarts and stay inside keyless rate limits.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  opts: { disk?: boolean } = {},
): Promise<T> {
  const now = Date.now();
  let entry = mem.get(key);
  if (!entry && opts.disk) {
    const fromDisk = await readDisk(key);
    if (fromDisk) {
      entry = fromDisk;
      mem.set(key, fromDisk);
    }
  }
  if (entry && entry.expires > now) return entry.value as T;

  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const stale = entry;
  const job = (async () => {
    try {
      const value = await load();
      const fresh: Entry = { value, expires: Date.now() + ttlMs };
      mem.set(key, fresh);
      if (opts.disk) await writeDisk(key, fresh);
      return value;
    } catch (err) {
      if (stale) return stale.value as T;
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}
