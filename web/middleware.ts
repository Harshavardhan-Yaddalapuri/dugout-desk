import { isCalendarDate } from "@dugout-desk/api/window";
import { type NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest): NextResponse {
  if (!request.nextUrl.searchParams.has("date")) {
    return NextResponse.next();
  }
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (isCalendarDate(date)) {
    return NextResponse.next();
  }
  return new NextResponse(
    "<!doctype html><html><body><main><h1>400</h1><p>date must be a real calendar day</p></main></body></html>",
    { status: 400, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export const config = {
  matcher: ["/", "/board", "/matchup", "/card", "/cost", "/roster"],
};
