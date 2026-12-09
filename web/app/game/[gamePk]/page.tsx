import path from "node:path";
import { loadBoard } from "@dugout-desk/api/gameday";

export const dynamic = "force-dynamic";

export default async function GamePage({ params }: { params: Promise<{ gamePk: string }> }) {
  const { gamePk } = await params;
  const board = loadBoard(path.join(process.cwd(), "..", "fixtures"));
  const pk = Number(gamePk);
  const hits = board.pitchers.flatMap((pitcher) =>
    pitcher.appearances
      .filter((appearance) => appearance.gamePk === pk)
      .map((appearance) => ({ pitcher: pitcher.name, ...appearance })),
  );
  return (
    <main>
      <h1>Game {gamePk}</h1>
      {hits.length === 0 ? <p>No appearances in the board fixture.</p> : null}
      <ul>
        {hits.map((hit) => (
          <li key={hit.id}>
            appearance {hit.id}, {hit.pitcher}, {hit.date}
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
