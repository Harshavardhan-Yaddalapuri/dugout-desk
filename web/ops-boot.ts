import { bootOps, captureError, openErrorStore } from "@dugout-desk/api/observe";
import { acceptRequestId, releaseId, routeTemplate } from "@dugout-desk/api/request-id";

export function boot(): void {
  bootOps();
}

export async function capture(
  error: unknown,
  request: { path: string; headers: NodeJS.Dict<string | string[]> },
): Promise<void> {
  const raw = request.headers["x-request-id"];
  const inbound = Array.isArray(raw) ? raw[0] : raw;
  await captureError(openErrorStore(), {
    error,
    route: routeTemplate(request.path),
    requestId: acceptRequestId(inbound ?? null),
    at: new Date().toISOString(),
    release: releaseId(),
  });
}
