export const dynamic = "force-dynamic";

export function GET(): Response {
  if (process.env.NODE_ENV !== "test") {
    return new Response(null, { status: 404 });
  }
  throw new Error("deliberate failure user@example.com pitch 123");
}
