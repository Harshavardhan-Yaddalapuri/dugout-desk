from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from dugout_desk.config import LOAD_SEASONS, RETROSHEET_COMMIT
from dugout_desk.ingest import run_ingest
from dugout_desk.report import build_report
from dugout_desk.source import DirectorySource, ensure_retrosheet


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="dugout-ingest")
    sub = parser.add_subparsers(dest="command", required=True)
    load = sub.add_parser("load")
    load.add_argument("--database-url", required=True)
    load.add_argument("--fixture")
    load.add_argument("--data")
    load.add_argument("--seasons", default=",".join(str(year) for year in LOAD_SEASONS))
    load.add_argument("--commit", default=RETROSHEET_COMMIT)
    report = sub.add_parser("report")
    report.add_argument("--database-url", required=True)
    report.add_argument("--data", required=True)
    args = parser.parse_args(argv)
    if args.command == "load":
        years = [int(part) for part in args.seasons.split(",") if part]
        if args.fixture:
            source = DirectorySource(Path(args.fixture), "fixture")
            years = source.years()
        elif args.data:
            source = DirectorySource(Path(args.data), args.commit)
        else:
            cache = Path(os.environ.get("DUGOUT_CACHE", "/tmp/dugout-retrosheet"))
            source = ensure_retrosheet(cache, years, args.commit)
        result = run_ingest(source, years, args.database_url)
        printable = {
            "source_commit": result["source_commit"],
            "rows": result["rows"],
            "checksum": result["checksum"],
            "games": result["games"],
            "events": result["events"],
            "reconciled": result["reconciled"],
            "issues": result["issues"][:50],
            "issue_count": len(result["issues"]),
            "started": result["started"],
            "finished": result["finished"],
        }
        print(json.dumps(printable, indent=2, sort_keys=True))
        return
    print(json.dumps(build_report(args.database_url, Path(args.data)), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
