<div align="center">

<img src="public/apple-touch-icon.png" alt="" width="44">

# KTUPredict

[![tests](https://github.com/justhashim/ktupredict/actions/workflows/tests.yml/badge.svg)](https://github.com/justhashim/ktupredict/actions/workflows/tests.yml)
[![Live site](https://img.shields.io/badge/live-ktupredict.live-111?style=flat-square)](https://ktupredict.live)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.22-3c873a?style=flat-square)

[Run locally](#run-locally) · [Publish a course](#publish-a-course) · [How forecasts work](#how-forecasts-work)

<img src="public/og.png" alt="KTUPredict: see what to study for your KTU exam" width="720">

</div>

I built [KTUPredict](https://ktupredict.live) to answer a question before a KTU exam: what should I study first?

Search for a course code or browse by branch and semester. If a forecast is ready, you'll see the topics I'd start with, the notes pages to read, and practice papers when available. If the course isn't ready yet, you can request it from its page.

> [!NOTE]
> The papers are for practice. They aren't official or leaked KTU papers, and the forecast can't tell you what will come. KTUPredict isn't affiliated with APJ Abdul Kalam Technological University. The notes and past papers come from [ktunotes](https://ktunotes.live).

## Run locally

The site already has [course JSON](courses/) checked in, so you can start it without the predictor or a Cloudflare account.

> [!IMPORTANT]
> Use Node.js 22.22 or later and the pnpm version pinned in [`package.json`](package.json).

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Astro prints the local URL. Run `pnpm run build` to build the static site into `dist/`.

For tests, use Python 3.12 or newer, Chromium from Playwright, and Poppler's PDF tools (`poppler-utils` on Ubuntu).

```sh
pnpm exec playwright install chromium
python3 -m unittest discover -s tests
pnpm run test:site
```

The site tests build [fixture pages](site-fixtures/) before running. The exporter tests use committed fixtures, so they don't need your study folder.

## Publish a course

1. Run `ktu.py prepare` from the `ktu-exam-predictor` skill for the course. Check the results and fix any problems it reports.
2. Export the forecasts:

   ```sh
   python3 -m exporter export --study "$HOME/Documents/Study Materials"
   ```

   Look for `LIVE`, `LIVE*` (released below the usual bar), or `SKIP` with a reason. A `NEWS <code>` line means the course went live for the first time and was added to [`data/news.json`](data/news.json); the site shows it for 14 days in the strip under the header and the pill on the home page, and keeps it on `/news/`. Preview exports never add news.

   > [!TIP]
   > To see why a skipped course didn't pass, add `--preview` to the export command and start Astro with `COURSES_DIR=courses-preview pnpm run dev`.

3. Run `pnpm run pdf` to regenerate the practice papers in `public/pdf/`. Install Playwright's Chromium first if you haven't already. Each paper begins with `data/pdf/KTUPredict-A4-Cover.pdf` and ends with `data/pdf/KTUPredict-A4-Back-Page.pdf`. The script removes PDFs no longer listed in the course data.
4. Run both test suites, then open a pull request with the course JSON, PDFs, and any catalogue changes. GitHub Actions runs the suites on the PR.

To post any other update, add an item to the top of `data/news.json` (newest first) with a unique `id`:

```json
{"id": "2026-12-05-results", "date": "2026-12-05", "kind": "update", "text": "Results page now shows the November papers", "url": "/results/"}
```

Course items look the same with `"kind": "course"`, plus `code` and `name`; the exporter writes those. Dismissing hides only that one update; the next new item shows again.

Check the Google Form responses to see which courses people are asking for. The form is configured in [`src/site.config.ts`](src/site.config.ts).

Run `python3 -m exporter catalogue` to refresh [`data/catalogue.json`](data/catalogue.json). It keeps CSE, ECE, EEE, Mechanical, Civil, and Electrical and Computer Engineering (EL). The viewer doesn't yet list EL, so the exporter adds [verified EL courses](exporter/data/el_2024.json) from KTU's [2024 curriculum and semester syllabi](https://sac.ksucet.in/syllabus?dept=el), mirrored by KSU CET's Student Assist Cell. If the predictor skill lives somewhere else, pass its directory with `--skill`.

Course pages link the syllabus, the model paper and the two series test papers from the [Student Assist Cell](https://sac.ksucet.in) (2024 scheme only). Run `python3 scripts/build_course_docs.py --pages` to refresh [`data/course-docs.json`](data/course-docs.json) when SAC adds papers. `--pages` needs `pdftotext` and points each syllabus link at the course's own page. Courses are matched by name within the same branch and semester, and a course with nothing on SAC shows no block.

## Deploy to Cloudflare

[`wrangler.jsonc`](wrangler.jsonc) builds the static Astro site, serves `dist/` as Workers Static Assets, and routes `/api/trending` and the PostHog reverse proxy `/ph/*` to the Worker. Each asset, including each PDF, must be at most 25 MiB.

```sh
pnpm exec wrangler login
pnpm exec wrangler deploy
pnpm exec wrangler secret put POSTHOG_PERSONAL_API_KEY   # personal key scoped to Query: read, for /api/trending
PUBLIC_POSTHOG_KEY=phc_your_project_key pnpm exec wrangler deploy
```

Use `PUBLIC_POSTHOG_KEY` to enable PostHog EU Cloud via the first-party `/ph/*` proxy while respecting Do Not Track and Global Privacy Control (`POSTHOG_REGION` defaults to `eu`; set `PUBLIC_POSTHOG_REGION=us` and `POSTHOG_REGION=us` if using US Cloud). Set `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN` for Cloudflare Web Analytics. The "Trending now" list reads PostHog page views through `/api/trending`, which needs `POSTHOG_PROJECT_ID` (set in `vars` in `wrangler.jsonc`: a variable added in the Cloudflare dashboard is dropped by the next deploy) and a `POSTHOG_PERSONAL_API_KEY` secret scoped to Query: read. Set up [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/) for `ktupredict.live` in manual snippet mode, then use its public site token in the build. Manual mode lets the site respect Do Not Track and Global Privacy Control. For automatic deployments, connect `main` in Workers Builds, use `pnpm exec wrangler deploy` as the deploy command, and set the same public build variables there.

Attach `ktupredict.live` as the Worker's Custom Domain and redirect `www.ktupredict.live` to the apex, then verify the pages, PDF downloads, sitemap (`https://ktupredict.live/sitemap-index.xml`), and `X-Robots-Tag: noindex` headers.

### Course notifications

Students can follow new courses via browser Web Push alerts or WhatsApp and Telegram channels.

- **Telegram / WhatsApp channel links**: set `PUBLIC_TELEGRAM_URL` and/or `PUBLIC_WHATSAPP_URL` (or edit `CHANNELS` in [`src/site.config.ts`](src/site.config.ts)) to show channel links on `/news/#alerts` and the home page.
- **Telegram auto-posting**: add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as GitHub repository secrets. [`.github/workflows/notify-new-courses.yml`](.github/workflows/notify-new-courses.yml) posts newly added courses from `data/news.json` on `main`.
- **Telegram interactive bot & DM alerts**:
  1. Set `TELEGRAM_BOT_TOKEN` and a random `TELEGRAM_WEBHOOK_SECRET` via `pnpm exec wrangler secret put` (optionally set `TELEGRAM_BOT_USERNAME` in `wrangler.jsonc` `vars` for DM deep-links from inline search).
  2. Enable inline mode in `@BotFather` (`/setinline`) and register commands + webhook with `TELEGRAM_BOT_TOKEN=… TELEGRAM_WEBHOOK_SECRET=… node scripts/setup_telegram_bot.mjs`.
  3. DM course alerts reuse the `PUSH_SUBSCRIPTIONS` KV namespace (`tg:<chatId>`) and are dispatched alongside Web Push by [`.github/workflows/notify-new-courses.yml`](.github/workflows/notify-new-courses.yml).
- **Browser Web Push**:
  1. Create a Cloudflare KV namespace (`pnpm exec wrangler kv namespace create PUSH_SUBSCRIPTIONS`) and bind it in [`wrangler.jsonc`](wrangler.jsonc) as `PUSH_SUBSCRIPTIONS`.
  2. Generate a P-256 VAPID keypair (`node -e "const {publicKey,privateKey}=require('crypto').generateKeyPairSync('ec',{namedCurve:'prime256v1'});const pub=publicKey.export({format:'jwk'});const priv=privateKey.export({format:'jwk'});const b64u=(x,y)=>Buffer.concat([Buffer.from([4]),Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]).toString('base64url');console.log('VAPID_PUBLIC_KEY='+b64u(pub.x,pub.y));console.log('VAPID_PRIVATE_KEY='+priv.d)"`) and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `NOTIFY_API_TOKEN` via `pnpm exec wrangler secret put`.
  3. Add the same `NOTIFY_API_TOKEN` as a GitHub repository secret so the workflow broadcasts Web Push alerts when new courses land on `main`.

### Ads

Google AdSense Auto ads load on indexable pages (never on `/print/`, `/support/`, 404, or noindex pages). The publisher ID is committed in `src/site.config.ts` (`ADSENSE_CLIENT`) and also generates `/ads.txt`. Set `PUBLIC_ADSENSE_CLIENT=off` in the build to switch ads off, or to another `ca-pub-…` ID to override it. Ad placement, density, and the EEA/UK consent message are configured in the AdSense dashboard (Auto ads and Privacy & messaging), not in code.

## How forecasts work

The predictor gathers past papers and module notes, maps questions to syllabus topics, and ranks the topics. The Python exporter checks those results and writes [course JSON](courses/). Astro turns the JSON into the course pages. The [About page](https://ktupredict.live/about/) explains the numbers students see.

The headline estimates how many marks the top topics covered in rolling tests on past papers. It uses the smallest tested study share that reached 75% of marks, up to 60% of the syllabus. If no share reached 75%, it uses the 60% result. When we have a newer paper that was kept out of the ranking, the page shows that result separately.

### What has to pass

- At least four usable past papers, excluding model papers.
- In the rolling tests, the ranking must beat random picks by at least 10 percentage points on average across the 30%, 40%, 50%, and 60% study shares.
- If a newer paper was kept out of the ranking, its curves must be complete and the ranking must at least match random picks on average across those shares.
- At most 20% of questions can be flagged as garbled. Warnings about a mismatched older course, no repeated questions, or too few papers block publication.
- Set 1 must fill every slot with readable questions and no duplicates. The exporter can retry using different wording from the official model paper for a topic already picked. Set 2 is only offered if it can fill every module with readable questions.

[`exporter/gate.py`](exporter/gate.py) contains the score checks. A course-specific [override](exporter/data/overrides.json) can waive the 10-point margin, and the course page says when it does. Module-level warnings show up as study notes. Courses listed in [`exporter/data/archive.json`](exporter/data/archive.json) show what actually came in the exam and label when the forecast was made or rebuilt.

<details>
<summary>Courses with no past papers</summary>

To opt in a course, add `"first_exam": true` and a `"reason"` to its override. In `subject.json`, `syllabus_change` must list `old_code`, `overlap`, `old_co_levels`, and `new_co_levels`. The overlap must be 10% or less, and the new course must have a greater share of outcomes at Apply level or higher.

[`exporter/first_exam.py`](exporter/first_exam.py) checks that neither `papers.json` nor `results.json` lists usable past papers for the course, that at least one official model paper has questions, and that the garbling and mismatched-course checks pass. Remove the override once the course has a usable past paper.

Set 1 regroups questions from the model paper. Set 2 comes from `practice.json`, with enough clean questions to fill each module and no repeats from Set 1. Together, both sets must cover every topic group. The exporter uses the `family` in `topics.json` first, then `results.json`, then the topic key. The page labels this as a first exam and leaves out the forecast score.

</details>

<details>
<summary>Courses with one to three past papers</summary>

A course examined only once to three times can't meet the four-paper rule or produce a rolling test. To opt it in, add `"young_course": true` and a `"reason"` to its override. `young_gate` in [`exporter/gate.py`](exporter/gate.py) then replaces the paper count and the 10-point margin with two checks: at least one usable past paper, and an official model paper with questions. The newest-paper check, the garbling rule, the blocking warnings and Set 1 still apply.

The page shows a "New course" badge with the reason and leaves out the forecast score. Remove the override once the course has four usable papers; the exporter refuses it from then on.

</details>

### Notes and topic data

- `short_notes.json` is optional. Use `{"notes":{"TOPIC_KEY":{"points":["One short point."]}}}`. Each topic can have 1 to 8 plain-text points, each at most 300 characters after whitespace is collapsed. Unknown topic keys and invalid entries get a warning. Notes appear in a collapsed section on the course page and stay out of the print pages.
- Notes links come from [`exporter/links.py`](exporter/links.py). It tries the named file before falling back to the topic's module. Older exports may show the filename and page numbers without a clickable link. Rerun `ktu.py prepare` to get the newer `materials.json` URLs. Use `--no-drive` on export to skip Drive lookups.
- `marks` lets students sort topics by marks. On live courses the value comes from the predictor. Archived courses show the marks that came in the exam.
- The exporter treats the study files as data. The site escapes course text and only links to approved Google Drive and ktunotes URLs.

## Project layout

| Path | What lives there |
| --- | --- |
| [`src/`](src/) | Astro pages, layouts, and course search. |
| [`exporter/`](exporter/) | Python checks and export from predictor files to course JSON. |
| [`courses/`](courses/) and [`data/`](data/) | Published course data and the course catalogue. |
| [`scripts/pdf.mjs`](scripts/pdf.mjs) | Practice PDF generation. |
| [`scripts/build_course_docs.py`](scripts/build_course_docs.py) | Syllabus and paper links from SAC, written to `data/course-docs.json`. |
| [`worker/index.js`](worker/index.js) and [`private/`](private/) | Audience analytics: one counter endpoint and a local-only report (`pnpm run analytics`). |
| [`tests/`](tests/) and [`tests-site/`](tests-site/) | Exporter and site tests. |
