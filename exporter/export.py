"""Walk the study folder, write courses/<CODE>.json for passing courses, print a report."""
from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path

from .archive import ArchiveError, load_archive_inputs, validate_spec
from .course import build_course
from .gate import WAIVABLE, GateResult
from .load import LoadError, load_course


def _catalogue(path: Path) -> dict[str, dict]:
    if not Path(path).is_file():
        return {}
    return {e["code"]: e for e in json.loads(Path(path).read_text(encoding="utf-8"))}


DEFAULT_OVERRIDES = Path(__file__).parent / "data" / "overrides.json"


class OverrideError(Exception):
    pass


def load_overrides(path: Path | None) -> dict[str, dict]:
    if path is None or not Path(path).is_file():
        return {}
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except ValueError as e:
        raise OverrideError(f"{path}: not valid JSON ({e})") from e
    if not isinstance(data, dict):
        raise OverrideError(f"{path}: expected an object keyed by course code")
    for code, o in data.items():
        if not isinstance(o, dict):
            raise OverrideError(f"override for {code}: expected an object")
        first = o.get("first_exam", False)
        if not isinstance(first, bool):
            raise OverrideError(f"override for {code}: 'first_exam' must be true or false")
        if first and not (isinstance(o.get("reason"), str) and o["reason"].strip()):
            raise OverrideError(f"override for {code}: 'first_exam' needs a non-empty 'reason'")
        no_pred = o.get("no_predecessor_papers", False)
        if not isinstance(no_pred, bool):
            raise OverrideError(f"override for {code}: 'no_predecessor_papers' must be true or false")
        if no_pred and not first:
            raise OverrideError(f"override for {code}: 'no_predecessor_papers' requires 'first_exam': true")
        young = o.get("young_course", False)
        if not isinstance(young, bool):
            raise OverrideError(f"override for {code}: 'young_course' must be true or false")
        if young and first:
            raise OverrideError(f"override for {code}: 'young_course' and 'first_exam' cannot both be set")
        if young and not (isinstance(o.get("reason"), str) and o["reason"].strip()):
            raise OverrideError(f"override for {code}: 'young_course' needs a non-empty 'reason'")
        old_off = o.get("old_syllabus_off", False)
        if not isinstance(old_off, bool):
            raise OverrideError(f"override for {code}: 'old_syllabus_off' must be true or false")
        if old_off and (first or young):
            raise OverrideError(f"override for {code}: 'old_syllabus_off' cannot be combined with 'first_exam' or 'young_course'")
        if old_off and not (isinstance(o.get("reason"), str) and o["reason"].strip()):
            raise OverrideError(f"override for {code}: 'old_syllabus_off' needs a non-empty 'reason'")
        priority = o.get("priority")
        if priority is not None and not (isinstance(priority, list) and priority
                                         and all(isinstance(x, str) and x.strip() for x in priority)
                                         and len(set(priority)) == len(priority)):
            raise OverrideError(f"override for {code}: 'priority' must be a non-empty list of distinct source names")
        waive = o.get("waive", [] if (first or young or old_off) else None)
        if not isinstance(waive, list):
            raise OverrideError(f"override for {code}: 'waive' must be a list")
        for key in waive:
            if key not in WAIVABLE:
                raise OverrideError(f"override for {code}: unknown waiver {key!r} (allowed: {', '.join(WAIVABLE)})")
    return data


DEFAULT_ARCHIVE = Path(__file__).parent / "data" / "archive.json"


def load_archive(path: Path | None) -> dict[str, dict]:
    """{course code: {"snapshot": folder, "actual": tagged paper, "exam": label}}: courses shown as a past result."""
    if path is None or not Path(path).is_file():
        return {}
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except ValueError as e:
        raise OverrideError(f"{path}: not valid JSON ({e})") from e
    if not isinstance(data, dict):
        raise OverrideError(f"{path}: expected an object keyed by course code")
    for code, spec in data.items():
        try:
            validate_spec(code, spec)
        except ValueError as e:
            raise OverrideError(str(e)) from e
    return data


def find_folders(study: Path) -> list[Path]:
    return sorted(p for p in Path(study).glob("*/*/predictor") if p.is_dir())


def run_export(study: Path, out: Path, catalogue: Path, preview: bool,
               overrides: Path | None = DEFAULT_OVERRIDES,
               archive: Path | None = None, drive: bool = False,
               drive_loader=None) -> list[tuple[str, GateResult]]:
    out = Path(out)
    cat = _catalogue(catalogue)
    ovr = load_overrides(overrides)
    arc = load_archive(archive)
    if drive and drive_loader is None:
        from .notes_drive import load_drive_notes as drive_loader
    dest = out.parent / "courses-preview" if preview else out
    dest.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=f".{dest.name}.", dir=dest.parent))
    built: dict[str, tuple[dict, GateResult, Path]] = {}
    results: list[tuple[str, GateResult]] = []
    for folder in find_folders(study):
        try:
            ci = load_course(folder)
            nd = drive_loader(ci.code, folder) if drive_loader else None
            if ci.code in arc:
                snap, actual = load_archive_inputs(ci, arc[ci.code])
                course, result = build_course(snap, cat.get(ci.code), None,
                                              {"exam": arc[ci.code]["exam"], "actual": actual,
                                               "date": arc[ci.code].get("date")}, nd)
            else:
                course, result = build_course(ci, cat.get(ci.code), ovr.get(ci.code), None, nd)
        except LoadError as e:
            results.append((folder.parent.name, GateResult(False, [f"missing files: {', '.join(e.missing)}"])))
            continue
        except ArchiveError as e:
            results.append((ci.code, GateResult(False, [str(e)], archive=True)))
            continue
        except Exception as e:  # one bad course must not stop the others
            results.append((folder.parent.name, GateResult(False, [f"unreadable predictor output: {type(e).__name__}: {e}"])))
            continue
        code = ci.code
        if code in built:
            prior = built[code][1]
            if prior.passed or not result.passed:
                results.append((code, GateResult(False, [f"duplicate code (also in {built[code][2]})"])))
                continue
            results.remove(next(r for r in results if r[0] == code))
        built[code] = (course, result, folder)
        results.append((code, result))
    try:
        for code, (course, result, _) in built.items():
            if preview or result.passed:
                (stage / f"{code}.json").write_text(json.dumps(course, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        _swap(stage, dest)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    return sorted(results, key=lambda r: r[0])


def _swap(stage: Path, dest: Path) -> None:
    """Replace dest with the fully built stage directory; dest is untouched until the build is done."""
    old = dest.with_name(f".{dest.name}.old")
    shutil.rmtree(old, ignore_errors=True)
    if dest.exists():
        dest.rename(old)
    stage.rename(dest)
    dest.chmod(0o755)
    shutil.rmtree(old, ignore_errors=True)


def report(results: list[tuple[str, GateResult]]) -> list[str]:
    def line(c: str, r: GateResult) -> str:
        if not r.passed:
            return f"SKIP {c}: {'; '.join(r.reasons)}"
        if r.archive:
            return f"ARCHIVE {c}"
        if r.released_under_bar:
            return f"LIVE* {c} (override: {r.released_under_bar['reason']})"
        if r.young_course:
            return f"LIVE* {c} (young course: {r.young_course['reason']})"
        if r.old_syllabus_off:
            return f"LIVE* {c} (old syllabus off: {r.old_syllabus_off['reason']})"
        return f"LIVE {c}"

    out: list[str] = []
    for c, r in results:
        out.append(line(c, r))
        out += [f"WARN {c}: {w}" for w in r.warnings]
    return out
