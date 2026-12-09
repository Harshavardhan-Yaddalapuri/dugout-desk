import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, mapDatabaseError, ping } from "../src/db/client.js";
import { buildHttpServer, buildYoga } from "../src/server.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://dugout:dugout@localhost:5432/dugout_test";
const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.resolve(here, "../../pipeline/tests/fixtures");
const pipelineSrc = path.resolve(here, "../../pipeline/src");

let pool: pg.Pool;

beforeAll(() => {
  execFileSync(
    "python3",
    [
      "-m",
      "dugout_desk.cli",
      "load",
      "--database-url",
      databaseUrl,
      "--fixture",
      fixture,
    ],
    {
      env: { ...process.env, PYTHONPATH: pipelineSrc },
      stdio: "pipe",
    },
  );
  pool = createPool(databaseUrl);
});

afterAll(async () => {
  await pool.end();
});

async function query(source: string, variables?: Record<string, unknown>) {
  const yoga = buildYoga(pool);
  const response = await yoga.fetch("http://localhost/graphql", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: source, variables }),
  });
  return (await response.json()) as {
    data?: Record<string, unknown>;
    errors?: { message: string; extensions?: { code?: string } }[];
  };
}

describe("graphql against the fixture", () => {
  it("answers the read queries with hand-checked counting stats", async () => {
    const seasons = await query("{ seasons { year } }");
    expect(seasons.data?.seasons).toEqual(
      expect.arrayContaining([{ year: 2023 }]),
    );

    const player = await query(
      '{ player(id: "v0000001") { id first last bats throws } }',
    );
    expect(player.data?.player).toEqual({
      id: "v0000001",
      first: "Player",
      last: "Visitor",
      bats: "R",
      throws: "R",
    });

    const found = await query(
      '{ searchPlayers(q: "Home", limit: 5) { id last } }',
    );
    const players = found.data?.searchPlayers as { last: string }[];
    expect(players.length).toBeGreaterThan(0);
    expect(players.every((row) => row.last === "Home")).toBe(true);

    const splits = await query(`{
      splits(input: { role: BATTER, seasons: [2023] }) {
        pa ab h hr bb so avg obp slg ops woba reRuns sampleWarning
        provenance { sourceCommit rowCount }
      }
    }`);
    const line = splits.data?.splits as {
      pa: number;
      ab: number;
      h: number;
      hr: number;
      bb: number;
      so: number;
      sampleWarning: string | null;
      provenance: { sourceCommit: string; rowCount: number };
    };
    expect(line.pa).toBe(21);
    expect(line.ab).toBe(20);
    expect(line.h).toBe(2);
    expect(line.hr).toBe(1);
    expect(line.bb).toBe(1);
    expect(line.so).toBe(16);
    expect(line.sampleWarning).toBe("LOW_PA");
    expect(line.provenance.sourceCommit).toBe("fixture");
    expect(line.provenance.rowCount).toBe(22);

    const angels = await query(`{
      splits(input: { role: BATTER, subjectId: "ANA", seasons: [2023] }) { pa hr so }
    }`);
    expect(angels.data?.splits).toMatchObject({ pa: 10, hr: 1, so: 9 });

    const games = await query(
      '{ games(teamId: "ANA", season: 2023) { id gameSeq homeRuns awayRuns date } }',
    );
    expect(games.data?.games).toEqual([
      {
        id: "ANA202304010",
        gameSeq: 0,
        homeRuns: 1,
        awayRuns: 0,
        date: "2023-04-01",
      },
      {
        id: "ANA202304011",
        gameSeq: 1,
        homeRuns: 0,
        awayRuns: 0,
        date: "2023-04-01",
      },
      {
        id: "ANA202304012",
        gameSeq: 2,
        homeRuns: 0,
        awayRuns: 0,
        date: "2023-04-01",
      },
    ]);

    const re = await query(
      "{ runExpectancy(season: 2023) { basesState outs re } }",
    );
    const states = re.data?.runExpectancy as {
      basesState: number;
      outs: number;
      re: number;
    }[];
    expect(states.length).toBeGreaterThan(0);
    expect(
      states.every((state) => state.basesState >= 0 && state.basesState <= 7),
    ).toBe(true);

    const board = await query(`{
      leaderboard(input: { role: BATTER, season: 2023, metric: HR, limit: 5, minPa: 1 }) {
        rank pa value player { id }
      }
    }`);
    const rows = board.data?.leaderboard as {
      rank: number;
      value: number;
      player: { id: string };
    }[];
    expect(rows[0]?.player.id).toBe("h0000001");
    expect(rows[0]?.value).toBe(1);
    expect(rows[0]?.rank).toBe(1);
  });

  it("rejects a mutation, a deep query, and an over-cap search", async () => {
    const mutation = await query("mutation { __typename }");
    expect(mutation.errors?.length).toBeGreaterThan(0);

    const deep = await query(
      `{ f ${"{ f ".repeat(7)}__typename${"}".repeat(7)} }`,
    );
    expect(deep.errors?.[0]?.extensions?.code).toBe("QUERY_DEPTH_EXCEEDED");

    const capped = await query('{ searchPlayers(q: "a", limit: 51) { id } }');
    expect(capped.errors?.[0]?.extensions?.code).toBe("ROW_CAP_EXCEEDED");
  });

  it("reports health from the database and a statement timeout", async () => {
    expect(await ping(pool)).toBe("ok");
    const dead = createPool(
      "postgresql://dugout:dugout@127.0.0.1:1/dugout_test",
      200,
    );
    expect(await ping(dead)).toBe("down");
    await dead.end();

    const server = buildHttpServer(pool);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("no port");
    }
    const response = await fetch(`http://127.0.0.1:${address.port}/healthz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );

    const slow = new pg.Client({
      connectionString: databaseUrl,
      statement_timeout: 50,
    });
    await slow.connect();
    await expect(slow.query("SELECT pg_sleep(1)")).rejects.toMatchObject({
      code: "57014",
    });
    await expect(
      slow
        .query("SELECT pg_sleep(1)")
        .catch((error: unknown) => mapDatabaseError(error)),
    ).rejects.toMatchObject({ extensions: { code: "STATEMENT_TIMEOUT" } });
    await slow.end();
  });
});
