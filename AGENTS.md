# Working on a Task

Follow this workflow for every task in this repository.

## 1. Check or Create an Issue

1. Search existing GitHub issues (open and recent closed) to see if a matching issue already exists:
   ```sh
   gh issue list --state all --limit 30
   ```
2. If no matching issue exists, create one with a clear summary, scope, and verification plan, assign it to yourself (`@me`), and set its **labels**, **issue type**, and **fields** (such as `Effort`):
   ```sh
   gh issue create \
     --title "<short title>" \
     --body "<summary, scope, verification>" \
     --assignee @me \
     --label "<label>" \
     --type "<Task|Bug|Feature>"
   ```
   - **Labels** (`--label`): pick one or more matching repository labels (e.g. `enhancement`, `bug`, `documentation`, `accessibility`; check `gh label list`).
   - **Type** (`--type`): set the repository issue type (`Feature`, `Bug`, or `Task`).
   - **Issue Fields (e.g. `Effort`, `Priority`)**: set the repository's native issue fields directly on the issue (no GitHub Project link required) via GraphQL `setIssueFieldValue`:
     ```sh
     ISSUE_ID=$(gh api repos/justhashim/ktupredict/issues/<issue-number> --jq '.node_id')
     jq -n --arg id "$ISSUE_ID" '{
       query: "mutation($issueId: ID!, $fields: [IssueFieldCreateOrUpdateInput!]!) { setIssueFieldValue(input: { issueId: $issueId, issueFields: $fields }) { issue { number } } }",
       variables: {
         issueId: $id,
         fields: [
           { fieldId: "IFSS_kgDOAwX0dQ", singleSelectOptionId: "<effort-option-id>" },
           { fieldId: "IFSS_kgDOAwX0cg", singleSelectOptionId: "<priority-option-id>" }
         ]
       }
     }' | gh api graphql --input -
     ```
     - **`Effort`** (`IFSS_kgDOAwX0dQ`): `High` (`IFSSO_kgDOBUtB3g`), `Medium` (`IFSSO_kgDOBUtB3w`), `Low` (`IFSSO_kgDOBUtB4A`).
     - **`Priority`** (`IFSS_kgDOAwX0cg`): `Urgent` (`IFSSO_kgDOBUtB2g`), `High` (`IFSSO_kgDOBUtB2w`), `Medium` (`IFSSO_kgDOBUtB3A`), `Low` (`IFSSO_kgDOBUtB3Q`).
     - Other available fields: `Start date` (`IFD_kgDOAwX0cw`), `Target date` (`IFD_kgDOAwX0dA`). Query current definitions anytime via `repository.issueFields`.
   - If an open issue already exists without an assignee, label, type, or `Effort` field, update it so those fields are filled in.

## 2. Create a Branch for the Issue

Create and switch to a dedicated branch from an up-to-date `main` (e.g. `feat/<short-slug>` or `fix/<short-slug>`):

```sh
git checkout main
git pull --ff-only
git checkout -b feat/<short-slug>
```

Never commit feature or fix work directly to `main`.

## 3. Implement and Verify Locally

Before committing or opening a PR, run the full verification suite matching CI (`.github/workflows/tests.yml`):

```sh
python3 -m unittest discover -s tests -v
pnpm run test:site
pnpm run build
```

If practice PDFs or course exports changed, also check `pnpm run pdf` and any relevant exporter checks.

## 4. Make Meaningful Commits

Split your changes into logical, self-contained commits instead of a single catch-all commit (for example: data/catalogue updates, core logic/library changes, UI changes, and tests/docs). Write clear, imperative commit messages that explain what changed and why.

## 5. Open a PR, Wait for CI, and Squash-Merge

1. Push the branch and open a pull request linked to the issue (`Closes #<issue-number>` in the PR body):
   ```sh
   git push -u origin HEAD
   gh pr create --title "<short title>" --body "Closes #<issue-number>\n\n## Summary\n...\n\n## Verification\n..."
   ```
2. Wait for all CI checks on the PR to pass:
   ```sh
   gh pr checks --watch
   ```
3. Once CI is green, squash-merge the PR (never rebase or create a merge commit unless explicitly requested; the repository and `main` ruleset enforce squash-only merges) and delete the branch:
   ```sh
   gh pr merge --squash --delete-branch
   ```
4. Sync local `main`:
   ```sh
   git checkout main
   git pull --ff-only
   ```

# Writing an Exam Review

An exam review scores a published forecast against the real KTU paper, question by question. It appears at `/<code>/results/`, on the Results page under "Exam reviews", and as a summary card on the course page.

## What every review reports

Every review reports these three results, each as marks out of the paper's total and as a percentage:

1. **Top 60% of topics**: the important topics only, cut at the top 60% of the ranked list (rounded down, e.g. 15 of 26, 32 of 54). The same rule applies to every course, so reviews compare the same way however long the list is. A topic below the cut earns nothing, even when it covers the question.
2. **Predicted papers only**: Set 1 and Set 2 alone, with no credit from the ranked topics. Courses that sit their first exam call these "practice papers"; their pages must never say "predicted".
3. **Together**: topics and papers combined, taking the better verdict for each sub-question before picking options.

## How to score it

- **Baseline**: score the forecast as published *before* the exam. Check the course JSON's git history against the exam date and time, and record that commit in the review. Never score a post-exam export.
- **Verdicts per sub-question, per source**:
  - **Full**: the source covers the explanation or worked method asked for. All the printed marks. A new dataset or wording can still be Full.
  - **Partial**: the source covers about half of what is asked, such as one part of a two-part question or the right method on a different case. Half the printed marks, so totals can end in `.5`.
  - **Related**: the same area, but a different question. Zero.
  - **Miss**: nothing similar. Zero.
- **Part A**: every question counts.
- **Part B**: add the sub-part marks within each option, then take the better option in each module, the way a student picks in the exam.
- **Strictness**: when a call is borderline, take the stricter verdict, and say why in the question's `evidence`.

## Where it lives

- Add a data file in `src/lib/reviews/<code>.ts` and register it in `REVIEWS` in `src/lib/exam-reviews.ts`. The page, the scoring, the Results listing, the course-page card and the sitemap all come from that data.
- Give each sub-question its `marks`, a short `prompt`, a `topic` match (only for topics inside the cut), a `sets` match, and one plain sentence of `evidence`. Mark the match `partial: true` or `related: true` when it isn't Full. When the best topic is below the cut, leave `topic` out and name it in the evidence.
- Set `papers: 'practice'` for first-exam courses and `'predicted'` for the rest.

## Before publishing

- Transcribe every sub-question from the scanned paper, both Part B options included, and check the transcription against the scan.
- Have two scorers judge the paper independently (e.g. two subagents that can't see each other's output). Settle every disagreement against the topic notes and the actual set questions.
- Pin the per-section scores for all three results in `tests-site/exam-results.test.ts`, then run the full verification suite.

# Gate Failures and Off-Syllabus Predecessors

Follow these rules whenever a course fails the export gate (`SKIP` in `exporter`) or draws on an older syllabus with off-syllabus material:

1. **Redo failing courses until they pass the gate.** If a subject fails to pass any gate check (paper count, Rule 2 backtest gain, holdout floor, garble threshold, or Set 1 fillability), do not leave it skipped or force it live with misleading metrics — rework the forecast in another way until it passes cleanly:
   - Transcribe scanned past papers, model papers, and missing OCR questions (`pyq/img/`, `model/img/`, `notes/img/`).
   - Drop mismatched predecessor courses (`--skip-old`) when an older course's syllabus does not fit.
   - Refine topic splits, families, notes mapping, `rank_method`, or `priority` overrides.
   - Extract verified practice questions from CET SAC internals, sibling courses, or ktunotes notes into `practice-sources/questions.json` so Set 1 and Set 2 are complete and syllabus-aligned.
   - Switch to the matching syllabus-led tier (`first_exam`, `young_course`, or `old_syllabus_off`) when historical papers are sparse or from a shifted syllabus.
2. **Do not display past-paper stats when the old syllabus has off-syllabus content.** When predecessor papers include `OFF_SYLLABUS` content that distorts the rolling backtest (for example, `PECST522` replacing 2019-scheme Module 5 ML with Reinforcement Learning), mark `"old_syllabus_off": true` with a `"reason"` in `exporter/data/overrides.json` so past-paper accuracy stats (`headline`, `confidence.backtest`, past-paper frequency bars, and `Results` past-paper test cards) are hidden while keeping the topic ranking, real PYQs, and both practice sets.
