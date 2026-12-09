from __future__ import annotations

from pathlib import Path

from dugout_desk.config import REAL_PITCHES

NON_BATTER = {"NP", "WP", "PB", "BK", "DI", "OA", "FLE"}


def event_code(event_text: str) -> str:
    token = event_text.split("/", 1)[0].split(".", 1)[0]
    letters: list[str] = []
    for char in token:
        if char.isalpha():
            letters.append(char)
        else:
            break
    return "".join(letters)


def is_batter_play(code: str) -> bool:
    if code.startswith(("SB", "CS", "PO")) or code in NON_BATTER:
        return False
    return True


def count_known(count: str) -> bool:
    return len(count) == 2 and count[0] in "0123" and count[1] in "012"


def has_real_pitch(pitches: str) -> bool:
    return any(char in REAL_PITCHES for char in pitches)


def scan_season(season_dir: Path, year: int) -> dict[str, int]:
    files = sorted(season_dir.glob(f"{year}*.EVA")) + sorted(season_dir.glob(f"{year}*.EVN"))
    files = [path for path in files if len(path.stem) == 7]
    totals = {
        "plays": 0,
        "known_count": 0,
        "one_pitch": 0,
        "batter_plays": 0,
        "batter_known": 0,
        "batter_one_pitch": 0,
        "batter_no_iw": 0,
        "batter_no_iw_pitch": 0,
    }
    for path in files:
        for line in path.read_text(errors="replace").splitlines():
            if not line.startswith("play,"):
                continue
            parts = line.split(",")
            if len(parts) < 6:
                continue
            count = parts[4]
            pitches = parts[5]
            code = event_code(",".join(parts[6:]))
            totals["plays"] += 1
            known = count_known(count)
            pitched = has_real_pitch(pitches)
            if known:
                totals["known_count"] += 1
            if pitched:
                totals["one_pitch"] += 1
            if not is_batter_play(code):
                continue
            totals["batter_plays"] += 1
            if known:
                totals["batter_known"] += 1
            if pitched:
                totals["batter_one_pitch"] += 1
            if code == "IW":
                continue
            totals["batter_no_iw"] += 1
            if pitched:
                totals["batter_no_iw_pitch"] += 1
    return totals


def share(numerator: int, denominator: int) -> float:
    if denominator == 0:
        return 0.0
    return numerator / denominator
