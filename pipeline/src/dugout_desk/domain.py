from __future__ import annotations

from datetime import date

PA_CODES = frozenset({2, 3, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23})
NON_AB_CODES = frozenset({14, 15, 16, 17})

EVENT_TYPE_BY_CODE = {
    2: "out",
    3: "strikeout",
    4: "stolen_base",
    5: "defensive_indifference",
    6: "caught_stealing",
    7: "pickoff_error",
    8: "pickoff",
    9: "wild_pitch",
    10: "passed_ball",
    11: "balk",
    12: "other_advance",
    13: "foul_error",
    14: "walk",
    15: "intent_walk",
    16: "hit_by_pitch",
    17: "interference",
    18: "error",
    19: "fielders_choice",
    20: "single",
    21: "double",
    22: "triple",
    23: "home_run",
}


def encode_bases(on_first: bool, on_second: bool, on_third: bool) -> int:
    return (1 if on_first else 0) | (2 if on_second else 0) | (4 if on_third else 0)


def decode_bases(state: int) -> tuple[bool, bool, bool]:
    if state < 0 or state > 7:
        raise ValueError(f"bases_state out of range: {state}")
    return bool(state & 1), bool(state & 2), bool(state & 4)


def bases_after(
    start: int,
    batter_dest: int | None,
    run1_dest: int | None,
    run2_dest: int | None,
    run3_dest: int | None,
) -> int:
    on_first, on_second, on_third = decode_bases(start)
    occupied = [False, False, False, False]
    moves: list[int | None] = [batter_dest]
    if on_first:
        moves.append(run1_dest)
    if on_second:
        moves.append(run2_dest)
    if on_third:
        moves.append(run3_dest)
    for dest in moves:
        if dest in (1, 2, 3):
            occupied[dest] = True
    return encode_bases(occupied[1], occupied[2], occupied[3])


def is_plate_appearance(event_cd: int) -> bool:
    return event_cd in PA_CODES


def is_at_bat(event_cd: int, sacrifice_hit: bool, sacrifice_fly: bool) -> bool:
    if event_cd not in PA_CODES:
        return False
    if event_cd in NON_AB_CODES:
        return False
    if sacrifice_hit or sacrifice_fly:
        return False
    return True


def event_type_name(event_cd: int, sacrifice_hit: bool, sacrifice_fly: bool) -> str:
    if event_cd == 2 and sacrifice_fly:
        return "sac_fly"
    if event_cd == 2 and sacrifice_hit:
        return "sac_hit"
    return EVENT_TYPE_BY_CODE.get(event_cd, "other")


def parse_count(count_tx: str | None) -> tuple[int | None, int | None]:
    if count_tx is None:
        return None, None
    text = count_tx.strip()
    if len(text) == 2 and text[0] in "0123" and text[1] in "012":
        return int(text[0]), int(text[1])
    return None, None


def game_seq_from_id(game_id: str) -> int:
    if len(game_id) < 12 or game_id[-1] not in "012":
        raise ValueError(f"game id has no sequence digit: {game_id}")
    return int(game_id[-1])


def date_from_game_id(game_id: str) -> date:
    if len(game_id) < 12:
        raise ValueError(game_id)
    year = int(game_id[3:7])
    month = int(game_id[7:9])
    day = int(game_id[9:11])
    return date(year, month, day)


def apply_run_value(
    re_before: float,
    re_after_state: float,
    runs_on_play: int,
    inning_ended: bool,
) -> tuple[float, float, float]:
    re_after = 0.0 if inning_ended else re_after_state
    return re_before, re_after, re_after - re_before + runs_on_play
