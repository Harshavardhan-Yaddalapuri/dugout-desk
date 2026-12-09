from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

import psycopg

from dugout_desk.assemble import EventRow, GameRow, attach_run_values, events_from_frame, games_from_frame
from dugout_desk.chadwick import SubprocessChadwick
from dugout_desk.load import apply_migrations, replace_seasons
from dugout_desk.source import (
    DirectorySource,
    read_gamelog,
    read_parks,
    read_rosters,
    read_teams,
)


@dataclass
class SystemClock:
    def now(self) -> datetime:
        return datetime.now(timezone.utc)


def run_ingest(
    source: DirectorySource,
    years: list[int],
    database_url: str,
    runner: SubprocessChadwick | None = None,
    clock: SystemClock | None = None,
) -> dict[str, object]:
    tool = runner or SubprocessChadwick()
    ticker = clock or SystemClock()
    started = ticker.now()
    issues: list[str] = []
    events: list[EventRow] = []
    games: list[GameRow] = []
    players: dict[str, tuple[str, str, str | None, str | None]] = {}
    teams: dict[str, tuple[str, str]] = {}
    parks = read_parks(source.ballparks_path())
    gamelog: dict[str, tuple[int, int]] = {}
    for year in years:
        season_dir = source.season_dir(year)
        files = source.event_files(year)
        if not files:
            raise FileNotFoundError(f"no regular-season event files for {year} in {season_dir}")
        event_frame = tool.events(files, year, season_dir)
        game_frame = tool.games(files, year, season_dir)
        year_events, event_issues = events_from_frame(event_frame, year)
        year_games, game_issues = games_from_frame(
            game_frame, year_events, year, source.commit
        )
        issues.extend(event_issues)
        issues.extend(game_issues)
        events.extend(year_events)
        games.extend(year_games)
        players.update(read_rosters(season_dir, year))
        teams.update(read_teams(season_dir, year))
        gamelog.update(read_gamelog(source.gamelog_path(year)))
    games_by_id = {game.id: game for game in games}
    for event in events:
        game = games_by_id[event.game_id]
        expected = game.home_team if event.half == 1 else game.away_team
        if event.bat_team and event.bat_team != expected:
            issues.append(f"{event.id} batting team {event.bat_team} != {expected}")
        for player_id in (event.batter_id, event.pitcher_id):
            if player_id and player_id not in players:
                players[player_id] = ("", player_id, None, None)
    used_teams = {game.home_team for game in games} | {game.away_team for game in games}
    for team_id in used_teams:
        teams.setdefault(team_id, (team_id, ""))
    used_parks = {game.park_id for game in games}
    for park_id in used_parks:
        parks.setdefault(park_id, park_id)
    expectancy = attach_run_values(events)
    matched = 0
    for game in games:
        logged = gamelog.get(game.id)
        if logged is None:
            issues.append(f"{game.id} missing from gamelog")
            continue
        if logged != (game.away_runs, game.home_runs):
            issues.append(
                f"{game.id} events {game.away_runs}-{game.home_runs} gamelog {logged[0]}-{logged[1]}"
            )
        else:
            matched += 1
    finished = ticker.now()
    with psycopg.connect(database_url) as conn:
        apply_migrations(conn)
        fingerprint = replace_seasons(
            conn,
            years,
            {team_id: teams[team_id] for team_id in sorted(used_teams)},
            {park_id: parks[park_id] for park_id in sorted(used_parks)},
            players,
            games,
            events,
            expectancy,
            source.commit,
            started,
            finished,
        )
    return {
        "rows": fingerprint["rows"],
        "checksum": fingerprint["checksum"],
        "issues": issues,
        "games": len(games),
        "events": len(events),
        "reconciled": matched,
        "source_commit": source.commit,
        "started": started.isoformat(),
        "finished": finished.isoformat(),
    }
