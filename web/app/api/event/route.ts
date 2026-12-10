import { acceptEvent, openEventStore } from "@dugout-desk/api/events";
import { ReportLimiter } from "@dugout-desk/api/reports";

export const dynamic = "force-dynamic";

const limiter = new ReportLimiter();

export async function POST(request: Request) {
  const result = await acceptEvent({
    request,
    store: openEventStore(),
    limiter,
  });
  if (result.error) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return new Response(null, { status: result.status });
}
