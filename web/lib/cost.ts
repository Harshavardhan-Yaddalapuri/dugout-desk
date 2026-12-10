import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import {
  boardRows,
  defaultRules,
  parseCostQuery,
  projectUsage,
  rejectProposal,
  resolveAsOf,
  type UsageDay,
} from "@dugout-desk/api/rules";
import { loadBoardPitchers, loadConstraints, loadHeaderGames } from "./desk";

export async function costResponse(params: {
  date?: string;
  gamePk?: string;
  pitcher?: string;
  pitches?: string;
}): Promise<{ status: number; html: string }> {
  const parsed = parseCostQuery(params);
  if (!parsed.ok) {
    return { status: 400, html: page(parsed.message) };
  }
  const [loaded, games, constraints] = await Promise.all([
    loadBoardPitchers(parsed.date),
    loadHeaderGames(parsed.date),
    loadConstraints(parsed.date),
  ]);
  const asOf = resolveAsOf(parsed.date, CLUB_TEAM_ID, games);
  if (asOf.gamePk !== parsed.gamePk) {
    return { status: 400, html: page("unknown game") };
  }
  const rows = boardRows(loaded.pitchers, asOf, defaultRules, { constraints });
  const rejected = rejectProposal(rows, parsed.pitcher);
  if (rejected) {
    return { status: 400, html: page(rejected) };
  }
  const name = rows.find((row) => row.personId === parsed.pitcher)?.name ?? String(parsed.pitcher);
  const days = projectUsage(
    { pitchers: loaded.pitchers, rules: defaultRules, constraints },
    { personId: parsed.pitcher, pitches: parsed.pitches, date: parsed.date },
  );
  return { status: 200, html: page(renderDays(name, parsed.pitches, days)) };
}

function renderDays(name: string, pitches: number, days: readonly UsageDay[]): string {
  const blocks = days
    .map((day) => {
      const changed =
        day.changed.length === 0
          ? "none"
          : day.changed.map((row) => `${row.name} ${row.before} to ${row.after}`).join(", ");
      return `<section><h2>${day.date}</h2><p>${name} ${day.arm.before} to ${day.arm.after} after ${pitches} pitches.</p><p>Available ${day.before.Available} to ${day.after.Available}. Limited ${day.before.Limited} to ${day.after.Limited}. Down ${day.before.Down} to ${day.after.Down}.</p><p>Changed: ${changed}.</p></section>`;
    })
    .join("");
  return `<h1>Usage cost</h1>${blocks}`;
}

function page(body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Usage cost</title></head><body><main>${body}</main></body></html>`;
}
