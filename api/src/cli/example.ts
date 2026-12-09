import { defaultFixturesDir } from "../paths.js";
import { FixtureRepository } from "../repository/fixture.js";
import { buildYoga } from "../server.js";

const yoga = buildYoga(new FixtureRepository(defaultFixturesDir()));
const response = await yoga.fetch("http://127.0.0.1/graphql", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    query: `{
      health { status dataVersion }
      games(date: "2024-06-30") { gamePk doubleheaderFlag homeTeam { abbreviation } }
    }`,
  }),
});
const body: unknown = await response.json();
process.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
