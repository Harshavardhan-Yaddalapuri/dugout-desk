import { createRepository } from "@dugout-desk/api/repository";

export const dynamic = "force-dynamic";

export default async function GamePage({ params }: { params: Promise<{ gamePk: string }> }) {
  const { gamePk } = await params;
  const pk = Number(gamePk);
  const appearances = Number.isInteger(pk) ? await createRepository().listAppearances(pk) : [];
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
