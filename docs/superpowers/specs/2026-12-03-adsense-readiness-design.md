# AdSense readiness — design

## Intent
Hashim wants to run Google AdSense on ktupredict.live. Before applying, the site needs what AdSense reviewers check for, and ad code that can be switched on the moment a publisher ID exists. No publisher ID yet.

## Goals
- Pass AdSense site review: privacy policy, contact page, clear site ownership, `ads.txt`.
- Ad code ready but off until `PUBLIC_ADSENSE_CLIENT` (`ca-pub-…`) is set, the same pattern as PostHog / Cloudflare analytics.
- Privacy wording stays true once ads run (ads set cookies; the About page currently says "no analytics cookies").

## Non-goals
- Manual ad units now (slot IDs exist only after approval) — stage two.
- A custom consent banner: Google's own "Privacy & messaging" CMP is configured in the AdSense dashboard, no code.

## Anti-goals
- Ads on pages where they hurt or break things: `/print/*`, `/support/`, 404, noindex pages, PDFs.
- Ad code shipping in the test build or before a publisher ID exists.

## Approaches
- A. Auto ads only — least code, Google places ads.
- B. Manual reserved slots — best layout control, needs unit IDs from an approved account.
- **C. Chosen: A now, B later.** Auto ads get approval; manual slots follow once units exist and Auto ads placements are visible.

## Design (stage one)
1. **`src/components/AdSense.astro`**: renders `<meta name="google-adsense-account">` and the async `adsbygoogle.js?client=…` script (crossorigin="anonymous"). Included from `Base.astro` only when `PUBLIC_ADSENSE_CLIENT` is set and the page is not `noindex`. New `ads` prop on Base (default true) lets `/support/` etc. opt out; `print` pages don't use Base.
2. **`ads.txt`**: generated at build by `src/pages/ads.txt.ts` from `PUBLIC_ADSENSE_CLIENT` (`google.com, pub-XXXX, DIRECT, f08c47fec0942fa0`); empty/absent output when unset, so no fake line ships.
3. **`/privacy/` page**: what's collected — Cloudflare Web Analytics, PostHog, audience metrics (moved from About, still conditional on their env vars), and Google AdSense cookies/personalised ads with links to Google's "How Google uses data from partner sites" and Ads Settings opt-out; consent via Google's CMP for EEA/UK/CH; contact for privacy questions. About keeps a one-line pointer.
4. **`/contact/` page**: contact email, course-request form link, creator profiles.
5. **Footer**: links to Privacy and Contact. Sitemap `MAIN` set gains `/privacy/` and `/contact/`.
6. **Tests** (tests-site): privacy/contact render and are in the sitemap; AdSense script absent when env unset; present on a normal page and absent on support/404 when set; ads.txt content.

## Left to the builder
Exact privacy copy, styling (reuse `.prose` from About), test file layout.

## Stage two (later, separate issue)
`<AdSlot>` with reserved min-height at course-page / home positions once ad unit IDs exist.
