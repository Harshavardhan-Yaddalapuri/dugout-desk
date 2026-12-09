from __future__ import annotations

import json
from pathlib import Path

import psycopg

from dugout_desk.assemble import EventRow, GameRow

DATA_TABLES = ("season", "team", "park", "player", "game", "event", "run_expectancy")


def migrations_dir() -> Path:
    env = Path(__file__).resolve()
    for parent in env.parents:
        candidate = parent / "db" / "migrations"
        if candidate.is_dir():
            return candidate
    raise FileNotFoundError("db/migrations")


def apply_migrations(conn: psycopg.Connection, directory: Path | None = None) -> None:
    root = directory or migrations_dir()
    for path in sorted(root.glob("*.sql")):
        for statement in _statements(path.read_text()):
            conn.execute(statement)
    conn.commit()


def replace_seasons(
    conn: psycopg.Connection,
    seasons: list[int],
    teams: dict[str, tuple[str, str]],
    parks: dict[str, str],
    players: dict[str, tuple[str, str, str | None, str | None]],
    games: list[GameRow],
    events: list[EventRow],
    expectancy: dict[tuple[int, int, int], float],
    source_commit: str,
    started,
    finished,
) -> dict[str, dict[str, object]]:
    with conn.cursor() as cur:
        cur.execute("DELETE FROM event WHERE season = ANY(%s)", (seasons,))
        cur.execute("DELETE FROM run_expectancy WHERE season = ANY(%s)", (seasons,))
        cur.execute("DELETE FROM game WHERE season = ANY(%s)", (seasons,))
        cur.executemany(
            "INSERT INTO season (year) VALUES (%s) ON CONFLICT (year) DO NOTHING",
            [(year,) for year in seasons],
        )
        cur.executemany(
            """
            INSERT INTO team (id, name, league) VALUES (%s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, league = EXCLUDED.league
            """,
            [(team_id, name, league) for team_id, (name, league) in sorted(teams.items())],
        )
        cur.executemany(
            """
            INSERT INTO park (id, name) VALUES (%s, %s)
            ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
            """,
            sorted(parks.items()),
        )
        cur.executemany(
            """
            INSERT INTO player (id, first, last, bats, throws) VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET
              first = EXCLUDED.first,
              last = EXCLUDED.last,
              bats = EXCLUDED.bats,
              throws = EXCLUDED.throws
            """,
            [
                (player_id, first, last, bats, throws)
                for player_id, (first, last, bats, throws) in sorted(players.items())
            ],
        )
        with cur.copy(
            "COPY game (id, date, game_seq, season, home_team, away_team, park_id, "
            "home_runs, away_runs, source_commit) FROM STDIN"
        ) as copy:
            for game in games:
                copy.write_row(
                    (
                        game.id,
                        game.game_date,
                        game.game_seq,
                        game.season,
                        game.home_team,
                        game.away_team,
                        game.park_id,
                        game.home_runs,
                        game.away_runs,
                        game.source_commit,
                    )
                )
        with cur.copy(
            "COPY event (id, game_id, season, inning, half, outs, bases_state, batter_id, "
            "pitcher_id, bat_hand, pit_hand, event_type, is_pa, is_ab, hit_value, rbi, "
            "runs_on_play, pitch_seq, balls, strikes, re_before, re_after, run_value) FROM STDIN"
        ) as copy:
            for event in events:
                copy.write_row(
                    (
                        event.id,
                        event.game_id,
                        event.season,
                        event.inning,
                        event.half,
                        event.outs,
                        event.bases_state,
                        event.batter_id,
                        event.pitcher_id,
                        event.bat_hand,
                        event.pit_hand,
                        event.event_type,
                        event.is_pa,
                        event.is_ab,
                        event.hit_value,
                        event.rbi,
                        event.runs_on_play,
                        event.pitch_seq,
                        event.balls,
                        event.strikes,
                        event.re_before,
                        event.re_after,
                        event.run_value,
                    )
                )
        with cur.copy(
            "COPY run_expectancy (season, bases_state, outs, re) FROM STDIN"
        ) as copy:
            for (season, bases_state, outs), value in sorted(expectancy.items()):
                copy.write_row((season, bases_state, outs, value))
        counts, checksums = _fingerprints(cur)
        cur.execute(
            """
            INSERT INTO ingest_run (source_commit, started, finished, rows, checksum)
            VALUES (%s, %s, %s, %s::jsonb, %s::jsonb)
            """,
            (
                source_commit,
                started,
                finished,
                json.dumps(counts),
                json.dumps(checksums),
            ),
        )
    conn.commit()
    return {"rows": counts, "checksum": checksums}


def _fingerprints(cur: psycopg.Cursor) -> tuple[dict[str, int], dict[str, str]]:
    specs = {
        "season": "SELECT count(*), md5(coalesce(string_agg(year::text, ',' ORDER BY year), '')) FROM season",
        "team": "SELECT count(*), md5(coalesce(string_agg(id || '|' || name || '|' || league, ',' ORDER BY id), '')) FROM team",
        "park": "SELECT count(*), md5(coalesce(string_agg(id || '|' || name, ',' ORDER BY id), '')) FROM park",
        "player": "SELECT count(*), md5(coalesce(string_agg(id || '|' || first || '|' || last || '|' || coalesce(bats,'') || '|' || coalesce(throws,''), ',' ORDER BY id), '')) FROM player",
        "game": "SELECT count(*), md5(coalesce(string_agg(id || '|' || date::text || '|' || game_seq::text || '|' || home_runs::text || '|' || away_runs::text || '|' || source_commit, ',' ORDER BY id), '')) FROM game",
        "event": """
            SELECT count(*), md5(coalesce(string_agg(
              id || '|' || game_id || '|' || outs::text || '|' || bases_state::text || '|' ||
              event_type || '|' || is_pa::text || '|' || is_ab::text || '|' || hit_value::text || '|' ||
              coalesce(pitch_seq,'') || '|' || coalesce(balls::text,'null') || '|' ||
              coalesce(strikes::text,'null') || '|' ||
              coalesce(to_char(run_value, 'FM999990.000000'), ''),
              ',' ORDER BY id), ''))
            FROM event
        """,
        "run_expectancy": """
            SELECT count(*), md5(coalesce(string_agg(
              season::text || '|' || bases_state::text || '|' || outs::text || '|' ||
              to_char(re, 'FM999990.000000'),
              ',' ORDER BY season, bases_state, outs), ''))
            FROM run_expectancy
        """,
    }
    counts: dict[str, int] = {}
    checksums: dict[str, str] = {}
    for name, sql in specs.items():
        cur.execute(sql)
        count, digest = cur.fetchone()
        counts[name] = int(count)
        checksums[name] = digest
    return counts, checksums


def _statements(sql: str) -> list[str]:
    return [part.strip() for part in sql.split(";") if part.strip()]
