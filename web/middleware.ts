import { acceptRequestId } from "@dugout-desk/api/request-id";
import { isCalendarDate } from "@dugout-desk/api/window";
import { type NextRequest, NextResponse } from "next/server";
import { rateLimit, visitorAllowed, visitorKey } from "./lib/rate";

export function middleware(request: NextRequest): NextResponse {
  const requestId = acceptRequestId(request.headers.get("x-request-id"));
  const onVercel = process.env.VERCEL === "1";
  const socket = onVercel ? null : request.headers.get("x-dugout-socket");
  if (!visitorAllowed(visitorKey(request.headers, process.env, socket), Date.now(), rateLimit())) {
    return new NextResponse(JSON.stringify({ error: "too many requests", requestId }), {
      status: 429,
      headers: { "content-type": "application/json", "x-request-id": requestId },
    });
  }
  if (!request.nextUrl.searchParams.has("date")) {
    return nextWithId(request, requestId);
  }
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (isCalendarDate(date)) {
    return nextWithId(request, requestId);
  }
  return new NextResponse(
    "<!doctype html><html><body><main><h1>400</h1><p>date must be a real calendar day</p></main></body></html>",
    {
      status: 400,
      headers: { "content-type": "text/html; charset=utf-8", "x-request-id": requestId },
    },
  );
}

function nextWithId(request: NextRequest, requestId: string): NextResponse {
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
