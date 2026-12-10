import { acceptEvent, openEventStore } from "@dugout-desk/api/events";
import { ReportLimiter } from "@dugout-desk/api/reports";

export const dynamic = "force-dynamic";

const widened = process.env.DUGOUT_TEST_ROUTES === "1";
const limiter = new ReportLimiter(widened ? 10_000 : 10, 3_600_000, widened ? 100_000 : 100);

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
