export const dynamic = "force-dynamic";

export function GET(): Response {
  if (process.env.DUGOUT_TEST_ROUTES !== "1") {
    return new Response(null, { status: 404 });
  }
  throw new Error("deliberate failure user@example.com pitch 123");
}
