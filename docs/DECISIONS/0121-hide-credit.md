# 0121 — Pro can hide "Mit Linkyo gemacht"

**Status.** Accepted (2026-12-12). Built on lane A (`claude/wip-a`), not yet merged; the lead runs the build, the
Playwright specs and the commit. Migration `20261212100100_hide_credit.sql` is local only (go-live step 12 in
`docs/SUPABASE_SETUP.md`). Builds on [0067](0067-going-live.md) and [0092](0092-notice-and-action.md) (the footer's
legal links), [0087](0087-app-mode.md) (app mode), [0094](0094-creator-page-conversion.md) (the credit and the
footer), [0098](0098-manual-publishing.md) (live settings) and [0101](0101-desktop-qr.md) (a switch in
Sichtbarkeit); flat ([0037](0037-no-shadows.md)), without underlines ([0041](0041-no-underlines.md)), black and grey
([0062](0062-black-and-grey-dashboard.md)).

## Context

- Every creator page, its project pages and its media kit end in a footer: the creator's Impressum, Linkyo's
  Datenschutz, "Melden" (the notice form, ADR 0092) and "Mit Linkyo gemacht", a link to the sign-up (ADR 0094).
- Paying creators asked to drop Linkyo's note from their page. It is a common Pro feature in the market and costs
  nothing to run.
- The legal links are not ours to drop: the imprint is the creator's duty, the privacy notice and the report form
  are Linkyo's (ADR 0067, 0092). Only the credit may go.
- Whether a page may hide it must not be decided by the page document alone: anyone can write `credit: false` into
  their own document through the API.

## Decision

1. **The switch:** `profile.visibility.credit` in the page document (`false` = hidden; only `false` is stored, absent
   = shown), in Settings › Sichtbarkeit, its own group "Fußzeile" at the end ("„Mit Linkyo gemacht“ zeigen", with the
   hint that Impressum, Datenschutz and "Melden" always stay). A **live setting** like the QR code (ADR 0101): it
   belongs to `profile.visibility`, which `release_copy()` strips and `shown_page()` takes from the working copy, so
   under manual publishing it applies at once and never waits for "Veröffentlichen".
2. **Everyone sees it; only Pro can turn it off** (`creditSwitch(plan, stored)`):
   - Pro: a normal switch, one undo step, saved like any setting, the cached page dropped after the save;
   - Free: shown on and **locked** (`SwitchListRow locked`: `aria-disabled`, still focusable and announced, a press
     changes nothing) with a plain note "Ausblenden ist in Pro enthalten. Bis dahin zeigt deine Seite den Hinweis."
     and a standalone link "Was dein Plan enthält" to `/app/settings/plan`. No dialog, no badge on other screens, no nagging:
     one note where the setting is;
   - plan not read yet: locked as stored; a failed read says so and offers nothing.
   - iPhone app mode (ADR 0087): no "Pro" in its words; the note says hiding is not available for this account
     (`appMode.visibility.creditFree`) and the link uses app mode's plan label.
3. **The server decides.** `public_page()` adds `"hideCredit": true` only while the shown page's
   `profile.visibility.credit` is `false` **and** `public.has_pro(account)` is true at the time of the read. Every
   other page answers byte for byte as before. `toPublicPage` maps it to `PublicPage.credit: false`; the routes
   (`/<username>`, its project pages, its media kit) pass `credit` to the renderer, and `creditShown()` drops only the
   credit link. A Free account with a stored `false` (by hand, or after its Pro ended) keeps the credit for visitors;
   when Pro ends the note comes back with the next render (the one-minute cache).
4. **The footer's other links always stay** (ADR 0067, 0092): `creditShown` decides the credit alone; Impressum,
   Datenschutz and "Melden" are drawn by the route in every case (tested in `footer-links.test.ts` and the stub e2e).
5. **The demo has no Pro.** Demo accounts are always Free (`usePlan` answers `FREE_PLAN` without Supabase), so the
   switch is always locked there and the demo e2e checks exactly that. Hiding the credit is tested against real
   accounts through the Supabase stand-in (`e2e/stub/supabase-stub.mjs`: `hasPro` from the stand-in's entitlements,
   `hideCredit` as SQL answers it) and pgTAP.
6. **Honest claims.** The Pro lines on `/preise` and in the plan screen name it ("„Mit Linkyo gemacht“ ausblenden"),
   `when: sold` like the other Pro lines (marked as coming at launch while payments are off); the checkout's Pro
   summary names it; the AGB § 4 says what Pro hides, what always stays and that the note returns when Pro ends
   (marked for the lawyer's review). The publishing setting's "always applies at once" lists and the help article
   "Veröffentlichen" name the credit with the other live settings.

## Details

- `packages/blocks/src/schema.ts`: `visibility.credit: z.boolean().optional().catch(undefined)` (a bad value drops
  alone).
- Dashboard previews (the live preview, "View my page") follow the stored switch, so a Pro creator sees what visitors
  see. In app mode the previews hide `[data-credit]` anyway (ADR 0087).
- SQL (`20261212100100_hide_credit.sql`): a precondition block (manual publishing's `public_page` reading
  `shown_page(`, `site_releases`, `has_pro`), then `public_page()` copied whole from
  `20261204100000_manual_publishing.sql` with the one addition after `'updatedAt'`; signature, security definer,
  `search_path` and grant unchanged (`db:types` unchanged by it). Marker in `public-page-anatomy.test.ts`.
- Nothing new is stored about a person: the switch is part of the page document, which the Datenschutz and the export
  already cover.

## Tests

- `packages/blocks/test/schema-visibility.test.ts`: the field keeps `false` (alone and beside the other settings),
  stays absent when never set, drops a bad value alone.
- `features/directions/shared/footer-links.test.ts`: `creditShown`; a footer without the credit keeps Datenschutz and
  "Melden".
- `features/creator/public-page.test.ts`: `hideCredit` maps to `credit: false`, nothing else does.
- `features/app/settings/visibility-screen.test.ts`, "the credit switch": `creditSwitch` for Pro, Free (locked and on
  whatever is stored), loading and failed; the group's render on Free in a browser (the note names Pro, the plan link)
  and in the iPhone app (no "Pro").
- `messages/parity.test.ts` (the always-lists), `messages/pricing.test.ts` (the Pro line, not on Free),
  `features/legal/texts.test.ts` (AGB § 4).
- `supabase/tests/hide_credit.test.sql` (pgTAP): only Pro hides, decided at the read (Stripe Pro, team-set Pro, Pro for
  life from the invite program; not a Free account with `false`, an ended period, a revoked reward); switched on
  again it shows; a live setting under manual publishing; every other page answers as before.
- `e2e/visibility-app.spec.ts`, "Settings › Visibility › Footer on Free (ADR 0121)" (demo, de and ar): the switch on,
  `aria-disabled`, focusable, a press changes nothing; the note names Pro; the plan link (44 px, no underline) leads to
  the plan; axe in light and dark.
- `e2e/stub-app.spec.ts`, "public creator pages (stub)": a Pro page with the switch off has no credit and keeps
  Datenschutz and "Melden" (axe); a Free page with the switch off and a Pro page with it on keep the credit.

## Budgets

Creator pages: server components only, no new client code; the renderer's footer change is a few bytes of server
HTML logic (`creditShown`). `/[locale]/app` first load: +7 B (`schema.ts`); the switch lives in the Sichtbarkeit pane,
which is a route of its own. Measured together with ADR 0120 (about −194 B in total); the lead's build is the
authority.

## Rollback

Create `public_page()` again as `20261204100000_manual_publishing.sql` has it (same grant): every page shows the credit
again, and the stored switches stay and do nothing. The app: drop the "Fußzeile" group and the Pro lines; renderers
default to `credit = true`.

## Open points

- A creator whose Pro ended and who had switched the credit off sees it hidden in the dashboard's previews while
  visitors see it (the previews read the switch, not the plan); the Sichtbarkeit pane shows the switch on and locked.
  Reading the plan in every preview would cost a request on each; left as is.
- The AGB § 4 sentence waits for the lawyer's review (`REVIEW.check`, like the passages around it).
- No help article of its own (Sichtbarkeit has none); "Datenschutz auf deiner Seite" names the footer's links but not
  the switch. The "Veröffentlichen" article names it among the settings that apply at once.
