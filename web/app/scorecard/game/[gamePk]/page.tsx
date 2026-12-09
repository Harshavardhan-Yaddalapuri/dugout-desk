import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import { defaultRules } from "@dugout-desk/api/rules";
import { scoreRange } from "@dugout-desk/api/scorecard";
import { notFound } from "next/navigation";
import { parseGamePk } from "../../../../lib/game-pk";
import styles from "../../../scorecard.module.css";

export const dynamic = "force-dynamic";

export default async function ScorecardGamePage({
  params,
}: {
  params: Promise<{ gamePk: string }>;
}) {
  const { gamePk } = await params;
  const pk = parseGamePk(gamePk);
  if (pk === null) {
    notFound();
  }
  const repo = createRepository();
  const game = await repo.getGame(pk);
  if (!game) {
    notFound();
  }
  const entries = await scoreRange(repo, {
    clubId: CLUB_TEAM_ID,
    from: game.officialDate,
    to: game.officialDate,
    rules: defaultRules,
  });
  const rows = entries.filter((entry) => entry.gamePk === pk);
  if (rows.length === 0) {
    notFound();
  }
  return (
    <main>
      <h1>Scorecard {game.officialDate}</h1>
      <p>Game {pk}</p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Pitcher</th>
            <th>Verdict</th>
            <th>Driving rule</th>
            <th>Appeared</th>
            <th>Pitches</th>
            <th>Outcome</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.personId} data-person={row.personId}>
              <td>{row.name}</td>
              <td>{row.verdict}</td>
              <td>{row.drivingRule ?? "none"}</td>
              <td>{row.appeared ? "yes" : "no"}</td>
              <td>{row.pitches === null ? "none" : row.pitches}</td>
              <td>{row.outcome}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <a href="/scorecard">Season scorecard</a>
      </p>
    </main>
  );
}
