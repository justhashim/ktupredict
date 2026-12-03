# News card: name the new courses, out of the heading

Follow-up to `2026-12-03-news-strip-design.md` (shipped in PR #123). This revision has not been approved yet.

## Why
The owner found the home pill ugly and badly placed. It wrapped to two left-aligned lines inside a centred hero. Its text, "2 new courses: GAEST305, GNEST305", means nothing to a student who doesn't know the codes. Students recognise their subject by its name, semester and branch.

## Approaches
The owner saw three mockups on 3 Dec 2026:
- **A. Tidy pill:** a centred pill sized to its text, naming the newest course plus "+1 more". Still a notice stuck on the heading, and it names only one course.
- **B. Quiet line:** a small tag and a link above the heading, with no box. Reads as part of the hero, but with two long names it runs to 3 lines.
- **C. "New" card under the search** (picked by the owner): the note leaves the heading area, and each new course gets its own row with name, semester and branch.

## Design
### Home: card under the search box
- **Placement and look:** the card sits inside the dark hero, below the search box and matching its width. It uses the hero's own colours (`--ink-raise`, `--ink-line`, `--ink-fg`, `--ink-muted`). The pill goes away.
- **Header line:** a "New" tag, then "Added recently", then an "All updates" link to `/news/`, then the ✕.
- **Rows:** one per fresh item, newest first, at most 3 shown.
  - A **course row** links to the course page. It shows the course name, plus meta "S3 · CSE".
    - Branches are written as their short codes: CSE, ECE, EEE, ME, CE, EL.
    - A course in 3–5 branches shows "N branches"; one in all six shows "All branches".
    - If the exam is within 7 days and still ahead, the meta adds "· Exam Fri 5 Dec".
  - A **general update row** shows its text, links to its url, and has meta "Update".
- **Layout:** on desktop the meta sits right-aligned on the same line. On phones it goes on its own line under the name. Names wrap and are never cut.
- **Saved branch:** rows for other branches are hidden; general updates always show.
- **Hiding the card:** it disappears when no row is left: none fresh, all dismissed, or none for the saved branch.
- **✕:** dismisses every row currently shown (their ids join the `news-dismissed` list). A later new item shows the card again with only that row.
- **Without JavaScript:** the first 3 rows show and the ✕ is hidden.

### Strip on other pages: names, not codes
- **One course:** "Digital Electronics and Logic Design: important topics and 2 practice papers." On phones: "Digital Electronics and Logic Design is ready."
- **Several courses on one day:** "Digital Electronics and Logic Design, plus 1 more subject" (or "plus N more subjects"), linking to `/news/`. Phones show the same text.
- **Unchanged:** the exam suffix, relevance, expiry and dismissal work as before.

## Kept from the shipped design
- 14-day freshness.
- Course-page relevance by scheme, semester and branch.
- Browser-side expiry and choice before first paint.
- No motion, no yellow.
- 44px ✕.
- CLS under 0.02.

## Left to the builder
- Exact spacing within the tokens.
- How to reuse the candidate and chooser code.
- Test names.

## Tests
- **Home:**
  - The card is below the search box and inside the hero, and there is no pill.
  - Rows show names with "S3 · CSE"-style meta, and no row text is a bare code.
  - At most 3 rows.
  - A saved branch hides other rows.
  - ✕ hides the card, and it stays hidden after a reload.
  - No horizontal scroll at 320px.
- **Strip:** a group message names the first course and counts the rest. The phone text uses the name.
