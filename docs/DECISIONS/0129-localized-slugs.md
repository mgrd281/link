# 0129 — The website's addresses are words of their language

**Status.** Accepted (2026-12-23), for D3.10 of [the programme](../PROGRAMME.md). Amends
[0084](0084-site-pages.md) (the site pages' addresses in English and Arabic); see also the note in
[0087](0087-app-mode.md).

**Context.** The website's pages had German addresses in every language: `/en/funktionen`, `/ar/hilfe`. Nobody who reads
English or Arabic can read, type or say such an address, and a search result shows it. `/sicherheit` shows the lawyer's
review markers and stood in the search engines with them.

**Decision.**

1. **The folder keeps the German word, the address is the visitor's.** `app/[locale]/funktionen` is also the page's name
   everywhere in the code (`SITE_PAGES`, `PUBLIC_PATHS`, `HelpRelated`). English and Arabic share the English word, so an
   address stays readable when it is typed or read out:

   | Page | de | en, ar |
   |---|---|---|
   | Funktionen | `/funktionen` | `/features` |
   | Preise ([0132](0132-prices-and-promises.md)) | `/preise` | `/pricing` |
   | Hilfe | `/hilfe` | `/help` |
   | Kontakt | `/kontakt` | `/contact` |
   | Über uns | `/ueber-uns` | `/about` |
   | Sicherheit | `/sicherheit` | `/security` |

   `/templates`, `/portfolio`, `/changelog` and the legal pages (`/impressum`, `/datenschutz`, …) are the same in every
   language, as before.
2. **One table feeds everything:** `src/i18n/pathnames.ts`. The proxy hands it to next-intl (the rewrite and the `Link`
   header), `next.config.ts` makes the redirects, and links, canonical addresses and the sitemap write an address with
   `sitePath()`. It is not in `routing.ts`: every client component that reads `routing`, the dashboard's shell among them,
   would carry the table.
3. **The old words answer 308** (permanent) with query and anchor kept, from `next.config.ts`, so before the proxy.
   next-intl's own redirect is a 307, which moves no ranking. Exact addresses only: the link preview pictures
   (`/en/funktionen/opengraph-image`) are not touched.
4. **From now on every link to one of these pages is `sitePath(locale, "/hilfe")`** (or `helpHref()` for an article).
   `pathnames.test.ts` fails on an address written out in the code, on a page without its folder and on a word that is not
   a reserved creator name.
5. **`x-default` is the German address** in the `Link` header as on the page and in the sitemap. next-intl's header named
   the address without a language, which is a redirect.
6. **`/sicherheit` waits outside the search engines:** `UNDER_REVIEW` in `lib/seo.ts` gives it `noindex, follow` and leaves
   it out of the sitemap. It stays public and linked. When the owner has released its
   promises (O.2, [0142](0142-owner-releases-legal-texts.md)), the list is emptied.

**Consequences.**

- A new page with a word of its own: its folder, a line in the table, its words in `RESERVED_USERNAMES`
  (`packages/blocks/src/rules.ts`) and the migration that adds them.
- **The iPhone app** opens help and contact inside its web view by address. It must allow the new words (`/en/help`,
  `/ar/help`, `/en/contact`, `/ar/contact`) besides the German ones, or the redirect ends outside its list (note in 0087).
- **Going back is not a plain revert.** Browsers remember a 308: after a revert the new words must stay as redirects to the
  old ones, or returning visitors meet a 404.
- English and Arabic pages may lose places in the search results for some weeks.

**Verified.** `pathnames.test.ts` (the table, its folders, the reserved names, no raw address in the code) and
`e2e/localized-slugs-app.spec.ts` (each address answers 200 in its language, the other languages' words 308 with the query,
canonical and language links, the `Link` header, the sitemap crawled entry by entry, the language switch keeps the page).
Not checked: the live site, a search engine's reaction, the iPhone app.
