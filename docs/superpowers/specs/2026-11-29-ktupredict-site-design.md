# KTUPredict site: design

Date: 2026-11-29
Status: approved by the owner, 2026-11-29

## Intent

KTUPredict (`ktupredict.vercel.app`) publishes exam forecasts made by the `ktu-exam-predictor` skill so that any KTU B.Tech student, in any branch, can study smarter in the days before an exam: fewer topics, the right ones, and exactly where to read them.

The study loop it supports is the one the owner used for PCCST502 (DAA, Nov 2026), where the forecast's top 15 of 29 topics covered 49/60 marks on the real paper (random 15 topics: about 39/60):

1. Read the predicted paper and the backup questions.
2. For each question or topic, open the mapped notes PDF at the given pages and study it.
3. Work out answers with notes, friends or ChatGPT.

The reference for content and tone is the owner's "DAA Exam Map" artifact (https://claude.ai/artifact/XETQModnNn1zvBHLDB12xN): ranked topics with Must do / High / Quick revise tiers, notes PDF and page range per topic, a predicted paper laid out like the real one, backup questions, and a short "what to do tonight" plan. The site drops its worked answers (see Non-goals).

## Audience

- Any KTU student who struggles to study, mostly on a phone, often on slow data, often the week or night before the exam.
- They usually arrive from a search such as "PCCST502 important questions" or from a PDF forwarded in a WhatsApp or Telegram group, not from the home page.

## Goals

- One page per course that tells a student what to study first and where to read it.
- Downloadable practice papers (Set 1 and Set 2) that spread on their own and bring people back to the site.
- Trust: every number and every question shown holds up if a student checks it.
- Demand-driven growth: students request missing courses through a Google Form, and the owner runs the most-requested ones next.
- No running costs and nothing that can break during exam season.

## Non-goals

- No worked answers. Nobody can review them at scale, and a wrong answer is worse than none.
- No accounts, logins, comments or user-generated content.
- No forecasts generated on the server or on request. The owner runs the predictor locally.
- No re-hosting of ktunotes notes or papers. The site links out to them.
- No ads or paid features in v1 (Vercel Hobby is non-commercial only).

## Anti-goals (failure even if it technically works)

- A student sees garbled OCR text presented as a question.
- A headline score that would not survive a student checking it against a real paper.
- A PDF that, once forwarded without context, could pass for an official or leaked KTU paper.
- A forecast that is published although the predictor's own checks say it is weak.

## Constraints

- Hosting: Vercel, Hobby (free) plan, at `ktupredict.vercel.app`. Static output only.
- Forecasts come from the `ktu-exam-predictor` skill, run on the owner's laptop. The owner cannot manually review courses: everything that goes live must pass automatic checks.
- Text in forecasts (questions, topic names, file names) is downloaded from third parties and is untrusted data. It must be rendered as text, never as HTML, and links inside it are never followed or rendered.
- Not affiliated with KTU. Every page and PDF says so. No KTU logo or official-looking header.
- Mobile first, fast on low-end phones and slow connections. Light and dark themes.

## Approaches considered

All three share one first step: a local **export script** that reads each course's predictor folder, applies the quality gate, and writes one clean data file per course plus its PDFs.

| | How it works | Trade-off |
|---|---|---|
| **A. Static site with Astro (chosen)** | Export writes `courses/<CODE>.json`. Commit and push; Vercel builds one plain HTML page per course. | Fast on phones, fully indexable, no server or database to break or exceed quotas. Every update is a git commit (data files only, which is fine). |
| B. Next.js with Supabase | Export uploads to a database; pages read from it. | Updates without git and the request form could live in-app, but adds a database to secure, more code and failure points, for nothing the owner asked for. |
| C. Python script writes finished HTML | Like the Exam Map artifact: self-contained pages, deployed as a folder. | Standard library only, but shared layout, sitemap, search and SEO are all hand-built, and design changes mean regenerating every page. |

The owner picked **A**, and chose to build the site before updating the skill.

## Decisions

### Pages

1. **Home** (`/`): a one-line promise, a search box (course code or name), and browse by branch, then semester, then course. Recently added and most-requested courses may be listed.
2. **Course page** (`/<CODE>`, e.g. `/PCCST502`), for courses that passed the gate. Sections in order:
   1. Header: code, name, branch(es), semester, a "passed quality check" badge, and the **headline score** (below).
   2. Download buttons: **Set 1** (predicted paper) and **Set 2** (backup paper), as PDFs.
   3. **Predicted paper** on the page, laid out like the real exam (Part A: answer all; Part B: one full question per module). Each question shows its marks and links to its topic and notes pages.
   4. **Backup questions**: the next most-repeated questions per module, enough to fill a complete second paper (Set 2), each linked to its topic and notes pages.
   5. **Ranked topics**: rank, name, module, tier (Must do / High / Quick revise), how many past papers asked it, notes PDF link with page range, and a "done" checkbox. Filters: all, or by module. A progress count ("7 / 29 done").
   6. A short **study plan** in plain language ("pick one Part B per module and drill it; then the Part A definitions"), and module notes from the predictor's warnings where a module's ranking is weak ("study this whole module").
   7. **How sure are we?** (collapsed): papers used and which courses they came from, the backtest numbers, what was missing, and the date generated.
3. **Not-ready course page** (`/<CODE>`), for catalogue courses with no forecast or one that failed the gate: name and code, "We're not confident enough in this one yet", and a button to the Google Form with branch, code and name prefilled. These pages exist so search finds them and requests get counted.
4. **About** page: how forecasts are made, what the headline score means, the quality gate in plain words, not affiliated with KTU, and credit and links to ktunotes.

Every page footer: "Not affiliated with APJ Abdul Kalam Technological University", and credit to ktunotes for the notes and papers linked.

### Scope of v1

v1 is the site plus an export that consumes the skill's **current** output format. The export derives the presentation fields (tiers, Set 1, Set 2, headline) from that output with the rules in this document; it does not re-run or reproduce the predictor. Courses that fail the gate stay not-ready until the separate skill update raises their quality. *(Design call.)*

The export has a `--preview` flag that builds every course, including failing ones, into a local-only build with a visible "PREVIEW: failed gate because …" banner. Preview output is never committed. This lets the site be developed and checked on real data before many courses pass. *(Design call.)*

### Headline score

"Study these **N** topics → about **X/60** on the last paper (random picks: **Y/60**)."

- Taken from the curves the predictor already stores in `results.json`, not re-computed: `holdout` (the latest real paper predicted from earlier ones; "blend" curve) when present, else `backtest` mean, with its `random` column for Y. Those curves are by share of the syllabus studied (by notes pages) at fixed shares: 20%, 30% and so on up to 80%. *(Design call.)*
- Pick the smallest stored share whose score reaches at least 75% of the total, capped at 60%. X and Y are that share's forecast and random values times the exam total (60, or 40 for project-based courses), rounded.
- N is the number of top-ranked topics the predictor counts inside that share. The export reimplements the predictor's share rule (topic effort from notes page ranges, as `predict.take_share` does) and has a test that matches the predictor's output on the existing forecasts. *(Design call.)*
- If the basis is `backtest`, the text says "on past papers" instead of "on the last paper".
- The holdout is optimistic when topics were edited after that paper was seen (see the skill's `references/lessons.md`). The "How sure are we?" section says which basis was used.

### Quality gate (applied by the export script)

A course goes live only if all of these hold. The thresholds are a starting point, derived from the owner's five existing forecasts, and should be revisited after the first bulk run.

1. At least **4 usable past papers** with questions (current course plus predecessors), not counting the model paper.
2. The ranking beats random by at least **10 percentage points** (6 marks out of 60) at the headline share, on the same basis as the headline (holdout, else backtest mean), and the backtest's worst case is not below random at the 40% share.
3. At most **20%** of the course's questions are flagged as possibly garbled.
4. None of these predictor warnings: an older course looks like a different course; no question repeated between past papers; too few past papers. The export detects them by matching the skill's current wording (in `results.json` `warnings`, `FORECAST.md` warning blocks, and `materials.json`), kept in one table with tests built from the existing forecasts. Structured warning codes in the skill are a later skill change. *(Design call.)*
5. Every question placed in Set 1, Set 2, or shown on the page passes the garble check (below). If a needed slot cannot be filled with clean text, the gate fails for that course rather than showing garbled text. (Builder may instead fill a slot with "A question on <topic>" if that reads well; see open items.)

Module-level warnings ("ranking adds little in module 4", "probabilities nearly equal") do not block; they become "study this whole module" notes on the page.

Evidence behind the thresholds (gain over random at 40% of the syllabus studied, from the skill's backtests):

| Forecast | Papers used | Gain | Garbled | Gate |
|---|---|---|---|---|
| CN PCCST501 (hand-fixed) | 9 | +14 | none | pass |
| AI PECST522 | 7 | +20 | high | pass on 1, 2, 4; check 3 |
| ML PCCST503 | 5 | +30 | very high | fail (3) |
| PCEOT501 | 8 | +10 | none | pass, just |
| DAA PCCST502 (current skill output, 25 topics) | 9 | +4 | none | fail (2) |
| DAA Exam Map method (29 syllabus topics, model paper ×2) | 9 | about +10 marks at 15 topics on the real Nov 2026 paper | none | pass |
| GAMAT301 automatic | 1 | n/a | yes, unflagged | fail (1, 5) |

### Garble check

A question's text may be shown only if all of these hold:

- The predictor did not mark it "auto-read, may be garbled", and its paper passed the KTU marks check or was transcribed.
- It contains no `[text withheld: ...]` marker (the skill's prompt-injection guard).
- An extra text-quality check passes, because the skill's own flag misses some cases. Known miss to use as a test: GAMAT301 automatic output contains "Ina e involving repeated throws of a ie, a person receives €3 … Using the rein, find the probability ws" with no flag. The check should catch broken words like this, for example by the share of tokens not found in an English plus subject word list. Builder chooses the method and threshold, with tests on real clean and garbled questions from the existing forecasts.

When the latest wording of a repeated question fails, use an older clean wording of the same question family.

### Derived fields (computed by the export) *(design calls)*

- **Tier:** split the ranked topics into thirds by rank: top third Must do, middle third High, bottom third Quick revise (the DAA Exam Map split 29 topics 10 / 9 / 10).
- **Asked / papers:** from `results.json` topic `asked` and the number of papers used.
- **Set 1 (predicted paper):** the predictor's own assembled paper, `results.json` `paper` (per module: Part A picks and Part B options, each with topic, latest wording and the sessions it appeared in). The export only applies the garble check, falling back to an older clean wording of the same question (from `papers.json` questions tagged to that topic) when needed.
- **Set 2 (backup paper):** for each module, the next highest-ranked topics not used in Set 1, each with its most repeated clean question from `papers.json`, filling the same pattern as Set 1 (Part A count per module and two Part B options per module, with marks matching the exam pattern). If a module cannot be filled with clean questions, Set 2 is not offered for that course (Set 1 alone can still go live).
- **Module notes:** the module-level warnings from `FORECAST.md`, reworded as "study this whole module" advice.

### PDFs (Set 1 and Set 2)

- Generated on the owner's laptop by the export step and committed as static files (e.g. `public/pdf/PCCST502-set1.pdf`). Not generated on Vercel.
- Layout of a KTU paper: Part A (8 × 3) and Part B (two 9-mark questions per module, answer one), marks per question, module labels. Exam pattern comes from the predictor (`subject.json` `pattern`), including the 40-mark project-based pattern.
- Top of page 1: "KTUPredict practice paper, Set 1: built from the most repeated past questions. Not an official KTU paper." No KTU logo, no university header styling, no exam date or time.
- Footer on every page: `ktupredict.vercel.app/<CODE>` plus "topics and notes pages for every question", and the not-affiliated line.
- No answers.

### Notes links

- Each topic links to the ktunotes notes PDF for its module (Google Drive URL) and shows the page range as text ("Module 3 notes · pages 55–79"), because Drive's viewer cannot open at a page.
- Topics with no notes pages show "not in the notes: use the syllabus and a textbook", as the Exam Map did.
- Allowed link hosts: `drive.google.com` (only the `/file/d/<id>/view` form), `ktunotes.in`, `ktunotes.live` and its subdomains. The export rejects anything else. *(Design call.)*
- **Skill dependency:** the predictor's `materials.json` records notes files but not their Drive URLs, though `fetch.py` sees the Drive file IDs while downloading. The skill must record a `url` for each notes record. Existing forecasts get their URLs by re-running `ktu.py prepare` after that change (it is safe to re-run and keeps existing work). Until then, a topic without a URL shows its page range with the notes file name and no link. This is the only skill change the site needs for v1. *(Design call.)*
- The export reads only JSON and markdown files from the study folder and never imports or runs code from it or from the skill. *(Design call.)*

### Course catalogue and requests

- The site needs a list of courses for the core branches so not-ready pages and browse exist. **Core branches: CSE, ECE, EEE, Mechanical, Civil** (confirmed by the owner). Other branches' courses are added when requested.
- The catalogue is a committed snapshot (`data/catalogue.json`: code, name, branches, semester, scheme, old codes), made by a separate `catalogue` script that reads the ktunotes catalogue over the network. Builds and the export work offline from the snapshot. *(Design call.)*
- One page per current code. A code shared by several branches has one page listing all of them. Old codes (e.g. CST401 and AIT307 for PECST522) are shown on the page and included in search, but get no redirect pages, because an old code can map to more than one new course. *(Design call.)*
- Request form: "Predicted Question Paper Request Form", `https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform` (short link `https://forms.gle/fsyLTRHcg8zpCbYu6`). Fields, all required:
  - `entry.1317500550`: branch, multiple choice with exactly "Computer Science and Engineering", "Electronics and Communication Engineering", "Electrical and Electronics Engineering", "Mechanical Engineering", "Civil Engineering", plus "Other". Prefill with the exact option text; for any other branch use `entry.1317500550=__other_option__&entry.1317500550.other_option_response=<branch>`.
  - `entry.1849867850`: course code.
  - `entry.231251397`: course name.

  Prefilled link: `<form URL>?usp=pp_url&entry.1317500550=<branch>&entry.1849867850=<code>&entry.231251397=<name>`, URL-encoded. The form URL and field IDs live in one site config file. Responses go to a Google Sheet; the owner sorts by count to choose what to run next. The site does not read the sheet.

### Data contract

The export writes one JSON file per course; the site reads only these files. Shape (builder may refine names):

```
{
  "code": "PCCST502", "name": "Design and Analysis of Algorithms",
  "branches": ["CSE"], "semester": "S5", "scheme": "2024",
  "status": "live" | "not_ready",
  "generated": "2026-11-28", "skill_version": "1.3.0",
  "pattern": { "part_a": 8, "part_a_marks": 3, "part_b_marks": 9, "modules": 4, "total": 60 },
  "headline": { "n": 15, "of": 29, "score": 49, "random": 39, "total": 60, "basis": "holdout" | "backtest", "paper": "Nov 2026" },
  "topics": [ { "rank": 1, "name": "...", "module": 4, "tier": "must" | "high" | "quick",
                "asked": 8, "papers": 9, "notes": [ { "module": 4, "url": "https://drive.google.com/...", "pages": "41-52" } ] } ],
  "predicted": { "A": [ { "n": 1, "text": "...", "marks": 3, "topic_rank": 1, "seen": ["Jan 2024", "Apr 2026"] } ],
                 "B": [ { "module": 1, "options": [ [ { "n": "9a", "text": "...", "marks": 5, "topic_rank": 14 } ], [ ... ] ] } ] },
  "backup": { same shape as predicted },
  "module_notes": [ { "module": 4, "text": "Ranking adds little here: study the whole module." } ],
  "confidence": { "papers_used": [ ... ], "backtest": { ... }, "missing": [ ... ] },
  "pdf": { "set1": "/pdf/PCCST502-set1.pdf", "set2": "/pdf/PCCST502-set2.pdf" }
}
```

`not_ready` courses carry only identity fields and the reason (internal, not shown verbatim).

### Look and feel

- Follow the DAA Exam Map artifact: one readable column, ranked list with tier pills and module colours, sticky filter bar, progress count, light and dark themes, readable body font (Atkinson Hyperlegible was used there).
- "Done" checkboxes stored in the student's own browser (localStorage, wrapped so the page works without it).
- Fast: minimal JavaScript, only where needed (search, filters, checkboxes).

### SEO

- Page title per course, e.g. "PCCST502 Design and Analysis of Algorithms: important topics and predicted paper | KTUPredict". "KTU" appears in titles and text, not as a claim of affiliation.
- Sitemap, meta descriptions, canonical URLs.

## Workflow

1. Owner runs the predictor locally for a course (`ktu.py prepare`, then any fixes the agent makes).
2. Owner runs the export from the `ktupredict` repo, pointing it at the study folder. It applies the gate, writes `courses/*.json`, generates PDFs, and prints a report: which courses went live, which failed and why.
3. Owner commits and pushes. Vercel builds and deploys.

## Launch content

The site can be built and tested on the owner's existing forecasts (S5 AI, CN, DAA, ML, PCEOT501; S3 GAMAT301, GYMAT301). Several of those fail the gate with the current skill output. The DAA Exam Map method passed, so how many courses go live at launch depends on the later skill update making Exam Map-quality output (syllabus topics, model paper weighting, notes URLs, backup questions) automatically. That update is a separate project.

## Left to the builder

- Search implementation (e.g. Pagefind, or a small JSON index filtered in the browser).
- PDF generation method (e.g. headless browser printing an Astro print route, or a PDF library), within the constraints above.
- Export script language: Python (matches the skill and reads its files natively) or Node (matches the site). Either way it must not run any code from the study folder.
- Garble-check method and thresholds, with tests.
- URL format for courses with the same code in different schemes, if that occurs.
- Whether to add Vercel Web Analytics (free tier) to see which course pages get traffic.

## Amendment: gate rule 2 (owner decision, 29 Nov)

This replaces the earlier gate rules on the ranking's accuracy (the backtest worst case at 40% must not be below random, and the headline-share gain over random). All other gate rules are unchanged: at least 4 usable papers, at most 20% of questions flagged as garbled, no blocking warnings, and Set 1 fillable with clean text.

**The rule.** Using the predictor's rolling backtest, for each share in 30%, 40%, 50% and 60%, take the forecast mean minus random picks. The course needs an average gain of at least +10 points over those four shares. If the predictor kept the newest paper apart (the holdout), the same average on that paper's curve for the ranking method must be at least 0, meaning not worse than random picks on the newest paper. If the backtest data is missing, the course fails closed. If there is no holdout, the floor is skipped.

**On the page.** The headline score comes from the backtest ("on past papers"). When a holdout exists, a second line shows the newest paper's result at the headline share. If the holdout's average gain is below +5 points, the page also says the ranking is about even with random picks there and to cover every module.

**Why.** A single 16-question model paper is too noisy to be the sole basis for deciding whether a course goes live. The rolling backtest uses every past paper; the newest paper stays as a floor and as a disclosed second line.

**Disclosure.** This rule was adopted after ML failed the old rule. That is stated here on purpose: the gate was changed by the owner after a course failed it, not before. Under the new rule the courses that pass can differ from the old rule's, and the headline and about pages describe the rule as it now is.
