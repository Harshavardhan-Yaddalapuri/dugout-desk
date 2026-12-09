import { lookupCell, openReportStore, sharedLimiter, submitReport } from "@dugout-desk/api/reports";
import { createRepository } from "@dugout-desk/api/repository";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "body must be an object" }, { status: 400 });
  }
  const repo = createRepository();
  const result = await submitReport({
    body,
    clientKey: request.headers.get("x-forwarded-for") ?? "local",
    now: new Date(),
    store: openReportStore(),
    lookup: (cellPath) => lookupCell(repo, cellPath),
    limiter: sharedLimiter(),
  });
  if (result.report) {
    return Response.json(
      { cellPath: result.report.cellPath, createdAt: result.report.createdAt },
      { status: result.status },
    );
  }
  return Response.json({ error: result.error ?? "rejected" }, { status: result.status });
}
