# 0132 — Prices that are true today, a page of their own, and one line for the home page

**Status.** Accepted (2026-12-23), for D3.3, D3.4, D3.6 to D3.8 of [the programme](../PROGRAMME.md). Amends
[0084](0084-site-pages.md) §4 (where the comparison stands and what a plan card says),
[0050](0050-features-as-four-steps.md) (prices, questions and footer of the lower home page) and
[0085](0085-home-page-speed.md) (the hero's words). The one model for plans and prices of 0084 stays.

**Context.** While nothing can be bought, the home page showed three plan cards, badges "kommt mit dem Start" (nobody outside knows that
Linkyo has not "started") and lines marked "geplant" and "in Arbeit" beside what exists. The same promises (free, no cookies, no credit card)
stood in seven places in different words. Sections began on different lines from 1280 px on. The example strip led with German pages in
every language.

**Decision.**

1. **Payments off: one card.** Free, with the lines that exist in this build, one quiet line for what comes later with its prices, one
   link to the page of the prices. No badge and no planned line. Payments on: three cards, two of them for sale.
2. **`/preise`** (`/en/pricing`, `/ar/pricing`; addresses in [0129](0129-localized-slugs.md)): the Free card, a real table Free and Pro,
   the page service with what is in each package, and the questions about paying and cancelling (`#fragen`). It reads the same model
   (`features/marketing/pricing.ts`) and is static; `/#pricing` keeps working. On a phone the two plan columns are 64 px wide, so nothing
   scrolls sideways at 320 px. A cell says what is true with payments on: "1 Entwurf, einmalig" for AI drafts in Free, never "nicht enthalten".
3. **"Kommt später",** never "kommt mit dem Start". What is planned stands once, on `/funktionen#geplant`.
4. **Structured data:** the home page has Organization, WebSite, SoftwareApplication and its five questions; `/preise` has Organization, the
   same SoftwareApplication and the questions about paying. No question on both, and bookings on neither.
5. **Three promises, one wording, one order** (free, privacy, data), one glyph each, from one file (`features/marketing/promises.ts`).
   Answers that stand on the home page, on `/preise` and in the help are the same message, never a copy; the help's articles `kosten` and
   `app` are hidden in the iPhone app, which shows no price (0087).
6. **One start line.** From 1280 px every section and the footer of the home page start where the hero does. Other pages keep their
   1120 px column, and their text starts on the logo's line, so the list of known exceptions in `header-alignment.spec.ts` is empty.
7. **The hero's words settle in without fading,** as the deck does (0085): a slow phone showed the header over an empty screen first.
8. **The example strip leads with six pages in the visitor's language.** On wide screens the row stands still while it comes in, so the
   first card is the first thing there, and then slides on with the page. Its timeline is the strip's own box, by name: `view()` took the
   scroller around the row, which never scrolls, and the row stood at its far end for good.
9. **The booking section** follows the playground only while bookings are live (`siteState().bookings`); otherwise nothing of it is in the page.
10. **Language and look** (light, dark, automatic) stand in the footer and in the phone's menu.
11. **An old link page can come along on every way through the setup.** The question "Ich habe schon eine Link-Seite" promises it, so
    portfolios have the import box too, in the step with the links. Its answer names Linktree as the one that does not allow reading: the
    links are copied there and pasted at once.
12. **The help finds what people call it.** An article can carry words nobody sees (`help.articles.<slug>.words`): "Preis" and "kündigen"
    lead to the prices, although the article says it in other words.
13. **Large text keeps every page in the window.** Below 320 px of normal text (a phone whose browser writes twice as large; the
    variant `tight`) the header's bar keeps the mark, the search and the menu, which holds the sign-up; the footer has one column, and a
    long word breaks (WCAG 1.4.4).
14. **One word per thing:** English says "Sign in" in the header as on the page it leads to. In German "E-Mail" and "Link-Seite" keep to
    one line (a word joiner after the hyphen; `line-breaks.test.ts`).

**Consequences.**

- A new plan line goes into the model, not into a page. A new question about paying belongs to `/preise`, any other to the home page.
- `preise` is a reserved creator name: `RESERVED_USERNAMES` and `20261226100000_reserved_preise.sql` (adds one name; the site works without it).
- No range in `globals.css` may end at 100 %: the build minifies the file twice, and `entry 0% exit 100%` comes out as `entry exit 0%`
  (lightningcss 1.33.0; `motion-at-rest.test.ts` holds it).
- Five larger questions wait for the owner (the well-known people, the form directly under the sentence on phones, the shorter home page, the
  people search in the header, a visible label on the e-mail field). Until then the pages stay as they are.

**Verified** (2026-12-23, on a demo build). The unit tests of `features/marketing`, `features/help` and `features/share`,
`motion-at-rest.test.ts` and `line-breaks.test.ts`; `e2e/home.spec.ts`, `pricing.spec.ts`, `pricing-app.spec.ts`, `site-frame.spec.ts`,
`site-frame-app.spec.ts`, `site-pages-app.spec.ts`, `header-alignment.spec.ts` and `portfolio-welcome-app.spec.ts`. Measured there:

- HTML (gzip): `/de` 56.0 KB, `/de/preise` 32.0 KB, of 60 KB each.
- The strip, in German and Arabic at 768, 1024, 1440 and 1920 px: the first card is whole until the row's middle has climbed to 75 % of
  the window's height; in the middle the row has moved about 6 % and cards two to six are whole; it leaves at 28 %.
- At twice the text size the site pages, the gallery and the home page have no sideways scroll at 360 and 390 px in the three languages.

The paid state (three cards, no Stripe.js on the home page) ran in `checkout-app.spec.ts` against the local database.

**The phase's gates** (2026-12-23, on the finished design phase; ADRs 0129 to 0132 together):

- Static: types, lint and token guard pass; 7,659 unit tests passed, 7 skipped. Database: 3,073 pgTAP assertions, no drift in the types.
- The demo suite whole, desktop and mobile: 3,485 passed, 1 failed (the team's reports page at 200 % text, older than this phase).
  With bookings on: 454 and 4 passed, and 150 and 4 again on the finished phase. The stand-in database: 76 passed, 10 with bookings on.
- With real accounts: sign-up 14, the suite 274, `@global` 20, the contact form 20, `checkout-app` 18, the team's second factor 34. Two
  cases of `reports-app` fail there because CI's build has no `SUPABASE_SECRET_KEY` and `/melden` is prerendered without it; they pass
  with the key, and failed the same way before.
- The production shape: 110 rows, 109 of them failing when forced.
- Lighthouse on a phone, on a busy cloud machine: `/de/preise` 0.98 to 0.99, accessibility 1.0; `/de` 0.70 to 0.77 (0.70 to 0.81 before the
  phase).

Not checked: a real phone, Safari, Firefox, a screen reader.
