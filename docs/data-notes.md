# Data notes

Recon ran on 2026-12-09 against the MLB Stats API. The product window is the 2023 through 2025 seasons. Raw response bodies stayed in `.cache/mlb/` and are not in git. Each answer below quotes a trimmed file that is committed. The request log is `fixtures/recon-log.txt`.

Ten live requests returned HTTP 200. The clock time between request starts was at least 1000 ms. The shortest gap in that log is 1000 ms. The largest raw body was the 2025 regular-season schedule at 3,228,414 bytes. The pitch-level feed for game 778443 was 980,767 bytes. Neither file is committed.

There is no upcoming date inside 2023-2025 on 2026-12-09. Both sample dates are in the past. A 2026 or 2027 schedule was not requested.

## Does the boxscore give per-pitcher pitch counts and batters faced?

Yes. Game 778443, home pitcher Sean Newcomb.

```json
{
  "numberOfPitches": 94,
  "battersFaced": 23,
  "inningsPitched": "4.2"
}
```

Fixture: `fixtures/evidence/boxscore-pitcher.json`.

## Does play-by-play give pitch-level data?

Yes. The first pitch with a velocity in the live feed for game 778443.

```json
{
  "isPitch": true,
  "pitchType": "FF",
  "startSpeed": 92.8,
  "spinRate": 2392,
  "zone": 13,
  "balls": 1,
  "strikes": 0
}
```

Fixture: `fixtures/evidence/pitch.json`.

## How far back does it go?

Partial, by decision. The window starts in 2023. A schedule request for 2023-06-15 returned 10 games.

```json
{
  "gamePk": 717753,
  "officialDate": "2023-06-15",
  "doubleHeader": "N",
  "home": { "id": 110, "name": "Baltimore Orioles" },
  "away": { "id": 141, "name": "Toronto Blue Jays" }
}
```

Seasons before 2023 were not requested. The sampled 2025 pitch above has a `startSpeed`. This recon did not compute a season-wide velocity percentage.

Fixture: `fixtures/evidence/schedule-2023-06-15.json`.

## How are doubleheaders represented?

Yes. The 2025 regular-season schedule uses `doubleHeader` with three values. Counts from that response: `N` 2403, `S` 49, `Y` 12.

```json
{
  "doubleHeader": "S",
  "gameNumber": 1,
  "gamePk": 778443,
  "officialDate": "2025-04-06"
}
```

A split pair shares a date, the two clubs, and `gameNumber` 1 and 2, with a distinct `gamePk` each. A straight pair uses `Y` the same way.

Split, 2025-04-06, St. Louis Cardinals at Boston Red Sox: gamePks 778443 and 778432.

Straight, 2025-04-24, Colorado Rockies at Kansas City Royals: gamePks 778190 and 778195.

The unhydrated schedule team object has `id` and `name`. It does not include `abbreviation`.

Fixture: `fixtures/evidence/doubleheader.json`.

## Are rosters available for a past date, or only today?

Yes for a past date inside the window. The active roster and the 40-man roster for team 111 on 2025-04-06 both returned players.

```json
{
  "personId": 608324,
  "fullName": "Alex Bregman",
  "position": "3B",
  "statusCode": "A",
  "bats": "R",
  "throws": "R"
}
```

2026-12-09 is outside the window and was not requested.

Fixture: `fixtures/evidence/roster.json`.

## Do rosters carry handedness, position, and option status?

Position: yes. The roster row has `position.abbreviation`. Alex Bregman is `3B`.

Handedness: yes on the people endpoint, not on the roster array. `batSide.code` and `pitchHand.code` for Bregman are both `R`. The trimmed file merges that people response onto the roster row. Blake Sabol bats `L` and throws `R`.

Option status: partial. The roster has `status.code` and `status.description`. Codes seen on the 2025-04-06 40-man list: `A`, `RM`, `D15`, `D60`, `D10`. `RM` is "Reassigned to Minors". There is no boolean named option.

Fixture: `fixtures/evidence/roster.json`.

## What does the usage notice require?

The live notice at `https://gdx.mlb.com/components/copyright.txt`, fetched 2026-12-09, says:

```
The accounts, descriptions, data and presentation in the referring page (the "Materials") are proprietary content of MLB Advanced Media, L.P ("MLBAM").
Only individual, non-commercial, non-bulk use of the Materials is permitted and any other use of the Materials is prohibited without prior written authorization from MLBAM.
Authorized users of the Materials are prohibited from using the Materials in any commercial manner other than as expressly authorized by MLBAM.
```

Fixture: `fixtures/evidence/copyright.txt`.
