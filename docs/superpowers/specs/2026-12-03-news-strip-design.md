# News strip: site updates under the header

Approved by the owner on 3 Dec 2026, after a design-research pass (banner blindness, habituation, dismissal, relevance).

## Why
Students should notice when something changes on KTUPredict, mainly when a new course forecast goes live, without having to search for it. No email: the site promises no sign-up forms.

## Goals
- Students see a relevant update where they already look: a pill above the home page heading, a slim strip under the header elsewhere.
- New courses are announced automatically when the exporter first publishes them; the owner can add any other update by hand.
- A `/news/` page lists every update, newest first.

## Non-goals and anti-goals
- No email, accounts, push notifications or third-party widgets.
- No scrolling marquee, blinking or motion (WCAG 2.2.2), and nothing that looks like an ad: the site runs AdSense, and ad-like elements are skipped (NN/g banner blindness).
- Never marketing or donations in the strip (Polaris: banners are not for marketing). Yellow stays reserved for "Buy me a chaya".
- No layout shift (the CLS test stays under 0.02) and no delay to first paint.
- Don't interrupt studying: no unrelated news on a course page.

## Approaches considered
1. **Repo news list + exporter auto-entries** (picked by the owner): `data/news.json` holds every item; the exporter appends one when a course first goes live; hand-written items for anything else.
2. Fully automatic from git history: zero upkeep, but only knows new courses and silently breaks on shallow build checkouts.
3. Hand-written only: simplest, but every new course must be remembered and posted by hand.

## Design

### Data
`data/news.json`, newest first. Course items carry the course's code so relevance and grouping can use the catalogue:
`{"id": "2026-12-03-gaest305", "date": "2026-12-03", "kind": "course", "code": "GAEST305", "text": "important topics and 2 practice papers", "url": "/GAEST305/"}`.
General items: `{"id", "date", "kind": "update", "text", "url"}`. `id` is unique and stable.

### Exporter
In a real (non-preview) export, a course is new when it had no `courses/<code>.json` before the export, or had one whose status was not live, and it now passes as live (LIVE or LIVE*). Each new course gets one item, unless an item with its code already exists. The text says what students get: "important topics" plus "and N practice papers" when it has PDFs. Archive courses never get an item. The report gains a `NEWS <code>` line.

### What a visitor sees: one current update
- **Fresh** means at most 14 days old at build time.
- **Grouping:** fresh course items with the same date form one update ("2 new courses: GAEST305, GNEST305") linking to `/news/`.
- **Relevance:**
  - On a course page, show only course updates for the same semester and a shared branch, never the page's own course. Show nothing otherwise.
  - Elsewhere, show the newest update that matches the branch saved in `ktupredict-upcoming-filter` (course updates for that branch, plus all general updates). If no branch is saved, show the newest update.
  - Relevance is chosen in the browser from a small inline list of fresh candidates, before first paint, so nothing shifts.
- **Message:** for a single course: "**New** · GAEST305 Digital Electronics and Logic Design: important topics and 2 practice papers. Exam Fri 5 Dec →". The exam date comes from `data/exam-dates.json` and is shown only when the exam is within 7 days of the build date and still ahead.

### Placement and look
- **Home page:** a pill above the main heading (where launches appear on Linear, Vercel and Stripe), in the hero's own colours. It has no strip.
- **Other pages:** a strip under the header in the calm info-blue `--accent-soft`, visually attached to the header. A small "New" badge, the message as one link covering the whole row, and an "All updates" link on wider screens.
- **Mobile:** text wraps to at most 2 lines and is never cut off; about 14 px text.
- **Dismissing:** a ✕ button (44×44 px) stores the update's id in `news-dismissed`. An inline script hides a dismissed update before first paint; a newer update shows again. If storage is blocked, ✕ hides it for that page view only. The home pill has the same ✕.
- **Accessibility:** a labelled landmark region, a labelled ✕ button, and links with visible focus.

### `/news/` page and privacy
- `/news/` lists every item, newest first, with dates; it is linked from the strip, the pill and the footer.
- The privacy page's "Stored on your device" section mentions the dismissed-update id.

### Seed
Backfill items for the courses already live, dated by the commit that first added each course file.

## Left to the builder
Exact styling within the existing tokens, the module layout of the exporter change, and test names.

Tests:
- Exporter: a new course gets one item; a re-export adds none; preview and archive add none; a non-live course turning live adds one; the PDF count goes in the text.
- Site: the strip renders a fresh update and not a stale one; same-day grouping; course-page relevance (same semester and branch shown, others and the course itself hidden); the home page has the pill and no strip; `/news/` lists all items; the ✕ is a labelled 44 px button; CLS unchanged.
