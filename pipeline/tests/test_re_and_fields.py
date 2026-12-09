from dugout_desk.assemble import EventRow, attach_run_values
from dugout_desk.fields import parse_field_catalog, require_field
from dugout_desk.re_reference import reference_value, tolerance

HELP = """
number  field
------  -----
0       game id*
2       inning*
4       outs*
7       pitch sequence
34      event type*
40      outs on play*
58      batter dest* (5 if scores and unearned, 6 if team unearned)

These additional fields are available in this version of cwevent.
number  field
------  -----
3       half inning (differs from batting team if home team bats first
13      base state at start of play
45      number of runs on play
63      text of count as appears in event file
"""


def test_field_catalog_reads_help_labels():
    catalog = parse_field_catalog(HELP)
    assert require_field(catalog, "f", "pitch sequence") == 7
    assert require_field(catalog, "f", "outs") == 4
    assert require_field(catalog, "f", "outs on play") == 40
    assert require_field(catalog, "f", "batter dest") == 58
    assert require_field(catalog, "x", "half inning") == 3
    assert require_field(catalog, "x", "text of count as appears in event file") == 63


def test_published_re_tolerance_is_the_era_spread():
    assert reference_value(0, 0) == 0.481
    assert tolerance(0, 0) == 0.071
    assert tolerance(0, 2) == 0.019
    assert reference_value(7, 2) == 0.752


def _event(**overrides) -> EventRow:
    base = dict(
        id="G:1",
        game_id="G",
        season=2023,
        event_num=1,
        inning=1,
        half=0,
        outs=0,
        bases_state=0,
        end_bases=0,
        inning_ended=False,
        batter_id="b",
        pitcher_id="p",
        bat_hand="R",
        pit_hand="R",
        event_type="out",
        is_pa=True,
        is_ab=True,
        hit_value=0,
        rbi=0,
        runs_on_play=0,
        outs_on_play=0,
        pitch_seq=None,
        balls=0,
        strikes=0,
        home_team="ANA",
        bat_team="OAK",
    )
    base.update(overrides)
    return EventRow(**base)


def test_run_expectancy_matches_hand_average():
    events = [
        _event(id="G:1", event_num=1, event_type="home_run", hit_value=4, runs_on_play=1, pitch_seq="X"),
        _event(id="G:2", event_num=2, event_type="strikeout", outs_on_play=1, pitch_seq="C"),
        _event(id="G:3", event_num=3, outs=1, event_type="strikeout", outs_on_play=1, pitch_seq="C"),
        _event(
            id="G:4",
            event_num=4,
            outs=2,
            event_type="strikeout",
            outs_on_play=1,
            inning_ended=True,
            pitch_seq="C",
        ),
    ]
    table = attach_run_values(events)
    assert table[(2023, 0, 0)] == 0.5
    assert table[(2023, 0, 1)] == 0.0
    assert table[(2023, 0, 2)] == 0.0
    assert events[0].re_before == 0.5
    assert events[0].re_after == 0.5
    assert events[0].run_value == 1.0
    assert events[1].re_before == 0.5
    assert events[1].re_after == 0.0
    assert events[1].run_value == -0.5
    assert events[3].re_after == 0.0
    assert events[3].run_value == 0.0
