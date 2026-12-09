import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { gameDayHeader } from "@dugout-desk/api/rules";
import { notFound } from "next/navigation";
import { classifyDate } from "../lib/dates";
import { loadHeaderGames } from "../lib/desk";
import { GameHeader } from "./header";
import styles from "./header.module.css";

export const dynamic = "force-dynamic";

const DATES = ["2024-07-01", "2024-07-02", "2024-07-03", "2024-07-04"] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const params = await searchParams;
  const date = params.date ?? "2024-07-02";
  if (params.date !== undefined && classifyDate(params.date) === "malformed") {
    notFound();
  }
  const games = await loadHeaderGames(date);
  const view =
    games.length === 0 ? { kind: "no-game" as const, date } : gameDayHeader(CLUB_TEAM_ID, games);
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
