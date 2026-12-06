import { respond } from "@/lib/api";
import { readHistory } from "@/lib/history";

/** GET /api/history?symbol=JUP — the recorded price gap for one exchange symbol. */
export function GET(request: Request) {
  return respond(async () => {
    const symbol = new URL(request.url).searchParams.get("symbol") ?? "";
    return { symbol, points: /^[A-Z0-9]{1,12}$/.test(symbol) ? await readHistory(symbol) : [] };
  });
}
