from datetime import date

import pytest

from dugout_desk.domain import (
    apply_run_value,
    bases_after,
    date_from_game_id,
    decode_bases,
    encode_bases,
    event_type_name,
    game_seq_from_id,
    is_at_bat,
    is_plate_appearance,
    parse_count,
)


def test_bases_encoding_covers_eight_states():
    states = []
    for on_first in (False, True):
        for on_second in (False, True):
            for on_third in (False, True):
                state = encode_bases(on_first, on_second, on_third)
                assert decode_bases(state) == (on_first, on_second, on_third)
                states.append(state)
    assert sorted(states) == list(range(8))


def test_bases_bit_values():
    assert encode_bases(True, False, False) == 1
    assert encode_bases(False, True, False) == 2
    assert encode_bases(False, False, True) == 4
    assert encode_bases(True, True, True) == 7


def test_transition_single_walk_strikeout_and_steal():
    assert bases_after(0, 1, None, None, None) == 1
    assert bases_after(0, 4, None, None, None) == 0
    assert bases_after(0, 0, None, None, None) == 0
    assert bases_after(1, 0, 1, None, None) == 1
    assert bases_after(1, 0, 2, None, None) == 2
    assert bases_after(2, 0, None, 2, None) == 2
    assert bases_after(1, 1, 2, None, None) == 3
    assert bases_after(7, 4, 4, 4, 4) == 0


def test_illegal_bases_state_rejected():
    with pytest.raises(ValueError):
        decode_bases(8)


def test_plate_appearance_and_at_bat_rules():
    assert is_plate_appearance(20) is True
    assert is_at_bat(20, False, False) is True
    assert is_plate_appearance(14) is True
    assert is_at_bat(14, False, False) is False
    assert is_plate_appearance(15) is True
    assert is_at_bat(16, False, False) is False
    assert is_plate_appearance(4) is False
    assert is_at_bat(4, False, False) is False
    assert is_plate_appearance(13) is False
    assert is_at_bat(2, False, True) is False
    assert is_at_bat(2, True, False) is False
    assert is_at_bat(2, False, False) is True
    assert event_type_name(2, False, True) == "sac_fly"
    assert event_type_name(2, True, False) == "sac_hit"
    assert event_type_name(23, False, False) == "home_run"
    assert event_type_name(3, False, False) == "strikeout"
    assert event_type_name(4, False, False) == "stolen_base"
    assert event_type_name(99, False, False) == "other"


def test_count_keeps_zero_and_drops_unknown():
    assert parse_count("00") == (0, 0)
    assert parse_count("32") == (3, 2)
    assert parse_count("12") == (1, 2)
    assert parse_count("??") == (None, None)
    assert parse_count("?") == (None, None)
    assert parse_count("") == (None, None)
    assert parse_count(None) == (None, None)


def test_game_id_sequence_and_date():
    assert game_seq_from_id("ANA202304010") == 0
    assert game_seq_from_id("ANA202304011") == 1
    assert game_seq_from_id("ANA202304012") == 2
    assert date_from_game_id("ANA202304010") == date(2023, 4, 1)


def test_run_value_formula_including_inning_end():
    before, after, value = apply_run_value(0.5, 0.9, 0, False)
    assert (before, after, value) == (0.5, 0.9, 0.4)
    before, after, value = apply_run_value(0.5, 0.9, 2, False)
    assert value == pytest.approx(2.4)
    before, after, value = apply_run_value(0.117, 0.4, 1, True)
    assert after == 0
    assert value == pytest.approx(1 - 0.117)
