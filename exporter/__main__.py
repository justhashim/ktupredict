"""CLI: python3 -m exporter export|catalogue"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="exporter")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ex = sub.add_parser("export", help="gate every predictor folder and write courses/*.json")
    ex.add_argument("--study", required=True, type=Path)
    ex.add_argument("--out", type=Path, default=Path("courses"))
    ex.add_argument("--catalogue", type=Path, default=Path("data/catalogue.json"))
    ex.add_argument("--overrides", type=Path, default=None, help="owner overrides file (default: exporter/data/overrides.json)")
    ex.add_argument("--archive", type=Path, default=None, help="archive courses file (default: exporter/data/archive.json)")
    ex.add_argument("--no-drive", action="store_true", help="do not look up Drive links for notes")
    ex.add_argument("--preview", action="store_true", help="also write failing courses, to courses-preview/")
    ex.add_argument("--news", type=Path, default=Path("data/news.json"), help="site news list; newly live courses are added (not with --preview)")
    cat = sub.add_parser("catalogue", help="snapshot the ktunotes course list for the core branches")
    cat.add_argument("--skill", type=Path, default=Path.home() / ".claude/skills/ktu-exam-predictor")
    cat.add_argument("--out", type=Path, default=Path("data/catalogue.json"))
    args = ap.parse_args(argv)
    if args.cmd == "export":
        from .export import DEFAULT_ARCHIVE, DEFAULT_OVERRIDES, OverrideError, report, run_export
        from .news import NewsError, ist_today, load_news, record_new_courses, snapshot_statuses

        if not args.preview:
            try:
                load_news(args.news)  # fail before any course goes live without its news item
            except NewsError as e:
                print(f"error: {e}", file=sys.stderr)
                return 1
        before = snapshot_statuses(args.out)
        try:
            results = run_export(args.study, args.out, args.catalogue, args.preview, args.overrides or DEFAULT_OVERRIDES,
                                 args.archive or DEFAULT_ARCHIVE, drive=not args.no_drive)
        except OverrideError as e:
            print(f"error: {e}", file=sys.stderr)
            return 1
        print("\n".join(report(results)))
        if not args.preview:
            for code in record_new_courses(before, args.out, args.news, ist_today()):
                print(f"NEWS {code}")
        return 0
    from .catalogue import run_catalogue

    return run_catalogue(args.skill, args.out)


if __name__ == "__main__":
    sys.exit(main())
