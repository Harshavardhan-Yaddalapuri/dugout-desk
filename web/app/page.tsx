import path from "node:path";
import { loadGameDay } from "@dugout-desk/api/gameday";
import { gameDayHeader } from "@dugout-desk/api/rules";
import { GameHeader } from "./header";
import styles from "./header.module.css";

export const dynamic = "force-dynamic";

const DATES = ["2024-07-01", "2024-07-02", "2024-07-03", "2024-07-04"] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const params = await searchParams;
  const card = loadGameDay(path.join(process.cwd(), "..", "fixtures"));
  const date = params.date && card.dates[params.date] ? params.date : "2024-07-02";
  const view = gameDayHeader(card.clubId, card.dates[date] ?? []);
  return (
    <main>
      <GameHeader view={view} />
      <nav className={styles.dates}>
        <a href="/board">Bullpen board</a>
        {DATES.map((day) => (
          <a key={day} href={`/?date=${day}`}>
            {day}
          </a>
        ))}
      </nav>
    </main>
  );
}
