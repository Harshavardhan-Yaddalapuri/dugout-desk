from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd

from dugout_desk.domain import (
    apply_run_value,
    bases_after,
    date_from_game_id,
    encode_bases,
    event_type_name,
    game_seq_from_id,
    is_at_bat,
    is_plate_appearance,
    parse_count,
)


@dataclass
class EventRow:
    id: str
    game_id: str
    season: int
    event_num: int
    inning: int
    half: int
    outs: int
    bases_state: int
    end_bases: int
    inning_ended: bool
    batter_id: str | None
    pitcher_id: str | None
    bat_hand: str | None
    pit_hand: str | None
    event_type: str
    is_pa: bool
    is_ab: bool
    hit_value: int
    rbi: int
    runs_on_play: int
    outs_on_play: int
    pitch_seq: str | None
    balls: int | None
    strikes: int | None
    home_team: str
    bat_team: str
    re_before: float | None = None
    re_after: float | None = None
    run_value: float | None = None


@dataclass
class GameRow:
    id: str
    game_date: date
    game_seq: int
    season: int
    home_team: str
    away_team: str
    park_id: str
    home_runs: int
    away_runs: int
    cw_home_runs: int
    cw_away_runs: int
    source_commit: str


def _blank(value: str | None) -> str | None:
    if value is None:
        return None
    text = value.strip()
    if text == "" or text == '""':
        return None
    return text


def _hand(value: str | None) -> str | None:
    text = _blank(value)
    if text in {"L", "R"}:
        return text
    return None


def _int(value: str | None, default: int = 0) -> int:
    text = _blank(value)
    if text is None:
        return default
    return int(float(text))


def _optional_int(value: str | None) -> int | None:
    text = _blank(value)
    if text is None:
        return None
    return int(float(text))


def _flag(value: str | None) -> bool:
    return (_blank(value) or "").upper() == "T"


def events_from_frame(frame: pd.DataFrame, season: int) -> tuple[list[EventRow], list[str]]:
    issues: list[str] = []
    rows: list[EventRow] = []
    for record in frame.to_dict(orient="records"):
        game_id = record["game_id"]
        event_num = _int(record["event_num"])
        start = _int(record["start_bases"])
        on1 = _blank(record["runner1"]) is not None
        on2 = _blank(record["runner2"]) is not None
        on3 = _blank(record["runner3"]) is not None
        encoded = encode_bases(on1, on2, on3)
        if encoded != start:
            issues.append(f"{game_id}:{event_num} bases {start} != runners {encoded}")
        end = _int(record["end_bases"])
        predicted = bases_after(
            start,
            _optional_int(record["batter_dest"]),
            _optional_int(record["run1_dest"]),
            _optional_int(record["run2_dest"]),
            _optional_int(record["run3_dest"]),
        )
        if predicted != end:
            issues.append(f"{game_id}:{event_num} end bases {end} != transition {predicted}")
        event_cd = _int(record["event_cd"])
        sacrifice_hit = _flag(record["sh"])
        sacrifice_fly = _flag(record["sf"])
        balls, strikes = parse_count(_blank(record["count_tx"]))
        pitch = _blank(record["pitch_seq"])
        rows.append(
            EventRow(
                id=f"{game_id}:{event_num}",
                game_id=game_id,
                season=season,
                event_num=event_num,
                inning=_int(record["inning"]),
                half=_int(record["half"]),
                outs=_int(record["outs"]),
                bases_state=start,
                end_bases=end,
                inning_ended=_flag(record["inning_end"]),
                batter_id=_blank(record["batter_id"]),
                pitcher_id=_blank(record["pitcher_id"]),
                bat_hand=_hand(record["bat_hand"]),
                pit_hand=_hand(record["pit_hand"]),
                event_type=event_type_name(event_cd, sacrifice_hit, sacrifice_fly),
                is_pa=is_plate_appearance(event_cd),
                is_ab=is_at_bat(event_cd, sacrifice_hit, sacrifice_fly),
                hit_value=_int(record["hit_value"]),
                rbi=_int(record["rbi"]),
                runs_on_play=_int(record["runs"]),
                outs_on_play=_int(record["outs_on_play"]),
                pitch_seq=pitch,
                balls=balls,
                strikes=strikes,
                home_team=record["home_team"],
                bat_team=record["bat_team"],
            )
        )
    return rows, issues


def games_from_frame(
    frame: pd.DataFrame,
    events: list[EventRow],
    season: int,
    source_commit: str,
) -> tuple[list[GameRow], list[str]]:
    issues: list[str] = []
    sums: dict[str, list[int]] = {}
    for event in events:
        bucket = sums.setdefault(event.game_id, [0, 0])
        bucket[event.half] += event.runs_on_play
    games: list[GameRow] = []
    for record in frame.to_dict(orient="records"):
        game_id = record["game_id"]
        seq = game_seq_from_id(game_id)
        cw_seq = _int(record["game_seq"])
        if cw_seq != seq:
            issues.append(f"{game_id} cwgame sequence {cw_seq} != id suffix {seq}")
        id_date = date_from_game_id(game_id)
        raw_date = record["date"]
        parsed = date(int(raw_date[0:4]), int(raw_date[4:6]), int(raw_date[6:8]))
        if parsed != id_date:
            issues.append(f"{game_id} date {parsed} != id date {id_date}")
        away_runs, home_runs = sums.get(game_id, [0, 0])
        cw_away = _int(record["away_runs_cw"])
        cw_home = _int(record["home_runs_cw"])
        if cw_away != away_runs or cw_home != home_runs:
            issues.append(
                f"{game_id} event runs {away_runs}-{home_runs} != cwgame {cw_away}-{cw_home}"
            )
        games.append(
            GameRow(
                id=game_id,
                game_date=parsed,
                game_seq=seq,
                season=season,
                home_team=record["home_team"],
                away_team=record["away_team"],
                park_id=record["park_id"],
                home_runs=home_runs,
                away_runs=away_runs,
                cw_home_runs=cw_home,
                cw_away_runs=cw_away,
                source_commit=source_commit,
            )
        )
    return games, issues


def attach_run_values(events: list[EventRow]) -> dict[tuple[int, int, int], float]:
    if not events:
        return {}
    frame = pd.DataFrame(
        {
            "idx": list(range(len(events))),
            "season": [event.season for event in events],
            "game_id": [event.game_id for event in events],
            "inning": [event.inning for event in events],
            "half": [event.half for event in events],
            "event_num": [event.event_num for event in events],
            "bases_state": [event.bases_state for event in events],
            "outs": [event.outs for event in events],
            "runs_on_play": [event.runs_on_play for event in events],
            "is_pa": [event.is_pa for event in events],
        }
    )
    frame = frame.sort_values(["game_id", "inning", "half", "event_num"])
    frame["runs_to_end"] = frame.groupby(["game_id", "inning", "half"], sort=False)[
        "runs_on_play"
    ].transform(lambda series: series.iloc[::-1].cumsum().iloc[::-1])
    plate = frame[frame["is_pa"]]
    grouped = plate.groupby(["season", "bases_state", "outs"], sort=False)["runs_to_end"].mean()
    table: dict[tuple[int, int, int], float] = {}
    for (season, bases_state, outs), value in grouped.items():
        table[(int(season), int(bases_state), int(outs))] = float(value)
    for event in events:
        re_before = table.get((event.season, event.bases_state, event.outs), 0.0)
        ended = event.inning_ended or event.outs + event.outs_on_play >= 3
        if ended:
            re_after_state = 0.0
        else:
            re_after_state = table.get(
                (event.season, event.end_bases, event.outs + event.outs_on_play),
                0.0,
            )
        before, after, value = apply_run_value(
            re_before, re_after_state, event.runs_on_play, ended
        )
        event.re_before = before
        event.re_after = after
        event.run_value = value
    return table
