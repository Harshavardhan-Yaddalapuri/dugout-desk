import { acceptRequestId } from "@dugout-desk/api/request-id";
import { isCalendarDate } from "@dugout-desk/api/window";
import { type NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest): NextResponse {
  const requestId = acceptRequestId(request.headers.get("x-request-id"));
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
  matcher: ["/", "/board", "/matchup", "/card", "/cost", "/roster", "/ops", "/api/:path*"],
};
