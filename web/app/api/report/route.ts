import {
  clientKey,
  lookupCell,
  openReportStore,
  readReportBody,
  sharedLimiter,
  submitReport,
} from "@dugout-desk/api/reports";
import { createRepository } from "@dugout-desk/api/repository";

export async function POST(request: Request) {
  const read = await readReportBody(request);
  if (!read.ok) {
    return Response.json({ error: read.error }, { status: read.status });
  }
  const repo = createRepository();
  const result = await submitReport({
    body: read.body,
    clientKey: clientKey(request.headers),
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
