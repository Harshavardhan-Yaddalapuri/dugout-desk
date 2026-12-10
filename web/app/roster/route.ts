import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import { renderRoster, rosterFact } from "@dugout-desk/api/roster";
import { isCalendarDate } from "@dugout-desk/api/window";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "2024-06-18";
  if (!isCalendarDate(date)) {
    return html("date must be a real calendar day", 400);
  }
  const repo = createRepository();
  const stints = await repo.listRosterStints(CLUB_TEAM_ID, date);
  const pitchers = [];
  for (const stint of stints) {
    if (stint.position !== "P" && stint.position !== "TWP") {
      continue;
    }
    const person = await repo.getPerson(stint.personId);
    pitchers.push(
      renderRoster(
        rosterFact({
          personId: stint.personId,
          name: person?.fullName ?? `Person ${stint.personId}`,
          statusCode: stint.statusCode,
          fromDate: stint.fromDate,
          rosterType: stint.rosterType,
        }),
      ),
    );
  }
  const list = pitchers.map((line) => `<li>${line}</li>`).join("");
  return html(`<h1>Roster ${date}</h1><ul>${list}</ul>`, 200);
}

function html(body: string, status: number): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>Roster</title></head><body><main>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
