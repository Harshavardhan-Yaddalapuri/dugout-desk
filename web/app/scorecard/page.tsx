import { CLUB_TEAM_ID, SEASON_MAX, SEASON_MIN } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import { defaultRules } from "@dugout-desk/api/rules";
import { rollup, rulesHash, scoreRange } from "@dugout-desk/api/scorecard";
import styles from "../scorecard.module.css";

export const dynamic = "force-dynamic";

export default async function ScorecardPage() {
  const from = `${SEASON_MIN}-01-01`;
  const to = `${SEASON_MAX}-12-31`;
  const entries = await scoreRange(createRepository(), {
    clubId: CLUB_TEAM_ID,
    from,
    to,
    rules: defaultRules,
  });
  const report = rollup(entries, { from, to, rulesHash: rulesHash(defaultRules) });
  const games = [...new Set(entries.map((entry) => entry.gamePk))].sort(
    (left, right) => left - right,
  );
  return (
    <main>
      <h1>Scorecard</h1>
      <p>Computed from the data loaded.</p>
      <p>
        Down-call accuracy {report.accuracy ?? "none"} on n = {report.n} ({report.hits} hits,{" "}
        {report.misses} misses). Available and Limited calls are not counted as right or wrong.
      </p>
      <p>
        Available calls {report.available.calls}, appeared {report.available.appeared}. Limited
        calls {report.limited.calls}, appeared {report.limited.appeared}. Incomplete{" "}
        {report.incomplete}, excluded from accuracy.
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Month</th>
            <th>Hits</th>
            <th>Misses</th>
            <th>n</th>
            <th>Accuracy</th>
          </tr>
        </thead>
        <tbody>
          {report.months.map((month) => (
            <tr key={month.month}>
              <td>{month.month}</td>
              <td>{month.hits}</td>
              <td>{month.misses}</td>
              <td>{month.n}</td>
              <td>{month.accuracy ?? "none"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul>
        {games.map((gamePk) => (
          <li key={gamePk}>
            <a href={`/scorecard/game/${gamePk}`}>Game {gamePk}</a>
          </li>
        ))}
      </ul>
      <p>
        <a href="/board">Bullpen board</a>
      </p>
    </main>
  );
}
