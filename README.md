# BahtRoute

Know your baht before you send.

BahtRoute prices every way to turn a Solana token into Thai baht on Bitkub — sell it as-is, or swap to USDT, USDC or SOL on Jupiter first — then builds the wallet-signed swap and deposit transactions for the route you pick.

Built for the [Coingecko × Superteam Long Tail Consumer Apps](https://earn.superteam.fun) hackathon.

**Live:** [https://bahtroute.vercel.app](https://bahtroute.vercel.app) · **Demo script:** [DEMO.md](./DEMO.md) · **Repo:** [Poomchaio/bahtroute](https://github.com/Poomchaio/bahtroute)

## What it does

1. Loads Bitkub’s Solana-reachable THB markets against Coingecko’s world price.
2. Quotes direct vs via-USDT / via-USDC / via-SOL routes on live order books + Jupiter.
3. Ranks by net baht after Bitkub trading and bank withdrawal fees.
4. Lets you connect Phantom / Solflare / Backpack (or watch an address), swap on Solana, and send to your Bitkub deposit address.

The product never holds funds and never places Bitkub sell orders — you sell and withdraw on Bitkub yourself.

## Setup

```bash
pnpm install
cp .env.example .env.local
# Optional but recommended: paste a Coingecko Analyst / Demo key
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

| Variable | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Coingecko key. Empty → public endpoints + GeckoTerminal fallback |
| `COINGECKO_API_TIER` | `pro` (Analyst / paid) or `demo` |
| `SOLANA_RPC_URL` | RPC for balances, simulation, send (public works for light use) |
| `JUPITER_API_BASE` | Jupiter swap API (default lite endpoint needs no key) |

Claim a Coingecko hackathon API key by **12 Dec 2026**; submission deadline is **15 Dec 2026 UTC**.

## Scripts

| Command | What |
| --- | --- |
| `pnpm dev` | Next.js app |
| `pnpm build` / `pnpm start` | Production |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest (route math + tokens) |
| `pnpm log` | Append Bitkub-vs-world gaps to `data/gap-log.jsonl` every ~5 min (feeds the chart) |
| `pnpm exec tsx scripts/smoke.ts` | Live API smoke (markets, quote, optional dry-run) |

## API

| Route | Notes |
| --- | --- |
| `GET /api/markets` | Solana-reachable Bitkub pairs + world gaps |
| `GET /api/quote?mint=&amount=` | Ranked cash-out routes |
| `GET /api/holdings?address=` | Wallet tokens valued in THB |
| `GET /api/history?symbol=` | Recorded gap series |
| `POST /api/tx/swap` | Build + simulate Jupiter swap tx |
| `POST /api/tx/transfer` | Build + simulate SPL / SOL transfer |
| `POST /api/tx/send` | Broadcast a signed base64 tx |
| `GET /api/tx/status?sig=` | Confirmation (+ optional received amount) |

## Caveats for judges / foreigners

- Cash-out to a Thai bank on Bitkub requires Thai residency and a local bank account. Anyone can still use the quote board and Solana swap/transfer steps.
- USDT / USDC Solana deposits on Bitkub are marked `check` — confirm the deposit page offers Solana before sending. The UI prefers a “certain” route (often via-SOL) when the top route is uncertain.
- Figures are estimates at quote time; prices move while you sign.

## Stack

Next.js 16 (App Router) · React 19 · Coingecko / GeckoTerminal · Bitkub public API · Jupiter lite swap · Solana web3.js
