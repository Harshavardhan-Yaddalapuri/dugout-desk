import {
  acceptRequestId,
  captureError,
  openErrorStore,
  releaseId,
  routeTemplate,
} from "@dugout-desk/api/observe";
import { clientHash, clientKey, ReportLimiter, readReportBody } from "@dugout-desk/api/reports";

export const dynamic = "force-dynamic";

const widened = process.env.DUGOUT_TEST_ROUTES === "1";
const limiter = new ReportLimiter(widened ? 10_000 : 10, 3_600_000, widened ? 100_000 : 100);

export async function POST(request: Request) {
  const read = await readReportBody(request);
  if (!read.ok) {
    return Response.json({ error: read.error }, { status: read.status });
  }
  if (!limiter.allow(clientHash(clientKey(request.headers)), Date.now())) {
    return Response.json({ error: "too many reports" }, { status: 429 });
  }
  const body = read.body;
  const message =
    body && typeof body === "object" && "message" in body && typeof body.message === "string"
      ? body.message
      : "error";
  const route =
    body && typeof body === "object" && "route" in body && typeof body.route === "string"
      ? routeTemplate(body.route)
      : "client";
  const requestId = acceptRequestId(request.headers.get("x-request-id"));
  await captureError(openErrorStore(), {
    error: new Error(message),
    route,
    requestId,
    at: new Date().toISOString(),
    release: releaseId(),
    source: "client",
  });
  return new Response(null, { status: 204, headers: { "x-request-id": requestId } });
}
