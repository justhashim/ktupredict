# KTUPredict Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `ktupredict.vercel.app`: a static Astro site with one page per KTU course (ranked topics with notes pages, predicted paper, backup paper, Set 1/Set 2 PDFs), fed by a local Python export that turns `ktu-exam-predictor` output into gated course JSON.

**Architecture:** A standard-library Python package `exporter/` reads each course's predictor folder (JSON, `FORECAST.md`, notes `.txt` only), applies the quality gate, derives tiers, headline and Set 1/Set 2, and writes `courses/<CODE>.json`. A separate `catalogue` command snapshots the ktunotes course list into `data/catalogue.json`. Astro reads both at build time and emits static pages; a local Playwright script prints Set 1/Set 2 print routes into `public/pdf/`. The owner commits and pushes; Vercel builds.

**Tech Stack:** Python 3.14 (standard library, `unittest`), Node 22, Astro 7.4, `@astrojs/sitemap` 3.7, Playwright 1.65 (dev only, local PDFs), `node --test` for site tests.

**Spec:** `docs/superpowers/specs/2026-11-29-ktupredict-site-design.md`

## Global Constraints

- Static output only; Vercel Hobby; site URL `https://ktupredict.vercel.app`.
- The export reads only `*.json`, `FORECAST.md` and `notes/*.txt` from study folders and never imports or runs code from a study folder or from the skill. (Only the separate `catalogue` command and opt-in parity tests import skill code.)
- All course text is untrusted: render through Astro's default escaping only. Never use `set:html`, `innerHTML` or markdown rendering on course data.
- Allowed link hosts: `drive.google.com` (only `/file/d/<id>/view`), `ktunotes.in`, `ktunotes.live` and its subdomains. Anything else is dropped by the export.
- Every page footer and every PDF page: "Not affiliated with APJ Abdul Kalam Technological University". Pages also credit ktunotes for linked notes and papers.
- PDF page 1 top: "KTUPredict practice paper, Set 1: built from the most repeated past questions. Not an official KTU paper." (Set 2: "…Set 2: built from the next most repeated past questions…"). No KTU logo, no university-style header, no exam date or time. Footer: `ktupredict.vercel.app/<CODE> · topics and notes pages for every question`.
- No worked answers anywhere.
- Gate thresholds: ≥ 4 usable past papers (model paper not counted); gain over random ≥ 10 percentage points at the headline share; backtest worst ≥ random at the 40% share; ≤ 20% of question families flagged; no blocking warning; Set 1 fully filled with clean text.
- Headline share: smallest of 20%, 30%, 40%, 50%, 60% where the forecast reaches ≥ 0.75; else 60%. Basis: last `holdout` entry's `blend…` curve, else `backtest` mean.
- Tiers: thirds by rank (top third `must`, middle `high`, rest `quick`; with n topics, `must` = ceil(n/3), `high` = ceil((n − must)/2)).
- Core branches (form option text, exact): "Computer Science and Engineering", "Electronics and Communication Engineering", "Electrical and Electronics Engineering", "Mechanical Engineering", "Civil Engineering".
- Form: `https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform`, fields `entry.1317500550` (branch), `entry.1849867850` (code), `entry.231251397` (name); other branch via `__other_option__` + `entry.1317500550.other_option_response`.
- Page title: "<CODE> <Name>: important topics and predicted paper | KTUPredict".
- Fonts and colours follow the DAA Exam Map artifact (Atkinson Hyperlegible body, Bricolage Grotesque headings, JetBrains Mono labels; module colours m1–m4; tier pills; light and dark themes via `:root` tokens and `prefers-color-scheme`).

## Review Focus

1. **Hostile or odd text in course data** (`<script>`, `<img onerror>`, `{{ }}`, 2,000-character strings): it must show as literal text, never execute or break layout. Test in Task 9.
2. **A course whose curves lack the needed shares, or with no holdout and an empty backtest** (GAMAT301 automatic): the export must skip it with a reason, never crash or emit a headline of `None`. Test in Task 6.
3. **localStorage that throws** (private browsing, blocked storage): the page must still render and the checkboxes still toggle for the session. Test in Task 11.
4. **A topic whose notes PDF has no recorded URL** (every current forecast, until the skill records URLs): show "Module 3 notes · pages 55–79" without a link, never an empty or broken `href`. Test in Task 9.
5. **2019-scheme courses** (5 modules, 10 × 3 + 5 × 14 = 100 marks): headline total, Set 1 layout and Part B mark splits must follow the course's own pattern, not 60. Test in Task 5.

---

## File Structure

```
ktupredict/
  exporter/                    Python, standard library only
    __init__.py
    __main__.py                CLI entry: `python3 -m exporter export|catalogue`
    load.py                    CourseInput: read one predictor folder (data files only)
    garble.py                  question text quality check
    headline.py                effort map, share selection, headline numbers
    gate.py                    quality gate rules 1–4
    links.py                   notes links and URL allowlist
    papers.py                  Set 1 / Set 2 assembly, marks rule
    course.py                  assemble the course JSON (data contract), tiers, rule 5
    export.py                  walk study folder, write courses/, print report
    catalogue.py               ktunotes catalogue snapshot (imports skill fetch.py)
    data/common_words.txt      common English word list for garble.py
  tests/                       python -m unittest discover -s tests
    fixtures/S5/CNW/predictor/ ...   copied real predictor folders (see Task 1)
    test_*.py
  data/catalogue.json
  courses/*.json               live courses (committed)
  courses-preview/             --preview output (git-ignored)
  public/pdf/                  Set 1/Set 2 PDFs (committed)
  scripts/copy_fixtures.sh
  scripts/pdf.mjs
  src/
    site.config.ts             site URL, form URL and field ids, branch list
    lib/courses.ts             load + type course JSON and catalogue
    lib/form.ts                prefilled request URL
    lib/storage.ts             guarded localStorage
    layouts/Base.astro
    components/ (Header, Footer, TopicList, PaperView, Headline, Confidence, RequestButton)
    pages/index.astro, [code].astro, about.astro, 404.astro, search-index.json.ts
    pages/print/[code]/[set].astro
    scripts/topics.ts           client: filters, done checkboxes, progress
    styles/tokens.css
  tests-site/*.test.ts         node --test
  site-fixtures/courses/*.json, site-fixtures/catalogue.json   test-only data
```

---

### Task 1: Repo scaffold, fixtures, and the course loader

**Files:**
- Create: `exporter/__init__.py`, `exporter/load.py`, `tests/test_load.py`, `scripts/copy_fixtures.sh`, `.gitignore`, `README.md`
- Create (via `npm create astro`): `package.json`, `astro.config.mjs`, `tsconfig.json`, `src/pages/index.astro`

**Interfaces:**
- Produces:
  - `class LoadError(Exception)` with `.folder: Path`, `.missing: list[str]`
  - `@dataclass(frozen=True) class CourseInput: folder: Path; subject: dict; results: dict; topics: dict; papers: list[dict]; materials: dict; forecast_md: str; notes_text: str` (`topics` is `topics.json["topics"]`, `papers` is `papers.json["papers"]`; `materials` is `{}` if the file is absent; `notes_text` is all `notes/*.txt` joined, `""` if none)
  - `load_course(folder: Path) -> CourseInput`
  - property `CourseInput.code -> str` (= `subject["code"]`)

- [ ] **Step 1: Scaffold Astro** in the repo root: `npm create astro@latest . -- --template minimal --typescript strict --no-install --no-git --skip-houston`, then `npm install`, `npx astro add sitemap --yes`. Set `site: 'https://ktupredict.vercel.app'` in `astro.config.mjs`. `.gitignore`: `node_modules/ dist/ dist-test/ .astro/ courses-preview/ __pycache__/ .vercel/`.

- [ ] **Step 2: Write `scripts/copy_fixtures.sh`** taking the study dir as `$1` (default `$HOME/Documents/Study Materials`) and copying, for each of `S5/CNW/predictor S5/DAA/predictor S5/AI/predictor S5/PCEOT501/predictor S3/GAMAT301/predictor`, the files `results.json topics.json subject.json papers.json materials.json FORECAST.md` and `notes/*.txt` (if present) into `tests/fixtures/<same relative path>/`. Run it. Expected: 5 fixture folders, each with `results.json`.

- [ ] **Step 3: Write the failing tests** `tests/test_load.py`:

```python
FIX = Path(__file__).parent / "fixtures"

def test_loads_cn(self):
    ci = load_course(FIX / "S5/CNW/predictor")
    self.assertEqual(ci.code, "PCCST501")
    self.assertTrue(ci.results["topics"])
    self.assertIn("forecast", ci.forecast_md.lower())

def test_missing_results_raises(self):
    # copy CN fixture to a temp dir without results.json
    with self.assertRaises(LoadError) as cm: load_course(tmp)
    self.assertEqual(cm.exception.missing, ["results.json"])

def test_never_reads_code(self):
    # temp copy of CN plus an evil `topics.py` and `notes/x.py` that write a marker file on import
    load_course(tmp); self.assertFalse((tmp / "PWNED").exists())
```

- [ ] **Step 4: Run** `python3 -m unittest discover -s tests -v`. Expected: FAIL (`load_course` not defined).

- [ ] **Step 5: Implement `load_course(folder: Path) -> CourseInput`** in `exporter/load.py`. Required files: `subject.json`, `results.json`, `topics.json`, `papers.json`, `FORECAST.md`. Read with `encoding="utf-8"`. Use `json.load` only.

- [ ] **Step 6: Run** the tests and `npm run build`. Expected: tests PASS; Astro build succeeds.

- [ ] **Step 7: Commit** `git add -A && git commit -m "feat: scaffold site and exporter loader with fixtures"`

---

### Task 2: Garble check

**Files:**
- Create: `exporter/garble.py`, `exporter/data/common_words.txt`, `tests/test_garble.py`

**Interfaces:**
- Consumes: `CourseInput` (Task 1)
- Produces:
  - `build_vocab(ci: CourseInput) -> frozenset[str]` (common words ∪ lowercase words from `ci.notes_text`, topic names in `ci.topics`, and syllabus-derived topic `examples` lists)
  - `is_clean(text: str, vocab: frozenset[str]) -> bool`
  - `question_clean(item: dict, vocab: frozenset[str]) -> bool`: `item.get("checked", True)` is truthy, text (`item["latest"]` or `item["text"]`) has no `"[text withheld"`, and `is_clean(text)`.

- [ ] **Step 1: Create `common_words.txt`**: about 20,000 to 30,000 of the most frequent English words, one per line, lowercase, from a permissively licensed frequency list (record the source and licence in the file's first line as a `#` comment, which the loader skips). A full dictionary such as `/usr/share/dict/words` is **not** suitable: it contains "ie", "ws" and "ina", which is why it fails the garbled example below.

- [ ] **Step 2: Write the failing tests** `tests/test_garble.py`:

```python
GARBLED = ("Ina e involving repeated throws of a ie, a person receives €3 if the r obtained is greater "
           "than or equal to and loses €3 otherwise. Using the rein, find the probability ws, the person's total")

def test_known_unflagged_garble_rejected(self):
    v = build_vocab(load_course(FIX / "S3/GAMAT301/predictor"))
    self.assertFalse(is_clean(GARBLED, v))

def test_withheld_rejected(self):
    self.assertFalse(question_clean({"latest": "Explain X. [text withheld: instructions]", "checked": True}, V_CN))

def test_flagged_rejected(self):
    self.assertFalse(question_clean({"latest": "Define artificial intelligence.", "checked": False}, V_AI))

def test_clean_questions_mostly_pass(self):
    # CN fixture: >= 97% of results["questions"] with checked != False pass question_clean
    # DAA fixture: >= 95%
```

- [ ] **Step 3: Run** `python3 -m unittest tests.test_garble -v`. Expected: FAIL (module missing).

- [ ] **Step 4: Implement** in `exporter/garble.py`. Method is the builder's choice within the tests; a working starting point: tokens = alphabetic runs; ignore single letters; a text is garbled if more than 8% of tokens of length ≥ 2 are outside `vocab`, or if it contains two or more tokens of length 2 that are outside `vocab`. Tune the numbers against the tests, not beyond them.

- [ ] **Step 5: Run** the tests. Expected: PASS.

- [ ] **Step 6: Commit** `git commit -am "feat: garble check for question text"` (add new files first).

---

### Task 3: Headline score

**Files:**
- Create: `exporter/headline.py`, `tests/test_headline.py`

**Interfaces:**
- Consumes: `CourseInput`
- Produces:
  - `SHARES = ("20%", "30%", "40%", "50%", "60%")`
  - `exam_total(pattern: dict, modules: int) -> int` = `part_a * part_a_marks + modules * part_b_marks`
  - `effort_map(topics: dict) -> dict[str, float]` (same rule as the skill's `predict.effort_map`: notes pages from `"M<m>:<a>-<b>"` strings; topics without pages get the median positive page count, or 1; `effort_pages` overrides; a topic with `parent` in `topics` gets `base(parent) * effort_share` (default 0.5); a topic with `split` gets `base(self) * effort_share`)
  - `take_share(order: list[str], effort: dict[str, float], share: float) -> list[str]` (front of `order` until the accumulated effort ≥ share × total; always at least one)
  - `@dataclass(frozen=True) class Headline: n: int; of: int; score: int; random: int; total: int; basis: str; paper: str | None; share: str; gain_pp: float`
  - `headline(ci: CourseInput) -> Headline | None` (None when the chosen curve lacks any of `SHARES`)

- [ ] **Step 1: Write the failing tests**:

```python
def test_cn(self):
    h = headline(load_course(FIX / "S5/CNW/predictor"))
    self.assertEqual((h.basis, h.paper, h.share, h.total), ("holdout", "Nov 2026", "50%", 60))
    self.assertEqual((h.score, h.random), (50, 37))
    self.assertAlmostEqual(h.gain_pp, 21.2, delta=0.5)
    self.assertEqual(h.of, len(load_course(FIX / "S5/CNW/predictor").results["topics"]))

def test_daa_capped_at_60(self):
    h = headline(load_course(FIX / "S5/DAA/predictor"))
    self.assertEqual((h.share, h.score, h.random), ("60%", 29, 43))
    self.assertLess(h.gain_pp, 0)

def test_gamat_auto_none(self):
    self.assertIsNone(headline(load_course(FIX / "S3/GAMAT301/predictor")))

def test_exam_total_2019(self):
    self.assertEqual(exam_total({"part_a": 10, "part_a_marks": 3, "part_b_marks": 14}, 5), 100)

@unittest.skipUnless(SKILL.exists(), "skill not installed")
def test_effort_parity_with_skill(self):
    # import predict from ~/.claude/skills/ktu-exam-predictor/scripts (test only)
    # for every fixture: effort_map(ci.topics) == predict.effort_map(ci.topics)
```

- [ ] **Step 2: Run** `python3 -m unittest tests.test_headline -v`. Expected: FAIL.

- [ ] **Step 3: Implement.** Order = `[t["key"] for t in results["topics"]]`, restricted to keys present in `ci.topics`. Curve: last entry of `results["holdout"]` if non-empty, using the curve whose name starts with `"blend"` and `"random"`; else `backtest[s]["mean"]` and `backtest[s]["random"]`. `n = len(take_share(order, effort, float(share[:-1]) / 100))`. `score = round(f * total)`, `random = round(r * total)`, `gain_pp = (f − r) × 100`. `basis` is `"holdout"` or `"backtest"`; `paper` is the holdout's `paper` or None.

- [ ] **Step 4: Run** the tests. Expected: PASS (parity test skipped if the skill is absent).

- [ ] **Step 5: Commit** `git commit -m "feat: headline score from predictor curves"` (after `git add`).

---

### Task 4: Quality gate rules 1–4 and notes links

**Files:**
- Create: `exporter/gate.py`, `exporter/links.py`, `tests/test_gate.py`, `tests/test_links.py`

**Interfaces:**
- Consumes: `CourseInput`, `Headline`, `question_clean`, `build_vocab`
- Produces:
  - `@dataclass class GateResult: passed: bool; reasons: list[str]`
  - `usable_papers(ci) -> int` (entries in `results["papers"]` whose `label` does not contain "model", case-insensitive)
  - `flagged_share(ci) -> float` (share of `results["questions"]` with `checked` explicitly False)
  - `BLOCKING = (r"looks like a different course", r"No question repeated between", r"Only \d+ past papers? with questions", r"No past papers with questions")`, matched against `results["warnings"]` and `ci.forecast_md`
  - `gate(ci: CourseInput, h: Headline | None) -> GateResult`
  - `is_allowed_url(url: str) -> bool`
  - `notes_urls(materials: dict) -> dict[int, str]` (from `materials["records"]` with `kind == "notes"`, a `url` key and a module from `^M(\d+)\b` in `name`; first allowed URL per module wins)
  - `@dataclass(frozen=True) class NotesLink: module: int; pages: str; url: str | None; file: str | None`
  - `notes_links(topic_meta: dict, urls: dict[int, str], files: dict[int, str]) -> list[NotesLink]` (`files` maps module → notes file name from the same records)

- [ ] **Step 1: Write the failing gate tests** (reasons are exact phrases the export report prints):

```python
def test_cn_passes(self):          r = run("S5/CNW/predictor"); self.assertTrue(r.passed, r.reasons)
def test_daa_fails_gain(self):     self.assertIn("ranking beats random by -23 points (needs 10)", run("S5/DAA/predictor").reasons)
def test_ai_fails_garble(self):    self.assertIn("89% of questions flagged as garbled (max 20%)", run("S5/AI/predictor").reasons)
def test_pceot_fails_worst(self):  self.assertIn("backtest worst case below random at 40%", run("S5/PCEOT501/predictor").reasons)
def test_gamat_fails(self):
    rs = run("S3/GAMAT301/predictor").reasons
    self.assertIn("1 usable past papers (needs 4)", rs)
    self.assertIn("no headline score: curves incomplete", rs)
    self.assertTrue(any(x.startswith("blocking warning: Only 2 past papers") for x in rs))
```

(`run(p)` = `gate(ci, headline(ci))` for the fixture. Gain is printed rounded to an integer.)

- [ ] **Step 2: Write the failing link tests**:

```python
def test_allowlist(self):
    ok = ["https://drive.google.com/file/d/1KFG-kXaxXvJYJ0vgzvVAal3wOGJRZ2gu/view",
          "https://ktunotes.in/x", "https://pyq.ktunotes.live/CST303", "https://ktunotes.live/"]
    bad = ["http://drive.google.com/file/d/abc/view", "https://drive.google.com/drive/folders/abc",
           "https://drive.google.com.evil.com/file/d/a/view", "https://evil.com/?ktunotes.live",
           "javascript:alert(1)", "https://ktunotes.live.evil.com/"]
    for u in ok: self.assertTrue(is_allowed_url(u), u)
    for u in bad: self.assertFalse(is_allowed_url(u), u)

def test_no_url_keeps_pages(self):
    links = notes_links({"notes": ["M3:55-79"]}, {}, {3: "M3 AI PECST522 KTUNOTES.LIVE .pdf"})
    self.assertEqual(links, [NotesLink(3, "55-79", None, "M3 AI PECST522 KTUNOTES.LIVE .pdf")])

def test_disallowed_url_dropped(self):
    self.assertEqual(notes_urls({"records": [{"kind": "notes", "name": "M1 x.pdf", "url": "https://evil.com/a"}]}), {})
```

- [ ] **Step 3: Run** both test files. Expected: FAIL.

- [ ] **Step 4: Implement** `gate.py` and `links.py`. `is_allowed_url`: parse with `urllib.parse`; scheme `https`; host exactly `drive.google.com` with path matching `^/file/d/[A-Za-z0-9_-]{10,}/view$`, or host `ktunotes.in`, `ktunotes.live`, or ending in `.ktunotes.live`.

- [ ] **Step 5: Run** the tests. Expected: PASS.

- [ ] **Step 6: Commit** `git commit -m "feat: quality gate and notes link allowlist"` (after `git add`).

---

### Task 5: Set 1 and Set 2

**Files:**
- Create: `exporter/papers.py`, `tests/test_papers.py`

**Interfaces:**
- Consumes: `CourseInput`, `question_clean`, `build_vocab`
- Produces (dicts are the data-contract shapes from the spec):
  - `Question = {"n": str, "text": str, "marks": int, "topic": str, "seen": list[str]}` (`topic` is the topic key; `course.py` maps it to `topic_rank`)
  - `PaperSet = {"A": list[Question], "B": list[{"module": int, "options": list[list[Question]]}]}`
  - `split_marks(total: int, parts: int) -> list[int]` (9, 2 → [5, 4]; 14, 2 → [7, 7]; 9, 1 → [9]; 9, 3 → [3, 3, 3])
  - `build_set1(ci, vocab) -> tuple[PaperSet | None, list[str]]` (None plus reasons when any slot cannot be filled with clean text)
  - `build_set2(ci, vocab, set1: PaperSet) -> PaperSet | None`

- [ ] **Step 1: Write the failing tests**:

```python
def test_cn_set1_shape(self):
    s1, why = build_set1(CN, V_CN)
    self.assertEqual(why, [])
    self.assertEqual([q["n"] for q in s1["A"]], [str(i) for i in range(1, 9)])
    self.assertTrue(all(q["marks"] == 3 for q in s1["A"]))
    self.assertEqual([b["module"] for b in s1["B"]], [1, 2, 3, 4])
    for b in s1["B"]:
        self.assertEqual(len(b["options"]), 2)
        for opt in b["options"]: self.assertEqual(sum(q["marks"] for q in opt), 9)
    self.assertTrue(all(is_clean(q["text"], V_CN) for q in all_questions(s1)))

def test_cn_numbering(self):   # Part B numbered like the paper: module 1 → "9a","9b" / "10a"...; single-part option → "9"
def test_set2_disjoint(self):
    s2 = build_set2(CN, V_CN, build_set1(CN, V_CN)[0])
    self.assertFalse(topics_of(s2) & topics_of(build_set1(CN, V_CN)[0]))
def test_unfillable_slot(self):  # CN results copy where one Part A item's latest and all family wordings are garbled → (None, ["Part A slot 3 (TOPIC_KEY): no clean wording"])
def test_2019_pattern(self):    # synthetic results.paper with 5 modules, subject pattern 10×3 + 14 → A numbered 1–10, B options sum to 14, B numbering starts at 11
def test_split_marks(self):     self.assertEqual(split_marks(9, 2), [5, 4]); self.assertEqual(split_marks(14, 2), [7, 7])
```

- [ ] **Step 2: Run** `python3 -m unittest tests.test_papers -v`. Expected: FAIL.

- [ ] **Step 3: Implement `build_set1`.** Source: `results["paper"]` (keys `"1"…"<modules>"`, each `{"A": [item], "B": [[item, ...], [item, ...]]}`, item = `{"topic", "latest", "sessions", "checked", ...}`). For each item: use `latest` if `question_clean`, else the first clean entry in the `wordings` of a `results["questions"]` family with the same `topic` (newest first, by family `sessions` order); else the slot is unfillable. Part A numbering continues across modules (1…8). Part B question numbers: 2024 scheme starts at 9, 2019 at 11 (scheme = `"2019"` when `pattern["part_b_marks"] == 14`, else `"2024"`); two numbers per module; sub-parts get `a`, `b`, … only when an option has more than one part. Marks: Part A = `part_a_marks`. Part B: look up each part's text in `ci.papers` questions (exact text match) for its `marks`; if all parts are found and they sum to `part_b_marks`, use them; otherwise `split_marks(part_b_marks, len(option))`. `seen` = the item's `sessions`.

- [ ] **Step 4: Implement `build_set2`.** Exclude Set 1 topics. Per module, rank the remaining `results["questions"]` families of that module by `p` (descending), skipping families whose best clean wording fails; take as many Part A items as Set 1 has for that module, then two Part B options of one question each (marks `[part_b_marks]`). Return None if any module cannot be filled.

- [ ] **Step 5: Run** the tests. Expected: PASS.

- [ ] **Step 6: Commit** `git commit -m "feat: Set 1 and Set 2 assembly"` (after `git add`).

---

### Task 6: Course JSON and the export command

**Files:**
- Create: `exporter/course.py`, `exporter/export.py`, `exporter/__main__.py`, `tests/test_export.py`

**Interfaces:**
- Consumes: everything above
- Produces:
  - `tier_for(rank: int, n: int) -> str` (`"must" | "high" | "quick"`, rule in Global Constraints)
  - `build_course(ci: CourseInput, catalogue_entry: dict | None) -> tuple[dict, GateResult]` (returns the contract dict with `status` `"live"` or `"preview"` and a `preview_reasons` list when not passing)
  - `run_export(study: Path, out: Path, catalogue: Path, preview: bool) -> list[tuple[str, GateResult]]`
  - CLI: `python3 -m exporter export --study DIR [--out courses] [--catalogue data/catalogue.json] [--preview]`. Finds folders matching `<study>/*/*/predictor` (exactly `predictor`, not variants). Without `--preview`: deletes existing `out/*.json`, writes only passing courses. With `--preview`: writes all to `courses-preview/` instead. Prints one line per course: `LIVE PCCST501` or `SKIP PCCST502: <reason>; <reason>`.

- [ ] **Step 1: Write the failing tests**:

```python
def test_export_writes_only_passing(self):
    res = run_export(FIX, tmp/"courses", CATALOGUE_FIXTURE, preview=False)
    self.assertEqual(sorted(p.name for p in (tmp/"courses").glob("*.json")), ["PCCST501.json"])
    self.assertEqual(len(res), 5)

def test_contract_fields(self):
    c = json.loads((tmp/"courses/PCCST501.json").read_text())
    for k in ["code","name","branches","semester","scheme","status","generated","skill_version","pattern",
              "headline","topics","predicted","backup","module_notes","confidence","pdf","old_codes"]:
        self.assertIn(k, c)
    self.assertEqual(c["status"], "live")
    self.assertEqual(c["pdf"], {"set1": "/pdf/PCCST501-set1.pdf", "set2": "/pdf/PCCST501-set2.pdf"})
    self.assertEqual(c["headline"]["total"], 60)
    self.assertEqual(c["topics"][0]["rank"], 1); self.assertEqual(c["topics"][0]["tier"], "must")
    q = c["predicted"]["A"][0]; self.assertIn("topic_rank", q); self.assertNotIn("topic", q)

def test_preview_writes_all_with_reasons(self):
    run_export(FIX, tmp/"out", CATALOGUE_FIXTURE, preview=True)
    daa = json.loads((tmp/"courses-preview/PCCST502.json").read_text())
    self.assertEqual(daa["status"], "preview"); self.assertTrue(daa["preview_reasons"])

def test_gamat_skipped_not_crashed(self):   # GAMAT301 appears in res with passed False; no exception
def test_tiers(self): self.assertEqual([tier_for(r, 29) for r in (1, 10, 11, 20, 21, 29)], ["must","must","high","high","quick","quick"])
def test_module_notes(self):  # DAA preview: module_notes == [{"module": 4, "text": "Ranking adds little in this module: study the whole module."}]
```

(`CATALOGUE_FIXTURE` is a small `tests/fixtures/catalogue.json` with entries for the five codes; `branches` and `semester` come from it, falling back to `subject["semester"]` and `[]`.)

- [ ] **Step 2: Run** `python3 -m unittest tests.test_export -v`. Expected: FAIL.

- [ ] **Step 3: Implement.** Field sources: `name`, `old_codes`, `semester` from `subject.json`; `scheme` "2019" or "2024" (Task 5 rule); `generated` from `results["generated"]`; `skill_version` = `results.get("skill_version")` (currently absent, so `null`); `topics[]` from `results["topics"]` (`rank`, `name`, `module`, `asked`, `papers` = `usable_papers`, `tier`, `notes` = `notes_links` as dicts); `module_notes` from `results["warnings"]` matching `Module (\d+) has only` or `Module (\d+): topic probabilities are nearly equal`, reworded to "Ranking adds little in this module: study the whole module."; `confidence` = `{"papers_used": [labels], "basis": h.basis, "paper": h.paper, "backtest": results["backtest"], "materials_report": results.get("materials_report", "")}`. Gate rule 5: if `build_set1` returns None, add its reasons to the gate result and fail. `backup` is `null` when `build_set2` returns None; then `pdf.set2` is `null`.

- [ ] **Step 4: Run** all Python tests: `python3 -m unittest discover -s tests -v`. Expected: PASS.

- [ ] **Step 5: Run the real export** `python3 -m exporter export --study "$HOME/Documents/Study Materials"`. Expected: `LIVE PCCST501` and SKIP lines with reasons for the rest; `courses/PCCST501.json` written.

- [ ] **Step 6: Commit** `git add exporter tests courses && git commit -m "feat: export command writes gated course JSON"`

---

### Task 7: Catalogue snapshot

**Files:**
- Create: `exporter/catalogue.py`, `tests/test_catalogue.py`, `data/catalogue.json`

**Interfaces:**
- Produces:
  - `CORE_BRANCHES` (the five form option names, exact)
  - `normalise_branch(raw: str) -> str | None` (maps ktunotes branch strings to a `CORE_BRANCHES` name, else None)
  - `filter_catalogue(entries: list[dict]) -> list[dict]` → sorted by code, each `{"code", "name", "branches": [..], "semester", "scheme"}`, one entry per code with branches merged
  - CLI: `python3 -m exporter catalogue [--skill ~/.claude/skills/ktu-exam-predictor] [--out data/catalogue.json]` (imports the skill's `scripts/fetch.py` and calls `fetch.viewer()["catalog"]`; entries have `code`, `name`, `sem`, `branch`)

- [ ] **Step 1: Inspect** the real data: run a one-off Python snippet that imports the skill's `fetch` and prints the distinct `branch` values and three sample entries. Record the observed branch spellings in the test below.

- [ ] **Step 2: Write the failing tests**: `normalise_branch` maps every observed spelling of the five branches to the exact form option, and returns None for others (e.g. Information Technology). `filter_catalogue` merges a code listed under two core branches into one entry with both, drops non-core codes, and sets `scheme` to "2024" for codes matching the 2024 pattern (letters prefix like `PCCST`, `GAMAT`, `PBCST`, `PECST`; 3-digit number) else "2019".

- [ ] **Step 3: Run** the tests. Expected: FAIL.

- [ ] **Step 4: Implement** and run `python3 -m exporter catalogue`. Expected: `data/catalogue.json` with several hundred entries, including PCCST501 and PCCST502.

- [ ] **Step 5: Run** tests. Expected: PASS.

- [ ] **Step 6: Commit** `git add exporter tests data && git commit -m "feat: core-branch catalogue snapshot"`

---

### Task 8: Site foundation: config, data loading, layout, form links

**Files:**
- Create: `src/site.config.ts`, `src/lib/courses.ts`, `src/lib/form.ts`, `src/layouts/Base.astro`, `src/components/Header.astro`, `src/components/Footer.astro`, `src/styles/tokens.css`, `tests-site/form.test.ts`, `site-fixtures/courses/PCCST501.json` (copy of the real export), `site-fixtures/courses/XSS999.json`, `site-fixtures/catalogue.json`
- Modify: `package.json` (scripts)

**Interfaces:**
- Produces:
  - `site.config.ts`: `export const SITE = { url: 'https://ktupredict.vercel.app', name: 'KTUPredict' }`, `export const FORM = { url: '<form url>', branch: 'entry.1317500550', code: 'entry.1849867850', name: 'entry.231251397' }`, `export const CORE_BRANCHES: readonly string[]`
  - `courses.ts`: types `Course`, `CatalogueEntry` mirroring the contract; `getCourses(): Course[]`, `getCatalogue(): CatalogueEntry[]`, `getCourse(code: string): Course | undefined`. Data dir: `process.env.COURSES_DIR ?? 'courses'`, catalogue `process.env.CATALOGUE ?? 'data/catalogue.json'`, read with `fs` at build time.
  - `form.ts`: `requestUrl(c: { code: string; name: string; branches: string[] }): string`
  - `Base.astro` props: `{ title: string; description: string; noindex?: boolean }`
  - npm scripts: `"test:site": "node --test tests-site/"`, `"build:test": "COURSES_DIR=site-fixtures/courses CATALOGUE=site-fixtures/catalogue.json astro build --outDir dist-test"`

- [ ] **Step 1: Write the failing test** `tests-site/form.test.ts`:

```ts
test('core branch prefill', () => {
  const u = new URL(requestUrl({ code: 'PCCST502', name: 'Design and Analysis of Algorithms', branches: ['Computer Science and Engineering'] }));
  assert.equal(u.searchParams.get('usp'), 'pp_url');
  assert.equal(u.searchParams.get('entry.1317500550'), 'Computer Science and Engineering');
  assert.equal(u.searchParams.get('entry.1849867850'), 'PCCST502');
  assert.equal(u.searchParams.get('entry.231251397'), 'Design and Analysis of Algorithms');
});
test('non-core branch uses other option', () => {
  const u = new URL(requestUrl({ code: 'ITT201', name: 'X', branches: ['Information Technology'] }));
  assert.equal(u.searchParams.get('entry.1317500550'), '__other_option__');
  assert.equal(u.searchParams.get('entry.1317500550.other_option_response'), 'Information Technology');
});
test('no branch leaves branch empty', () => { /* branches: [] → no entry.1317500550 param */ });
```

- [ ] **Step 2: Run** `npm run test:site`. Expected: FAIL.

- [ ] **Step 3: Implement** config, `form.ts`, `courses.ts`, tokens (copy the Exam Map `:root` tokens, dark-mode blocks and fonts), and `Base.astro` (title, meta description, canonical, Google Fonts link, header with site name and search link, footer with the not-affiliated line and ktunotes credit). `XSS999.json` is a valid course whose topic names and question texts are `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `{{7*7}}` and a 2,000-character word.

- [ ] **Step 4: Run** `npm run test:site` and `npm run build`. Expected: PASS; build succeeds.

- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: site config, data loading, base layout"`

---

### Task 9: Course page (live)

**Files:**
- Create: `src/pages/[code].astro`, `src/components/Headline.astro`, `src/components/PaperView.astro`, `src/components/TopicList.astro`, `src/components/Confidence.astro`, `tests-site/course-page.test.ts`

**Interfaces:**
- Consumes: `getCourses`, `getCatalogue`, `Base`, `requestUrl`
- Produces: static route `/<CODE>/` for every live course and every catalogue code (not-ready rendering comes in Task 10; here a catalogue code without a course may render a placeholder). Topic rows carry `id="t<rank>"` and `data-module="<m>"`; question rows link to `#t<topic_rank>`.

- [ ] **Step 1: Write the failing tests** (`before`: run `npm run build:test` once; read `dist-test/PCCST501/index.html` and `dist-test/XSS999/index.html`):

```ts
test('title and headline', () => {
  assert.match(html, /<title>PCCST501 Computer Networks: important topics and predicted paper \| KTUPredict<\/title>/);
  assert.match(text, /Study these \d+ topics → about \d+\/60 on the last paper \(random picks: \d+\/60\)/);
});
test('predicted paper layout', () => { /* 8 Part A rows; 4 module groups each with "answer one" label; each question links to #t<rank> */ });
test('downloads', () => { /* links to /pdf/PCCST501-set1.pdf and -set2.pdf */ });
test('notes without url', () => { /* fixture topic with url null: text "Module 3 notes · pages 55–79" present, no <a> with empty or "null" href */ });
test('only allowed hrefs', () => { /* every external href in main matches the allowlist hosts */ });
test('xss text is escaped', () => {
  assert.ok(!xss.includes('<script>alert(1)</script>'));
  assert.ok(xss.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/<img[^>]+onerror/.test(xss));
});
test('no answers section', () => { assert.ok(!/worked answer/i.test(text)); });
```

- [ ] **Step 2: Run** `npm run test:site`. Expected: FAIL.

- [ ] **Step 3: Implement** in the section order from the spec: header (code, name, branches, semester, "passed quality check" badge), `Headline` (with "on past papers" wording when `basis` is `backtest`), download buttons (Set 2 hidden when `pdf.set2` is null), `PaperView` for `predicted` ("Predicted paper") and `backup` ("Backup paper (Set 2)") with the practice-paper label, a short study plan paragraph (exact copy: "Pick one Part B question in each module and get solid on it: that covers 36 marks. Then learn the Part A definitions and comparisons, which are short and worth 3 marks each. Use the notes pages next to each question."), `module_notes`, `TopicList` (rank, name, module pill, tier pill, "asked in X of Y papers", notes link or plain text, done checkbox markup), and `Confidence` inside `<details>`. Long words wrap (`overflow-wrap: anywhere`). Old codes listed under the title ("Earlier codes: CST303").

- [ ] **Step 4: Run** `npm run test:site`. Expected: PASS.

- [ ] **Step 5: Check by eye**: `npm run dev`, open `/PCCST501/` at 375 px and desktop width, light and dark. No horizontal scroll at 375 px.

- [ ] **Step 6: Commit** `git add -A && git commit -m "feat: live course page"`

---

### Task 10: Home, search, browse, not-ready pages, about, 404, sitemap

**Files:**
- Create: `src/pages/index.astro`, `src/pages/about.astro`, `src/pages/404.astro`, `src/pages/search-index.json.ts`, `src/components/RequestButton.astro`, `src/scripts/search.ts`, `tests-site/pages.test.ts`
- Modify: `src/pages/[code].astro` (not-ready rendering), `astro.config.mjs` (sitemap filter)

**Interfaces:**
- Produces:
  - `/search-index.json`: `[{ code, name, old_codes, branches, semester, live }]` for every catalogue entry and live course
  - `filterIndex(index, query: string): Entry[]` in `src/scripts/search.ts` (case-insensitive match on code, old codes and name words; live courses first; max 20)

- [ ] **Step 1: Write the failing tests**:

```ts
test('not-ready page', () => { /* dist-test/<catalogue-only code>/index.html contains "We're not confident enough in this one yet" and an <a> whose href equals requestUrl(entry) */ });
test('home browse', () => { /* index.html lists the five branch names; each branch lists semesters; course links point to /<CODE>/ */ });
test('search index', () => { /* includes PCCST501 with live: true and old_codes ["CST303"]; includes a not-ready code with live: false */ });
test('filterIndex', () => {
  assert.equal(filterIndex(idx, 'cst303')[0].code, 'PCCST501');
  assert.equal(filterIndex(idx, 'computer net')[0].code, 'PCCST501');
  assert.deepEqual(filterIndex(idx, ''), []);
});
test('sitemap excludes print routes', () => { /* dist-test/sitemap-0.xml has /PCCST501/ and no /print/ */ });
test('about page', () => { /* mentions the quality gate, "Not affiliated", ktunotes credit */ });
```

- [ ] **Step 2: Run** `npm run test:site`. Expected: FAIL.

- [ ] **Step 3: Implement.** Home: one-line promise ("Study the topics that actually come. Exam forecasts for KTU courses, with the notes pages to read."), search box (client script fetches `/search-index.json` on first focus), browse by branch → semester → course, with a "ready" marker on live courses. Not-ready page: code, name, branches, the sentence above, `RequestButton`, and `noindex` off (search should find it). About: how forecasts are made, the headline meaning, the gate in plain words, not affiliated, ktunotes credit. 404: search box plus link home.

- [ ] **Step 4: Run** `npm run test:site`. Expected: PASS.

- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: home, search, not-ready pages, about"`

---

### Task 11: Topic filters, done checkboxes, progress

**Files:**
- Create: `src/lib/storage.ts`, `src/scripts/topics.ts`, `tests-site/storage.test.ts`
- Modify: `src/components/TopicList.astro` (filter bar, script include)

**Interfaces:**
- Produces:
  - `safeStorage(get: () => Storage | undefined): { read(key: string): string | null; write(key: string, v: string): void }` (never throws; falls back to an in-memory map)
  - Storage key: `ktupredict:done:<CODE>` holding a JSON array of ranks.

- [ ] **Step 1: Write the failing tests**:

```ts
test('throwing storage falls back to memory', () => {
  const s = safeStorage(() => { throw new Error('denied'); });
  s.write('k', '1'); assert.equal(s.read('k'), '1');
});
test('storage whose methods throw', () => {
  const bad = { getItem() { throw new Error(); }, setItem() { throw new Error(); } } as unknown as Storage;
  const s = safeStorage(() => bad); s.write('k', 'v'); assert.equal(s.read('k'), 'v');
});
test('corrupt saved value ignored', () => { /* parseDone('not json') → [] */ });
```

- [ ] **Step 2: Run** `npm run test:site`. Expected: FAIL.

- [ ] **Step 3: Implement** the sticky filter bar (All, M1…Mn) that hides rows by `data-module`, done checkboxes that strike through the row, and the "X / N done" count. The page must read correctly with JavaScript off (all topics visible, checkboxes inert).

- [ ] **Step 4: Run** tests; then check by eye in `npm run dev` with storage blocked (browser private window).

- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: topic filters and done tracking"`

---

### Task 12: Print routes and PDFs

**Files:**
- Create: `src/pages/print/[code]/[set].astro`, `scripts/pdf.mjs`, `tests-site/pdf.test.ts`
- Modify: `package.json` (`"pdf": "node scripts/pdf.mjs"`, devDependency `playwright@1.65.1`)

**Interfaces:**
- Consumes: `getCourses`, `PaperView` data shapes
- Produces: routes `/print/<CODE>/set1/` and `/print/<CODE>/set2/` (`noindex`, excluded from sitemap, no site chrome); `npm run pdf` writes `public/pdf/<CODE>-set1.pdf` and `-set2.pdf` for every live course and deletes PDFs for codes no longer live.

- [ ] **Step 1: Write the failing test** (runs only when PDFs exist; `pdftotext` required):

```ts
test('set1 pdf labels and footer', () => {
  const t = execFileSync('pdftotext', ['public/pdf/PCCST501-set1.pdf', '-']).toString();
  assert.match(t, /KTUPredict practice paper, Set 1: built from the most repeated past questions\. Not an official KTU paper\./);
  assert.match(t, /ktupredict\.vercel\.app\/PCCST501 · topics and notes pages for every question/);
  assert.match(t, /Not affiliated with APJ Abdul Kalam Technological University/);
  assert.match(t, /PART A/i); assert.match(t, /PART B/i);
  assert.ok(!/answer key|worked answer/i.test(t));
});
test('footer on every page', () => { /* pdftotext per page (-f N -l N) contains the footer URL */ });
```

- [ ] **Step 2: Implement** the print route: A4, Part A then Part B with "Answer any one full question from each module", marks right-aligned, module labels, the practice-paper label at the top, footer via a fixed-position element repeated by print CSS (Playwright `displayHeaderFooter` with `footerTemplate` is an alternative; either must put the footer on every page). `scripts/pdf.mjs`: run `astro build`, start `astro preview` on a free port, for each live course print both sets with `page.pdf({ format: 'A4', printBackground: true })`, stop the server. First run needs `npx playwright install chromium`.

- [ ] **Step 3: Run** `npm run pdf && npm run test:site`. Expected: PDFs for PCCST501; tests PASS. Open one PDF and check by eye that it does not look like an official KTU paper.

- [ ] **Step 4: Commit** `git add -A && git commit -m "feat: Set 1 and Set 2 PDFs"`

---

### Task 13: Deploy and the owner's workflow

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Write the README workflow** (exact commands):
  1. Run the predictor for a course (`ktu.py prepare …`).
  2. `python3 -m exporter export --study "$HOME/Documents/Study Materials"` (add `--preview`, then `npm run dev` with `COURSES_DIR=courses-preview`, to see failing courses).
  3. `npm run pdf`
  4. `python3 -m unittest discover -s tests && npm run test:site`
  5. `git add courses public/pdf data && git commit -m "data: update courses" && git push`
  6. Refresh the catalogue occasionally: `python3 -m exporter catalogue`.
  Also: what the gate checks, and the two skill changes the site depends on (record notes `url` in `materials.json`; store "looks like a different course" warnings in `results.json` `warnings`).

- [ ] **Step 2: Connect Vercel** (owner action, needs their login): in the Vercel dashboard, import `justhashim/ktupredict` (private repo), framework Astro, project name `ktupredict` so the domain is `ktupredict.vercel.app`. Or `npx vercel link` and `npx vercel --prod` from the repo.

- [ ] **Step 3: Verify the deployment**: `curl -sI https://ktupredict.vercel.app/PCCST501/` returns 200; `/pdf/PCCST501-set1.pdf` returns 200 with `content-type: application/pdf`; `/sitemap-index.xml` lists course pages; a not-ready code page returns 200 and its request link opens the form with fields prefilled.

- [ ] **Step 4: Commit** `git commit -am "docs: owner workflow"` and push.

---

## Amendments for ktu-exam-predictor v1.4.0 (added 2026-11-29, before execution)

The skill changed after this plan was written. These amendments override the tasks above where they conflict.

1. **Headline curve (Task 3).** `results.json` now has `rank_method` (e.g. `"marks"`), and each `holdout` entry's curves are named `<rank_method>`, `"history only"`, `"notes only"`, `"random"`. Use the curve named `results["rank_method"]`; fall back to the curve whose name starts with `"blend"` only when `rank_method` is absent (pre-1.4 output). `backtest` now scores the configured method, so the backtest fallback is unchanged.
2. **Fixtures were regenerated with v1.4.0** (`ktu.py predict` re-run on the five study folders on 2026-11-29; v1.3 outputs kept as `results.json.bak-v13`). Run `scripts/copy_fixtures.sh` after this date. Expected gate outcomes with these fixtures (replace the numbers pinned in Tasks 3, 4 and 6; recompute exact values from the fixtures and pin them):
   - `S5/DAA/predictor` (PCCST502): **passes**. Holdout "Model paper", headline share 50%, gain about +14.1, 8 usable papers, 0 flagged.
   - `S5/PCEOT501/predictor` (PCEOT501): **passes**. Holdout "Nov 2026", share 60%, gain about +13.1, worst 0.58 ≥ random 0.54 at 40%.
   - `S5/CNW/predictor` (PCCST501): **fails**: gain about +6.2 at its headline share (60%), below 10.
   - `S5/AI/predictor` (PECST522): **fails**: 89% of question families flagged.
   - `S3/GAMAT301/predictor` (GAMAT301): **fails**: 1 usable paper, no headline (backtest shares missing), blocking warning "Only 2 past papers with questions".
   So Task 6's real export writes `courses/PCCST502.json` and `courses/PCEOT501.json`, and `test_export_writes_only_passing` expects exactly those two files. Task 8's `site-fixtures/courses/` uses a copy of `PCCST502.json` (not PCCST501), and Task 9/10/12 tests that name `PCCST501` use `PCCST502` instead.
3. **Branch-less live courses.** PCEOT501 (Electrical and Computer Engineering) is not in the core-branch catalogue. A live course with no catalogue entry still gets its page and appears in search, with `branches: []`; it is simply absent from branch browsing. Test this in Task 10.
4. **`p` is not a probability under `marks`.** The site never shows `p`. Nothing else changes.
