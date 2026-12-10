import { recommend } from "@dugout-desk/api/matchup";
import { isCalendarDate } from "@dugout-desk/api/window";
import { notFound } from "next/navigation";
import { loadMatchup } from "../../lib/matchup";
import { ExportCard } from "../beacon";
import styles from "./card.module.css";

export const dynamic = "force-dynamic";

export default async function CardPage({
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
  const rows = recommend(grid);
  return (
    <main className={styles.sheet}>
      <h1>Recommendation</h1>
      <p className={styles.line}>As of {grid.generatedAt}</p>
      <p className={styles.line}>Data: MLB Stats API. © MLB. Data as of {date}.</p>
      <ol>
        {rows.map((row) => (
          <li key={row.personId}>
            {row.name}: {row.reason}
            {row.lowConfidence ? <span className={styles.flag}>small sample</span> : null}
          </li>
        ))}
      </ol>
      <p className={styles.nav}>
        <ExportCard date={date} />
        <a href={`/matchup?date=${date}&gamePk=${gamePk}`}>Matchup grid</a>
      </p>
    </main>
  );
}
