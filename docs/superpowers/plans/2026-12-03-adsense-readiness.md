# AdSense Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make ktupredict.live pass AdSense review and ship Auto ads code that turns on when `PUBLIC_ADSENSE_CLIENT` is set.

**Architecture:** A pure helper (`src/lib/ads.ts`) validates the client ID and derives the ads.txt line. `Base.astro` includes an `AdSense.astro` head component when the helper returns a config and the page allows ads. New `/privacy/` and `/contact/` pages, linked from the footer and listed in the sitemap.

**Tech Stack:** Astro 7 static build, node:test site tests against `dist-test`.

**Spec:** `docs/superpowers/specs/2026-12-03-adsense-readiness-design.md`

## Global Constraints

- Publisher ID `ca-pub-1144336391214857` is committed as `ADSENSE_CLIENT` in `src/site.config.ts`; `PUBLIC_ADSENSE_CLIENT` overrides it (set it to `off` to disable). Effective client = `import.meta.env.PUBLIC_ADSENSE_CLIENT ?? ADSENSE_CLIENT`.
- Ad code is emitted only when the effective client matches `/^ca-pub-\d{16}$/`; otherwise nothing ad-related ships (no meta, no script, empty ads.txt).
- Never on: `/print/*` (doesn't use Base), `/support/`, 404, any `noindex` page.
- Script: `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-…" crossorigin="anonymous">`; meta: `<meta name="google-adsense-account" content="ca-pub-…">`.
- ads.txt line: `google.com, pub-<16 digits>, DIRECT, f08c47fec0942fa0`.
- Contact email: `hashimmohammed212@gmail.com` — add as `CONTACT_EMAIL` in `src/site.config.ts`.
- Test build (`build:test`) sets `PUBLIC_ADSENSE_CLIENT=ca-pub-0000000000000000` so the "on" path is tested; the "off" path is unit-tested via the helper.

## Review Focus

1. Malformed ID (`pub-123`, whitespace, `ca-pub-` alone) → treated as unset, no broken script tag. (Task 1 test)
2. Not-ready course pages are `noindex` → no ads there. (Task 2 test, PCCST501)
3. Privacy page analytics sections stay conditional on their env vars, as on About today. (Task 3: copy moved verbatim)
4. About page tests (`pages.test.ts:161`) keep passing after moving the analytics sections out. (Task 3)
5. Production `pnpm run build` emits the real ID in head and `dist/ads.txt`; `PUBLIC_ADSENSE_CLIENT=off` emits none. (Task 4 verification)

---

### Task 1: Ads config helper + ads.txt

**Files:**
- Create: `src/lib/ads.ts`, `src/pages/ads.txt.ts`
- Modify: `package.json` (`build:test` gains `PUBLIC_ADSENSE_CLIENT=ca-pub-0000000000000000`)
- Test: `tests-site/ads.test.ts`

**Interfaces:**
- Produces: `adsConfig(client: string | undefined): { client: string; pubId: string } | null` and `adsTxt(cfg: ReturnType<typeof adsConfig>): string` (empty string for null, else the line + `\n`).

- [ ] **Step 1: failing tests** in `tests-site/ads.test.ts`:
  - `adsConfig(undefined)`, `adsConfig('')`, `adsConfig('pub-1234')`, `adsConfig('ca-pub-123')` → `null`; `adsConfig(' ca-pub-1234567890123456 ')` → `{ client: 'ca-pub-1234567890123456', pubId: 'pub-1234567890123456' }` (trim).
  - `adsTxt(null) === ''`; `adsTxt(adsConfig('ca-pub-1234567890123456')) === 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n'`.
  - built `dist-test/ads.txt` equals `'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n'`.
- [ ] **Step 2:** `pnpm run test:site` → new tests FAIL.
- [ ] **Step 3:** implement helper; `ads.txt.ts` exports `GET` returning `new Response(adsTxt(adsConfig(import.meta.env.PUBLIC_ADSENSE_CLIENT)), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })`; update `build:test`.
- [ ] **Step 4:** `pnpm run test:site` → PASS.
- [ ] **Step 5:** commit `feat: ads config helper and generated ads.txt`.

### Task 2: AdSense head component in Base

**Files:**
- Create: `src/components/AdSense.astro` (prop `client: string`)
- Modify: `src/layouts/Base.astro` (new prop `ads?: boolean` default `true`; render `<AdSense>` in head when `ads && !noindex && cfg`), `src/pages/support.astro` (pass `ads={false}`, belt-and-braces with its noindex)
- Test: `tests-site/ads.test.ts`

- [ ] **Step 1: failing tests:** for routes `''`, `about`, `PCCST502`: html includes `<meta name="google-adsense-account" content="ca-pub-0000000000000000">` and `adsbygoogle.js?client=ca-pub-0000000000000000`. For `support`, `PCCST501` (not-ready, noindex), `404.html` (read `dist-test/404.html`), and every `dist-test/print/**/index.html`: no `adsbygoogle` and no `google-adsense-account`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement per Global Constraints (`is:inline` script so Astro doesn't bundle it).
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** commit `feat: load AdSense Auto ads when a publisher ID is configured`.

### Task 3: Privacy and Contact pages, footer, sitemap

**Files:**
- Create: `src/pages/privacy.astro`, `src/pages/contact.astro`
- Modify: `src/site.config.ts` (`CONTACT_EMAIL`), `src/pages/about.astro` (remove the three conditional analytics sections; add a section "Privacy" with one line linking `/privacy/`), `src/components/Footer.astro` (add `Privacy` and `Contact` links after "About KTUPredict"), `astro.config.mjs` (`MAIN` gains `/privacy/`, `/contact/`)
- Test: `tests-site/pages.test.ts`

- [ ] **Step 1: failing tests:**
  - `privacy` page text includes `Google AdSense`, `cookies`, `hashimmohammed212@gmail.com`, and links `https://policies.google.com/technologies/partner-sites` and `https://adssettings.google.com`; title `Privacy policy | KTUPredict`; not noindex.
  - `contact` page includes `mailto:hashimmohammed212@gmail.com`, a `docs.google.com/forms` link, and the GitHub profile URL; title `Contact | KTUPredict`.
  - footer on `''`, `about`, `PCCST502` has `href="/privacy/"` and `href="/contact/"`.
  - sitemap contains `https://ktupredict.live/privacy/` and `https://ktupredict.live/contact/`.
  - about text no longer includes `analytics cookies` and links `/privacy/`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement. Privacy sections: what we collect (Cloudflare / PostHog / audience metrics sections moved verbatim from About, same env conditions); Advertising (shown when ads configured — Google and partners use cookies to serve ads based on prior visits; links to partner-sites page and Ads Settings opt-out; EEA/UK/Swiss visitors see Google's consent message); Third-party links (ktunotes, Google Forms); Contact. Add "Last updated: 3 December 2026". Reuse About's `.prose` styles. Write the advertising section unconditionally (reviewers read it before the ID is live) — wording "We use / may use Google AdSense".
- [ ] **Step 4:** run → PASS (incl. existing about/footer/sitemap tests).
- [ ] **Step 5:** commit `feat: privacy policy and contact pages for ad review` (site.config + pages) — can split footer/sitemap into a second commit.

### Task 4: Full verification and docs

- [ ] `python3 -m unittest discover -s tests -v`, `pnpm run test:site`, `pnpm run build` all pass.
- [ ] `cat dist/ads.txt` → `google.com, pub-1144336391214857, DIRECT, f08c47fec0942fa0`; `grep -l adsbygoogle dist/index.html` matches.
- [ ] README: short "Ads" note — ID lives in `src/site.config.ts` (`PUBLIC_ADSENSE_CLIENT=off` disables), then configure Auto ads + Privacy & messaging in AdSense. Commit `docs: how to switch on AdSense`.
