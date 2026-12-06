"use client";

/**
 * Thin browser wallet bridge. Detects Phantom, Solflare and Backpack via the
 * injected providers, and can also watch any address without keys.
 */

export interface BrowserWallet {
  name: string;
  icon?: string;
  publicKey: { toBase58(): string } | null;
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect(): Promise<void>;
  signTransaction<T>(tx: T): Promise<T>;
  on?(event: "disconnect" | "accountChanged", handler: (...args: unknown[]) => void): void;
  off?(event: "disconnect" | "accountChanged", handler: (...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    solana?: BrowserWallet & { isPhantom?: boolean };
    solflare?: BrowserWallet & { isSolflare?: boolean };
    backpack?: { solana?: BrowserWallet };
  }
}

export interface DetectedWallet {
  id: string;
  name: string;
  get: () => BrowserWallet | undefined;
}

export function detectWallets(): DetectedWallet[] {
  if (typeof window === "undefined") return [];
  const found: DetectedWallet[] = [];
  if (window.solana?.isPhantom) {
    found.push({ id: "phantom", name: "Phantom", get: () => window.solana });
  }
  if (window.solflare?.isSolflare) {
    found.push({ id: "solflare", name: "Solflare", get: () => window.solflare });
  }
  if (window.backpack?.solana) {
    found.push({ id: "backpack", name: "Backpack", get: () => window.backpack?.solana });
  }
  // Generic injected provider that is none of the above.
  if (window.solana && !window.solana.isPhantom && !found.some((w) => w.get() === window.solana)) {
    found.push({ id: "injected", name: "Solana wallet", get: () => window.solana });
  }
  return found;
}

/** Decodes a base64 VersionedTransaction, asks the wallet to sign, returns base64. */
export async function signBase64Tx(wallet: BrowserWallet, txBase64: string): Promise<string> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  const bytes = Uint8Array.from(atob(txBase64), (c) => c.charCodeAt(0));
  const tx = VersionedTransaction.deserialize(bytes);
  const signed = await wallet.signTransaction(tx);
  const raw = signed.serialize();
  let binary = "";
  for (const b of raw) binary += String.fromCharCode(b);
  return btoa(binary);
}
