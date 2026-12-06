# Demo script (≈3 minutes)

Production URL: **https://bahtroute.vercel.app**

## Setup before judges arrive

1. Open the production site on a laptop with Phantom (or Solflare) installed.
2. Have a Bitkub deposit page ready in another tab (SOL → Deposit → Solana network) if you will show the send step.
3. Optional: a small amount of SOL + any listed token (JUP works well) in the demo wallet.

## Talk track

1. **Ranked board first**  
   Hero shows the top edge (e.g. +1.9% vs selling as-is). The table under **Best rates right now** ranks every Bitkub Solana token — swap-to-SOL/USDT tips float to the top.

2. **Tap a row (JUP works well)**  
   It scrolls to route pricing and quotes your amount. Point at via-SOL vs direct baht.

3. **Route warnings**  
   via-USDT / via-USDC say “confirm Solana deposit”; prefer via-SOL when judges ask.

4. **Thai**  
   Toggle **ไทย** — full UI bilingual.

5. **Wallet (if time)**  
   Connect Phantom → swap dry-run → Bitkub Solana deposit → send.  
   App never sells on Bitkub; last step opens the Bitkub market.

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
