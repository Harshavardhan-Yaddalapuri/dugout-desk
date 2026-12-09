from __future__ import annotations

import io
import subprocess
from pathlib import Path

import pandas as pd

from dugout_desk.fields import parse_field_catalog, require_field

EVENT_SPEC = (
    ("f", "game id", "game_id"),
    ("f", "inning", "inning"),
    ("f", "outs", "outs"),
    ("f", "pitch sequence", "pitch_seq"),
    ("f", "batter", "batter_id"),
    ("f", "batter hand", "bat_hand"),
    ("f", "pitcher", "pitcher_id"),
    ("f", "pitcher hand", "pit_hand"),
    ("f", "event type", "event_cd"),
    ("f", "batter event flag", "bat_event"),
    ("f", "ab flag", "ab_flag"),
    ("f", "hit value", "hit_value"),
    ("f", "SH flag", "sh"),
    ("f", "SF flag", "sf"),
    ("f", "outs on play", "outs_on_play"),
    ("f", "RBI on play", "rbi"),
    ("f", "event num", "event_num"),
    ("f", "first runner", "runner1"),
    ("f", "second runner", "runner2"),
    ("f", "third runner", "runner3"),
    ("f", "batter dest", "batter_dest"),
    ("f", "runner on 1st dest", "run1_dest"),
    ("f", "runner on 2nd dest", "run2_dest"),
    ("f", "runner on 3rd dest", "run3_dest"),
    ("x", "half inning", "half"),
    ("x", "end of half inning flag", "inning_end"),
    ("x", "base state at start of play", "start_bases"),
    ("x", "base state at end of play", "end_bases"),
    ("x", "number of runs on play", "runs"),
    ("x", "text of count as appears in event file", "count_tx"),
    ("x", "home team id", "home_team"),
    ("x", "batting team id", "bat_team"),
)

GAME_SPEC = (
    ("f", "game id", "game_id"),
    ("f", "date", "date"),
    ("f", "game number", "game_seq"),
    ("f", "visiting team", "away_team"),
    ("f", "home team", "home_team"),
    ("f", "game site", "park_id"),
    ("f", "visitor final score", "away_runs_cw"),
    ("f", "home final score", "home_runs_cw"),
)


class SubprocessChadwick:
    def __init__(self, cwevent: str = "cwevent", cwgame: str = "cwgame") -> None:
        self.cwevent = cwevent
        self.cwgame = cwgame

    def help_text(self, binary: str) -> str:
        proc = subprocess.run([binary, "-d"], capture_output=True, text=True, check=False)
        return f"{proc.stdout}\n{proc.stderr}"

    def events(self, files: list[Path], year: int, roster_dir: Path) -> pd.DataFrame:
        return self._run(self.cwevent, EVENT_SPEC, files, year, roster_dir)

    def games(self, files: list[Path], year: int, roster_dir: Path) -> pd.DataFrame:
        return self._run(self.cwgame, GAME_SPEC, files, year, roster_dir)

    def _run(
        self,
        binary: str,
        spec: tuple[tuple[str, str, str], ...],
        files: list[Path],
        year: int,
        roster_dir: Path,
    ) -> pd.DataFrame:
        catalog = parse_field_catalog(self.help_text(binary))
        chosen: list[tuple[int, int, str]] = []
        for section, label, name in spec:
            number = require_field(catalog, section, label)
            chosen.append((0 if section == "f" else 1, number, name))
        chosen.sort()
        names = [name for _, _, name in chosen]
        standard = [str(number) for group, number, _ in chosen if group == 0]
        extended = [str(number) for group, number, _ in chosen if group == 1]
        command = [
            binary,
            "-y",
            str(year),
            "-n",
            "-Q",
            "-D",
            str(roster_dir),
            "-f",
            ",".join(standard),
        ]
        if extended:
            command.extend(["-x", ",".join(extended)])
        command.extend(str(path) for path in files)
        proc = subprocess.run(command, capture_output=True, text=True, check=False)
        stdout = proc.stdout
        if not stdout.strip():
            raise RuntimeError(f"{binary} produced no rows.\n{proc.stderr}")
        frame = pd.read_csv(io.StringIO(stdout), dtype=str, keep_default_na=False)
        if len(frame.columns) != len(names):
            raise RuntimeError(
                f"{binary} returned {len(frame.columns)} columns, expected {len(names)}. "
                f"stderr: {proc.stderr[:500]}"
            )
        frame.columns = names
        return frame
