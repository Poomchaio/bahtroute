import { respond } from "@/lib/api";
import { getMarkets } from "@/lib/markets";

export const dynamic = "force-dynamic";

/** The exchange's baht pairs reachable from Solana, each against the world price. */
export function GET() {
  return respond(() => getMarkets());
}
