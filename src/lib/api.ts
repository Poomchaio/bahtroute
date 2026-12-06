import { UpstreamError } from "./http";
import { BadRequest } from "./solana";

/**
 * Runs an API handler and turns failures into JSON the page can show:
 *   400  the user can fix it (bad address, bad amount)
 *   502  a data source did not answer
 *   500  a bug
 */
export async function respond<T>(run: () => Promise<T>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (err) {
    if (err instanceof BadRequest) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof UpstreamError) {
      console.error(err.message);
      const reason = err.status === 429 ? "is rate-limiting requests" : "did not answer";
      return Response.json(
        { error: `${err.service} ${reason}. Wait a few seconds and try again.` },
        { status: 502 },
      );
    }
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    if (body && typeof body === "object") return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new BadRequest("The request body must be JSON.");
}
