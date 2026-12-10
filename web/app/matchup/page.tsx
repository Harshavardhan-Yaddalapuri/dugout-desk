import { isCalendarDate } from "@dugout-desk/api/window";
import { notFound } from "next/navigation";
import { loadMatchup } from "../../lib/matchup";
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
  if (!isCalendarDate(date) || !Number.isInteger(gamePk)) {
    notFound();
  }
  const grid = await loadMatchup(date, gamePk);
  if (!grid) {
    notFound();
  }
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
