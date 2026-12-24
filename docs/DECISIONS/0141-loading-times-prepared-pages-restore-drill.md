# 0141 — Loading times of real visits, prepared pages for the whole team, a restore that was tried

**Status.** Accepted (2026-12-24) for H3.2, H3.4 and H3.5 of [the programme](../PROGRAMME.md): built with the defaults
below, each part reviewed by somebody who had not built it. Nobody meets any of it yet: the two migrations are not applied
to the hosted project, `LINKYO_WEB_VITALS` is unset, and no real backup has been restored, because there is none. The
owner's questions are open. Builds on [0015](0015-prepared-pages.md) and [0016](0016-team-area.md) (pages the team prepares),
[0081](0081-cookie-free-analytics.md) (the counter without cookies), [0085](0085-home-page-speed.md) and
[0137](0137-what-a-page-loads-first.md) (what the pages weigh) and [0128](0128-before-the-bookings-flag.md) (the first half of
phase H3).

**Context.** Three things could go wrong without anybody at Linkyo noticing. A page could get slow for the people who open it:
Lighthouse measures one computer, and nothing told us about real phones. A page the team prepared lived in one browser, and
putting it online took a programmer: two members could not work on the same page, and a cleared browser lost it. And the hosted
database has no copy at all, nor had anybody ever tried to bring one back.

## Decisions: loading times (H3.2)

`features/vitals/**`, `POST /api/collect`, `20261231100000_web_vitals.sql`, the panel `features/admin/loading-times.tsx`.

1. **D1. A few lines of inline script instead of Next's `useReportWebVitals`.** The hook brings 9.7 KB of code (3.6 gzip) into
   pages that have a hard limit for it, and what it reports carries an id and the page's address. Ours reads the browser's own
   three values (LCP, INP, CLS) and is not in the page at all while the switch is off, like the counter's (0081).
2. **D2. One report for each opened page, sent when it is left,** with `fetch`, `keepalive`, no credentials and the origin alone
   as referrer. No sampling: it would make a small site's numbers useless.
3. **D3. The counter's route, with a switch of its own.** `/api/collect` already turns away bots, pages fetched ahead, other
   websites and browsers that ask not to be tracked. `LINKYO_WEB_VITALS=on` is a server variable, needs a new deployment and
   waits for the privacy policy. The counter and this switch know nothing of each other.
4. **D4. The kind of page, from a closed list.** `/u/*` and never which creator (`features/vitals/routes.ts`; its test compares
   the list with the folders). The server drops a kind it does not know. That list, not the database, keeps names out.
5. **D5. Counted, not collected.** Each value is rounded (100 ms, 25 ms, hundredths) and adds one to a row of day, kind,
   device class, value. No row stands for a visit. An address counts towards 30 reports a minute in the server's memory and is
   written nowhere. 90 days.
6. **D6. A limit for the day, none for each kind of page.** 5,000 different rows a day, so 90 days stay at about 75 MB whatever
   anybody sends. One kind can have 579 at the most, so none shuts out the others. A limit per kind was tried and dropped the
   rare slow values, which are the ones that matter.
7. **D7. Nothing from** the checkout, booking pages, a paused page, an address nobody has, a tab opened in the background, and a
   browser with Global Privacy Control or Do Not Track. Steps inside the dashboard are not measured: the browser has no LCP for
   them.
8. **D8. The team sees three of four:** the 75th percentile per kind and device of the last seven days, under "Wie schnell Seiten
   laden" in Analysen, for every role that sees the analytics. Under 20 measurements there is a dash. The panel says that the
   figures come from browsers and prove nothing.

## Decisions: prepared pages in the database (H3.4)

`features/admin/prepared/**`, `features/previews/server/**`, `/api/admin/prepared`, `20261231110000_prepared_pages.sql`. This is
phase 1 of ADR 0016.

9. **D9. The pages of the code first, then the database.** A link the code knows never asks the database, so the examples and
   the pages prepared so far do not depend on it, and none of them moves.
10. **D10. No second mode.** A page decides for itself: `draft.server` is there on a page of the team and missing on a draft of
    this browser. One list, one editor. Where the database has no such functions, every screen works as before.
11. **D11. The working copy and the page online are two things.** Typing changes the first; "Veröffentlichen" makes it the
    second. Visitors and whoever takes the page over only ever get what is online.
12. **D12. Saving, the status, the badge and publishing name the version they started from.** Somebody else's change in
    between is an answer, never lost words: the screen keeps what was typed and offers the newest version. The same change
    sent twice, because its answer got lost, is one. An action waits until what was typed is stored.
13. **D13. Approval is for a text, not for a page.** When a member who may not publish changes a page that is "Bereit", it is a
    draft again, and the screen says so.
14. **D14. Address and badge are columns.** Whatever the document inside says, visitors see the address and the badge the
    team set. The badge changes through its own function and permission.
15. **D15. A page that is online is protected by its link,** so the form gives a new link six random characters at its end.
    Invites are checksums (SHA-256) of the e-mail addresses, at most 20 for a page; the panel can only say when one came and
    from whom.
16. **D16. "No answer" is never "no page".** When the database does not say whether a page waits for a person, sign-up says
    "try again" and creates nothing. A dead line would otherwise give an invited person a blank page for good.
    The invited person gets the address the team set, also with an account made before the page. When somebody else has it by
    then, the address they typed last counts (`/api/auth/code`, `first-site.ts`).
17. **D17. Pictures are copied, twice.** Publishing copies them into `media/prepared/<link>/`, a takeover into the account's own
    folder. So a member who leaves takes no picture along, and deleting the prepared page takes none from the creator. Each
    copy has one limit for all pictures (30 seconds), and after it nothing is published or written.
18. **D18. A deleted page takes its folder with it,** through the Storage API. The database queues the folder in the same step
    that deletes the page, and the entry goes when the files are gone: until then the link cannot be used again, so nobody's new
    pictures lie in a folder that is being emptied. The daily upkeep removes folders below `prepared/` that have had no page for a
    day, which is what an import that stopped half way leaves. Whoever empties a folder takes its entry first, so two runs never
    work on one. A new page whose own pictures are not there any more is refused, and the import takes another link. One
    folder has 30 seconds, then it waits for the next run.
19. **D19. The name of a page that is online with an invite is kept by our own screens and routes,** for the code's pages and the
    database's alike. Whether the database itself should keep it as well is the owner's (question 5).
20. **D20. Five hundred pages.** The list reads all of them, without their blocks.

## Decisions: the restore drill (H3.5)

[BACKUPS.md](../BACKUPS.md), `apps/web/scripts/restore-drill.mjs`, `restore-check.sql`.

21. **D21. The proof runs on our own computers,** with `pnpm db:drill`: the local database is saved, restored into a container
    of its own without a network, and compared line by line and entry by entry.
22. **D22. It tests its own eyes.** The drill damages the copy in 29 ways and fails if one of them goes unnoticed.
23. **D23. The owner's drill uses the same query** and restores into a new project, never over the live one. The rows' contents
    are compared only here: a real backup holds real people. It is not part of CI for the same reason, and because it needs the
    paid plan.
24. **D24. Written down for the bad day:** what no backup holds (the files, the sign-in settings, the keys), and how to make a
    copy by hand until there is a plan with backups.

## Only the owner can answer

The default is what is built.

| # | Question | Until then |
|---|---|---|
| 1 | May we measure how fast our pages open, and may the [draft](../drafts/datenschutz-ladezeiten.md) go into the privacy policy? For the lawyer: does § 25 TDDDG ask for consent when a page reads the browser's own timing? | `LINKYO_WEB_VITALS` stays unset and no page carries the script (O.7e3) |
| 2 | Supabase Pro, 25 US dollars a month? Then the drill on a real backup, now and every half year | No copy of the hosted database exists (O.4) |
| 3 | How long may a prepared page be kept that nobody takes over? It holds facts and pictures about a person who has no account. Recommendation: six months, and ask the lawyer about Art. 14 GDPR | Until a team member deletes it, then with all its pictures |
| 4 | When do the two migrations go to the hosted project? | Not applied; drafts stay in the browser and pages go online by script (steps 25 and 26 of [SUPABASE_SETUP.md](../SUPABASE_SETUP.md)) |
| 5 | Should the database itself keep the names of prepared pages, besides our screens and routes? | Our screens and routes |

Owner decision 24 of the programme (run `storage-purge` by itself) matters more now: until then nothing sweeps the folders of D18.

## Measured

| What | Value |
|---|---|
| Loading-time script | 2.6 KB, 1.3 gzip; no request before the page is left |
| HTML of `/de` with the switch on | 59.6 of 60 KB, so about 400 B are left |
| The team's list of pages, first load | 3.5 KB less than before |
| The team's editor, first load | 4.7 KB more; the store of the pages is a file that loads on first need |
| `/app` and `/app/editor`, first load | 0 and 0.03 KB more |
| Analysen | 2.2 KB more, the new panel |
| Local drill | 10.8 seconds with the two migrations: 791 lines, 2,313 entries, 77 checks; 21.3 before them, on a busier machine |

The sizes are gzip, by the builders on their own builds. The repairs after the parts were joined add up to 1.0 KB to the first
load of the team area's screens and 0.1 KB to the dashboard's; the website and the creator pages stay as they were.

## Rejected

- **Measuring TTFB, FCP or the time of day:** nobody asked for them, and every further value needs a reason.
- **Moving the code's pages into the database:** they work, and their invites are part of the code's history.
- **A browser that writes into the purge queue** when an import stops: a queued folder would refuse the second try of the same
  draft. The daily upkeep takes it.
- **Two members in one text at the same time,** and a history of versions: the second one is told.
- **A mark "taken over by …" on a prepared page:** it would tie an account to a page about a person; ask first.
- **A copy of the Storage files:** no plan of Supabase makes one. A script for it is a phase of its own.

## Residual risks

- **Loading times can be made up.** They come from browsers, and once a day has its 5,000 rows only values it already knows still
  count. The figures are a hint; no alarm hangs on them.
- **Browsers that do not measure a value** are missing in its column, and one column can be about other people than the next.
- **The minute of a takeover.** When the team takes a page offline, deletes it or removes the invite between "send the code" and
  the code, the person gets an account with that name and an empty page.
- **Whoever has the link sees the page.** Its share picture prints the link too.
- **The pages are about people who have not agreed yet.** See question 3.
- **A copy made by hand lacks** the jobs, the Vault and the files; BACKUPS.md says what to do about each.

## Verified

By the builders, the closers and the readers of the parts (24 December 2026, Chromium and the local stack; nothing touched the
hosted project):

- **Database:** `db:reset`, then 27 files and 3,727 checks on the joined tree, all green; lint clean. The rollback of
  `prepared_pages` leaves the catalog as it was, compared once by a dump.
- **Prepared pages:** 57 deliberate faults in the web code, 55 noticed, the other two without an effect anybody can see; 20 in the
  SQL, all noticed. The real specs 12 of 12, in the size of a laptop and of a phone. The stand-in's specs on desktop and
  phone, green after one repair of a spec.
- **Loading times:** the 75th percentile equals the database's own in 14 of 14 samples; the specs 6 of 6 on desktop and phone;
  no address of 22 breaks the enforced policy. The reader found that the home page was not measured and that a limit per kind lost
  the slow values; both are repaired.
- **The drill** with both migrations in: every line and entry equal, each of 29 damages noticed.
- **Unit tests** of the whole website on the joined tree: 8,136 of 8,143 green, 6 skipped, and one that stopped at its limit of
  five seconds on a busy machine and is green by itself.
- **The joined tree with real accounts and the switch on:** the sizes within their budgets, and green: the loading times, the
  counter, the prepared pages, the test in which the second step is a must, and the upkeep with real files.
  With faults put between the site and Storage: an upkeep that runs while a page is made leaves the new page its pictures, a
  deletion that Storage never answers ends after 30 seconds and its folder waits for the next run, and a file Storage refuses to
  give up keeps its entry and its link.
- **The states of a prepared page** that did not go as it should: looked at in pictures of a phone, in English and Arabic.

**Not run:** the whole browser suites on the joined tree (only the specs of the screens it changes), Safari and Firefox, a look
at the Arabic by a person who reads it every day, and everything on the hosted project.
