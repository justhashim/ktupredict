# News Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show students one relevant site update (mainly "new course is live"): a pill above the home heading, a slim strip under the header elsewhere. A `/news/` page lists every update, and the exporter posts new courses automatically.

**Architecture:**
- `data/news.json` is the single source. The exporter CLI appends course items after a real export, by comparing course statuses before and after.
- The site turns items into "updates" at build time in a pure TypeScript module (`src/lib/news.ts`): freshness, same-day grouping, exam-date suffix, course-page relevance.
- A component renders up to a few candidates. An inline script chooses one before first paint, using the saved branch filter and the dismissed id.

**Tech Stack:** Astro 7 (static), TypeScript run by Node's type stripping, `node:test`, Playwright; Python 3.12 exporter with `unittest`.

**Spec:** `docs/superpowers/specs/2026-12-03-news-strip-design.md`

## Global Constraints
- Fresh = item date at most **14 days** before the build date. The exam suffix shows only when the exam's IST date is today or later and at most **7 days** after the build date.
- Message for one course: `{CODE} {Name}: {text}. Exam {Ddd D Mon}`. The exam part appears only when it qualifies. A trailing `→` is decorative (`aria-hidden`).
- Course item text: `important topics` + ` and N practice paper(s)` when the course has N non-null PDFs (`practice paper` when N = 1).
- A group (two or more fresh course items with the same date): `{N} new courses: {CODE}, {CODE}`, linking to `/news/`.
- Storage keys: `news-dismissed` (one update id), and the existing `ktupredict-upcoming-filter` (branch slug or `all`), which is read only.
- No animation, no yellow (`--hl`, `--chai`) in the strip or pill, and no marketing or donation copy. The ✕ is a `<button>` of at least 44×44 px with `aria-label="Dismiss this update"`. Text is about 14 px (`--fs-xs` or larger), wraps to at most 2 lines and is never ellipsised.
- The strip is an `<aside aria-label="Site update">`. CLS must stay under 0.02 (the existing performance test).
- Item id: `{date}-{code lowercased}` for course items. The id is the dismissal key.
- Plan-level call (not in the spec): course items also store `name`, so `/news/` and messages still render if a course later leaves `courses/`.

## Review Focus
1. **`data/news.json` missing or empty:** the site builds, no strip or pill appears, and `/news/` says "No updates yet". (Task 2 unit test; Task 3 build with `NEWS` pointing at a missing file.)
2. **A news item whose course is no longer in `courses/` or the catalogue:** it still renders from the stored `name`. Its branches are unknown, so it never shows on course pages but still shows elsewhere. (Task 2 unit test.)
3. **Storage blocked or holding junk** (a non-string or old id): the newest relevant update shows, and ✕ hides it for the page view without throwing. (Task 3 browser test, with storage throwing.)
4. **A 320 px phone with a long course name:** no horizontal scroll, and the text wraps instead of being cut. (Task 3: extend the existing 375 px no-scroll test to 320 px on `/` and `/about/`.)
5. **The first export into an empty or missing `courses/`:** every live course gets an item, the date is the IST date, and a second run adds none. (Task 1 test.)

---

### Task 1: Exporter posts new live courses to `data/news.json`

**Files:**
- Create: `exporter/news.py`
- Modify: `exporter/__main__.py` (`export` subcommand: `--news` option, before/after snapshot, `NEWS <code>` lines)
- Test: `tests/test_news.py`

**Interfaces:**
- Produces:
  - `snapshot_statuses(out_dir: Path) -> dict[str, str]`: code to `status` for every `out_dir/*.json`; `{}` if the folder is missing.
  - `course_item(course: dict, date: str) -> dict`: returns `{"id", "date", "kind": "course", "code", "name", "text", "url": f"/{code}/"}`.
  - `record_new_courses(before: dict[str, str], out_dir: Path, news_path: Path, today: str) -> list[str]`: prepends one item per newly live course (sorted by code) and returns their codes. It writes the file (`indent=1`, `ensure_ascii=False`, trailing newline) only when something was added. It creates the file when missing.
  - `ist_today() -> str`: today's date in Asia/Kolkata, ISO.
  - CLI: `--news PATH` (default `data/news.json`). Skipped when `--preview` is set.

- [ ] **Step 1: Write failing tests in `tests/test_news.py`.** Write each course JSON as a minimal dict `{"code", "name", "status", "pdf"}` into a temp `out/`.
  - `test_new_live_course_gets_one_item`: before `{}`, out has `GAEST305` (live, 2 PDFs). Expect `["GAEST305"]` and the item `{"id": "2026-12-03-gaest305", "date": "2026-12-03", "kind": "course", "code": "GAEST305", "name": "Digital Electronics and Logic Design", "text": "important topics and 2 practice papers", "url": "/GAEST305/"}`.
  - `test_rerun_adds_nothing`: call twice. The second call returns `[]` and the file is unchanged.
  - `test_existing_item_for_code_blocks_duplicate`: news already holds an item with `"code": "GAEST305"` and before is `{}`. Expect `[]`.
  - `test_archive_never_posts`: out status `archive`. Expect `[]`.
  - `test_non_live_to_live_posts`: before `{"X1": "archive"}`, now live. Expect `["X1"]`.
  - `test_already_live_does_not_post`: before `{"X1": "live"}`. Expect `[]` and no file created.
  - `test_pdf_count_wording`: 1 PDF gives `"important topics and 1 practice paper"`; 0 gives `"important topics"`.
  - `test_snapshot_missing_dir_is_empty`: `snapshot_statuses(tmp/"nope") == {}`. **(Review Focus 5)**
  - `test_cli_export_posts_once_and_preview_never`: run `exporter.__main__.main(["export", "--study", FIX, "--out", tmp/"courses", "--catalogue", FIX/"catalogue.json", "--no-drive", "--news", tmp/"news.json"])` with stdout captured.
    - Every code printed as `LIVE`/`LIVE*` has exactly one item, and stdout has a `NEWS <code>` line for each.
    - A second identical run adds no items and prints no `NEWS` lines.
    - A `--preview` run with `--news tmp/"p.json"` leaves `p.json` absent. **(Review Focus 5)**
- [ ] **Step 2: Run `python3 -m unittest tests.test_news -v`.** Expected: errors with `No module named 'exporter.news'`.
- [ ] **Step 3: Implement `exporter/news.py`, and wire `__main__.py`.** Snapshot before `run_export`, then call `record_new_courses` only when it isn't a preview. Print `NEWS {code}` after the report lines. Use `zoneinfo.ZoneInfo("Asia/Kolkata")` for `ist_today`.
- [ ] **Step 4: Run `python3 -m unittest discover -s tests`.** Expected: all OK. The existing export tests are untouched.
- [ ] **Step 5: Commit** `feat(exporter): post newly live courses to data/news.json` (`Refs #<issue>`).

### Task 2: Pure news logic for the site

**Files:**
- Create: `src/lib/news.ts`
- Create: `site-fixtures/news.json`
- Modify: `package.json` (`build:test` adds `NEWS=site-fixtures/news.json BUILD_DATE=2026-12-03`)
- Test: `tests-site/news-logic.test.ts` (imports the module directly, like `ui-logic.test.ts`)

**Interfaces:**
- Consumes: `getCourses()`, `getCatalogue()` and `getExamDate()` from `src/lib/courses.ts`, and `BRANCHES` from `src/lib/branches.ts`.
- Produces:
  - `NewsItem = { id: string; date: string; kind: 'course' | 'update'; code?: string; name?: string; text: string; url: string }`
  - `Update = { id: string; date: string; message: string; url: string; codes: string[]; branches: string[] /* slugs */; semesters: string[]; general: boolean }`
  - `CourseInfo = { name: string; branches: string[] /* slugs */; semester: string }`
  - `getNews(): NewsItem[]`: reads `process.env.NEWS ?? 'data/news.json'`. Returns `[]` when the file is missing or isn't an array.
  - `buildDate(): string`: `process.env.BUILD_DATE`, else today in IST.
  - `freshUpdates(items: NewsItem[], today: string, info: (code: string) => CourseInfo | undefined, examDate: (code: string) => string | null, keep?: (item: NewsItem) => boolean): Update[]`: newest first. It applies `keep`, then freshness, then same-day grouping. A group's `id` is `{date}-group-{codes lowercased joined by -}`.
  - `forCourse(items: NewsItem[], today: string, info, examDate, course: { code: string; semester: string; branches: string[] }): Update | null`: calls `freshUpdates` with `keep` = a course item, not this code, with known info, the same semester and a shared branch. Returns the first update or `null`.
  - `siteUpdates(): Update[]` and `courseUpdate(course): Update | null`: wired to the real loaders. Slugs are mapped from branch names through `BRANCHES`.

- [ ] **Step 1: Write `site-fixtures/news.json`** (newest first):
  - `2026-12-03` course `PBCST504`, text `important topics and 2 practice papers`
  - `2026-12-03` course `YNG305`, text `important topics`
  - `2026-12-02` update `Results page updated`, url `/results/`
  - `2026-11-01` course `PCCST502`, stale
- [ ] **Step 2: Write failing tests in `tests-site/news-logic.test.ts`.** Use in-memory items and a stub `info`/`examDate`.
  - `fresh window is 14 days`: with today `2026-12-15`, an item dated `2026-12-01` is kept and `2026-11-30` is dropped.
  - `same-day course items group`: two course items on `2026-12-03` give one update with message `2 new courses: PBCST504, YNG305`, url `/news/`, the union of branches, and `general === false`. A single course item's message is `PBCST504 Microcontrollers: important topics and 2 practice papers.`
  - `general updates stay separate and are general`.
  - `exam suffix only within 7 days and not past`: exam `2026-12-05T13:30:00+05:30` with today `2026-12-03` appends ` Exam Sat 5 Dec` (5 Dec 2026 is a Saturday). Today `2026-11-25` gives no suffix, and today `2026-12-06` gives no suffix.
  - `forCourse relevance`:
    - Same semester and shared branch is shown.
    - A different semester gives `null`.
    - No shared branch gives `null`.
    - The page's own code is excluded, so on the PBCST504 page with both items fresh you get the single `YNG305 …` message, not a group.
    - General updates are never returned.
  - `unknown course still renders from stored name, never on course pages` **(Review Focus 2)**: `info` returns `undefined`. `freshUpdates` still gives a message using `item.name`, with `branches: []`, and `forCourse` gives `null`.
  - `missing or invalid news file gives []` **(Review Focus 1)**: point `process.env.NEWS` at a missing path, then at a file containing `{}`. Expect `[]`.
- [ ] **Step 3: Run `node --test tests-site/news-logic.test.ts`.** Expected: fails with a module-not-found error for `../src/lib/news.ts`.
- [ ] **Step 4: Implement `src/lib/news.ts`.** For the date label, use `Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })` and strip commas. Compare days as IST calendar dates, never as raw timestamps.
- [ ] **Step 5: Run the test again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(site): news items to relevant updates` (`Refs #<issue>`).

### Task 3: Strip, home pill, `/news/` page, privacy line

**Files:**
- Delete the spike: replace `src/components/NewsStrip.astro` and `src/pages/news.astro` (rewrite both).
- Create: `src/components/NewsPill.astro`
- Modify:
  - `src/layouts/Base.astro`: props `news?: 'strip' | 'off'` (default `'strip'`) and `newsCourse?: { code: string; semester: string; branches: string[] }`.
  - `src/pages/index.astro`: `news="off"`, with `<NewsPill />` above `<h1 id="hero-h">`.
  - `src/pages/[code].astro`: pass `newsCourse` from the course, or from its catalogue entry for courses that aren't ready.
  - `src/components/Footer.astro`: add a "What's new" link to `/news/`.
  - `src/pages/privacy.astro`: in "Stored on your device", add "which site update you dismissed".
- Test: `tests-site/news.test.ts` (built pages) and `tests-site/browser.test.ts` (behaviour).

**Interfaces:**
- Consumes: `siteUpdates()`, `courseUpdate(course)` and the `Update` type from Task 2.
- Produces DOM contract, used by the tests:
  - Each candidate is an `aside.news-strip[data-news-id][data-branches="cse ece"][data-general="true|false"]`, and the pill is `.news-pill` with the same data attributes. The first candidate is not `hidden`; the rest are `hidden`.
  - Each has `button[data-news-close][aria-label="Dismiss this update"]` and a link `a.news-msg`.
- Inline chooser script, placed right after the candidates and running before paint:
  1. Read the dismissed id and the branch filter, wrapping each read in `try`.
  2. Choose the first candidate whose `data-general` is `"true"`, or whose `data-branches` contains the filter, or any candidate when the filter is missing or `all`.
  3. Un-hide only the chosen one, and hide everything if it is the dismissed id.
- The strip and the pill each carry an `a.news-all` "All updates" link to `/news/` (hidden under 560 px on the strip; always shown in the pill).
- On a course page, render at most one candidate: `courseUpdate(newsCourse)`. Elsewhere, render the first 4 of `siteUpdates()`. The pill uses the same candidates and chooser.

- [ ] **Step 1: Write failing page tests in `tests-site/news.test.ts`** (fixture build, `BUILD_DATE=2026-12-03`):
  - `home has the pill and no strip`:
    - `readPage('')` has `.news-pill` and no `news-strip`.
    - The first candidate's text includes `2 new courses: PBCST504, YNG305`.
    - It appears before `id="hero-h"` in the HTML.
  - `about page strip lists fresh candidates newest first`: candidates are the group, then `Results page updated`. `PCCST502` is absent because it is stale.
  - `course page shows only same-semester, shared-branch news`:
    - The `PCCST502` page shows one candidate with the group message.
    - The `PBCST504` page shows one candidate with the message starting `YNG305`.
    - The `PCCST503` page (no branches) has no `news-strip`.
  - `news page lists every item newest first`: `/news/` holds all 4 fixture texts in order, with `<time datetime="2026-12-03">`.
  - `footer links What's new`.
  - `privacy mentions the dismissed update`.
  - `no strip when the news file is missing` **(Review Focus 1)**: a separate `astro build --outDir dist-test-nonews` with `NEWS=/nonexistent`, run in a `before` hook. Its `about/index.html` has no `news-strip`, and its `news/index.html` contains `No updates yet`.
- [ ] **Step 2: Add browser tests to `tests-site/browser.test.ts`:**
  - `news dismiss persists and a newer update returns`:
    - Click ✕ on `/about/`; the strip is hidden.
    - Reload; it is still hidden.
    - Set `news-dismissed` to an older id and reload; it shows.
  - `branch filter picks the relevant update`: with `ktupredict-upcoming-filter` = `ece`, `/about/` shows `Results page updated`. With `cse`, it shows the group.
  - `storage blocked still shows the strip and ✕ hides it` **(Review Focus 3)**: an `addInitScript` makes `localStorage` getters throw. The strip is visible, a click hides it, and there are no page errors.
  - `dismiss button is at least 44x44` (bounding box).
  - Extend `no horizontal scroll` to include `about` and a 320 px viewport pass, and assert `.news-msg` has no `text-overflow: ellipsis` **(Review Focus 4)**.
- [ ] **Step 3: Run `pnpm run test:site`.** Expected: the new tests fail (no pill, no data attributes, no footer link).
- [ ] **Step 4: Implement the components, wiring and copy** per the Global Constraints. Strip: background `--accent-soft`, a 1 px bottom border `--line`, and the badge "New" in `--accent-fill`/`--accent-fill-fg`. Pill: the hero's ink tokens (`--ink-raise`, `--ink-fg`, `--ink-line`). Both: `line-clamp: 2` is not allowed; let the text wrap naturally.
- [ ] **Step 5: Run `pnpm run test:site`.** Expected: all pass, including the existing CLS test (< 0.02) on course pages, which now carry a strip.
- [ ] **Step 6: Commit** `feat(site): news strip, home pill and /news/ page` (`Refs #<issue>`).

### Task 4: Seed the real news list and document the workflow

**Files:**
- Create: `data/news.json` (replacing the spike file)
- Modify: `README.md` ("Publish a course": the export now posts new courses to `data/news.json`; add other updates by hand, newest first; and the item format)
- Commit the spec and plan under `docs/superpowers/`.

- [ ] **Step 1: Generate the seed.** Include one course item per live course in `courses/`.
  - Dated by `git log --diff-filter=A --format=%ad --date=short -- courses/<CODE>.json` (oldest line).
  - Built with `exporter.news.course_item(course, date)` and sorted newest first; the same date sorts by code.
  - Expected: 8 items, with `GAEST305` and `GNEST305` on `2026-12-03`.
- [ ] **Step 2: Run the full suite:** `python3 -m unittest discover -s tests -v`, `pnpm run test:site`, `pnpm run build`.
  - Expected: all pass.
  - `dist/news/index.html` lists 8 items.
  - `dist/index.html` has a pill reading `2 new courses: GAEST305, GNEST305` (if built within 14 days of 3 Dec).
- [ ] **Step 3: Commit** `data: seed news with the courses already live` and `docs: news strip spec, plan and publish notes` (`Refs #<issue>`).
