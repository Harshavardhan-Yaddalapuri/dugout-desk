import { costResponse } from "../../lib/cost";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const result = await costResponse({
    date: url.searchParams.get("date") ?? undefined,
    gamePk: url.searchParams.get("gamePk") ?? undefined,
    pitcher: url.searchParams.get("pitcher") ?? undefined,
    pitches: url.searchParams.get("pitches") ?? undefined,
  });
  return new Response(result.html, {
    status: result.status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
