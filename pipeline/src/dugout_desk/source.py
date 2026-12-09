from __future__ import annotations

import csv
import subprocess
from pathlib import Path

from dugout_desk.config import RETROSHEET_COMMIT, RETROSHEET_REPO


class DirectorySource:
    def __init__(self, root: Path, commit: str, teams: tuple[str, ...] | None = None) -> None:
        self.root = root
        self.commit = commit
        self.teams = teams

    def years(self) -> list[int]:
        seasons = self.root / "seasons"
        return sorted(int(path.name) for path in seasons.iterdir() if path.name.isdigit())

    def season_dir(self, year: int) -> Path:
        return self.root / "seasons" / str(year)

    def event_files(self, year: int) -> list[Path]:
        directory = self.season_dir(year)
        files = sorted(directory.glob(f"{year}*.EVA")) + sorted(directory.glob(f"{year}*.EVN"))
        files = [path for path in files if path.stem[4:].isalpha() and len(path.stem) == 7]
        if self.teams is not None:
            wanted = set(self.teams)
            files = [path for path in files if path.stem[4:] in wanted]
        return files

    def gamelog_path(self, year: int) -> Path | None:
        directory = self.season_dir(year)
        matches = sorted(directory.glob(f"[Gg][Ll]{year}.[Tt][Xx][Tt]"))
        return matches[0] if matches else None

    def ballparks_path(self) -> Path | None:
        path = self.root / "reference" / "ballparks.csv"
        return path if path.exists() else None


def read_rosters(season_dir: Path, year: int) -> dict[str, tuple[str, str, str | None, str | None]]:
    players: dict[str, tuple[str, str, str | None, str | None]] = {}
    for path in sorted(season_dir.glob(f"*{year}.ROS")):
        for line in path.read_text().splitlines():
            parts = line.split(",")
            if len(parts) < 5 or not parts[0]:
                continue
            player_id, last, first, bats, throws = parts[:5]
            players[player_id] = (first, last, _hand(bats), _hand(throws))
    return players


def read_teams(season_dir: Path, year: int) -> dict[str, tuple[str, str]]:
    path = season_dir / f"TEAM{year}"
    teams: dict[str, tuple[str, str]] = {}
    if not path.exists():
        return teams
    for line in path.read_text().splitlines():
        parts = line.split(",")
        if len(parts) < 4:
            continue
        team_id, league, city, name = parts[:4]
        league_name = {"A": "AL", "N": "NL"}.get(league, league)
        teams[team_id] = (f"{city} {name}".strip(), league_name)
    return teams


def read_parks(path: Path | None) -> dict[str, str]:
    if path is None or not path.exists():
        return {}
    parks: dict[str, str] = {}
    with path.open(newline="") as handle:
        for record in csv.DictReader(handle):
            park_id = record.get("PARKID") or ""
            name = record.get("NAME") or ""
            if park_id:
                parks[park_id] = name or park_id
    return parks


def read_gamelog(path: Path | None) -> dict[str, tuple[int, int]]:
    if path is None:
        return {}
    found: dict[str, tuple[int, int]] = {}
    with path.open(newline="") as handle:
        for record in csv.reader(handle):
            if len(record) < 11:
                continue
            game_date = record[0]
            game_seq = record[1]
            home = record[6]
            game_id = f"{home}{game_date}{game_seq}"
            found[game_id] = (int(record[9]), int(record[10]))
    return found


def ensure_retrosheet(dest: Path, years: list[int], commit: str = RETROSHEET_COMMIT) -> DirectorySource:
    dest.mkdir(parents=True, exist_ok=True)
    ready = all((dest / "seasons" / str(year) / f"TEAM{year}").exists() for year in years)
    marker = dest / ".commit"
    if ready and marker.exists() and marker.read_text().strip() == commit:
        return DirectorySource(dest, commit)
    if not (dest / ".git").exists():
        subprocess.run(
            ["git", "clone", "--filter=blob:none", "--sparse", RETROSHEET_REPO, str(dest)],
            check=True,
        )
    subprocess.run(["git", "fetch", "--depth", "1", "origin", commit], cwd=dest, check=True)
    subprocess.run(["git", "checkout", "--detach", commit], cwd=dest, check=True)
    paths = [f"seasons/{year}" for year in years] + ["reference/ballparks.csv"]
    subprocess.run(["git", "sparse-checkout", "set", *paths], cwd=dest, check=True)
    marker.write_text(commit + "\n")
    return DirectorySource(dest, commit)


def _hand(value: str) -> str | None:
    text = value.strip().upper()
    if text in {"L", "R", "S", "B"}:
        return text
    return None
