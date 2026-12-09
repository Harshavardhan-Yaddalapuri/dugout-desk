# dugout-desk

dugout-desk is a pre-game bullpen console for one club. Three hours before first pitch it should answer who is available out of the bullpen, and which of those pitchers should face the hitters coming up. Phase 0 is the data contract behind that question: the MLB Stats API, a Postgres model, recorded fixtures, and a read-only GraphQL API. The screens are not in this phase.

It is an independent personal portfolio project. It is not affiliated with MLB or any club.

The data window is the 2023 through 2025 seasons. The 2023 rule changes (pitch clock, shift ban, bigger bases) are why it starts in 2023. Older seasons are a later backlog item.

## Quickstart

You need Node 22, pnpm 9, and Docker.

```bash
git clone https://github.com/Harshavardhan-Yaddalapuri/dugout-desk.git
cd dugout-desk
pnpm install
docker compose up -d postgres
pnpm verify
pnpm example
```

`pnpm verify` typechecks, lints, runs the unit and Postgres tests, checks fixture size, proves that a broken type fails `tsc`, and checks that codegen is clean.

`pnpm example` runs one GraphQL query against the synthetic fixture set. It does not call the network.

```graphql
{
  health { status dataVersion }
  games(date: "2024-06-30") { gamePk doubleheaderFlag homeTeam { abbreviation } }
}
```

Postgres in Compose is `postgresql://dugout:dugout@127.0.0.1:5432/dugout`. The tests use that URL when `TEST_DATABASE_URL` is unset.

## Where to read next

- `AGENTS.md` for the rules later tasks follow
- `docs/hld.md` for the shape of the system
- `docs/lld.md` for modules and the GraphQL contract
- `docs/schema.md` for the tables
- `docs/data-notes.md` for what the 2023 through 2025 feed actually returned
- `tasks/` for D01 through D04

## Adapter seam

Every read goes through `StatsRepository`. `FixtureRepository` is the default (`DATA_MODE=fixtures`) and serves `fixtures/sample.json` after a SHA-256 check. `PostgresRepository` implements the same methods on Postgres through the `pg` driver and `DATABASE_URL`, with no host-specific SDK. A second implementation for an internal warehouse would be another class on that interface. The public site, when it exists, serves computed results plus a short recent window, not a raw export.

## MLB usage notice

Fetched from `https://gdx.mlb.com/components/copyright.txt` on 2026-12-09. The same text is `fixtures/evidence/copyright.txt`. The app footer will carry it when there is a UI.

```
The accounts, descriptions, data and presentation in the referring page (the "Materials") are proprietary content of MLB Advanced Media, L.P ("MLBAM").  
Only individual, non-commercial, non-bulk use of the Materials is permitted and any other use of the Materials is prohibited without prior written authorization from MLBAM.  
Authorized users of the Materials are prohibited from using the Materials in any commercial manner other than as expressly authorized by MLBAM.
```

## License

The code is MIT. See `LICENSE`.
