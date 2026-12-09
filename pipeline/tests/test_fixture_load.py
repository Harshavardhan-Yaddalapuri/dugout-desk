import os
from datetime import date
from pathlib import Path

import psycopg
import pytest

from dugout_desk.ingest import run_ingest
from dugout_desk.source import DirectorySource

FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures"
URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://dugout:dugout@localhost:5432/dugout_test",
)

EXPECTED = [
    ("ANA202304010", 1, 0, 0, 0, "v0000001", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304010", 1, 0, 1, 0, "v0000002", "strikeout", True, True, 0, 0, 0, "CS", 1, 2),
    ("ANA202304010", 1, 0, 2, 0, "v0000003", "strikeout", True, True, 0, 0, 0, "S", 0, 0),
    ("ANA202304010", 1, 1, 0, 0, "h0000001", "home_run", True, True, 4, 1, 1, "X", 0, 0),
    ("ANA202304010", 1, 1, 0, 0, "h0000002", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304010", 1, 1, 1, 0, "h0000003", "strikeout", True, True, 0, 0, 0, "B", 1, 0),
    ("ANA202304010", 1, 1, 2, 0, "h0000004", "strikeout", True, True, 0, 0, 0, "FF", 2, 2),
    ("ANA202304011", 1, 0, 0, 0, "v0000001", "walk", True, False, 0, 0, 0, None, None, None),
    ("ANA202304011", 1, 0, 0, 1, "v0000002", "strikeout", True, True, 0, 0, 0, "1BC", 0, 0),
    ("ANA202304011", 1, 0, 1, 1, "v0000003", "out", True, True, 0, 0, 0, "X", 0, 0),
    ("ANA202304011", 1, 0, 2, 1, "v0000004", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304011", 1, 1, 0, 0, "h0000001", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304011", 1, 1, 1, 0, "h0000002", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304011", 1, 1, 2, 0, "h0000003", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304012", 1, 0, 0, 0, "v0000001", "single", True, True, 1, 0, 0, "CB", 1, 1),
    ("ANA202304012", 1, 0, 0, 1, "v0000001", "stolen_base", False, False, 0, 0, 0, None, 0, 0),
    ("ANA202304012", 1, 0, 0, 2, "v0000002", "out", True, True, 0, 0, 0, "X", 0, 0),
    ("ANA202304012", 1, 0, 1, 2, "v0000003", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304012", 1, 0, 2, 2, "v0000004", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304012", 1, 1, 0, 0, "h0000001", "strikeout", True, True, 0, 0, 0, "CSBB", 3, 2),
    ("ANA202304012", 1, 1, 1, 0, "h0000002", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
    ("ANA202304012", 1, 1, 2, 0, "h0000003", "strikeout", True, True, 0, 0, 0, "C", 0, 0),
]


@pytest.fixture(scope="module")
def loaded():
    first = run_ingest(DirectorySource(FIXTURE, "fixture"), [2023], URL)
    second = run_ingest(DirectorySource(FIXTURE, "fixture"), [2023], URL)
    return first, second


def test_fixture_events_match_hand_values(loaded):
    with psycopg.connect(URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT game_id, inning, half, outs, bases_state, batter_id, event_type,
                       is_pa, is_ab, hit_value, rbi, runs_on_play, pitch_seq, balls, strikes
                FROM event
                WHERE game_id IN ('ANA202304010', 'ANA202304011', 'ANA202304012')
                ORDER BY game_id, id
                """
            )
            rows = cur.fetchall()
    assert rows == EXPECTED


def test_source_count_and_pitch_are_not_nulled(loaded):
    with psycopg.connect(URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT count(*) FROM event
                WHERE pitch_seq IS NULL AND event_type NOT IN ('walk', 'stolen_base')
                """
            )
            assert cur.fetchone()[0] == 0
            cur.execute("SELECT count(*) FROM event WHERE balls IS NULL AND strikes IS NULL")
            assert cur.fetchone()[0] == 1
            cur.execute(
                """
                SELECT id, date, game_seq, away_runs, home_runs
                FROM game
                WHERE id IN ('ANA202304010', 'ANA202304011', 'ANA202304012')
                ORDER BY game_seq
                """
            )
            games = cur.fetchall()
    assert games == [
        ("ANA202304010", date(2023, 4, 1), 0, 0, 1),
        ("ANA202304011", date(2023, 4, 1), 1, 0, 0),
        ("ANA202304012", date(2023, 4, 1), 2, 0, 0),
    ]


def test_idempotent_reload_matches_checksums(loaded):
    first, second = loaded
    assert first["rows"] == second["rows"]
    assert first["checksum"] == second["checksum"]
    assert first["issues"] == []
    assert first["reconciled"] == 3
    assert first["rows"]["game"] == 3
    assert first["rows"]["event"] == 22


def test_run_value_identity_on_loaded_events(loaded):
    with psycopg.connect(URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT e.run_value, e.re_before, e.re_after, e.runs_on_play, r.re
                FROM event e
                JOIN run_expectancy r
                  ON r.season = e.season AND r.bases_state = e.bases_state AND r.outs = e.outs
                WHERE e.game_id IN ('ANA202304010', 'ANA202304011', 'ANA202304012')
                """
            )
            for run_value, re_before, re_after, runs, table_re in cur.fetchall():
                assert re_before == pytest.approx(table_re)
                assert run_value == pytest.approx(re_after - re_before + runs)
