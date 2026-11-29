# KTUPredict

Static site (`https://ktupredict.vercel.app`) that publishes exam forecasts made by the `ktu-exam-predictor` skill: one page per KTU course with ranked topics, the notes pages to read, a predicted paper, a backup paper, and Set 1 / Set 2 practice PDFs. Not affiliated with APJ Abdul Kalam Technological University.

A Python export (`exporter/`, standard library only) turns a predictor folder into gated course JSON in `courses/`. Astro builds those files into static pages. Optional analytics uses a Vercel Function to accept events.

## Owner workflow

1. Run the predictor for a course (`ktu.py prepare ...`, then any fixes).
2. Export: `python3 -m exporter export --study "$HOME/Documents/Study Materials"`
   It prints `LIVE <code>` or `SKIP <code>: <reasons>` for every course. To look at failing courses too, add `--preview` (writes `courses-preview/`, never committed), then `COURSES_DIR=courses-preview pnpm run dev`. Preview pages show a "PREVIEW: failed gate because ..." banner.
3. PDFs: `pnpm run pdf` (first time only: `pnpm exec playwright install chromium`). It rebuilds the site, prints Set 1 and Set 2 for every live course into `public/pdf/`, and deletes PDFs of courses that are no longer live.
4. Tests: `python3 -m unittest discover -s tests && pnpm run test:site`
5. Commit course updates on a branch and open a pull request. Vercel builds from Git.
6. Refresh the course list now and then: `python3 -m exporter catalogue` (reads the ktunotes catalogue, keeps CSE, ECE, EEE, Mechanical and Civil, writes `data/catalogue.json`).

Requests come in through the Google Form (see `src/site.config.ts` for the URL and field ids); the owner sorts the response sheet by count to choose what to run next.

## Private audience analytics

The Astro report is a separate local build. `pnpm run analytics` prints a `file://` URL to a report in a directory accessible to your OS account. There is no hosted dashboard, sign-in page, or public data-read API. Keep the generated report off shared drives and hosting.

1. Connect a dedicated [Upstash Redis database](https://upstash.com/docs/redis/features/restapi) to the Vercel **Production** environment. The collector accepts the Marketplace variables `KV_REST_API_URL` and `KV_REST_API_TOKEN`, or a manually configured pair of `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (the standard token). Set `AUDIENCE_ORIGIN=https://ktupredict.vercel.app` (use the exact production origin, with no trailing slash).
2. Set `PUBLIC_AUDIENCE_METRICS=1` in Production and redeploy. The tracker is disabled by default. The collector is write-only and its origin check filters normal cross-site browser requests; it does not authenticate analytics events. Rate-limit `/api/measure` in the [Vercel Firewall](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) if available, and monitor usage.
3. Locally, set `UPSTASH_REDIS_REST_URL` and `AUDIENCE_READ_TOKEN` (the read-only token) in the gitignored `.env.analytics`; restrict the file to your OS account. The Marketplace names for these credentials are `KV_REST_API_URL` and `KV_REST_API_READ_ONLY_TOKEN`. Run `pnpm run analytics` when you want a fresh 30-day snapshot.

Use **course traffic and request-form opens** to decide which forecasts to prioritize (check actual submissions in Google Forms). Compare **scroll depth, notes and PDF clicks** to decide what should sit higher on course pages. Compare **first content, focused time to first action, and focused time per view** by viewport size to separate rendering delays from possible navigation friction. Long focused time can mean reading or idling; check it against actions. Timing and rates reflect received events only. The report stores daily aggregates for about 31 days and does not show identities, individual journeys, raw searches, or recordings.

For deeper performance diagnosis, add [Core Web Vitals](https://web.dev/articles/vitals) at the 75th percentile by viewport: LCP for main content, INP for interaction responsiveness, and CLS for layout shifts. The current first-content metric is FCP.

## What the quality gate checks

A course goes live only if all of these hold (`exporter/gate.py`, `exporter/course.py`):

1. At least 4 usable past papers (the model paper does not count).
2. The ranking beats random picks by at least 10 percentage points at the headline share (on the same basis as the headline), and the backtest's worst case is not below random at 40% of the syllabus.
3. At most 20% of questions are flagged as garbled by the predictor.
4. None of these predictor warnings: an older course looks like a different course; no question repeated between past papers; too few past papers.
5. Set 1 can be filled entirely with clean question text (`exporter/garble.py`: no "text withheld" marker, not flagged, and the words look like English or the course's own vocabulary). A slot with no clean wording takes the next-ranked unused topic of its module; if the module has none, the slot fails. When Set 1 fails that way or prints a question twice, a second build may reuse an already-used topic with a different wording from the official model paper (never a past-paper wording); it is kept only if it fills every slot with no question printed twice.

Module-level warnings do not block; they become "study this whole module" notes. Set 2 is offered only when every module can be filled with clean questions; otherwise the course goes live with Set 1 alone.

The headline ("study N topics, about X/60") is read from the curves the predictor stored in `results.json`, not recomputed: the last `holdout` entry's curve named by `rank_method` when present, otherwise the backtest mean. The page says "on the model paper" when that holdout paper is the official model paper.

### First-exam tier

A course whose first exam has not happened has no past paper, so the normal gate always removes it (rule 1 cannot be waived). The owner may opt it in with `{"first_exam": true, "reason": "..."}` in `exporter/data/overrides.json` (`waive` is then optional). The tier is meant only for a course whose predecessor has a completely different syllabus and which is more application-level. Every check is required (`exporter/first_exam.py`), otherwise the course is skipped with the reasons and never goes live:

- the predictor folder's `subject.json` has a `syllabus_change` object (`old_code`, 2 to 12 capitals or digits, `overlap`, `old_co_levels`, `new_co_levels`);
- `syllabus_change.overlap` is between 0 and 0.10 (the share of the old course's past questions that fit the new syllabus);
- the new course outcomes' share at Apply or higher (Bloom level names: Remember, Understand, Apply, Analyse/Analyze, Evaluate, Create) is strictly greater than the old course's;
- the course has no usable past papers of its own, in `papers.json` or in `results.json` (the model paper is the entry with `model: true`); if one appears, the tier no longer applies and the override must be removed;
- at least one official model paper with questions;
- Set 1 fills with clean text (rule 5, built from the model paper as usual);
- at most 20% of questions flagged as garbled, and no "looks like a different course" warning;
- Set 1 and Set 2 together have a question for every topic group. A topic's group is its `family` (from topics.json, else from `results.json` `topics[].family`, topics.json winning), else the topic's own key; a group is covered when any topic in it has a question in Set 1 or Set 2. A course whose topics have no families is counted topic by topic, as before.

Rules 1 and 2, the holdout check, the headline and the warnings "Only N past papers", "No past papers with questions" and "No question repeated" do not apply. Set 2 comes from `practice.json` in the predictor folder: `{"questions": [{"module", "part": "A"|"B", "marks", "topic", "text", "source"}]}`. Per module the first Part A questions fill the A slots and the first two Part B questions become the two options (marks come from the paper pattern); a question whose topic belongs to another module is dropped; a text already in Set 1 or Set 2 is never repeated; each question keeps its `source`. If any module cannot be filled there is no Set 2, and the topic-coverage check then normally fails. The file is untrusted text and is type-checked on load.

The course JSON gets `status: "live"`, `headline: null` and a `first_exam` block (`reason`, `old_code`, `overlap`, `old_apply`, `new_apply` as 0 to 1 fractions, `covered`, `of` (topic groups when `groups: true`, else topics), `model_left_out`). The page keeps to study content: a one-line badge, "First exam: no past papers yet", which opens a short explanation when clicked (built from the syllabus, model paper and notes; why the old course was not used, with its overlap; "Set 1 and Set 2 cover N of N topics", or "topic groups" when families exist). There is no headline, notice block or backtest table. Set 1 is headed "Practice paper (Set 1)" and captioned "Model paper questions, regrouped" (plus "; N left out") with "Not an official KTU paper", and Set 2 "More practice questions, not past papers"; question sources stay in `practice.json`, not on the page. Home and semester lists show a "First exam" chip.

## Topic fields the page uses

- `marks` (every topic, from `results.json` topics): the marks the topic carried in past papers (summed over papers, the model paper counted double; for a first-exam course, the model paper). It is only a sort key for the page's "By marks" order and is never shown; the Order control is hidden when every topic has 0. On archive courses `marks` keeps its older meaning, the marks that came in the real paper.
- `short_notes.json` (optional, in the predictor folder): `{"notes": {"<TOPIC_KEY>": {"points": ["...", "..."]}}}`. It is untrusted text. `points` must be a list of 1 to 8 strings, each 1 to 300 characters after whitespace is collapsed; an entry that breaks this is dropped, and so is a key that is not one of the course's topics. The export prints a `WARN <code>: short_notes.json: ...` line for each dropped entry and each unknown key. Valid entries become `short: [...]` on the topic, and the page shows them in a collapsed "Short note" disclosure with a "For detail: Notes pages X–Y" link. Print pages are unaffected.

## Skill changes the site depends on

- Done (skill v1.5.0): each notes record in `materials.json` has a `url` (the Drive `/file/d/<id>/view` link). Notes links now resolve offline from `materials.json` (`exporter/links.py`), in this order: the exact file named in the topic's `notes_src` (stems compared without `.pdf` and surrounding spaces, case-sensitive first, then case-insensitive), the same file through the `--drive` resolver, the module's notes url from `materials.json` (study notes before problem/question/PYQ/model-paper sheets, then names starting with the module token, then records order), then the `--drive` module fallback. A notes file name is matched to a module by an `M`, `MOD`/`MODULE` token (1 to 6, or Roman I to VI after MOD/MODULE, such as "CN Module 1" or "PBCST504 MC M4"); a name that names several modules or a range or list ("M1-M4 FULL", "M1-4", "Module 1 and 2") or only a course code gets none. Every url still goes through `is_allowed_url`. Old predictor folders without a `url` still show "Module 3 notes · pages 55-79" and the file name without a link; re-run `ktu.py prepare` to refresh them.
- Store the "looks like a different course" warning in `results.json` `warnings`, so the gate can see it (today it is only in console output and `FORECAST.md` when present).

## Safety rules

- The export reads only `*.json`, `FORECAST.md` and `notes/*.txt` from study folders and never imports or runs code from them or from the skill. Only `exporter catalogue` and one opt-in parity test import the skill's scripts.
- Course text is untrusted. Pages render it through Astro's default escaping only (no `set:html`, no `innerHTML`, no markdown rendering), and links are shown only for the allowed hosts: `drive.google.com` (`/file/d/<id>/view` only), `ktunotes.in`, `ktunotes.live` and its subdomains.
- No worked answers anywhere.

## Development

- Install [pnpm](https://pnpm.io/installation) using the version in `package.json`, then run `pnpm install --frozen-lockfile`, `pnpm run dev`, or `pnpm run build`.
- `pnpm run test:site` builds the fixture site (`site-fixtures/`) once, then runs the Node and Playwright tests in `tests-site/`.
- Fixtures for the exporter tests are copies of real predictor folders (`scripts/copy_fixtures.sh`); the repo is private.
- `scripts/build_wordlist.py` rebuilds `exporter/data/common_words.txt` from local text only.
- Astro is pinned to 7.4.1 because later 7.4.x releases need Node 22.23.4 or newer.
