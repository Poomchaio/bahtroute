# Demo script (≈3 minutes)

Production URL: **https://bahtroute.vercel.app**

## Setup before judges arrive

1. Open the production site on a laptop with Phantom (or Solflare) installed.
2. Have a Bitkub deposit page ready in another tab (SOL → Deposit → Solana network) if you will show the send step.
3. Optional: a small amount of SOL + any listed token (JUP works well) in the demo wallet.

## Talk track

1. **Hero empty → quote**  
   Pick **JUP**, amount **5000**, click **Check routes**.  
   Point at the big baht number: swap-to-SOL (or USDT) vs sending JUP as-is — usually ~1–2% more baht.

2. **Route table**  
   Show via-USDT / via-USDC warnings (“confirm Solana deposit”).  
   Prefer the **certain** route (via-SOL) if judges ask about deposits.

3. **Markets board**  
   Scroll to Bitkub vs world price — USDT/SOL often positive gap (why swap-first wins).

4. **Thai**  
   Toggle **ไทย** — full UI bilingual.

5. **Wallet (if time)**  
   Connect Phantom → swap step dry-runs on-chain before signing → paste Bitkub Solana deposit → send.  
   You never sell on Bitkub inside the app; last step is “open market on Bitkub”.

## If RPC rate-limits

Quotes and the board do **not** need Solana RPC (CoinGecko + Bitkub + Jupiter).  
Only holdings / swap / transfer use the free public RPC. Retry once, or skip the signed-tx steps and stay on the quote board.

## Env on Vercel

| Name | Value |
| --- | --- |
| `COINGECKO_API_KEY` | Hackathon Analyst key |
| `COINGECKO_API_TIER` | `pro` |
| `SOLANA_RPC_URL` | `https://solana-rpc.publicnode.com` (free; no account) |
| `JUPITER_API_BASE` | `https://lite-api.jup.ag/swap/v1` |
