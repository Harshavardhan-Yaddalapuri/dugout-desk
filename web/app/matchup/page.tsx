import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { matchupGrid } from "@dugout-desk/api/matchup";
import { createRepository } from "@dugout-desk/api/repository";
import { boardRows, defaultRules, resolveAsOf } from "@dugout-desk/api/rules";
import { loadClubPitchers } from "@dugout-desk/api/scorecard";
import { notFound } from "next/navigation";
import { loadHeaderGames } from "../../lib/desk";
import { MatchupCell } from "./cell";
import styles from "./matchup.module.css";

export const dynamic = "force-dynamic";

export default async function MatchupPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; gamePk?: string }>;
}) {
  const params = await searchParams;
  const date = params.date ?? "";
  const gamePk = Number(params.gamePk);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(gamePk)) {
    notFound();
  }
  const repo = createRepository();
  const game = await repo.getGame(gamePk);
  if (!game || game.officialDate !== date) {
    notFound();
  }
  const clubHome = game.homeTeamId === CLUB_TEAM_ID;
  const opponentId = clubHome ? game.awayTeamId : game.homeTeamId;
  const starterId = clubHome ? game.homeProbableId : game.awayProbableId;
  const [loaded, header, stints, plates] = await Promise.all([
    loadClubPitchers(repo, CLUB_TEAM_ID, date),
    loadHeaderGames(date),
    repo.listRosterStints(opponentId, date),
    repo.listPlateAppearances(date),
  ]);
  const asOf = resolveAsOf(date, CLUB_TEAM_ID, header);
  const board = boardRows(loaded, asOf, defaultRules);
  const relievers = [];
  for (const row of board) {
    const pitcher = loaded.find((item) => item.personId === row.personId);
    if (!pitcher || pitcher.appearances.some((item) => item.isStarter)) {
      continue;
    }
    if (row.personId === starterId) {
      continue;
    }
    const person = await repo.getPerson(row.personId);
    const throws = person?.throws === "L" || person?.throws === "R" ? person.throws : null;
    relievers.push({
      personId: row.personId,
      name: row.name,
      throws,
      state: row.state,
    });
  }
  const opponents = [];
  for (const stint of stints) {
    if (stint.rosterType !== "active" || stint.position === "P") {
      continue;
    }
    const person = await repo.getPerson(stint.personId);
    if (!person) {
      continue;
    }
    opponents.push({ personId: person.id, name: person.fullName });
  }
  const grid = matchupGrid({ date, gamePk, relievers, opponents, plates });
  return (
    <main>
      <h1>Matchup {date}</h1>
      <p>
        <a href="/board">Bullpen board</a>
      </p>
      <div className={styles.scroll} data-grid>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Reliever</th>
              {grid.hitters.map((hitter) => (
                <th key={hitter.personId}>
                  {hitter.name}
                  <br />
                  {hitter.pa} PA
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => (
              <tr key={row.personId} data-person={row.personId}>
                <th>
                  {row.name}
                  <span className={styles.chip}>{row.state}</span>
                </th>
                {row.cells.map((cell, index) => {
                  const hitter = grid.hitters[index];
                  if (!hitter) {
                    return null;
                  }
                  return (
                    <td key={hitter.personId}>
                      {cell.kind === "none" ? (
                        "no data"
                      ) : (
                        <MatchupCell
                          text={cell.text}
                          pa={cell.pa}
                          confidence={cell.confidence}
                          tooltip={cell.tooltip}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
