# 0138 — The Content-Security-Policy is enforced, area by area

**Status.** Accepted (2026-12-24), for H2.2 of [the programme](../PROGRAMME.md). It extends
[0090](0090-csp-and-limits.md), whose decision 1 sent the policy report-only. Release 0 went live on 2026-12-24. With
release 1 (below) `signIn` and `team` became `true` in `CSP_ENFORCED`, with release 2 `website` as well.

**Context.** The policy of ADR 0090 only reports. It was to be enforced after a clean week of reports. That week cannot
be had: the reports are lines in Vercel's log, our plan keeps the log for an hour, and a report shows only what visitors
happened to do. And a browser keeps the policy a document was loaded with while people go on inside the site, so "this
page is enforced" is a matter of the page they came from as well.

**Decision.**

1. **Three areas, one word each** (`src/lib/csp-areas.ts`, `CSP_ENFORCED`): `signIn` (`/login`, `/signup`), `team`
   (`/admin/*` and `/api/admin/*`) and `website` (the fixed pages, `/i/*`, `/melden` and the fan list's
   `/fans/confirm`, `/fans/sent` and `/fans/unsubscribe` of ADR 0122, in the words of their language). Sign-in and the
   team area come first: few pages, much to protect. The website follows, because everybody would see a mistake there. A
   new page of the website goes into this list; `csp-areas.test.ts` compares it with `app/[locale]`.
   - An area that is on gets the **same** policy under both names. The report-only header stays beside the enforced one:
     a rule of `next.config.ts` cannot take a header away, and the launch check of the bookings reads that one.
   - `/app`, creator pages, example pages, the checkout, `/kuendigen`, `/widerruf`, `/design` and unknown addresses only
     report. The dashboard is the next candidate. The booking routes keep their own stricter policy, enforced from their
     first day (ADR 0110 §17).
   - `next dev` enforces nothing: its overlay needs `eval`.
2. **What the policy says now** (`src/lib/csp.ts`), besides ADR 0090's list:
   - `script-src-attr 'none'` and `base-uri 'none'`: no page of ours writes an event handler into its HTML or has a base
     element. `csp-html.test.ts` reads every source file for both. The booking routes' policy has the second and not yet
     the first: it blocks at once, so it takes a rule only after the site's policy has reported it for a while.
   - `media-src 'self' https:` for all three areas: the owner and the team see a creator's own clip in the previews
     ([0024](0024-moving-picture.md)), and a document that began at the log-in or on the website goes on there as it is.
     `csp-config.test.ts` asks it for every state of the three words. Creator pages never load such a clip; they, the
     checkout, the booking pages and the dashboard's own documents keep `'self'`.
   - Pictures from platforms come through our own address in the dashboard and the team area too (`remoteImageProps`,
     `useOwnerPictureSrc`, `canvasImageSrc`), so `img-src` needs no other host. Whether an address is another server's
     is asked of the browser's own parser, in one place (`directions/shared/foreign-address.ts`). Whether it is one we
     serve again is `isProxiedImage` (`remote-images.ts`), whose test holds it to what next/image really draws.
3. **One page, one spelling.** The header rules and the pages must read an address the same way. So `src/proxy.ts` first
   answers any other spelling of an address with one permanent redirect to the plain one, the query kept
   (`src/lib/plain-path.ts` has the rule). The API, files and every other encoding, Arabic among them, stay as they are.
   `plain-path.test.ts` asks every address of the app in three languages that it is never redirected, and every answer
   that it is the last one.
4. **A page that needs another policy than the one people came with loads itself anew, once** (`OwnDocument`,
   `src/components/own-document.tsx`; `fittingStart` says which starts fit):

   | To | Loads anew when the document began |
   |---|---|
   | sign-in | in the dashboard, the checkout, an example page, a creator's page or a booking page, and in the team area while that is off |
   | the team area | anywhere but under the enforced policy |
   | the checkout | under the enforced policy, which names no payment provider, or on a booking page, whose policy lets nobody pay or sign in. The second holds with every word `false` too |

   - A sign-up never loads twice for people who come from the website or from one of our few other pages (the
     withdrawal, a page that is not there); a person who logs out in the dashboard loads the login twice, which costs a
     moment.
   - Until the new document can draw, the browser goes on showing the one that is left. So `OwnDocument` always has a
     `fallback`: the page's title and blocks as high as its form (`FormWaiting` for sign-in), and a screen reader hears
     that it loads. With the files in the browser's cache that is well under a second. With nothing cached on a slow
     line (50 KB a second) it is about four seconds, and six in Arabic: an Arabic page fetches 247 KB of type before
     its first picture instead of 69 (four weights of IBM Plex Sans Arabic, so that no line jumps later).
   - A page of the website reached from the dashboard keeps the dashboard's document: nobody types a code there.
   - Where the ways are known, they are document links from the start (`DocumentLink`, `fullLoad` of `ListRow` and the
     rail): from the dashboard to the team area and to the checkout, always. That is one load instead of two, and the
     dashboard still stands when the browser leaves it, so it asks about words that are not saved yet. The manage page
     and a not-found page at a booking address lead on the same way.
   - The rule for everything new: **a page under the enforced policy keeps it while people go on inside the site; what a
     page needs from another host must be allowed where they came from, too, or the page loads itself anew
     (`OwnDocument`).**
5. **Browser walks replace the week of reports.** `e2e/csp-enforced-app.spec.ts` opens every listed address in three
   languages, on a phone and a laptop, with its states: menus, forms, the playground, every screen of the team area,
   sign-up to the dashboard. It collects violations, which browsers raise for the report-only header as well, so the
   walks are evidence in every state of the words; `isEnforced` proves that the header really blocks where it should.
   Two more walk the till (the stub build) and real accounts. The first one also runs in Safari's and Firefox' engines,
   in a workflow of its own (`.github/workflows/browsers.yml`). Whoever releases starts it: "Run workflow", or a push to
   `claude/gate-…` whose last commit message says `[browsers]`.
6. **Three releases**, each with nothing else in it:

   | Release | What changes | Before it |
   |---|---|---|
   | 0 | everything of this phase; no browser blocks anything new | the usual gates |
   | 1 | `signIn: true, team: true` | the gates and `browsers.yml` green on that commit |
   | 2 | `website: true`, at the earliest a day later | the same on that commit, and the look after release 1 without a finding |

   **The look**, right after each: watch Vercel's live log for `csp-report` during the first hour, and repeat the walk
   by hand on the live address with the browser's console open: `/de`, `/en/pricing`, `/ar`, `/de/login`, `/de/signup`,
   `/de/admin`, on a laptop and on a real iPhone in Safari, where a code can be asked for and typed. A line with
   `mode=enforce` or `mode=unknown` (an older Safari does not say) that names something our pages need is a reason to go
   back; browser extensions are not, and neither is `media-src` on a page of `/app`: there a preview showed a creator's
   own clip in a document that began in the dashboard, which only reports.
7. **A report is a hint, not proof.** `/api/csp-report` drops a report whose page does not parse or has another host
   than the request; what is left is still text a stranger can send. One log line each, nothing stored.
8. **The way back**, in this order:
   1. Nothing else is released between release 1 (or 2) and the end of its look.
   2. "Instant Rollback" in Vercel only while that release is the newest production deployment: our plan reaches the one
      before it and no other. Otherwise go straight to step 3.
   3. The area's word to `false`, and release.
   4. Promote that deployment in Vercel by hand. After a rollback Vercel gives new deployments no production domain by
      itself; promoting one switches that on again.
   5. `curl -I` on `/de/login` shows `content-security-policy-report-only` alone. A tab that is open keeps the policy it
      was loaded with until its next full load.

**Consequences.**

- What the policy does not do: `'unsafe-inline'` stays for inline scripts. A nonce needs a page rendered for every
  visit, and the site's pages are static (ADR 0090). What is enforced is that no script file, frame, connection or
  picture comes from a host that is not listed, and that no form posts elsewhere.
- Two reports per violation where an area is on, one from each header; `mode=` tells them apart.
- Logging out may be followed at once by a login that loads itself anew, so the request that ends the session outlives
  the page (`lib/supabase/browser-client.ts`).
- With the area on, a test that logs out waits for the login's field (`#login-email`), not for its address.
- `/en/funktionen` and the other words of another language are redirects: they carry no policy, the page they lead to
  does.

**Left out.** A daily count of the reports in the database (day, directive, mode, host, number), which needs a
migration; the dashboard under the enforced policy; a Content-Security-Policy with nonces.

**Question for the owner.** The field "Own link" of the moving header takes an address of any website, and the previews
play it, but visitors never see such a clip (ADR 0024: creator pages load nothing from others). Say so at the field,
take the field away, or copy the clip to our storage?

**Not proven yet.**

- `csp-enforced-app.spec.ts` and the headers of `security-headers-app.spec.ts` have run on demo builds in Chromium, on
  a phone and a laptop: whole with all three words on; in the state of release 1 without the tour of every listed
  address and the walk past the waiting login; in the state of release 0 the newest walks. The till (stub build) and
  real accounts have not run on these commits.
- Safari's and Firefox' engines: the first run of `browsers.yml` (2026-12-24, on release 1) asked for two repairs of the
  spec, none of the site. A real iPhone has not been tried.
- The redirect of decision 3 was measured on Next's own server, with the words as they stand and with sign-in and the
  team area on: none of 266 ordinary addresses was sent on for its spelling, and 984 odd spellings got one 308 each to
  the plain address. On the live site `/de/%6Cogin` and `/de//login` get one
  308 to `/de/login` as well (2026-12-24).
