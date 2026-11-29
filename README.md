# KTUPredict

Static site (`https://ktupredict.vercel.app`) that publishes exam forecasts made by the `ktu-exam-predictor` skill: one page per KTU course with ranked topics, the notes pages to read, a predicted paper, a backup paper, and Set 1 / Set 2 practice PDFs. Not affiliated with APJ Abdul Kalam Technological University.

A Python export (`exporter/`, standard library only) turns a predictor folder into gated course JSON in `courses/`. Astro builds those files into static pages. Nothing runs on a server.

## Owner workflow

1. Run the predictor for a course (`ktu.py prepare ...`, then any fixes).
2. Export: `python3 -m exporter export --study "$HOME/Documents/Study Materials"`
   It prints `LIVE <code>` or `SKIP <code>: <reasons>` for every course. To look at failing courses too, add `--preview` (writes `courses-preview/`, never committed), then `COURSES_DIR=courses-preview npm run dev`. Preview pages show a "PREVIEW: failed gate because ..." banner.
3. PDFs: `npm run pdf` (first time only: `npx playwright install chromium`). It rebuilds the site, prints Set 1 and Set 2 for every live course into `public/pdf/`, and deletes PDFs of courses that are no longer live.
4. Tests: `python3 -m unittest discover -s tests && npm run test:site`
5. Commit and push: `git add courses public/pdf data && git commit -m "data: update courses" && git push`. Vercel builds on push.
6. Refresh the course list now and then: `python3 -m exporter catalogue` (reads the ktunotes catalogue, keeps CSE, ECE, EEE, Mechanical and Civil, writes `data/catalogue.json`).

Requests come in through the Google Form (see `src/site.config.ts` for the URL and field ids); the owner sorts the response sheet by count to choose what to run next.

## What the quality gate checks

A course goes live only if all of these hold (`exporter/gate.py`, `exporter/course.py`):

1. At least 4 usable past papers (the model paper does not count).
2. The ranking beats random picks by at least 10 percentage points at the headline share (on the same basis as the headline), and the backtest's worst case is not below random at 40% of the syllabus.
3. At most 20% of questions are flagged as garbled by the predictor.
4. None of these predictor warnings: an older course looks like a different course; no question repeated between past papers; too few past papers.
5. Set 1 can be filled entirely with clean question text (`exporter/garble.py`: no "text withheld" marker, not flagged, and the words look like English or the course's own vocabulary). A slot with no clean wording takes the next-ranked unused topic of its module; if the module has none, the slot fails. When Set 1 fails that way or prints a question twice, a second build may reuse an already-used topic with a different wording from the official model paper (never a past-paper wording); it is kept only if it fills every slot with no question printed twice.

Module-level warnings do not block; they become "study this whole module" notes. Set 2 is offered only when every module can be filled with clean questions; otherwise the course goes live with Set 1 alone.

The headline ("study N topics, about X/60") is read from the curves the predictor stored in `results.json`, not recomputed: the last `holdout` entry's curve named by `rank_method` when present, otherwise the backtest mean. The page says "on the model paper" when that holdout paper is the official model paper.

## Skill changes the site depends on

- Record a `url` for each notes record in `materials.json` (the Drive `/file/d/<id>/view` link; `fetch.py` already sees the file id). Until then, topics show "Module 3 notes · pages 55-79" and the notes file name without a link. Re-run `ktu.py prepare` after the change.
- Store the "looks like a different course" warning in `results.json` `warnings`, so the gate can see it (today it is only in console output and `FORECAST.md` when present).

## Safety rules

- The export reads only `*.json`, `FORECAST.md` and `notes/*.txt` from study folders and never imports or runs code from them or from the skill. Only `exporter catalogue` and one opt-in parity test import the skill's scripts.
- Course text is untrusted. Pages render it through Astro's default escaping only (no `set:html`, no `innerHTML`, no markdown rendering), and links are shown only for the allowed hosts: `drive.google.com` (`/file/d/<id>/view` only), `ktunotes.in`, `ktunotes.live` and its subdomains.
- No worked answers anywhere.

## Development

- `npm install`, `npm run dev`, `npm run build`
- `npm run test:site` builds the fixture site (`site-fixtures/`) once, then runs the Node and Playwright tests in `tests-site/`.
- Fixtures for the exporter tests are copies of real predictor folders (`scripts/copy_fixtures.sh`); the repo is private.
- `scripts/build_wordlist.py` rebuilds `exporter/data/common_words.txt` from local text only.
- Astro is pinned to 7.4.1 because later 7.4.x releases need Node 22.23.4 or newer.
