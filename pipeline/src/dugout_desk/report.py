from __future__ import annotations

from pathlib import Path

import psycopg

from dugout_desk.pitch import scan_season, share
from dugout_desk.re_reference import compare_matrix
from dugout_desk.source import DirectorySource


def build_report(database_url: str, data_root: Path) -> dict[str, object]:
    source = DirectorySource(data_root, "")
    pitch_rows = []
    for year in source.years():
        totals = scan_season(source.season_dir(year), year)
        pitch_rows.append(
            {
                "year": year,
                "plays": totals["plays"],
                "known_count_pct": round(100 * share(totals["known_count"], totals["plays"]), 4),
                "one_pitch_pct": round(100 * share(totals["one_pitch"], totals["plays"]), 4),
                "batter_plays": totals["batter_plays"],
                "batter_known_pct": round(
                    100 * share(totals["batter_known"], totals["batter_plays"]), 4
                ),
                "batter_one_pitch_pct": round(
                    100 * share(totals["batter_one_pitch"], totals["batter_plays"]), 4
                ),
                "batter_excluding_intent_walk_pitch_pct": round(
                    100 * share(totals["batter_no_iw_pitch"], totals["batter_no_iw"]), 4
                ),
            }
        )
    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT season, bases_state, outs, re
                FROM run_expectancy
                ORDER BY season, bases_state, outs
                """
            )
            by_season: dict[int, dict[tuple[int, int], float]] = {}
            for season, bases_state, outs, value in cur.fetchall():
                by_season.setdefault(int(season), {})[(int(bases_state), int(outs))] = float(value)
            cur.execute(
                """
                SELECT pg_database_size(current_database()),
                       coalesce(sum(pg_total_relation_size(quote_ident(tablename))), 0)
                FROM pg_tables
                WHERE schemaname = 'public'
                """
            )
            database_bytes, relation_bytes = cur.fetchone()
            cur.execute(
                """
                SELECT n_live_tup
                FROM pg_stat_user_tables
                WHERE relname = 'game'
                """
            )
            game_row = cur.fetchone()
    comparisons = {
        str(season): compare_matrix(matrix) for season, matrix in sorted(by_season.items())
    }
    return {
        "pitch": pitch_rows,
        "run_expectancy": comparisons,
        "database_bytes": int(database_bytes),
        "relation_bytes": int(relation_bytes),
        "game_estimate": int(game_row[0]) if game_row and game_row[0] is not None else None,
    }
