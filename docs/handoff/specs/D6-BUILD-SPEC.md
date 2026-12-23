# D6 — team console: build contract

Written on branch `work/d3` (B8, D2 and D3 in it), read in the worktree `spec456/tree`. Paths without a prefix are under
`apps/web/src/features/admin/`; `web/` is `apps/web/src/`, `e2e/` is `apps/web/e2e/`. Programme: `docs/PROGRAMME.md:1581-1614`.
Every line number below was read in that tree (`15b7a677`); if the branch has moved, find the named function, not the number.
D4 and D5 are built at the same time on branches of their own: section 12 names every file two phases touch.

## 1. Goal

A console that never shows a failure as a fact, whose navigation says what is behind it, and which keeps your place.
It stays teal and light/dark (never `data-console`), and it works on a database that has not run the newest migrations.

| Ships now, no answer needed | Waits for the owner (section 10) |
|---|---|
| "Diese Ansicht ließ sich nicht laden" + "Neu laden" wherever a read fails; skeletons while loading | phone tabs Overview · Customers · Inbox · More |
| "Vorbereitete Seiten" instead of "Creator"; Vorlagen reached from there; ⌘K; one account button with light/dark | an invitation stored for somebody without an account |
| no money figures where Linkyo takes no payments; "Braucht Aufmerksamkeit" lists only what waits | the migration of section 7 on the live database |
| filters, tabs and page in the address; Back brings them back | |
| a role change is confirmed with what the person gains and loses | |
| the whole activity log: search, eight filters, "Mehr laden" | |

## 2. What is there today

### Already done: drop it

| Programme item | Where it is done |
|---|---|
| 4, kit `Tabs` for panel switches | customer `customer-detail-screen.tsx:409-428`, reports `reports-screen.tsx:472`, referrals `referrals-screen.tsx:372`, orders and prepared page (D2); keyboard, axe, forced colours, reduced motion in `e2e/console-tabs-app.spec.ts` |
| 6, step-up on a role change | `actions.ts:221-225` through `ok()` `:40-46`; `e2e/team-mfa-global-app.spec.ts:118` |
| 3, System card first for owners | `overview-screen.tsx:200` |
| 1, for orders, contracts, bookings, System card, browser errors, queues | `orders/load.tsx:12-67` and its eight uses; `queues.tsx:77,90` |
| 1, "keep the shown team when the network blinks" | `live.ts:113,118`, `live.test.ts:112-135` (only once something was shown) |
| 5, reading `?status=`, `?filter=` once on entry | `customers-list-screen.tsx:113`, `security-screen.tsx:169`, `subscriptions-screen.tsx:47` |
| 8, password button only on the team's way to `/login` | `web/features/account/auth/login-form.tsx:162` (D3) |

### Still wrong

| # | Defect | Place |
|---|---|---|
| 1 | A failed `admin_me` on the first read says "Kein Zugang zum Teambereich" | `live.ts:119` → `session.tsx:77` |
| 2 | A read that rejects (`getSession()`, a broken answer) is an unhandled rejection; the splash stays for ever. A lost network does not reject, the database client answers it as an `error`, so offline ends as defect 1 | `live.ts:49-57`, `:63`; `session.tsx:74` |
| 3 | A failed `admin_team` / `admin_activity` reads as "0 Mitglieder" / "Noch keine Einträge" | `live.ts:126-131`, `team-screen.tsx:60`, `activity-screen.tsx:89` |
| 4 | A failed `admin_customers` reads as 0 customers, no trial ending, nobody suspended, €0; a failed `admin_me` as "not for your role"; a failed `admin_blocked_ips` as 0 blocked; a failed `admin_page_stats` as "not measured" | `live-customers.ts:54`, `:45`, `:62`, `:55` |
| 5 | Nothing at all on the screen while customers load | `overview-screen.tsx:207`, `security-screen.tsx:223`, `subscriptions-screen.tsx:61`, `analytics-screen.tsx:51`, `customer-detail-screen.tsx:109` |
| 6 | A customer who could not be read is "Kunde nicht gefunden" | `customer-detail-screen.tsx:110` |
| 7 | "Verifizierung (0)" while loading and after a failure; the year's figures vanish on a failure; "nothing to hide" after a failed read of the blocks | `referrals-screen.tsx:377-378`; `reports-screen.tsx:412`, `:162-163` |
| 8 | "Noch keine vorbereiteten Seiten" and "Seite nicht gefunden" although the server's list failed | `creators-screen.tsx:145-151`, `creator-screen.tsx:92`, `preview-screen.tsx:32` |
| 9 | A page address looked up before the customers are there: "unknown account" | `bookings/bookings-screen.tsx:109-111` |
| 10 | Order queues say `off` while loading, so nothing waits | `queues.tsx:54` |
| 11 | `/admin/security`, `/admin/subscriptions`, `/admin/analytics` typed by a role without the right show zeros | no `can()` guard in the three screens |
| 12 | €0 tiles, MRR chart and "Abos" on production, which takes no payments | `overview-screen.tsx:234-277`, `:355`, `shell.tsx:48` |
| 13 | Eight attention rows, most of them "0" | `overview-screen.tsx:294-347` |
| 14 | Filters, page, tab lost on Back | `customers-list-screen.tsx:114-121`, `customer-detail-screen.tsx:100,353`, `reports-screen.tsx:444`, `referrals-screen.tsx:277`, `security-screen.tsx:169-170`, `subscriptions-screen.tsx:47`, `activity-screen.tsx:68` |
| 15 | A role changes with one touch of a list; the add sheet asks for a name nobody stores | `team-screen.tsx:107-116`; `:329` and `actions.ts:212-219` |
| 16 | The log ends after 300 entries and says "500"; four filters, no search | `live.ts:128`, `activity-screen.tsx:86,98` |
| 17 | The bar has four fixed columns; an editor sees three items | `shell.tsx:379` |
| 18 | The person stands twice in the sidebar, the way to the dashboard twice | `shell.tsx:300-306`, `:332-348`, `:196-202` |
| 19 | 101st subscription silently missing | `subscriptions-screen.tsx:165` |
| 20 | Clock times without their time zone | `format.ts:40` |

## 3. Builders, order, files

```
ground ∥ log   →   frame ∥ lists ∥ team   →   close
```

One package is one branch, one commit series, one merge. Packages joined by `∥` share no file except the three message files, where each
owns whole namespaces. After a merge conflict in a message file: take the other side, put your namespace in again.

| Package | Builds | Owns while it runs |
|---|---|---|
| **ground** | section 4 | `live.ts`, `live.test.ts`, `live-customers.ts`, `session.tsx`, `session.test.tsx` (new), `customers/data.ts`, `customers/gate.tsx` + `gate.test.tsx` (new), `orders/load.tsx`, `queues.tsx`, `format.ts`, `format.test.ts` (new), `money-shown.ts` (new), `hidden-screen.tsx` (new), `url-state.ts` + `url-state.test.ts` (new), `filter-segments.tsx` (new). Words: `admin.customers.{stale,viewsFailed}`, `admin.shell.hiddenLead` |
| **log** | section 7 | `supabase/migrations/20261228100000_activity_pages.sql`, `supabase/tests/activity_page.test.sql`, `web/lib/supabase/database.types.ts`, `types.ts` (one field), `activity/groups.ts`, `activity/read.ts`, `activity/use-activity.ts` with a test each (new), `docs/SUPABASE_SETUP.md`; in `admin-hosted-app` and `admin-orders-phone-app` only the function that answers for the database (section 11) |
| **frame** | section 5 | `shell.tsx`, `palette.tsx` (new), `overview-screen.tsx`, `overview-screen.test.tsx` (new), `creators-screen.tsx`, `creator-screen.tsx`, `preview-screen.tsx`, `templates-screen.tsx`, `data.ts`, `web/components/theme-switch.tsx`, `web/features/app/command-palette.tsx`, `web/features/app/return-focus.ts` (new). Words: `admin.nav`, `admin.shell`, `admin.overview`, `admin.creators`, `admin.creator`, `admin.preview`, `admin.meta`. Specs: `admin.spec`, `admin-phone-app`, `ui-fixes-app`, `admin-orders-phone-app` |
| **lists** | section 6 | `customers-list-screen.tsx`, `customer-detail-screen.tsx`, `security-screen.tsx`, `subscriptions-screen.tsx`, `analytics-screen.tsx`, `reports-screen.tsx`, `referrals-screen.tsx`, `bookings/bookings-screen.tsx`, `reports-screen.test.tsx`, `customer-detail-screen.test.tsx` (both new), `web/features/moderation/team.ts`, `web/features/referrals/team.ts`, the `page.tsx` of `customers/[id]`, `reports`, `referrals` (`web/app/[locale]/admin/(shell)/`). Words: `admin.customers`, `admin.customer`, `admin.subscriptions`, `admin.analytics`, `admin.reports`, `admin.referrals`. Specs: `admin-place-app` (new), `admin-failures-app` (new, stub), `admin-hosted-app` |
| **team** | section 8 | `team-screen.tsx`, `team-screen.test.tsx` (new), `role-change.ts` + test (new), `activity-screen.tsx`, `web/app/[locale]/admin/(shell)/activity/page.tsx` (`<Suspense>` as in `customers/page.tsx`), `web/features/account/auth/login-form.tsx`. Words: `admin.team`, `admin.activity`, `auth.login`. Specs: `admin-team-app` (new), `admin-team-failures-app` (new, stub), `team-mfa-global-app` |
| **close** (builder of ground) | the log leaves `live.ts` (section 4.1, last point); section 11 | `live.ts`, `live.test.ts`, `session.tsx`, ADR, skill, `docs/PROGRAMME.md` |

Why the log leaves `live.ts` last: overview, customer and activity screens read it from there until frame, lists and team are in. Every merge in between works.
**A package's specs open only screens that this package or ground builds**, so each branch can be green on its own: what the Overview shows when customers fail is frame's unit test, the Activity and Team screens belong to team's specs.

Not touched by anybody: `packages/ui` (its palette, dialog, tabs, tiles and segments already do what is needed), everything named chili* or atelier, `NEXT_PUBLIC_BOOKINGS`, `web/features/legal`.

## 4. Package "ground"

### 4.1 `live.ts`: failed is a state of its own

- `LiveTeam` gets `| { status: "failed" }` and, in `ready`, `membersFailed: boolean`. One constant `const FAILED: LiveTeam = { status: "failed" }` (the same object, so `refreshLive()` still answers false when nothing changed).
- The whole load (`:108-149`) stands in `try { … } catch { return kept(account) }`. `let account: string | null | undefined` is set after `getSession()`.
  `kept(account)` = `shown.status === "ready" && (account === undefined || shown.account === account) ? shown : FAILED`.
- `unread` (`:113`) → `kept(undefined)`. `error` of `admin_me` (`:118-119`) → `kept(account)`. `{ status: "none" }` **only** when `admin_me` answered null without an error.
- `admin_team` answers an error → still `ready` (the System card and the queues must stay reachable), `members` = those shown before for the same account, else `[]`, and `membersFailed: true`. `me.name` falls back to the e-mail address as today (`:136`). Section 8.1 says what the Team screen shows in either case.
- Not in the store itself: `liveStore` (`:40-79`) stays as it is; both loads now never reject.
- `useOnTeam` (`:174`) stays: only `ready` shows the way into the console.
- **In "close":** the `admin_activity` call (`:128`) and `activity` leave `LiveTeam`; `session.tsx:83-88` keeps only this browser's `page.*` and `invite.*`. A team member's dashboard then no longer downloads 300 log entries on every load.

### 4.2 `live-customers.ts`

`LiveCustomers` gets `failed: boolean`, `viewsFailed: boolean`, `account: string | null`. The load takes `shown` and reads `getSession()` first, everything in `try/catch`. `account` is set **only** where `admin_customers` answered with a list; the answers without that call (second step missing, withheld, nobody on the team) leave it null. So an empty answer is never kept later as "the figures from before".

| What happens | Result |
|---|---|
| session unreadable, `admin_me` or `admin_customers` answers an error, `admin_customers` answers no list, anything throws; `admin_blocked_ips` answers an error with a code other than `42501` | `shown.account` is this account: `{ ...shown, failed: true }` (`ready` stays true, the figures and their `now` stay); else `{ ...NO_CUSTOMERS, failed: true }` (`ready: false`, `now: 0`) |
| `admin_blocked_ips` with `42501` | as today: the role may not see them, `[]` |
| `admin_page_stats` with `missingFunction(error)` (`billing.ts:175`), or null without an error | as today: not measured |
| `admin_page_stats` with any other error | everything else shown; `viewsMeasured: false`, `pageViews: null`, `viewsFailed: true`. Earlier view numbers are not kept: they would stand there without a word |
| `me.data` null, or withheld by role | as today (`:44-46`) |

`access.withheld` never comes from an error any more. **While `ready` is false `now` is 0: nothing outside the customers' gate may take its time from `useCustomers()`** (section 5.4). Keep the literal `viewsMeasured: counted` (`console-controls.test.ts:48`). `customers/data.ts`: the demo answers `failed: false, viewsFailed: false`; the live one passes them through.

### 4.3 The gate (`session.tsx`)

- `team.status === "failed"` → `<TeamFailed />`: `GateCard id={id} icon={icons.error} title={tCrash("title")} lead={tCrash("body")}` (words `app.crash.*`, there in all languages). In it a `div data-load-failed className="flex flex-wrap gap-2"` with a primary `Button size="lg" icon={icons.refresh} loading={busy}` "Neu laden" (`app.crash.retry`, `useRefresh()` of 4.4) and a ghost `Button asChild size="lg"` around the link `/app` (`admin.gate.backToApp`).
  The heading takes the focus when the card appears, with the three lines of `useCardFocus` (`mfa/gate.tsx:68-75`), as every card in front of the console: no `role="alert"` on top of it. A second failure leaves the card as it is and the focus on the button.
- The splash can no longer hang on another account's answer (`:76`): the effect (`:71-73`) notes `tried = account.id` when `refreshLive()` is done; `team.account !== account.id` shows the splash only until then, afterwards `<TeamFailed />`.
- `AdminValue` gets `membersFailed: boolean` (demo: false).

### 4.4 One gate for everything that reads customers: `customers/gate.tsx`

```tsx
export function useRefresh(): { busy: boolean; refresh: () => Promise<void> }   // refreshLive() with its busy state, for every "Neu laden" of the real console
export function CustomersGate({ ready, failed, skeleton, children }: { ready: boolean; failed: boolean; skeleton: ReactNode; children: () => ReactNode })
export function KpiSkeleton({ labels, className }: { labels: readonly ReactNode[]; className: string })
```

| State | Shows |
|---|---|
| `!ready`, not failed, or failed and a retry is running | `skeleton` |
| `!ready && failed` | `<LoadFailed onRetry={refresh} />` |
| `ready && failed` | `<LoadFailed title={t("stale")} busy={busy} onRetry={refresh} />` (`admin.customers.stale`) above `children()` |
| `ready` | `children()` |

- `ready` and `failed` come in as props: the screen calls `useCustomers()` once. A role whose figures are withheld never gets here: the screen shows `FiguresWithheld` before it.
- `KpiSkeleton`: `<dl data-kpis-loading aria-busy className={className}>` with `<KpiTile label value="" loading />` per label, and `<p role="status" className="sr-only">` "Lädt …" (`admin.customer.loading`) before it. Never `data-kpis` on it: eight specs wait for that attribute as "the figures are there". Skeletons do not move under reduced motion (the kit's `Skeleton`).
- `orders/load.tsx`: `LoadFailed` gets `title?: string | undefined` (default as today) and `busy?: boolean | undefined`. Without `busy` the pressed button is gone at once (a skeleton takes its place), so `LoadFailed` first puts the focus on the page: `document.getElementById("main")?.focus({ preventScroll: true })` (`shell.tsx:373` has `tabIndex={-1}`); with `busy` given the button stays, `Button loading={busy}`, and so does the focus. Existing callers pass nothing new and gain the first rule.

### 4.5 Small shared parts

- `queues.tsx:54`: the first state is `{ orders: { status: "loading" }, contracts: { status: "loading" } }`; `useOrderQueues` returns `contracts: OFF` where `contractsAllowed` is false, also while loading (`:58,:65`).
- `money-shown.ts`: `export const moneyShown = paymentsEnabled || !supabaseEnabled;` with the comment "the demo keeps its sample money; real accounts only once Linkyo takes payments". Used as `moneyShown && can("billing.view")`.
- `hidden-screen.tsx`: `HiddenScreen({ title, lead }: { title: string; lead?: ReactNode })` = the card of `CustomersHidden` (`customers-list-screen.tsx:70-82`) with its button "Zur Übersicht". `title` is the section's own title ("Sicherheit"), `lead` is `admin.shell.hiddenLead` unless given. In "lists", `CustomersHidden` and the block in `reports-screen.tsx:450-461` become calls to it with the words they have today.
- `format.ts:40`: `dateTime` adds `timeZoneName: "short"` ("23. Dez. 2026, 14:05 MEZ", "Dec 23, 2026, 02:05 PM GMT+1", "23 ديسمبر 2026، 02:05 م غرينتش+1"). `date` stays: a day needs no zone. Test with `process.env.TZ = "Europe/Berlin"` in the three languages.
- `filter-segments.tsx`: `FilterSegments<T>(props: SegmentedProps<T>)` = `Segmented` with `cn("justify-self-start", touchSegmented, className)` in a `div ref` (`className="grid min-w-0 grid-cols-1"`). A layout effect on `value` brings the chosen segment into view: `const track = ref.querySelector("[role=radiogroup], [role=group]")`, `const on = track.querySelector("[aria-checked=true]")`, then add to `track.scrollLeft` the difference of the two `getBoundingClientRect()` left (or right) edges. No `scrollIntoView` (it would move the page), no animation; rectangles make it right in Arabic too.

### 4.6 `url-state.ts`: the address is the state

```ts
/** Methods, not arrow properties: only so does a `Field<"open" | "decided">` fit into a record of `Field<unknown>` (strictFunctionTypes). */
export interface Field<T> { read(raw: string | null): T; write(value: T): string | null }          // null: not in the address
export const oneOf = <const V extends string>(values: readonly V[], fallback: NoInfer<V>): Field<V>; // unknown → fallback; fallback is not written
export const someOf = <const V extends string>(values: readonly V[]): Field<readonly V[]>;          // "free,pro", in the order of `values`; [] is not written
export const countryCode: Field<string>;                                                           // /^[A-Z]{2}$/, else ""
export const pageNumber: Field<number>;                                                             // ?page=2 is index 1; index 0 is not written; 2–9999
export type Values<F extends Record<string, Field<unknown>>> = { [K in keyof F]: ReturnType<F[K]["read"]> };
export function useUrlState<F extends Record<string, Field<unknown>>>(fields: F): [Values<F>, (patch: Partial<Values<F>>) => void];
export function useSearchText(): [string, (text: string) => void];
export function rememberSearch(path: string, text: string): void;
export function lastAddress(path: string): string;                                                  // path + the query it was left with
```

- **Read** with `useSearchParams()`. **Write** onto a fresh `new URLSearchParams(window.location.search)`, then `window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname)`. The state must be `null` and it must not be `router.replace`: the reason stands in `web/features/app/jump.ts:26-30` (Next 16 ignores its own markers; `router.replace` asks the server again).
- The new value is on screen a moment later, not in the same frame: Next hands it to `useSearchParams` in a transition (`next/dist/client/components/app-router.js`, `applyUrlFromHistoryPushReplace`). Whatever depends on the changed screen (focus, scrolling) waits in an effect on the value, never in one `requestAnimationFrame`.
- A replace adds no history entry: Back leaves the screen, as today. Browser Back to a list brings its address, so its filters and page.
- `fields` is a constant of the module. A page number past the end is shown as the last page, not corrected in the address.
- **What somebody typed never goes into the address** (names, e-mail and IP addresses would land in histories and server logs). The address carries `q=1`; the text lives in a `Map` of the module per path (`usePathname()` of `@/i18n/navigation`, so without the language), with a tiny store (`useSyncExternalStore`). `setText` writes the store first, then `q` ("1" or nothing) and leaves `page` out of the address.
  `useSearchText()` clears the path's text in a layout effect on entry and whenever `q` of `useSearchParams()` changes, if `window.location.search` has no `q=1`: so the navigation's link opens a fresh list (also when pressed on the list itself) and Back a searched one (Next writes the address in an insertion effect of the same commit, so a layout effect already reads the new one). A reload keeps filters and page and forgets the text; `q=1` without a text counts as no search and is taken out of the address. Sign-out clears the map: `withTeam({ refresh: () => Promise.resolve(), forget })` (`live.ts:93`; the demo has no such moment and keeps the text until the tab is loaded again).
- `useUrlState` also keeps `window.location.search` per path in module memory after every write and on entry, for `lastAddress()`; `forget` clears it too.
- Screens that read the address need `<Suspense>` in their `page.tsx`, as `customers/page.tsx` has.

The web's unit tests run in Node without a DOM (`apps/web/vitest.config.ts`): the fields, the query a patch gives (`nextQuery(search, fields, patch)`, exported for the test) and the text store are plain functions with unit tests, the hooks are proven by `admin-place-app`. Unit tests: every field reads rubbish as its fallback and writes nothing for it; a round trip for each; a patch keeps the parameters it does not know; `q` is `1` and never the text; sign-out empties both maps.

## 5. Package "frame"

### 5.1 Navigation (`shell.tsx`)

- `GROUPS` (`:36-64`): `creators` is called "Vorbereitete Seiten"; the `templates` entry (`:57`) goes; `subscriptions` (`:48`) only with `moneyShown`. `isActive` (`:68`): on `/admin/templates` the entry `/admin/creators` is the current one, in the sidebar and in the bar.
- `/admin/templates` stays (addresses, `web/features/errors/client-error/shape.ts:34`, specs). It is reached from the prepared pages by a ghost button "Vorlagen ansehen" (`icons.templates`) beside "Neue Seite", and `TemplatesScreen` gets `back={{ href: "/admin/creators", label: tNav("creators") }}`.
- Tab bar (`:379`): `grid h-16 max-w-prose auto-cols-fr grid-flow-col` instead of `grid-cols-4`, so three items fill the row. `PHONE_TABS` stays `overview, customers, creators` (question 1).
- The tab's visible word is short: `<span aria-hidden>{tNav("creatorsShort")}</span><span className="sr-only">{tNav("creators")}</span>`. The name "Vorbereitete Seiten" contains the visible "Seiten" (WCAG 2.5.3) in all three languages, and a tab is 80 px wide at 320.

### 5.2 One account button

- Sidebar: the person block (`:300-306`) and the link to the dashboard (`:332-335`) go. The button at the foot (`:336-348`) becomes: `Avatar size="sm"`, then `<span className="sr-only">{t("account")}: </span><bdi>{me.name}</bdi>` (`truncate text-small font-medium`), under it `<RoleBadge role={role} />`. Its name still starts with "Konto" / "Account": five specs find it by that (`admin.spec.ts:50,99,363`, `admin-phone-app:184`, `admin-system-app:79`, `admin-hosted-app:201`, `admin-bookings-app:61`) and stay unchanged there.
- Phone header (`:353-371`): the `RoleBadge` leaves the bar; between logo and avatar stands the search button (5.3). While an owner looks as another role, the strip under the header still says so.
- Menu (`:175-213`), in this order: name and e-mail with `RoleBadge` on a line of its own; line; "Zum Creator-Dashboard"; line; **Darstellung**: `DropdownMenu.Label` with `common.theme.label`, then a `RadioGroup` of Hell / Dunkel / Automatisch built exactly like `ViewAsItems` (`:155-170`: check glyph and semibold), each with its glyph at the end; `onSelect={(event) => event.preventDefault()}` keeps the menu open so the change is seen; "Ansehen als" for owners; line; "Abmelden".
- Not a `Segmented` in the menu: a radio group inside `role=menu` that is not a menu item cannot be reached with the arrow keys.
- `web/components/theme-switch.tsx`: export `useThemeChoice(): [Choice, (choice: Choice) => void]` and `THEME_CHOICES` (today private, `:11-50`); `ThemeSwitch` uses them. No second place that writes the theme.
- Content (`:187`, and the "More" menu `:426`) gets `max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto overscroll-contain`: at 320 × 568 every entry can be reached.

### 5.3 ⌘K (`palette.tsx`)

- The kit's `CommandPalette`, loaded with `next/dynamic` (`ssr: false`) the first time it opens, then kept in `Frame` with `open` true or false (as `web/features/app/shell.tsx:673`), so that its own effects outlive a close. In `Frame` (`shell.tsx:265`): `const [palette, setPalette] = useState(false)`, a key listener as `usePaletteKeys` (`web/features/app/shell.tsx:59-80`) without the "?" part: `isPaletteKey`, `openDialog` from `web/features/app/keys.ts`. Over another dialog it does nothing.
- Opened by ⌘K / Ctrl+K; a sidebar button above the navigation (`flex h-control-md items-center gap-3 rounded-sm border border-line-strong bg-surface px-3 text-small text-fg-secondary transition-colors duration-micro hover:bg-hover hover:text-fg focus-visible:focus-ring`, search glyph, "Suchen", `Kbd` with the shortcut at the end, `aria-haspopup="dialog"`); on phones a 44 px glyph button as in `web/features/app/shell.tsx:588-596`.
- Commands: exactly the navigation entries this member sees now (same `shown()` filter, so rights, payments, bookings and an old database are respected), with their glyph, under `app.palette.groups.screens`; then "Vorlagen" and "Zum Creator-Dashboard". Extra words to find them by: section 9. Words for opening, naming, "Nichts gefunden." and the count: `app.palette.*`, they are in the console's messages already.
- **No customers in it.** The kit lists every command for an empty query, and names would be on screen unasked; the customer search is one step away.
- Focus returns to where it was: `useReturnFocus` moves with its comment, word for word, from `web/features/app/command-palette.tsx:25-57` to `web/features/app/return-focus.ts`; both palettes import it (section 12: D5 edits other lines of that file).
- After a command has navigated, the focus goes to `#main` in the frame, as the pressed row is gone: the palette's `onSelect` runs `router.push(href)`, and the effect on `pathname` in `palette.tsx` focuses `document.getElementById("main")` once, only for a move that came from the palette (a ref).

### 5.4 Overview (`overview-screen.tsx`)

Order: System card (owner) → figures → "Braucht Aufmerksamkeit" + sign-ups → charts → newest customers + team work → browser errors.

```ts
const { customers, now, ready, failed, … } = useCustomers();   // `now` only for what is drawn from customers
const clock = useNow();                                        // "@/features/directions/poster/live", as queues.tsx:86; null on the server
const money = moneyShown && can("billing.view");
const figures = ready && !withheld(role);                      // customers' numbers may be drawn
```

- `money` replaces `can("billing.view")` at `:88, :217, :234, :331, :355`, not at `:337` (trials, below). `lead` without "Umsatz" (`leadPlain`) when `!money`.
- **Time.** Orders due (`:143`) and the team-work list (`:179`) take `clock`, never the customers' `now`: that is 0 while customers load or have failed, and an overdue order would count as 0. `useOrderMoney(…, now)` (`:88`) stays: it starts its clock itself when it gets 0 (`orders/money.ts`), and its tile is only drawn with the figures.
- **Figures** (range segments and `dl data-kpis`): `ready && withheld(role)` → `FiguresWithheld` as today; else `<CustomersGate skeleton={<KpiSkeleton … />}>` with the labels this role gets. This is the one place on the page with a skeleton block, a retry block or the note `stale` for customers; no other panel repeats them.
- The views tile (`:285-289`) stands there with `viewsMeasured || viewsFailed`; with `viewsFailed` its value is "–" and its footer `admin.customers.viewsFailed`. "Noch nicht gemessen" (`kpi.viewsNotMeasured`) is no longer shown here and goes from the three files.
- Columns follow the count of the tiles that are drawn: `tiles % 3 === 0 ? "lg:grid-cols-3" : "lg:grid-cols-4"` (demo owner 9, production owner 3 or 4, with payments 8 or 9), and `max-lg:[&>*:last-child:nth-child(odd)]:col-span-2`, so no hole on a phone. The skeleton uses the same class.
- **"Braucht Aufmerksamkeit" leaves the gate**: orders, withdrawals and reports have deadlines and are read apart from the customers. One array `{ key, icon, label, value: number | "loading" | "failed", href, tone }`, in today's order, glyphs and words:

| Row | In the array when | Value |
|---|---|---|
| reports, contracts, verifications | the queue is not `off` | the queue's count, `"loading"`, `"failed"` |
| orders due | the queue is not `off` | `dueOrders(list, new Date(clock)).length`; `clock === null` → `"loading"` |
| **customers** | `failed && can("customers.view")` | `"failed"`, also when earlier figures stand above; `icons.customers`, `admin.nav.customers`, `/admin/customers` |
| payment failed | `money && figures` | the number |
| unusual sign-ins | `can("security.view") && figures` | the number |
| trials ending | `can("billing.view") && figures`: the team gives trials by hand without payments too (`billing.ts:115-123`) | the number; `href` is `/admin/subscriptions?status=trialing` with `moneyShown`, else `/admin/customers?status=trialing` (that screen's own filter, there today) |
| suspended | `can("customers.view") && figures` | the number |

  - drawn: `value > 0` or `"failed"`. A failed row shows "–" and says "nicht geladen" (`queueFailed`, `<span className="text-caption text-fg-secondary">` before the dash), tone `neutral`.
  - something is still loading (a queue, or the customers while `can("customers.view") && !ready && !failed`) and no row is drawn yet: two `Skeleton className="h-control-md rounded-md"`; `aria-busy` on the list as long as anything loads.
  - everything known, nothing failed, no row: `<p className="flex items-center gap-2 text-small text-fg-secondary">` with `icons.success` and "Gerade wartet nichts auf dich." Never while something loads or has failed.
  - a role for which no row can ever stand there (every queue `off` and no `customers.view`: an editor without payments) has no such panel. On a database where figures are withheld, the panel holds the queue rows the role's rights allow and no customers' row.
  - the list keeps `data-needs-look`.
- **The other panels made of customers** (sign-ups, revenue chart, countries, devices, newest customers) are drawn from customers only when `figures`:

| | loading | failed without earlier figures, or withheld | `figures` |
|---|---|---|---|
| attention + sign-ups (`lg:grid-cols-3`) | attention `lg:col-span-1`; sign-ups `lg:col-span-2` with its title and one `Skeleton className="h-(--container-menu) rounded-sm"` (the chart's height, `charts.tsx:104`) | attention alone, `lg:col-span-3` | as today; without the attention panel sign-ups take `lg:col-span-3` |
| charts | left out | left out | `lg:grid-cols-4` with `money`, else `lg:grid-cols-2`: only countries and devices are left |
| newest + team work (`lg:grid-cols-2`) | newest (only `can("customers.view")`) with its title and five `Skeleton className="h-control-lg rounded-md"`; team work beside it | team work alone, over the whole width | as today; team work alone where the role sees no customers |
| `DemoNote` | left out | left out | as today |

- Team work: `latest` (`:149`) comes from `useActivity({ rows: 4 })` (section 7.3): three `Skeleton` lines, `LoadFailed`, "Noch nichts passiert." only for an empty answer. Under the three counts one caption: "Entwürfe und Freigaben: nur die auf diesem Gerät."

### 5.5 Prepared pages

The programme wants the title "Entwürfe auf diesem Gerät"; the list also holds the published pages from the server. So the screen is called what the navigation calls it, and the programme's words name the part they are true for.

- `creators-screen.tsx`: `h1` and `aria-label` "Vorbereitete Seiten". `visible` splits in two `section`s with `h2 className="text-title"`: **"Entwürfe auf diesem Gerät"** (`row.draft`), with the sentence that nobody else sees them, and **"Veröffentlichte Seiten"** (the rest). A section without rows under the chosen filter is left out.
- `usePublished` (`data.ts:25-44`) gets `reload()`: a version in the effect's list and beside `token` in the state, so a retry is `loading` at once (demo and real). `error` → in place of the second section `LoadFailed title={t("publishedError")}`; `emptyTitle` and `noMatch` only when `published.status === "ready"`; `loading` → the two skeletons (`:141-144`) under the second heading, drafts already shown. Counts of "Alle" and "Veröffentlicht" (`:130-134`) only when `ready` (leave `count` out, never 0).
- **"Neue Seite" (both buttons, `:115` and `:155`) is `disabled` until `published.status === "ready"`.** The sheet checks "schon vergeben" against the rows (`taken={rows}`, `:168`), and before that they hold this device's drafts alone: it would call an address free that is taken. After a failure `LoadFailed` with its "Neu laden" on the same screen says why; no sentence of its own.
- `creator-screen.tsx`: before the "nicht gefunden" of `:92`, `published.status === "error"` → `<Screen title={tNav("creators")}><BackLink /><LoadFailed onRetry={published.reload} /></Screen>`. `preview-screen.tsx:32`: on `error` `LoadFailed` in the same `p-8` box.
- The phone tab stays (question 1).

## 6. Package "lists"

| Screen | Build |
|---|---|
| **Customers** | Fields: `plan` someOf, `status` someOf, `country`, `sort` oneOf(newest), `page`; text by `useSearchText()`. `/admin/customers?plan=pro&status=past_due,suspended&country=DE&sort=lastSeen&page=2&q=1`. `changed()` (`:155-160`) becomes `set({ …, page: 0 })`; "Umsatz" as an order and the MRR column (`:297`) only with `moneyShown && can("billing.view")`; an order that is not offered reads as `newest`. The views column (`:296`) with `viewsMeasured \|\| viewsFailed`: after a failure every row shows "–" and `admin.customers.viewsFailed` stands once above the list, as a `p className="text-small text-fg-secondary"` under the count line; "Aufrufe" is then no order (`viewsMeasured` alone, as today). The search band stays on screen in every state; below it the gate with `DataList loading loadingRows={5}` as its skeleton; the count line stays empty until `ready`; "Kein Kunde passt …" only when `ready`. Export `disabled={!ready \|\| failed \|\| !filtered.length}` |
| **One customer** | `tab` oneOf the six, a tab this role has not reads as `overview`. `back.href` and the button of "nicht gefunden" = `lastAddress("/admin/customers")`. Not `ready`, or `failed` and this customer is not among the earlier ones: `Screen title={failed ? t("loadFailedTitle") : t("loading")}` with `back` and the gate (`ready={false}`), whose skeleton is three `Skeleton className="h-control-xl rounded-lg"` in a `div aria-busy`. `failed` with the customer among the earlier ones: the page as today under the gate's note `stale`. "Kunde nicht gefunden" only when `ready && !failed`. Views and clicks (`:482-483`): `viewsFailed` → "Aufrufe ließen sich nicht laden". The `Abo` tab stays without payments: the team gives Pro there by hand; its monthly revenue (`facts.mrr`, `:503`) is left out without `moneyShown`. Sign-in time (`:623`): `sm:whitespace-nowrap` (longer now). `InvitesTab` (`:869-876`): `LoadFailed onRetry={program.reload}` |
| **Its history** (`:278-282`, `:701-719`) | `useActivity({ about: { id, username }, kinds: customer, referral, reward, verification, moderation, report, booking; rows: 50 })`, read again when `now` of the customers changes (every action reloads them, `actions.ts:44`; the demo's entries are live by themselves). Three skeleton lines; `LoadFailed`; empty: "Das Team hat noch nichts geändert.", on an old database with more than 300 entries "In den letzten 300 Einträgen …". `next` present: link "Ältere Einträge im Verlauf" to `/admin/activity?q=1` with `onClick={() => rememberSearch("/admin/activity", customer.username)}`. An action without a `historyLine` uses the log's own sentence (`t.has`) |
| **Security** | `HiddenScreen` without `security.view`. Fields `filter` oneOf(all), `page`. Gate with four labels; the log's skeleton is `DataList loading`. `FilterSegments`. **`showBlocked()`** (`:182-191`): the new filter is drawn a moment after `set()` (4.6), so its `requestAnimationFrame` goes. The press notes `pendingFocus.current = true` and calls `set({ filter: "blocked", page: 0 })`; an effect on `filter` does what the frame did (scroll the section into view, focus `[role=radio][aria-checked=true]`) when `pendingFocus.current && filter === "blocked"`, then clears the note. If the filter is "blocked" already, nothing changes on screen and the press does it at once. `admin-phone-app.spec.ts:134-137` proves it and stays unchanged |
| **Subscriptions** | `HiddenScreen` without `billing.view`; without `moneyShown` `HiddenScreen lead={t.rich("noPayments", { bdi })}`. Field `status` oneOf(all), `page`; 25 per page with the customers' pager instead of `slice(0, 100)`; `FilterSegments`; gate |
| **Analytics** | `HiddenScreen` without `analytics.view`; gate; `viewsFailed` → footer "Aufrufe ließen sich nicht laden" instead of "Noch nicht gemessen" (`:46`, `:59-62`, `:93`) |
| **Reports** | `tab` oneOf(open, decided). `LoadFailed title={t("loadFailed")}` instead of the block at `:488-497`; key `retry` goes. In `web/features/moderation/team.ts` `useYearCounts` (`:161-164`) and `useModerationTarget` (`:124-132`) also return `reload`, and `reload` of its `useLoad` (`:92`) turns `error` into `loading` at once, so a press is seen. Year panel (`:408-435`): `loading` its title and two skeleton lines, `error` its title and `LoadFailed`, `unavailable` nothing; the title's year is `counts?.year ?? new Date().getFullYear()`, because the counts are missing exactly then. The dialog shows `LoadFailed` on `error`, "nothing to hide" only on `ready`; the decision cannot be sent meanwhile (`valid` needs `block`) |
| **Referrals** | `tab` oneOf(verifications, held). Tabs with `count` and `formatCount`, only when `ready`; words without "({count})"; the list's `aria-label` (`:416`) is the word alone. `LoadFailed onRetry={referrals.reload}` instead of `:388-392`; `useLive` in `web/features/referrals/team.ts:67-91` gets the same `reload` as above (`error` → `loading` at once) |
| **Bookings lookup** (`bookings/bookings-screen.tsx:109-111`) | not `ready` or `failed` (real accounts only, the demo is always ready): `await refreshLive()` (`live.ts:162`) with the button's `busy`, then look in `liveCustomers()` (`live-customers.ts:74`); still not → the existing word `errors.failed`, never "unknown" |

Order screens keep their `router.replace`; they are right today.

`page.tsx` of `customers/[id]`, `reports`, `referrals` (in `web/app/[locale]/admin/(shell)/`): wrap the screen in `<Suspense>` with the comment of `customers/page.tsx`; customers, security and subscriptions have it.

## 7. Package "log": the whole activity log

### 7.1 The migration `supabase/migrations/20261228100000_activity_pages.sql`

Additive: one new function. A new name, not a second `admin_activity`: with both, `admin_activity()` would be ambiguous (`supabase/tests/team_mfa.test.sql` calls every `admin_%` function).
Target of an entry: `target_id` is the customer's account for customer, referral, reward, verification, order, withdrawal, cancellation, moderation, report and for `booking.resend/cancel/cancel_future`; for `member.*` it is the member's own account, which is why the customer's history names its kinds.

The stamp leaves room for D4's `20261227100000_booking_opening.sql`: two files with the same number are one version to Supabase. If a branch with a later stamp is merged first, take the next free day; nothing else depends on the number.

```sql
-- The whole activity log, page by page (programme D6.7; docs/PROGRAMME.md).
--
-- New: admin_activity_page(before_id, kinds, search_text, actors, about_id, max_rows): entries of public.audit_log, newest
-- first, from `before_id` on backwards (keyset on the primary key, so a new entry never moves a page). `kinds` are LIKE
-- patterns ("customer.%"); `search_text` is looked for as plain text in what was changed and in who did it; `actors` are the
-- e-mail addresses of members whose name matches the search (the console knows the names); `about_id` is one account.
-- Entries of the bookings come only for members with bookings.view, inside the condition, as in admin_activity(integer).
-- admin_activity(integer) stays as it is: the console of before reads it, and the new one while this migration is missing.
--
-- No new index: the primary key serves the pages; a search reads backwards until its page is full. When the log passes
-- about 500,000 entries, measure and add a trigram index.
--
-- Tests: supabase/tests/activity_page.test.sql. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project
-- without the founder's go-ahead.
--
-- Rollback (the console then shows the last 300 entries again and says so):
--   drop function public.admin_activity_page(bigint, text[], text, text[], uuid, integer);

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null
    or to_regprocedure('public.has_permission(text)') is null
    or to_regclass('public.audit_log') is null then
    raise exception 'activity_pages needs 20261119100200_team.sql first';
  end if;
end;
$$;

-- ── One page of the log ─────────────────────────────────────────────────────────────────────
/**
 * {"rows": [entry, …], "next": "<id>" | null}. An entry has the keys of admin_activity(integer). `next` goes into
 * `before_id` for the page after this one; null on the last page. 1 to 100 entries.
 */
create function public.admin_activity_page(
  before_id bigint default null,
  kinds text[] default null,
  search_text text default null,
  actors text[] default null,
  about_id uuid default null,
  max_rows integer default 50
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sees_bookings boolean;
  needle text := lower(left(btrim(coalesce(search_text, '')), 80));
  wanted integer := least(greatest(coalesce(max_rows, 50), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('activity.view');
  sees_bookings := public.has_permission('bookings.view');
  with hits as (
    select l.id, l.at, l.actor, l.action, l.target, l.target_id, l.details
    from public.audit_log l
    where (before_id is null or l.id < before_id)
      and (sees_bookings or l.action not like 'booking.%')
      and (kinds is null or l.action like any (kinds[1:40]))
      and (about_id is null or l.target_id = about_id)
      and (needle = ''
        or strpos(lower(l.target), needle) > 0
        or strpos(lower(l.actor), needle) > 0
        or l.actor = any (coalesce(actors[1:40], '{}'::text[])))
    order by l.id desc
    limit wanted + 1
  ), placed as (
    select h.*, row_number() over (order by h.id desc) as place from hits h
  )
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id::text, 'at', p.at, 'actor', p.actor, 'action', p.action,
      'target', p.target, 'targetId', p.target_id, 'details', p.details
    ) order by p.id desc) filter (where p.place <= wanted), '[]'::jsonb),
    'next', case when count(*) > wanted then (min(p.id) filter (where p.place <= wanted))::text end
  ) into answer
  from placed p;
  return answer;
end;
$$;
revoke execute on function public.admin_activity_page(bigint, text[], text, text[], uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_activity_page(bigint, text[], text, text[], uuid, integer) to authenticated;
```

Types: `pnpm db:types` writes `admin_activity_page: { Args: { about_id?: string; actors?: string[]; before_id?: number; kinds?: string[]; max_rows?: number; search_text?: string }; Returns: Json }`.
`team_mfa.test.sql` needs no change: its loop finds the function by itself, and `require_permission` refuses first.

### 7.2 pgTAP: `supabase/tests/activity_page.test.sql`

Form and helpers (`pg_temp.act`, `pg_temp.error_of`) as `system_state.test.sql:1-34`, accounts `ap-owner/-admin/-editor/-viewer/-kalle@example.com`, everything in one rolled-back transaction. After the members: `delete from public.audit_log;`, then eight entries in this order:
`cust-1`…`cust-5` (`customer.note` by the owner, the even ones with `target_id` = kalle), `LY-1` (`booking.cancel`), `100%-rabatt` (`order.refund` by the admin), `Mila_Page` (`moderation.hide`).
Helper `pg_temp.targets(page jsonb) returns text[]`: the targets in the answer's order.

| # | Case | Expected |
|---|---|---|
| 1 | rights | `authenticated` may run it, `anon` and `service_role` not; security definer, stable, `search_path=""` |
| 2 | kalle (no member) | `42501 linkyo:forbidden`; owner, admin, editor, viewer answered |
| 3 | `max_rows => 3` as owner | `{Mila_Page,100%-rabatt,LY-1}`, `next` not null |
| 4 | with `before_id => next`, twice | `{cust-5,cust-4,cust-3}`, then `{cust-2,cust-1}` with `next` null; the three pages together are the eight entries, each once |
| 5 | an entry added between page 1 and 2 | page 2 unchanged |
| 6 | `max_rows` 0, null, 1000 (120 more entries under a savepoint) | 1, 50, 100 entries |
| 7 | `kinds => array['order.%','moderation.%']` | `{Mila_Page,100%-rabatt}`; `array[]::text[]` nothing |
| 8 | `search_text` `' MILA '`, `'%'`, `'_'`, `'ap-admin'` | `{Mila_Page}`, `{100%-rabatt}`, `{Mila_Page}`, `{100%-rabatt}`: signs are signs |
| 9 | `search_text => 'omar', actors => array['ap-admin@example.com']` | `{100%-rabatt}` |
| 10 | `about_id` = kalle | `{cust-4,cust-2}` |
| 11 | as editor, `max_rows => 3` | `{Mila_Page,100%-rabatt,cust-5}`: no booking, and still three |
| 12 | nothing found | `{"rows": [], "next": null}` |
| 13 | keys of an entry | equal to those of `admin_activity(1) -> 0` |
| 14 | `admin_activity(1000)` as owner | still an array of 8 |

### 7.3 The web's side

- `types.ts`: `ActivityEvent` gets `targetId?: string | null`.
- `activity/groups.ts`: `ACTIVITY_GROUPS`, one record for the database and the browser:

| Group | Patterns |
|---|---|
| `all` | none |
| `customers` | `customer.%` `ip.%` `referral.%` `reward.%` `verification.%` |
| `money` | `customer.plan` `customer.trial` `customer.cancel` `customer.resume` `customer.refund` `order.%` `withdrawal.%` `cancellation.%` |
| `pages` | `page.%` `invite.%` |
| `moderation` | `moderation.%` `report.%` |
| `bookings` | `booking.%` (only with `bookingsEnabled` and `bookings.view`) |
| `team` | `member.%` `team.setup` |
| `system` | `ai.%` `team.mfa_on` `team.mfa_off` |

  `matches(event, patterns)` reads the same patterns. Test: every key of `ACTIVITY_ICONS` is in at least one group besides `all` (a new action without a home fails).
- `activity/read.ts`: `readActivity({ before, kinds, search, actors, about, rows }): Promise<{ events; next: string | null; partial: number | null }>`. Asks `admin_activity_page`:
  - `next` leaves the database as text and goes back in as a number: `before_id: Number(before)`, only when there is a `before` (the ids of a log stay far below 2^53). `kinds`, `search_text`, `actors`, `about_id` are likewise sent only when they hold something (`exactOptionalPropertyTypes`).
  - `missingFunction(error)` → remembers it for this page load and asks `admin_activity({ max_rows: 300 })`, filters in the browser with the same rules, `next: null`, `partial: 300` only if 300 came back.
  - Any other error, a null or odd answer → throws. Search text and addresses go in the request's body, never in an address.
- **`about: { id, username }`** (one customer). The database compares `target_id` with `about.id`. In the browser, for the demo and for the 300 entries of an old database: an entry with a `targetId` compares it with `about.id`; one without (every entry of the demo, `store.ts:68-73`, records only the name, `actions.ts:50`) compares `target` with `about.username`. `isAbout(event, about)` in `groups.ts` holds that one rule.
- `activity/use-activity.ts`: `useActivity(query)` → `{ status: "loading" | "failed" | "ready", events, more: "none" | "yes" | "loading" | "failed", partial, loadMore, reload }`; `reload` shows `loading` at once. Demo: `db.activity`, filtered in the browser, 50 at a time, never `loading` or `failed`. Real: `readActivity`, search text 300 ms after the last key, an older answer never covers a newer one, and this browser's own `page.*`/`invite.*` entries put in by time (only down to the oldest entry loaded while there is more). Always through `readableActivity` (`types.ts:60`) for "Ansehen als". `actors` are the addresses of the members whose name contains the search text (`db.members`).
  The logic stands outside React, as `liveStore` does: `activityLog(read, query)` → `{ subscribe, get, loadMore, reload }`, and the hook is a `useSyncExternalStore` over it. The web's unit tests have no DOM and drive that object.
- Tests with a stand-in client: the page function is asked once and its pages are joined, the second call with `before_id` as a number; `PGRST202` → the old function, `partial: 300`; a refusal, a thrown fetch and a null answer → `failed`, never an empty list; after `failed` a `reload` shows `loading`, then the answer; a member's name becomes `actors`; a demo entry `{ action: "customer.plan", target: "mila" }` is about `{ id: "cus_1", username: "mila" }`, an entry with another `targetId` and the same name is not.

**While the live database has not run it:** the console shows the last 300 entries with search and filters over them, and says so. Nothing else changes.

## 8. Package "team"

### 8.1 A role change is confirmed (`team-screen.tsx`, `role-change.ts`)

- `roleChange(from: Role, to: Role): { gains: Permission[]; loses: Permission[] }` from `ROLE_PERMISSIONS`, over `SHOWN_PERMISSIONS` (`:35`, which moves into `role-change.ts` and is imported back). Test: editor → viewer gains three (`customers.view`, `billing.view`, `security.view`; a fourth, `bookings.view`, with the bookings flag) and loses `pages.create` and `pages.edit`; admin → owner gains `customers.delete`, `team.manage`, loses none.
- `MemberRow`: `onValueChange` only stages (`setNext(role)`); the `Select` keeps `member.role`, so it shows what is true until the database has answered. A `ConfirmDialog` opens: title "Rolle von {name} ändern?", description "Von {from} zu {to}.", `destructive={loses.length > 0}`, focus on "Abbrechen" (the kit's default).
- Children: for each non-empty list a heading (`h3 className="text-small font-semibold"`) and `ul className="grid grid-cols-1 gap-1 text-small text-fg-secondary sm:grid-cols-2"`, one `li` per right with `icons.confirm` / `icons.close` (`size="sm"`, `text-success-strong` / `text-danger-strong`) and `tPermissions.rich(permission.replace(".", "_"), { bdi })`. To owner: the sentence `ownerNote` under the lists. The headings carry the meaning, not the colours.
- Confirm runs today's `actions.setRole(...)` (`:108-115`): the code dialog, then the toast. Cancel or Escape changes nothing and focus returns to the list. Taller than a phone: the kit scrolls inside (`packages/ui/src/dialog.tsx:67-80`).
- `membersFailed` (4.1), so that nobody acts on a list that may be old:
  - with earlier members (`db.members.length > 0`): the list stays, above it `<LoadFailed title={t("stale")} busy={busy} onRetry={refresh} />` (`useRefresh()`, 4.4). Every row shows its role as text (`RoleBadge`, as rows do today that cannot be changed), no list to change it, no "entfernen", no reset of the second step.
  - without: `<LoadFailed busy={busy} onRetry={refresh} />` in place of the members panel, no count.
  - in both cases no "Mitglied hinzufügen": it could not check who is there already. The rights table under it stays.

### 8.2 Adding somebody

- The name field (`:329`) only without real accounts; the database takes the name from the account. **The check goes with it:** the two lines `:281-282` become an exported `sheetErrors({ name, email }, members, real): { name: "missing" | null; email: "invalid" | "taken" | null }`, whose `name` is null with real accounts. Else the form would stop on a field that is not there (`:295-298`). A wrong form then puts the focus on `member-email`. The toast says "{email} ist jetzt im Team." (`addedEmail`).
- `notFound`: no toast. The sheet stays open with e-mail and role and shows, above the fields, a `Card tone="muted" size="sm" role="alert"`: the sentence `noAccount`, "Schick der Person diesen Text …", the text in a `p` (`rounded-md border border-line bg-surface p-3 text-small whitespace-pre-line`), and two `Button size="sm"`: "Text kopieren" (`copyText`, toasts `admin.creator.copied/copyFailed`) and "E-Mail schreiben" (`mailto:` with subject and text, encoded). Link in it: `${origin}/${locale}/signup`. Changing the e-mail takes the card away. The copied text carries no isolation marks (`bdi: (chunks) => chunks`).
- Nothing is stored for the person (question 2).

### 8.3 Activity (`activity-screen.tsx`)

- `kind` in the address (oneOf(all)), search by `useSearchText()`. Above: `TextField type="search" size="auto" icon={icons.search}` and `FilterSegments` with the eight groups, laid out as in `creators-screen.tsx:121` (`md:grid-cols-[1fr_auto] md:items-end`; below `xl` under each other, eight segments are wide). The strip scrolls sideways inside itself and shows the chosen one.
- Loading: four `Skeleton className="h-control-xl rounded-lg"`, `aria-busy`. Failed: `LoadFailed`. Empty: "Noch keine Einträge." without a filter, else "Kein Eintrag passt zu deiner Auswahl."
- Entries by day as today (`:71-77`; a day that continues on the next page is one card), entries sorted by time, then id.
- Foot: `<p role="status">` "50 Einträge angezeigt"; `Button variant="secondary" loading` "Mehr laden". Failed: `LoadFailed` in its place, what was loaded stays. After the last page the button goes and a sentence takes its place, and the focus if the button had it (`tabIndex={-1}`): `end` "Das ist der ganze Verlauf." without a filter and a search, `endFiltered` "Mehr passt nicht zu deiner Auswahl." with one. Neither with `partial` (it is not the whole log, `notePartial` says so above) nor in the demo's empty list.
- Notes: demo as today; real `noteReal`; old database `notePartial` above it.
- `isCustomerEvent`, `inFilter` (`:22-30`) go; `ActivityList` stays here (overview imports it).

### 8.4 Sign-in for the team (`login-form.tsx`)

With `team` (`:36`): title and lead of section 9, and the line "Neu bei Linkyo?" (`:180-188`) is not rendered. Everything else, also for the demo, stays.

## 9. The words

Read against `apps/web/src/messages/{de,en,ar}.json`: keys that exist keep their place, new ones stand beside their neighbours. `admin.*` in Arabic: Latin letters and digits in `<bdi>` (`arabic-bdi.test.ts`), rendered with `rich`/`markup`. No new top namespace, so its `SCOPE` stays.

| Key | de | en | ar |
|---|---|---|---|
| **ground** | | | |
| `admin.customers.stale` | Das sind die Zahlen von vorhin. Neu laden hat nicht geklappt. | These are the figures from earlier. Reloading didn't work. | هذه أرقام سابقة، ولم تنجح إعادة التحميل. |
| `admin.customers.viewsFailed` | Aufrufe ließen sich nicht laden | Views couldn't be loaded | تعذّر تحميل المشاهدات |
| `admin.shell.hiddenLead` | Dieser Bereich ist für deine Rolle nicht freigegeben. Brauchst du Zugriff, frag eine Inhaberin oder einen Inhaber. | This section isn't open to your role. If you need access, ask an owner. | هذا القسم غير متاح لدورك. إن احتجت إلى الوصول فاطلبه من المالك. |
| **frame** | | | |
| `admin.nav.creators` | Vorbereitete Seiten | Prepared pages | الصفحات المجهّزة |
| `admin.nav.creatorsShort` | Seiten | Pages | الصفحات |
| `admin.nav.templates` | stays (palette) | stays | stays |
| `admin.shell.findPlaceholder` | Bereich suchen … | Find a section … | ابحث عن قسم … |
| `admin.shell.words.customers` | Name E-Mail Konto Nutzer | name email account user | اسم بريد حساب مستخدم |
| `admin.shell.words.security` | Anmeldungen IP-Adresse sperren | sign-ins IP address block | تسجيلات الدخول عنوان حظر |
| `admin.shell.words.creators` | Creator Entwürfe Einladung | creators drafts invite | الصنّاع مسودات دعوة |
| `admin.shell.words.team` | Mitglieder Rollen Rechte | members roles permissions | أعضاء أدوار صلاحيات |
| `admin.shell.words.activity` | Protokoll Änderungen wer | log changes who | تغييرات من غيّر |
| `admin.overview.leadPlain` | Kunden, Wachstum und was Aufmerksamkeit braucht – auf einen Blick. | Customers, growth and what needs a look, at a glance. | العملاء والنمو وما يحتاج إلى انتباه، بنظرة واحدة. |
| `admin.overview.nothingWaiting` | Gerade wartet nichts auf dich. | Nothing is waiting for you right now. | لا شيء ينتظرك الآن. |
| `admin.overview.queueFailed` | nicht geladen | not loaded | لم يُحمَّل |
| `admin.overview.draftsHere` | Entwürfe und Freigaben: nur die auf diesem Gerät. | Drafts and pages to approve: only those on this device. | المسودات والصفحات الجاهزة للاعتماد: ما على هذا الجهاز فقط. |
| `admin.creators.title`, `.listLabel` | Vorbereitete Seiten | Prepared pages | الصفحات المجهّزة |
| `admin.creators.draftsTitle` | Entwürfe auf diesem Gerät | Drafts on this device | المسودات على هذا الجهاز |
| `admin.creators.draftsLead` | Sie liegen nur in diesem Browser. Andere im Team sehen sie nicht. | They are only in this browser. Nobody else on the team sees them. | هي محفوظة في هذا المتصفح فقط، ولا يراها غيرك في الفريق. |
| `admin.creators.publishedTitle` | Veröffentlichte Seiten | Published pages | الصفحات المنشورة |
| `admin.creators.templates` | Vorlagen ansehen | See the templates | عرض القوالب |
| `admin.creators.publishedError` | Die veröffentlichten Seiten ließen sich nicht laden. | The published pages couldn't be loaded. | تعذّر تحميل الصفحات المنشورة. |
| `admin.creator.back` | Zurück zu den vorbereiteten Seiten | Back to prepared pages | العودة إلى الصفحات المجهّزة |
| `admin.meta.creators` | Team · Vorbereitete Seiten | Team · Prepared pages | الفريق · الصفحات المجهّزة |
| `admin.meta.creator` | Team · Vorbereitete Seite | Team · Prepared page | الفريق · صفحة مجهّزة |
| **lists** | | | |
| `admin.customer.loadFailedTitle` | Kunde | Customer | عميل |
| `admin.customer.noHistoryRecent` | In den letzten {count} Einträgen des Verlaufs steht nichts zu diesem Kunden. | The last {count} entries of the activity log say nothing about this customer. | لا شيء عن هذا العميل في آخر {count} إدخال من السجل. |
| `admin.customer.historyMore` | Ältere Einträge im Verlauf | Older entries in the activity log | إدخالات أقدم في السجل |
| `admin.subscriptions.noPayments` | Abos gibt es erst, wenn Linkyo Zahlungen annimmt. | There are no subscriptions until Linkyo takes payments. | لن تكون هناك اشتراكات قبل أن يبدأ `<bdi>Linkyo</bdi>` بقبول المدفوعات. |
| `admin.referrals.tabs.verifications` | Verifizierung | Verification | التوثيق |
| `admin.referrals.tabs.held` | Zu prüfen | To check | للتحقق |
| **team** | | | |
| `admin.team.stale` | Das ist die Liste von vorhin. Neu laden hat nicht geklappt. | This is the list from earlier. Reloading didn't work. | هذه قائمة سابقة، ولم تنجح إعادة التحميل. |
| `admin.team.roleDialog.title` | Rolle von {name} ändern? | Change {name}'s role? | تغيير دور {name}؟ |
| `admin.team.roleDialog.body` | Von {from} zu {to}. | From {from} to {to}. | من {from} إلى {to}. |
| `admin.team.roleDialog.gains` | Darf danach auch | Will also be able to | سيتمكن أيضًا من |
| `admin.team.roleDialog.loses` | Darf danach nicht mehr | Will no longer be able to | لن يتمكن بعد ذلك من |
| `admin.team.roleDialog.ownerNote` | Inhaber:innen dürfen alles, auch andere Inhaber:innen aus dem Team nehmen. | Owners can do everything, including removing other owners from the team. | يستطيع المالكون فعل كل شيء، بما في ذلك إزالة مالكين آخرين من الفريق. |
| `admin.team.roleDialog.confirm` | Rolle ändern | Change role | تغيير الدور |
| `admin.team.addSheet.addedEmail` | {email} ist jetzt im Team. | {email} is now on the team. | انضم {email} إلى الفريق. |
| `admin.team.addSheet.noAccount` | Mit {email} gibt es noch kein Linkyo-Konto. | There's no Linkyo account for {email} yet. | لا يوجد حساب `<bdi>Linkyo</bdi>` للعنوان {email} بعد. |
| `admin.team.addSheet.inviteLead` | Schick der Person diesen Text. Hat sie sich registriert, fügst du sie hier noch einmal hinzu. | Send this text to the person. Once they have signed up, add them here again. | أرسل هذا النص إلى الشخص. وبعد أن يسجّل، أضفه هنا مرة أخرى. |
| `admin.team.addSheet.inviteText` | Hallo, ich möchte dich ins Linkyo-Team holen. Leg dir dafür bitte zuerst ein Linkyo-Konto mit dieser E-Mail-Adresse an: {link} Sag mir kurz Bescheid, wenn es fertig ist. | Hi, I'd like to add you to the Linkyo team. Please create a Linkyo account with this email address first: {link} Let me know when it's done. | مرحبًا، أودّ إضافتك إلى فريق `<bdi>Linkyo</bdi>`. أنشئ أولًا حسابًا بهذا البريد الإلكتروني: {link} ثم أخبرني عندما تنتهي. |
| `admin.team.addSheet.inviteSubject` | Dein Zugang zum Linkyo-Team | Your access to the Linkyo team | دخولك إلى فريق `<bdi>Linkyo</bdi>` |
| `admin.team.addSheet.inviteCopy` | Text kopieren | Copy the text | نسخ النص |
| `admin.team.addSheet.inviteMail` | E-Mail schreiben | Write an email | كتابة بريد |
| `admin.activity.search` | Suchen (Name, E-Mail, Seite) | Search (name, email, page) | بحث (الاسم، البريد، الصفحة) |
| `admin.activity.filters.money` | Geld | Money | المدفوعات |
| `admin.activity.filters.moderation` | Moderation | Moderation | الإشراف |
| `admin.activity.filters.bookings` | Buchungen | Bookings | الحجوزات |
| `admin.activity.filters.system` | System | System | النظام |
| `admin.activity.noMatch` | Kein Eintrag passt zu deiner Auswahl. | No entry matches your selection. | لا يوجد إدخال يطابق اختيارك. |
| `admin.activity.more` | Mehr laden | Load more | تحميل المزيد |
| `admin.activity.shown` | {count, plural, one {# Eintrag} other {# Einträge}} angezeigt | {count, plural, one {# entry} other {# entries}} shown | {count, plural, zero {لا إدخالات} one {إدخال واحد معروض} two {إدخالان معروضان} few {# إدخالات معروضة} many {# إدخالًا معروضًا} other {# إدخال معروض}} |
| `admin.activity.end` | Das ist der ganze Verlauf. | That's the whole log. | هذا هو السجل كاملًا. |
| `admin.activity.endFiltered` | Mehr passt nicht zu deiner Auswahl. | Nothing else matches your selection. | لا شيء آخر يطابق اختيارك. |
| `admin.activity.noteReal` | E-Mails von Creators stehen hier nie. Änderungen an vorbereiteten Seiten siehst du nur in dem Browser, in dem sie gemacht wurden. | Creators' emails never appear here. Changes to prepared pages only show in the browser they were made in. | لا يظهر بريد صنّاع المحتوى هنا أبدًا. تغييرات الصفحات المجهّزة تظهر فقط في المتصفح الذي أُجريت فيه. |
| `admin.activity.notePartial` | Zu sehen sind die letzten {count} Einträge. Ältere erscheinen, sobald die Datenbank aktualisiert ist. | You see the last {count} entries. Older ones appear once the database is updated. | تظهر آخر {count} إدخال. ستظهر الإدخالات الأقدم بعد تحديث قاعدة البيانات. |
| `auth.login.teamTitle` | Anmeldung fürs Linkyo-Team | Linkyo team sign-in | دخول فريق Linkyo |
| `auth.login.teamLead` | Gib die E-Mail deines Linkyo-Kontos ein, wir schicken dir einen 6‑stelligen Code. | Enter the email of your Linkyo account and we'll send you a 6‑digit code. | أدخل بريد حسابك في Linkyo وسنرسل لك رمزًا من 6 أرقام. |

`auth.*` carries no `<bdi>` (as `auth.login.noAccount` today). `noteReal` replaces `note` only on real accounts; the demo's "500" is true (`store.ts:72`). The backticks around `<bdi>` belong to this table, not to the message.
Gone, in all three files: `admin.reports.retry`, `admin.overview.kpi.viewsNotMeasured`. No new word is needed where customers failed on the Overview: the row uses `admin.nav.customers` and `admin.overview.queueFailed`. The names of the money group follow the word the group is about, so Arabic says "payments".

## 10. Questions for the owner

Nothing above waits for an answer.

1. **May the phone's tabs become Overview · Customers · Inbox · More?** (decision 20; ADR 0028 line 79 keeps today's three.) "Inbox" would be one list of everything with a deadline: withdrawals, orders, reports, verifications (`queues.tsx` reads them already). *Meanwhile:* the three tabs stay, the third is called "Seiten". *Recommended:* yes, because prepared pages stay in one browser until H3.4 and are the least used of the three.
2. **Should an owner be able to invite somebody to the team who has no Linkyo account yet?** The database would have to keep a right for an address nobody has proven. *Meanwhile:* the console gives a ready text to send, and you add the person after they have signed up. *Recommended:* leave it so while the team is small.
3. **When may the migration `20261228100000_activity_pages.sql` run on the live database?** It only adds one read function. *Meanwhile:* the log shows its last 300 entries and says so. *Recommended:* together with the others that wait, in name order.

## 11. Tests, gates, records

### One test per acceptance line; each fails on today's code

Unit tests of screens draw with `renderToStaticMarkup` and stand-ins, as `client-errors.test.tsx` and `mfa/gate.test.tsx` do (no DOM, no effects). There `useNow()` is null, so `overview-screen.test.tsx` gives its own `useNow` for `@/features/directions/poster/live`, beside stand-ins for `./session`, `./customers/data`, `useQueues` of `./queues`, `./activity/use-activity`, `./data`, `./system/card`, `./client-errors`, `@/lib/flags` and `@/i18n/navigation`.

| Acceptance | Test (package) | Why it fails today |
|---|---|---|
| an `admin_me` error, first read | `live.test.ts` (ground), with its `offline` answer (`:111`): `{ status: "failed" }`; `session.test.tsx`: `data-load-failed`, not "Kein Zugang" | answers `none` |
| an `admin_customers` error | `live.test.ts`: `ready: false, failed: true`; after a full read: the same rows and `failed: true`; after a read without the second step: not `ready` | ready with 0 rows |
| offline, and something that throws, in either store, first read and later | `live.test.ts`: twice, with `offline` for every function and with a `getSession()` that rejects (its stand-in gets a switch for it): `refreshLive()` resolves, both stores `failed` or kept | offline says `none` and 0 customers; the rejection is not caught |
| `admin_page_stats` fails | `live.test.ts`: customers there, `viewsMeasured: false`, `viewsFailed: true`; PGRST202 and null: `viewsFailed: false` | "not measured" |
| …each renders the retry block, never "0 customers" | `customers/gate.test.tsx` (ground): `LoadFailed`, children not called; `overview-screen.test.tsx` (frame): no `data-kpis`, no "0" tile, exactly one `data-load-failed` | the figures show 0 |
| a deadline is seen without the customers | `overview-screen.test.tsx`: customers failed (`ready: false, now: 0`) and one order overdue since yesterday → its row with 1; the same while customers load; `useNow` null → neither the row nor "Gerade wartet nichts …" | the list is not drawn at all |
| nothing waits / something failed | same file: "Gerade wartet nichts auf dich." only with all queues `ready` and 0 and customers `ready`; customers failed and all queues 0 → the row "Kunden, nicht geladen, –" and not that sentence; an editor without payments → no panel | rows with 0 |
| no €0 tile on production-like flags | same file, real accounts, payments off, owner: no "€", no "Umsatz", no `data-revenue-orders`; a trial that ends tomorrow is there and leads to `/admin/customers?status=trialing`; `viewsFailed` → a views tile with "–" and its sentence. With payments on the five tiles are there. `customer-detail-screen.test.tsx` (lists): the Abo tab without `facts.mrr` | five money tiles; 0,00 € |
| the reports' year | `reports-screen.test.tsx` (lists): counts failed → title with this year and `data-load-failed` | the panel vanishes |
| Back from a customer keeps filters and page | `e2e/admin-place-app.spec.ts` (lists; demo, phone and laptop): plan Free and page 2 → open one → browser Back, and once by "‹ Alle Kunden": same chips and page; the same with a search text; the address holds no typed text; reload keeps filters and page; the navigation's link starts fresh | all lost |
| detail tab, reports, referrals, security, subscriptions in the address | same file, one row each | not in the address |
| the role change's cancel path | `e2e/admin-team-app.spec.ts` (team; demo): add Sara as Bearbeiten through the sheet (`admin.spec.ts:155`), choose Lesen → the dialog names what she loses; Escape: role unchanged, focus on the list; confirm: toast, role changed; axe in de and ar, 320 × 568 both buttons reachable | no dialog |
| adding somebody without a name; an old list of members | `team-screen.test.tsx` (team): `sheetErrors({ name: "", email: "a@example.com" }, members, true)` finds nothing, with `false` the name is missing; `membersFailed` with members: their names, `stale`, no list and no "Mitglied hinzufügen"; without: `data-load-failed`, no "0 Mitglieder" | the form stops on the name; "0 Mitglieder" |
| the whole log, and its filter in the address | `activity/*.test.ts` (log); `admin-team-app`: 60 entries seeded in the demo's log, "Mehr laden", filter "Geld", search, Back from another screen brings the filter; pgTAP of 7.2 | — |
| one account button, theme, ⌘K | `admin-phone-app` (frame): menu holds role, three themes, dashboard link; choosing Dunkel sets `data-theme=dark` and leaves the menu open; ⌘K as an editor lists no "Kunden"; Escape gives focus back; the bar has three equal columns for an editor | — |
| Tabs: keyboard and axe | stays `e2e/console-tabs-app.spec.ts` | already green |

Two specs on the stub build (`E2E_STUB=1`, opt-in, helpers as in `admin-hosted-app.spec.ts:49-148`), each function once with status 500 and once with an aborted request; then the answer comes back and "Neu laden" shows the data:

- `e2e/admin-failures-app.spec.ts` (**lists**): `admin_me` on `/admin` (the gate, from ground) and `admin_customers` on `/admin/customers`, once from the start and once after the list was shown ("Das sind die Zahlen von vorhin …").
- `e2e/admin-team-failures-app.spec.ts` (**team**): `admin_team` on `/admin/team`, `admin_activity_page` on `/admin/activity`; the page function missing (404, `PGRST202`) with 300 entries from `admin_activity` → the note about the last 300; the sheet has no name field, e-mail and role alone are sent, and `admin_add_member` answering `linkyo:notFound` brings the card "gibt es noch kein Linkyo-Konto" with its text.

### Existing specs that change, and why

| Spec | Change (package) |
|---|---|
| `admin-hosted-app.spec.ts:128-147` (`hostedDatabase`), `admin-orders-phone-app.spec.ts:160-186` (`database`) | **log**, before anybody asks for it: the first answers `admin_activity_page` as missing (`route.fulfill` with status 404, the same headers and `{ code: "PGRST202", message: "Could not find the function …" }`, as the hosted project does), the second with `{ rows: [], next: null }`. Without it the stand-in says 200 and `null` for a name it does not know (`e2e/stub/supabase-stub.mjs:213-214`), which `read.ts` rightly takes for a failure: the Overview would show, and photograph, a failure block. Not with `seed({ missing })`: that list holds for every test of the run |
| `live.test.ts:144` | another account's failed read → `failed` (ground); in "close" `ALL` (`:59`) loses `admin_activity`, `:96` loses `activity: []` |
| `admin.spec.ts:66,168,178`, `admin-phone-app.spec.ts:167,175`, `ui-fixes-app.spec.ts:166` | link "Creators" → "Prepared pages" (frame) |
| `admin-orders-phone-app.spec.ts:282` | "verifications waiting 0" → the row is not there (frame) |
| `team-mfa-global-app.spec.ts:124,135,145,160` | after `selectOption` confirm "Rolle ändern" in the first dialog, then the code; `:148` stays (team) |
| `admin-hosted-app.spec.ts` | its owner's pictures of `/admin/subscriptions` and the words of `:190` need the payments build (as its documented build has); nothing to edit |

Must stay green **unchanged**: `admin.spec.ts:253` ("changed the plan" on the Notes tab) and `admin-bookings-app.spec.ts:414` ("die künftigen Buchungen abgesagt"), which prove the demo's history by name (7.3); `admin-phone-app.spec.ts:118-138` (Security's height and the focus on "Gesperrt"); `console-controls.test.ts`, `arabic-bdi.test.ts`; `reports-app:148`, `supabase:304`, `team-fixes-app:157`, `team-mfa-app:50-111`, which open the activity screen.

### Every package

```bash
pnpm lint && pnpm typecheck && pnpm test    # `pnpm test` runs every package, also SA-1's @linkyo/blocks and @linkyo/tokens (package.json:17)
pnpm --filter @linkyo/web... build && node apps/web/scripts/check-route-budgets.mjs
pnpm --filter @linkyo/web exec playwright test e2e/admin.spec.ts e2e/admin-phone-app.spec.ts e2e/admin-polish-app.spec.ts e2e/console-tabs-app.spec.ts e2e/admin-system-app.spec.ts e2e/reports-app.spec.ts <the package's own> --project desktop --project mobile
```

- **log:** `flock /tmp/linkyo-db.lock -c 'pnpm db:reset && pnpm db:test && pnpm db:lint && pnpm db:types' && git diff --exit-code apps/web/src/lib/supabase/database.types.ts`.
- **ground, frame, lists:** `admin-bookings-app` with `NEXT_PUBLIC_BOOKINGS=1`; by hand the stub build with `admin-hosted-app` and `admin-orders-phone-app` (no CI job builds it), lists and team also with their own stub spec; frame once a stub build without `NEXT_PUBLIC_PAYMENTS`: Overview and navigation without money.
- **frame:** also `palette-app`, `theme-app` and `ui-fixes-app` (shared parts moved). **team:** the sign-in tests of `e2e/app.spec.ts` and `team-mfa-app` (the team's own title on `/login`).
- **close**, on the merged tree:
  - SA-1 whole: the block above, no secret in `.next/static`, both Playwright projects, real numbers in the report.
  - **Pictures (SA-2)** through `e2e/matrix.ts` (`matrix()`, `capture(page, "d6", …)`), looked at by a person: Overview, Customers, one customer, Security, Subscriptions, Analytics, Reports, Referrals, Activity, Team with the role dialog, Prepared pages, the account menu, the failed gate; **320, 360, 390, 768, 1024, 1440 and 1920**, and 1366 × 768 for the Overview; de, en, ar; light and dark. Check: no sideways scroll, no half-empty row, the chosen segment in view, Arabic mirrored with e-mail addresses left to right, the account menu whole at 320 × 568.
  - **SA-3:** `axe()` on the same screens, once with `reducedMotion: "reduce"` and once with `"no-preference"` after `settle()`: 0 violations.
  - **SA-4:** forced colours on tabs, segments, the menu's theme choice and the role dialog: the chosen one is known by its check, border or word.
  - **SA-5:** the budgets below. **SA-6:** the real-mode console suite with TOTP (`@real`, then `@global` with one worker, as `ci.yml` does), `admin-system-real`, `client-errors-real`; locally, because production has no team account to look with.
  - **SA-7:** `node scripts/build-production-shape.mjs` and `production-shape.spec.ts` stay green; nothing of this phase is new there.

### Budgets: estimates, not measured

| What | Limit | Before | Expected after | Basis |
|---|---|---|---|---|
| `/[locale]/app` first load | 339,228 B (`check-route-budgets.mjs:109`) | 338,662 B demo, 338,649 B real accounts (ADR 0128:126-127, before D2 and D3): **ground measures its base first and writes the number here** | about the same | `live.ts` is in it: ground adds some 200 B raw, close takes the log read out. Measure after ground; if it is over, move the log out first. The number in the script is never raised |
| `/[locale]/login` first load | none of its own | — | + under 0.3 KB | two strings per language |
| console routes | none until H1.7 | — | + 2 to 4 KB on every console screen, palette + 3 to 5 KB only when opened | about 400 new source lines, kit parts already loaded |
| Security on a phone | 2,500 px high | passes | unchanged | nothing added above the log |
| requests on a team member's dashboard | — | 3: `admin_me`, `admin_team`, `admin_activity` with 300 entries (`live.ts:114-129`) | 2 | 4.1, last point |

### Records ("close"; the list entry in SUPABASE_SETUP comes with "log")

- **ADR, next free number at the merge** (files reach 0128; D3 plans 0129–0132, D4 and D5 take more): *"The team console says when it could not read, keeps your place in the address, and shows the whole log."* Decides: failed is a state (4.1–4.4); what goes into the address and what never does (4.6); names and order of the navigation (5.1); money only where Linkyo takes it, trials wherever the team can give them (5.4); a confirmed role change (8.1); `admin_activity_page` beside `admin_activity`. Amends ADR 0028 (navigation, line 79: the third tab's name) and names 0083 as unchanged. README index row; a note in 0028.
- `docs/SUPABASE_SETUP.md`: the next free entry of the numbered list (30 is the last today; needs only `20261119100200_team.sql`; rollback: drop the function) and the next free go-live row (19 is the last): check `select has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute') from (select 'public.admin_activity_page(bigint, text[], text, text[], uuid, integer)'::regprocedure as f) x;`. Rows stand in the order of the files' names: after D4's `booking_opening` when that is in.
- `.claude/skills/linkyo-team-console/SKILL.md`: new rule "a read that can fail uses `CustomersGate` or `useLoad` + `LoadFailed`; no number without `ready`; no time from `useCustomers()` outside its gate"; `useUrlState` and "typed text never in the address"; `ACTIVITY_GROUPS` for a new action; navigation glyph list without templates; `moneyShown`; the checklist gets `admin-place-app`, `admin-team-app`, `admin-failures-app`, `admin-team-failures-app`. `linkyo-supabase`: the migration.
- `docs/PROGRAMME.md`: D6 status, "Differs" and what was left out.

## 12. Beside the other phases

D4 (creator pages, gallery), D5 (creator dashboard) and D6 are built at the same time, each on its own branch. D5's contract waits for D4 to be merged; D6 needs neither, neither needs D6, and it may be merged before, between or after them. Whoever comes second brings the main branch in before the last run of the gates, and runs its own specs on the merged tree.

| File | D6 | The other phase | How to stay clear |
|---|---|---|---|
| `web/messages/{de,en,ar}.json` | `admin.*`, `auth.login.team*` | D4: `creator.opening`, `app.design.auto`, `examples.design`, `preview.sampleTitle`. D5: `app.{settings,welcome,palette,publishing,home,bookings,design,mediaKit,save}`, `help.articles`, `sitePages.changelog` | no namespace is shared. D6 adds nothing under `app.*`, also not for its own ⌘K (5.3 uses `app.palette.*`, `app.crash.*` as they are). In a conflict: take the other side, put your own keys in again |
| `web/lib/supabase/database.types.ts` | `admin_activity_page` | D4: a comment line at `booking_hours_for` | generated: whoever merges second runs `pnpm db:types` on the merged tree instead of merging by hand |
| `supabase/migrations/` | `20261228100000_activity_pages.sql` | D4: `20261227100000_booking_opening.sql` | two stamps, no dependency between the two; either may run first on the live database |
| `docs/SUPABASE_SETUP.md` | one entry, one go-live row | D4: one of each, and the missing entry of `20261226100000_reserved_preise.sql` | D6 adds only its own. Whoever merges second numbers anew |
| `templates-screen.tsx` | frame: `back` on `<Screen>` in `TemplatesScreen` (5.1) | D5 design: `DesignThumb` (`:18-32`) takes its picture by language | different lines; frame touches nothing above `TemplatesScreen` |
| `web/features/app/command-palette.tsx` | frame: cuts `useReturnFocus` (`:25-57`) out and imports it, and drops `useLayoutEffect`, `useRef` from `:5` | D5 settings: `PANE_ICONS` (`:19`) and the commands | different lines. D5's side wins in a conflict, then the cut is made again; `palette-app` proves both |
| `apps/web/scripts/check-route-budgets.mjs` | not edited | D5 closing may lower numbers | `/[locale]/app` has some 560 B free for D5 **and** ground. D6's `live.ts` gives room back only in "close"; whoever merges second measures on the merged tree. If it is over, D6 does the last point of 4.1 before anything else |
| `docs/PROGRAMME.md`, `docs/DECISIONS/README.md`, the ADR numbers | D6's own section, one row | each its own | a number is taken at the merge, never before |
| `.claude/skills/linkyo-qa-release/SKILL.md` | not edited: D6's specs are named in `linkyo-team-console` | D4 and D5 each add lines | nothing to do |

Read or run by D6 and **not** edited, because D5 has them: `web/features/app/{shell,screen,gate}.tsx`, `use-media-query.ts`, `routes.ts`, `web/features/errors/client-error/shape.ts`, `web/messages/parity.test.ts`, `packages/config/eslint/kit-exceptions.js`, `e2e/app.spec.ts`, `e2e/security-headers-app.spec.ts`; and `web/features/examples/gallery-card.tsx`, because D4 has it. If the console needs something changed in one of these, it is asked of that phase.
The other way round: D5 names `e2e/ui-fixes-app.spec.ts` as "must stay green unchanged"; frame changes one word in it (`:166`), so whoever merges second takes frame's line. What D5 changes in `Screen` and `Panel` reaches the console too, and D4 gives `GalleryItem` a field `design` that `templates-screen.tsx` receives and does not draw: after the second merge the console's pictures are taken anew.

## 13. Left out, and why

- **Inbox tab; prepared pages out of the phone's tabs:** the owner's (question 1). Item 9 of the programme and its item 2 contradict each other; the default that changes nothing wins.
- **"Entwürfe auf diesem Gerät" as the page's title:** half of the page comes from the server; it names the drafts' part.
- **Stored invitation:** question 2.
- **Customers in ⌘K; actions in ⌘K:** 5.3; the kit has no way to hide a command until something is typed, and changing the kit reaches the dashboard.
- **Paging customers on the server, one `admin_bootstrap()`, a least-privilege viewer, prepared pages on the server:** H2.4, H1.7, H2.3, H3.4.
- **Order screens' addresses:** they work; `router.replace` there costs one request per tab.
- **A live log that updates itself:** nobody asked; it is read on entry and after each action on a customer.

## 14. Not checked, and risks

- Written from reading alone. **Nothing was built, run, tested or drawn**; the SQL has not run on a database. First thing for "log": run it.
- **The address and Next 16:** `replaceState(null, …)` and Back rely on Next restoring `useSearchParams` from the entry. The Design tab proves the write (`jump.ts`); Back to a filtered list is new. `admin-place-app` is written first; if it fails, `lastAddress()` is the fallback for the link and the browser's Back is looked at alone.
- **Order of the log:** pages go by `id`, the screen sorts by time. Two changes in the same instant may stand swapped; an entry committed late with an older `id` can be missed until the log is read again. Acceptable for a log people read.
- **Search on a very large log** reads backwards through it; fine for tens of thousands of entries, see the migration's header.
- **The team's rights:** the role dialog reads `ROLE_PERMISSIONS` of the code. On an old database a role may have others (`customers/access.ts:4-13`); the dialog says what this console allows.
- **The "failed" gate replaces "Kein Zugang" on errors.** Somebody really off the team still gets "Kein Zugang": the database answers null, not an error.
- **Focus after a filter changes:** Next draws the new address in a transition; every place that waited one animation frame has to wait for the value (4.6). "Gesperrt" on Security is the only one known today; `admin-phone-app` guards it.
- **Merge order:** frame, lists and team each touch the three message files; small, but expect conflicts. `shell.tsx`, `session.tsx` and `live.ts` have one owner at a time. With D4 and D5: section 12; the tightest shared thing is the 560 B left on `/[locale]/app`.
- **Stub specs run by hand:** no CI job builds the stub, so `admin-failures-app` and `admin-team-failures-app` prove something only when somebody runs them; the unit tests of the same cases run in CI.
- Nobody sees the console on production without a team account: the real-mode suite and the pictures are the only proof.

## 13. Seen by a stranger on the joined build (c22b5eb2, demo, bookings on, light, de and ar, 390/820/1440), 23 Dec 15:13 UTC

Not in the contract when it was written. Reviewers: check them on the newest commit. The closer: settle each one in the smallest way (a column less, a wrap, a card row
at tablet width, a cue), or say why not. Nothing here needs a migration.

Cut or unreadable
1. `/admin/customers` at 820: the table is crushed. Names, e-mails, dates, "last active" and the headers end in "…"; countries break inside a word ("Vereinigt-e", "Deutschl-and"); the status shows "Dieses Ge".
2. `/admin/subscriptions` at 820: names, dates and headers end in "…", badges are clipped ("Team (ko", "Stripe (b"); "Team (kostenlo" is still clipped at 1440. In Arabic Latin names lose their START ("…ra Hoffmann"): a cut name needs its own direction.
3. `/admin/security` at 1440: place and device are cut although a wide margin is empty beside them; at 390 names and countries are cut.
4. Filter and tab strips at 390 end inside a word and nothing says that they scroll: creators, activity, a customer's tabs, subscriptions, security. In Arabic "16" reads as "6".
5. `/admin/creators` at 390: addresses and a name cut; `/admin/creators/<slug>` at 390 (de): "Füg ein Foto und eine kurze Bi…".
6. `/admin/analytics` at 390: weekly retention shows only W0 and W1 without a cue.
7. `/admin/customers/<id>` at 1440: the customer id is cut (in Arabic at its start), so nobody can read it or copy it by eye.
8. `/admin` at 1440 (de): "Vereinigte Arabische Em…". `/admin/templates`: descriptions cut after two lines at every width.
9. `/admin/team` (de), `/admin` and `/admin/creators` at 390: the button in the header squeezes the intro into a narrow column.

Said twice
10. `/admin/reports`: "Über dem Ziel … · Ziel 72 Std." and "Ziel: Entscheidung … · Ziel 72 Std."
11. `/admin/creators`: every row below "Veröffentlichte Seiten" also carries "Veröffentlicht".
12. `/admin/creators/<slug>` with an empty page: "Ersten Link hinzufügen" and right below "Hinzufügen".

Hard to understand
13. `/admin` says "Kunden 240" while `/admin/customers` says 241 and Analysen "Angemeldet 241" (ar: 240 at 390, 241 at 820 and 1440). Two numbers for one thing: find the reason; if it is this browser's own demo account, count it in both or in neither.
14. `/admin`: "MRR" and "Pp. ggü. den 30 Tagen davor" are not plain words.
15. In Arabic `/admin/bookings/LY-4K7QX2`: the sample's service and place are German (sample data of the demo: leave it if it is a visitor's own words, else translate).
16. `/admin/orders` answers "Diese Seite gibt es nicht" in the demo although the team's role table names orders: right if orders are off there, but then the role table should not name them.
