import os
from pathlib import Path

import psycopg
import pytest

from dugout_desk.config import RETROSHEET_COMMIT
from dugout_desk.ingest import run_ingest
from dugout_desk.source import DirectorySource, ensure_retrosheet

URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://dugout:dugout@localhost:5432/dugout_test",
)


def retrosheet_root() -> Path:
    configured = os.environ.get("DUGOUT_RETROSHEET_DIR", "")
    if configured and (Path(configured) / "seasons" / "2025" / "TEAM2025").exists():
        return Path(configured)
    cache = Path(__file__).resolve().parents[1] / ".cache" / "retrosheet"
    ensure_retrosheet(cache, [2025], RETROSHEET_COMMIT)
    return cache


@pytest.mark.integration
def test_one_team_season_keeps_source_fields_and_reconciles():
    source = DirectorySource(retrosheet_root(), RETROSHEET_COMMIT, teams=("ANA",))
    result = run_ingest(source, [2025], URL)
    assert result["games"] > 70
    assert result["reconciled"] == result["games"]
    assert result["issues"] == []
    with psycopg.connect(URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT count(*) FROM game
                WHERE season = 2025 AND (date IS NULL OR game_seq IS NULL)
                """
            )
            assert cur.fetchone()[0] == 0
            cur.execute(
                """
                SELECT count(*) FROM event
                WHERE season = 2025 AND pitch_seq IS NOT NULL AND length(pitch_seq) > 0
                """
            )
            with_pitch = cur.fetchone()[0]
            cur.execute("SELECT count(*) FROM event WHERE season = 2025")
            total = cur.fetchone()[0]
            assert with_pitch > total * 0.8
            cur.execute(
                """
                SELECT count(*) FROM event e
                JOIN game g ON g.id = e.game_id
                WHERE e.season = 2025
                  AND g.game_seq <> right(g.id, 1)::int
                """
            )
            assert cur.fetchone()[0] == 0
