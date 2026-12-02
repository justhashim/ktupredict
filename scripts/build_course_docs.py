#!/usr/bin/env python3
"""Rebuild data/course-docs.json: syllabus, model paper and series papers for 2024-scheme courses.

Source: KSU Student Assist Cell, CET (https://sac.ksucet.in). Its question-paper page carries the
whole index (every department, semester and subject) in the page's Next.js payload; its syllabus
page links one PDF per department and semester. Courses are matched by name within the same
branch and semester. Run it when SAC adds papers:

    python3 scripts/build_course_docs.py            # fetch, match, write
    python3 scripts/build_course_docs.py --pages    # also find each course's syllabus page (needs pdftotext)
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOGUE = ROOT / "data" / "catalogue.json"
OUT = ROOT / "data" / "course-docs.json"
SITE = "https://sac.ksucet.in"
PROXY = "https://sac-pdf-proxy.ksucetsac2024.workers.dev"
ASSETS = "https://github.com/mareomanoj6/ksu-cet-sac-assets/releases/download/"
UA = "Mozilla/5.0 (compatible; ktupredict course-docs builder)"

# Our branch names -> SAC department ids.
DEPT = {
    "Computer Science and Engineering": "cse",
    "Electronics and Communication Engineering": "ece",
    "Electrical and Electronics Engineering": "eee",
    "Mechanical Engineering": "me",
    "Civil Engineering": "ce",
    "Electrical and Computer Engineering": "el",
}

# SAC subject names that are too generic to match by name, mapped to a test on our course.
ALIASES = {
    "mathematic": lambda c: c["code"][2:5] == "MAT" and c["name"].startswith("Mathematics"),
    "ai and ds": lambda c: c["code"] == "GNEST305",
    "economic for engineer": lambda c: c["code"] == "UCHUT346",
}


def norm(name):
    """'Microcontrollers & Embedded Systems' -> 'microcontroller and embedded system'."""
    words = re.sub(r"[^a-z0-9]+", " ", name.lower().replace("&", " and ")).split()
    return " ".join(w[:-1] if len(w) > 3 and w.endswith("s") else w for w in words)


def is_doc_url(url):
    """Only SAC's PDF proxy pointing at SAC's own GitHub release assets."""
    if not isinstance(url, str) or not url.startswith(PROXY + "?url="):
        return False
    target = urllib.parse.unquote(url[len(PROXY + "?url="):].split("#")[0])
    return target.startswith(ASSETS) and target.endswith(".pdf") and ".." not in target


def match_subjects(courses, subjects_by_dept_sem):
    """Map course code -> SAC subject dict. subjects_by_dept_sem: {(dept, 'S5'): [subject, ...]}."""
    out = {}
    for (dept, sem), subjects in subjects_by_dept_sem.items():
        pool = [c for c in courses if c["semester"] == sem and dept in {DEPT.get(b) for b in c["branches"]}]
        for sub in subjects:
            key = norm(sub["name"])
            if key in ALIASES:
                hits = [c for c in pool if ALIASES[key](c)]
            else:
                hits = [c for c in pool if norm(c["name"]) == key]
                if not hits:
                    hits = [c for c in pool if norm(c["name"]).startswith(key + " ")]
            for c in hits:
                # A course offered by several branches takes the papers of its first listed branch.
                rank = [DEPT.get(b) for b in c["branches"]].index(dept)
                if c["code"] not in out or rank < out[c["code"]][0]:
                    out[c["code"]] = (rank, sub)
    return {code: sub for code, (_, sub) in out.items()}


def pick_papers(subject):
    """Newest model paper and newest Series 1 and Series 2 from a SAC subject."""
    newest = {}
    for group in subject.get("yearGroups", []):
        for paper in group.get("papers", []):
            if not isinstance(paper, dict) or not is_doc_url(paper.get("href")):
                continue
            label = paper.get("label", "").strip()
            year = paper.get("year") or group.get("year")
            kind = {"Model Question Paper": "model", "Series 1": "series1", "Series 2": "series2"}.get(label)
            if kind and (kind not in newest or year > newest[kind]["year"]):
                newest[kind] = {"url": paper["href"], "year": year}
    doc = {}
    if "model" in newest:
        doc["model"] = newest["model"]
    series = [newest[k] for k in ("series1", "series2") if k in newest]
    if series:
        doc["series"] = series
    return doc


def resolve_refs(data):
    """Next.js dedupes repeated objects as '$11:...:allPapers:cse:sem1:...' strings; swap them back."""
    def walk(node):
        if isinstance(node, list):
            return [walk(x) for x in node]
        if isinstance(node, dict):
            return {k: walk(v) for k, v in node.items()}
        if isinstance(node, str) and node.startswith("$") and ":allPapers:" in node:
            target = data
            for part in node.split(":allPapers:", 1)[1].split(":"):
                target = target[int(part)] if isinstance(target, list) else target[part]
            return walk(target)
        return node
    return walk(data)


def fetch(url, tries=3):
    # curl when present: urllib tries addresses one at a time and stalls on networks with broken IPv6.
    if shutil.which("curl"):
        out = subprocess.run(["curl", "-sSfL", "--retry", str(tries), "--max-time", "300", "-A", UA, url],
                             capture_output=True, check=True)
        return out.stdout
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except (TimeoutError, OSError):
            if attempt == tries - 1:
                raise


def asset_of(proxy_url):
    """The GitHub release file behind a proxy link (faster to download than through the proxy)."""
    return urllib.parse.unquote(proxy_url[len(PROXY + "?url="):])


def flight(html):
    chunks = re.findall(r'self\.__next_f\.push\(\[1,(".*?")\]\)</script>', html, re.S)
    return "".join(json.loads(c) for c in chunks)


def sac_papers():
    text = flight(fetch(f"{SITE}/question-papers?dept=cse").decode("utf-8"))
    start = text.index('"allPapers":') + len('"allPapers":')
    data, _ = json.JSONDecoder().raw_decode(text[start:])
    data = resolve_refs(data)
    return {
        (dept, "S" + sem_id.removeprefix("sem")): sem.get("subjects", [])
        for dept, sems in data.items() for sem_id, sem in sems.items()
    }


def sac_syllabi():
    """{(dept, 'S5'): proxy url} from the syllabus page."""
    html = fetch(f"{SITE}/syllabus?dept=cse").decode("utf-8")
    found = {}
    for m in re.finditer(r'(https://sac-pdf-proxy\.ksucetsac2024\.workers\.dev\?url=[^"\\\s<>]+?syllabus-([a-z]+)-syllabus-s(\d)\.pdf)', html):
        url = m.group(1).replace("&amp;", "&")
        if is_doc_url(url):
            found[(m.group(2), "S" + m.group(3))] = url
    return found


def syllabus_page(pdf_text, code):
    """1-based page of the first mention of the course code, or None for scanned PDFs."""
    for i, page in enumerate(pdf_text.split("\f")):
        if code in page:
            return i + 1
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--pages", action="store_true", help="download syllabus PDFs to link each course's own page")
    ap.add_argument("--cache", help="keep downloaded syllabus PDFs in this folder between runs")
    args = ap.parse_args()

    courses = [c for c in json.loads(CATALOGUE.read_text()) if c.get("scheme") == "2024"]
    matched = match_subjects(courses, sac_papers())
    syllabi = sac_syllabi()

    texts = {}
    if args.pages:
        if not shutil.which("pdftotext"):
            sys.exit("--pages needs pdftotext (poppler-utils)")
        wanted = sorted(k for k in syllabi if k[0] in DEPT.values())
        cache = Path(args.cache) if args.cache else Path(tempfile.mkdtemp(prefix="sac-syllabus-"))
        cache.mkdir(parents=True, exist_ok=True)

        def page_text(key):
            pdf = cache / f"{key[0]}-{key[1]}.pdf"
            if not pdf.exists():
                pdf.write_bytes(fetch(asset_of(syllabi[key])))
            txt = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True, text=True)
            return key, (txt.stdout if txt.returncode == 0 else "")

        with ThreadPoolExecutor(max_workers=12) as pool:
            texts = dict(pool.map(page_text, wanted))

    out = {}
    for c in sorted(courses, key=lambda c: c["code"]):
        doc = {}
        for branch in c["branches"]:
            key = (DEPT.get(branch), c["semester"])
            if key in syllabi:
                page = syllabus_page(texts.get(key, ""), c["code"])
                doc["syllabus"] = {"url": syllabi[key] + (f"#page={page}" if page else "")}
                break
        if c["code"] in matched:
            doc.update(pick_papers(matched[c["code"]]))
        if doc:
            out[c["code"]] = doc

    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    papers = sum(1 for d in out.values() if "model" in d or "series" in d)
    print(f"{len(out)} courses with documents, {papers} with papers -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
