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
   - **Fields (e.g. `Effort`)**: if the issue belongs to a GitHub Project or uses repository/project fields such as `Effort`, link the project (`--project "<project>"`) and populate `Effort` (e.g. via `gh project item-edit` or the GitHub UI if the CLI token lacks `project` scope).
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

## 5. Open a PR, Wait for CI, and Rebase-Merge

1. Push the branch and open a pull request linked to the issue (`Closes #<issue-number>` in the PR body):
   ```sh
   git push -u origin HEAD
   gh pr create --title "<short title>" --body "Closes #<issue-number>\n\n## Summary\n...\n\n## Verification\n..."
   ```
2. Wait for all CI checks on the PR to pass:
   ```sh
   gh pr checks --watch
   ```
3. Once CI is green, rebase-merge the PR (never squash or create a merge commit unless explicitly requested) and delete the branch:
   ```sh
   gh pr merge --rebase --delete-branch
   ```
4. Sync local `main`:
   ```sh
   git checkout main
   git pull --ff-only
   ```
