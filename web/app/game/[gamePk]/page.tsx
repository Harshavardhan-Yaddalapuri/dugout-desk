import { createRepository } from "@dugout-desk/api/repository";
import { notFound } from "next/navigation";
import { parseGamePk } from "../../../lib/game-pk";

export const dynamic = "force-dynamic";

export default async function GamePage({ params }: { params: Promise<{ gamePk: string }> }) {
  const { gamePk } = await params;
  const pk = parseGamePk(gamePk);
  if (pk === null) {
    notFound();
  }
  const appearances = await createRepository().listAppearances(pk);
  return (
    <main>
      <h1>Game {gamePk}</h1>
      {appearances.length === 0 ? <p>No appearances in the desk database.</p> : null}
      <ul>
        {appearances.map((appearance) => (
          <li key={appearance.id}>
            appearance {appearance.id}, {appearance.pitches ?? "incomplete"} pitches,{" "}
            {appearance.battersFaced ?? "incomplete"} batters faced
          </li>
        ))}
      </ul>
      <p>
        <a href={`https://www.mlb.com/gameday/${gamePk}`}>MLB gameday {gamePk}</a>
      </p>
      <p>
        <a href="/board">Back to the board</a>
      </p>
    </main>
  );
}
