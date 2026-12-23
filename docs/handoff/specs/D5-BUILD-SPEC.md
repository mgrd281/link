# D5 — creator dashboard: build contract

Base: `work/d3` at `15b7a677` (B8, D2, D3 in). It lacks D2's last commit `91637d49` (branch `work/d2`); the merged branch D5 is built on must contain it: it
lowers the byte limits (section 8) and lets `Panel`'s title row wrap (`app/screen.tsx`). Line numbers are of `15b7a677`: search for the quoted code, not for the
line. D4 and D6 are built at the same time on branches of their own: section 12 says who waits for whom.

Paths without a prefix are under `apps/web/src/`; `app/…` means `apps/web/src/features/app/…`; `src/app/…` means the routes and `globals.css` in
`apps/web/src/app/…`; `e2e/` and `scripts/` are in `apps/web/`.

**What was checked.** Every `path:line` was read in the tree above. Nothing was built, tested or opened in a browser: each pixel number is arithmetic from the
tokens, marked "≈", and has a test that measures it. Bytes are estimates with their basis (section 8).

## 1. Goal, and what ships

One notice at a time on Home, screens that fit their window, tablets with a design of their own, and one place per setting.

| Ships now, no answer needed | Waits for the owner (section 10) |
|---|---|
| Home: one notice with a fixed order; the next step in a phone's first screen | captions under the rail's icons |
| Settings in one order; "Veröffentlichen" as its own pane; no rows twice on a laptop | "Hinzufügen" on top of Page on laptops |
| Design: two rows of looks and "Alle 17 Vorlagen zeigen", at most 1.5 screens | Design inside Page and a Buchungen tab on phones |
| Tablets: Home in two columns, the live page beside Page, Arbeiten and Design | a "Buchungen" row in Settings |
| Media kit on phones: an overview, finished parts folded | |
| Save state in words; bookings beside the clicks in Stats (flag on); look pictures in en and ar | |

### Rules that decide everything below

- **Black and grey** (ADR 0062): semantic classes only; no palette, no `tint-*`; links bold with an icon and `hover:text-link-hover`, never inside running text.
  No shadow, no underline, tokens only. `console-guard.test.ts` and lint check it.
- **Budget of Home: 335,500 B**, last build 334,865 B, so ≈ 635 B are free (`FIRST_LOAD_RATCHETS["/[locale]/app"]` in `scripts/check-route-budgets.mjs` at
  `91637d49`; the tree at `15b7a677` still shows 339,228). `/app/design` has 476,500 B with 467,100 B used. If the base shows two numbers, the lower one counts.
  No ratchet is ever raised.
- **A lazy chunk never imports a component or context that Home's first load has** (Turbopack then cuts the shared chunks anew, ADR 0104); it gets them as props, as
  `app/home/booking-home.tsx:78` does with `NextStep`. Chunks that import such modules already (the palette, the publish sheet) may go on.
- **Two flags.** `bookingsEnabled` (`lib/flags.ts`, off on the live site) and `manualPublishingEnabled` (on in the demo; with real accounts only with
  `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, which the live site does not have, `docs/SUPABASE_SETUP.md:11, 247-248`). Off means: not drawn, not listed, the address answers
  404. Bookings' words are also left out of what the browser gets (`i18n/client-messages.ts:61`); publishing's words travel either way, as today.
- **Never touched:** Chili Massage and everything named `chili*` or `atelier` (section 4.4 keeps `atelier.webp` as it is), `NEXT_PUBLIC_BOOKINGS`, `features/legal`.

## 2. What is there today, and what is dropped

| Programme item | Found | Consequence |
|---|---|---|
| Task "Buchungen einrichten" in NextStep | done in B6 (`app/home/booking-home.tsx:54-84`) | dropped |
| Buchungen in rail, palette, PWA shortcut | done in B6 (`app/routes.ts:111-115`, `app/command-palette.tsx:100`) | dropped |
| Invite `lg:hidden` in Settings | done (`app/settings-screen.tsx:346`) | dropped |
| Design's tabs from the kit | done in D2 (`app/design-screen.tsx:308`) | dropped |
| SQL for the bookings' conversions | `public.my_booking_stats(from_day, to_day)` exists with a test (`supabase/migrations/20261220100000_bookings.sql:3521-3550`, `supabase/tests/bookings.test.sql:1824-1829`), nobody calls it | **no migration in D5** |
| Lapse time of a request | `my_bookings('requests')` returns `expires_at` (`app/bookings/types.ts:55`) | no migration |
| Home's order | `app/home-screen.tsx:105-158`: ProposalCard, prepared banner, PublishPanel, PublishingIntro, BookingCard, InstallHint, each in turn, all at once if they apply | 4.1 |
| "≤ 1.5 screens" | Design would still be ≈ 1,600 px at 1440×900 with two rows of today's cards; the limit is 1,350 | two rows alone are not enough: 4.3 |
| 720 px container for the side preview | the shell's main row is 768 px at 768×1024, and a phone held sideways is 844–932 px wide | from `md`, and never on a short screen: 4.5 |
| "on Page and Design" | Arbeiten is the second view of Page (ADR 0079 decision 4): the column would come and go when one switches between the two | Arbeiten gets it too: 4.5 |
| Taps on the page's own booking action | stored as `booking-action` (`packages/blocks/src/rules.ts:182`), which is no block: Stats and Home call it **"Entfernter Block"** (`app/analytics-screen.tsx:283-286`, `app/home-screen.tsx:293`) | a bug, fixed in 4.8 |
| `sm:` classes on Design and in the work layout | they follow the window, so beside a preview at 768 four font cards would share ≈ 319 px | container variants: 4.3 |
| **One-time hint** for moved navigation (programme, "Risks") | the navigation changes wait for the owner. The one setting that moves, "Manuell veröffentlichen", was never on the live site (its flag is off there), so nobody has a habit to unlearn | not built; the changelog, the palette's words and the help article name the new place |
| "Nicht erschienen" in Stats | `my_booking_stats` counts `no_show` over **all** bookings, the creator's own entries included, while the other numbers count visitors' bookings only | the line would not fit its neighbours; left out, to be added with the next bookings migration |
| D3's leftovers (D3 contract, "Dropped") | `app.settings.plan.soon`, `rewardSoon` ("Pro kommt mit dem Start"); `app.welcome.import.title` names Linktree first, which cannot be read | 4.9 |

## 3. Packages, order, ownership

```
base (D2 with 91637d49, D3)  →  settings  →  home ∥ design ∥ kit  →  closing
                                D4's package "look" merged  →  design
```

`settings` runs alone and is short, because it edits the shared lists. `home`, `design` and `kit` may start on their component files at the same time, but take the
e2e files marked † only after `settings` is merged. Then no file is in two packages that run together. `design` starts from a base that holds D4's package "look"
(both edit `app/design-screen.tsx`, section 12).

| Package | Builds | Owns while it runs |
|---|---|---|
| **settings** (alone, first) | 4.7, Pro's words and the import title (4.9) | `app/settings-screen.tsx`, `app/settings/publishing-screen.tsx` (new), `app/settings/{visibility-screen,plan-screen}.tsx`, `app/media-kit/kit-door.tsx`, `app/publishing/manual-switch.tsx`, `app/publishing/boundaries.test.ts`, `app/publishing/publishing-context.tsx` (one comment), `app/routes.ts`, `app/routes.test.ts`, `app/nav.tsx`, `app/command-palette.tsx`, `src/app/[locale]/app/(shell)/settings/publishing/page.tsx` (new), `features/errors/{gated-routes.ts,errors.test.ts}`, `features/errors/client-error/{shape.ts,shape.test.ts}`; e2e `settings-panes-app` (new), `publishing-app`†, `nav-fixes-app`†, `nav-panel-app`, `visibility-app`, `plan-app`, `settings-fixes-app`, `contracts-app`, `app-mode-app`, `security-headers-app`, `production-shape`, `app`† (line 189), `dashboard-polish`† (the address list), `media-kit-editor-app`† (test at 634) |
| **home** | 4.1, 4.2, 4.8 | `app/home-screen.tsx`, `app/home/*`, `app/publishing/{intro-card,publishing-intro,publishing-intro-lazy}.tsx`, `app/install/install-hint.tsx`, `features/ai/home-card.tsx`, `app/bookings/{types,read,real-client,demo-client}.ts` and their tests, `app/bookings/{lapsing.ts,lapsing.test.ts,stats-panel.tsx}` (new), `app/analytics-screen.tsx`, `app/clicked-label.ts` and test (new), `app/sample-stats.ts`, `app/console-guard.test.ts`, `messages/parity.test.ts`, `packages/config/eslint/kit-exceptions.js`; e2e `home-notices-app` (new), `stats-bookings-app` (new), `bookings-setup-app`, `publishing-app`†, `app`† (line 732), `orders-app`, `pwa-app` |
| **design** | 4.3, 4.4, 4.5 | `app/design-screen.tsx`, `app/editor-screen.tsx`, `app/work-screen.tsx`, `app/preview.tsx`, `app/screen.tsx`, `app/gate.tsx`, `app/use-media-query.ts`, `src/app/globals.css`, `features/directions/poster/{template-picker.tsx,template-previews.ts,template-previews.test.ts}`, `features/admin/templates-screen.tsx`, `assets/templates/*.{en,ar}.webp` (new), `scripts/capture-example-shots.mjs`; e2e `tablet-app` (new), `dashboard-layout-app`, `ui-fixes-app`, `dashboard-polish`†, `nav-fixes-app`† (only the last test) |
| **kit** | 4.6, save pill and motion picker (4.9) | `app/media-kit/{media-kit-screen,status-panel,overview}.tsx` (the last one new), `app/media-kit/{parts-done.ts,parts-done.test.ts}` (new), `app/shell.tsx`, `app/motion-picker.tsx`, `app/clips-for.ts` and test (new), `app/profile-form.tsx`; e2e `media-kit-overview-app` (new), `save-pill-app` (new), `media-kit-editor-app`†, `motion-picker-app` |
| **closing** (builder of home) | section 11, the matrix run | `features/marketing/pages/changelog.ts` and test, e2e `dashboard-matrix-app` (new), `docs/**`, `.claude/skills/**`, `scripts/check-route-budgets.mjs` |

**Message files** (`messages/{de,en,ar}.json`): each package edits only its namespaces, always in all three files, new keys at the end of their object.
settings: `app.settings.{panes,plan}`, `app.welcome.import`, `app.palette.words`, `app.publishing.setting`, `help.articles.veroeffentlichen`. home: `app.home`,
`app.publishing.notice`, `app.bookings.{home,stats}`. design: `app.design.showAll`. kit: `app.mediaKit`, `app.save`. closing: `sitePages.changelog`.

## 4. The design

### 4.1 Home: one notice, then the next step (home)

**The order** is one pure function, `app/home/notice-order.ts`, with a table test:

```ts
export type HomeNotice = "proposal" | "request" | "prepared" | "changes";
/** The one notice above Home's next step; null: none. The two offers (publishing, install) wait until there is none. */
export function homeNotice(has: Readonly<Record<HomeNotice, boolean>>): HomeNotice | null {
  return (["proposal", "request", "prepared", "changes"] as const).find((kind) => has[kind]) ?? null;
}
```

**Two places, still one notice at a time.** The four urgent kinds stand in the slot above everything. The two offers ("Änderungen erst zeigen …", "Linkyo als App")
stand directly **under** the next step and only while the slot is empty. Reason: an offer has a one-tap button (ADR 0098, owner decision D1) and is ≈ 155 px high;
above the step it would push the button to y ≈ 413. Under it, it can also never move the button when it loads late.

Screen, top to bottom (`app/home-screen.tsx:104-208`):

```tsx
const proposal = useWaitingProposal();                       // undefined: not answered yet; null: none
const [request, setRequest] = useState<HomeRequest | null | undefined>(BookingHome ? undefined : null);
const notice = homeNotice({ proposal: Boolean(proposal), request: Boolean(request), prepared, changes });
const pending = proposal === undefined || request === undefined;   // an answer that could still fill the slot

<Screen title=… lead={notice === null ? lead : undefined} preview wide>
  {/* the slot: ProposalNotice, RequestNotice, PreparedNotice or ChangesNotice (app/home/home-notices.tsx), or nothing */}
  <HomeIntents />
  <div className="@container"><div className="-mb-6 *:mb-6 *:break-inside-avoid @prose:columns-2 @prose:gap-6">
    {/* NextStep (with the booking step), "Nächste Buchungen", the setup sheet: one lazy component (4.2) */}
    {BookingHome ? (
      <Suspense fallback={ready ? null : <NextStep tasks={tasks} />}>
        <BookingHome tasks={tasks} ready={ready} NextStep={NextStep} kind={kind} blocks={doc.blocks} onRequest={setRequest} />
      </Suspense>
    ) : ready ? null : <NextStep tasks={tasks} />}
    <HomeOffers quiet={notice !== null} pending={pending} />
    {ready ? null : <AiHomeCard ready={false} />}
    … LinkCard and the rest as today
```

`prepared` = `site.prepared && !site.prepared.seen`; `changes` = `!app && publishing?.manual && publishing.unpublished`. Each of the four notices is a component of
its own, so its words (`useTranslations("app.bookings.home.lapse")` above all) are asked for only while it shows.

- `Notice` (new, `app/home/notice.tsx`, in the first load; it replaces the markup of three cards):

```tsx
export interface NoticeProps {
  kind: HomeNotice;
  icon: LucideIcon;
  title: ReactNode;
  text: ReactNode;
  /** Where the whole row leads: an address or an action, never both. */
  href?: string;
  onOpen?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  busy?: string;      // what screen readers hear while it works; the chevron becomes a Spinner
  blocked?: boolean;  // aria-disabled: focus stays, a press does nothing; `text` says why
  onDismiss?: { label: string; run: () => void };
}
<section aria-labelledby={titleId} data-home-notice={kind}
  className="relative flex items-start gap-3 rounded-lg border border-line-strong bg-group p-3 has-[[data-door]:focus-visible]:focus-field">
  <Tile icon={icon} />
  <div className="grid min-w-0 flex-1 gap-0.5">
    <h2 id={titleId} className="text-body font-semibold">
      {/* Link or button; busy or blocked: no hover fill */}
      <Link|button data-door aria-describedby={textId}
        className="text-start outline-none before:absolute before:inset-0 before:rounded-lg before:transition-colors before:duration-micro hover:before:bg-hover active:before:bg-pressed">{title}</Link|button>
    </h2>
    <p id={textId} className="line-clamp-2 text-small text-fg-secondary">{text}</p>
  </div>
  <Icon icon={icons.next} size="sm" className="mt-2 text-fg-tertiary" />
  {/* with onDismiss, in place of the chevron; `relative` puts it above the door */}
  <IconButton variant="ghost" size="sm" icon={icons.close} className="relative rounded-full pointer-coarse:before:-inset-2" …/>
</section>
```

  The heading stays a heading and holds the one door; the door's surface covers the whole row (`before:inset-0`), and the row shows the focus frame. The hover fill lies
  on that surface, over the group's own fill, as on Arbeiten's cards (`app/work-screen.tsx:374-377`); on the section it would replace `bg-group`. Tab order: door, then X.
  `icons.next` mirrors in Arabic as in `ListRow`. The X and the door of `changes` get `ref={handOffFocus}` (`publishing-context.tsx:112-122`, as in `intro-card.tsx:31`),
  so focus is not lost when they leave; today's banner loses it.
- **Heights at 390×844.** Notice: `p-3` 24 + title 24 + 2 + two lines 41 + border 2 ≈ 93, with the gap ≈ 117. NextStep's button stands at ≈ 235 (hint on one line) or
  ≈ 258 (two lines) without a notice, so at **≈ 352–375** with one. Titles have at most 27 letters (262 px of room at 390). **The rule: y < 400 in every state whose
  greeting fits on one line.** The greeting itself keeps its two lines (WCAG 1.4.10, `e2e/dashboard-polish.spec.ts:776-798`), so two edges may reach y ≤ 440, each with a
  notice: a name of 30 letters, and the health step of bookings (two-line title, three-line hint). At 440 the 48 px button still ends above the tab bar (780).
- At 320 px the text may be cut after two lines (`line-clamp-2`), so what matters stands first and a name last.

| Kind | Shown when | Door | Icon | Extra |
|---|---|---|---|---|
| `proposal` | `useWaitingProposal()` answers one | link `/app/proposals/<id>` | `icons.ai` or `craftedIcon`, by `aiAssisted` as today | keeps `data-proposal-card` |
| `request` | flag on, and an open request lapses within 2 hours | link `/app/bookings?booking=<id>` | `icons.booking` | see 4.2 |
| `prepared` | see above | link `/app/preview` | `thanksIcon` | X with the code of `home-screen.tsx:125`; "Bearbeiten" goes: Page is one tap away in the tab bar |
| `changes` | see above | button, `openSheet()` | `icons.upload` | below |

- **`useWaitingProposal(): WaitingProposal | null | undefined`** (`app/home/use-waiting-proposal.ts`, new; the read of `app/home/proposal-card.tsx:17-51`, that file goes):
  `undefined` until the read has answered, `null` for none, for a failed read and at once in the demo (`!supabaseEnabled`).
- **`changes`** replaces `<PublishPanel />` on Home. Title `publishing.notice.title`, text `publishing.panel.body` with `usePublishedDate(publishing.publishedAt)`
  ("Besucher sehen die Version vom …"). The sheet it opens has the preview row and "Veröffentlichen" (`app/publishing/publish-sheet.tsx:129-135`), so nothing is lost; the
  phone's bar and the laptop's toolbar keep their button. While `busy`: `aria-disabled`, a `Spinner`, `app.publishing.busy` as `sr-only`. While `usePublishBlock()` answers:
  `aria-disabled`, and the text is the reason `app.save.<block>`, wrapped in `<span className="text-danger-strong">` except for `unsavedLegal`, as in
  `publish-panel.tsx:62-66`. `PublishPanel` itself stays for app mode (`app/screen.tsx:204`), where it is the only publish button and stands above the slot, as today.
- **`HomeOffers`** (`app/home/offers.tsx`): `const offer = usePublishingOffer()` (the condition of `publishing-intro-lazy.tsx:33-37`, exported from there as a hook), then

```tsx
{offer && !quiet ? <PublishingIntroLazy /> : null}
<InstallHint show={!quiet && !pending && !offer} />
```

  `publishing/boundaries.test.ts` allows `publishing-intro` only from `publishing-intro-lazy.tsx`: that stays so. **`InstallHint` stays mounted at one place in the tree** and
  gets `show`: it decides and remembers "shown once" only while `show` is true (`install-hint.tsx:48-51`: `show &&` in the condition; `:57`: return `null` while `!show`).
  It waits for `pending`, because it may show only once in a browser: a proposal that answers a moment later would use it up unseen. The publishing offer need not wait: showing it
  does not use it up.
- Both offers become the compact form: surface `flex items-start gap-3 rounded-lg bg-group p-3 lg:border lg:border-line`, `Tile` (`icons.live`, `icons.install`), title, text, the
  button `size="sm"` under the text (`mt-2 justify-self-start`; its target on touch is 48 px, `packages/ui/src/button.tsx:35`), X as above. `IntroCard` keeps its props, its
  placeholder role and both `aria-disabled` states. The words stay.
- `AiHomeCard ready={false}` moves **behind** NextStep and the offers: it is ≈ 180 px high and stood before the next step (`home-screen.tsx:161`), so no real account with AI could
  meet y < 400. No ADR asks for its lead.
- **Two columns from a 640 px container** (`@prose` for `@column-wide`) at the four places that make the columns: `home-screen.tsx:160` (twice), `:169`, `:185`. In the week card
  `:353` `md:text-h2` becomes `@column-wide:text-h2` (Home's container is its nearest one, and a 340 px column is a phone's width); `:384` stays at `@column-wide`. While
  building: step, offer | link. Ready: bookings, offer, link, to-do | week, media kit, invite. The rule follows the container, so it holds on laptops too: at 768×1024 the
  container is 704 px (columns ≈ 340), at 1024 ≈ 888 px, from 1200 to ≈ 1398 beside the preview ≈ 712–839 px (columns ≈ 344–407 px; one column today), wider than that as today.
- `app.home.next.actions.links` → "Inhalte hinzufügen".
- Motion: none new. The slot does not animate. **SA-4:** the notice has a border, so it stays visible in forced colours.
- `packages/config/eslint/kit-exceptions.js:19`: the line for `home/proposal-card.tsx` goes (`bg-group` is not flagged by the rule).

### 4.2 Bookings on Home (home; flag on only)

`BookingHomeCard` and `BookingNextStep` become one component **`BookingHome`** in `app/home/booking-home.tsx`, returning a fragment of direct children for the columns: NextStep,
`NextBookings` (unchanged markup), the setup sheet; the `?bookings=setup` effect moves along. So **while a step is open "Nächste Buchungen" stands under it; on a ready page
directly under the slot.** The programme puts the card below the slot in every case; with a notice above it the button would be at ≈ 509. The acceptance (y < 400) decides.

```ts
// app/bookings/lapsing.ts
export interface LapsingRequest { id: string; name: string | null; expiresAt: string }
/** The open request that lapses first, if that is within 2 hours; null otherwise. Pure, tested. */
export function lapsingRequest(rows: readonly BookingRow[], now: number): LapsingRequest | null
/** What Home gets: the request and its time, already written out in the creator's zone. */
export type HomeRequest = LapsingRequest & { time: string };
```

- Read: only while `live.state?.counts.requested > 0`: `live.client.list({ filter: "requests" })`, once per new `state` (it is refreshed on focus, `app/bookings/live.ts:143ff`).
  ADR 0110 §14 says Home reads only `my_bookings_state()`: the new ADR records this second read and its condition. The list answers 50 rows, soonest start first; with more than
  50 open requests a later one can be missed.
- **`onRequest` always answers**, in an effect: `null` when `state` has no requests, when `live.failed` is true, when the list fails or belongs to another account; the request with
  its `time` otherwise. Until then Home's `request` stays `undefined`, and only the install hint waits.
- Clock: one `setTimeout` to the next moment that matters (2 h before the earliest lapse, or the lapse itself), not an interval. At the lapse: `null`, then `refreshBookings()`.
- `time`: `Intl.DateTimeFormat(bookingLocale(lang), { hour: "2-digit", minute: "2-digit", timeZone: state.settings.timeZone })`, as in `booking-home.tsx:116`. It is handed over
  finished, so the first load needs no date code. The words live under `app.bookings.home.lapse`, which the browser gets only with the flag. Without a name: `bodyNoName`.
- The demo seeds a request that lapses in 10 minutes (`app/bookings/demo-client.ts:248`), so the demo with the flag shows this notice first. Tests of other notices empty the
  demo's requests first (section 7).

### 4.3 Design (design)

**Numbers at 1440×900.** Everything but the grid ≈ 780 px (the bar and the gaps 136, the look panel's title, filter and line 190, "Anpassen" 454). The limit of 1,350 leaves the
grid ≈ 570. Today's cards need 822 for two rows. A crop to 4:5 would fit, but hides the name on the photo looks (Nocturne and Daylight then look the same). So: **the whole 9:16
picture, smaller, six in a row.** At 1440 a picture is ≈ 113 px wide, as large as in the phone's row (≈ 108); two rows ≈ 501 px, the page ≈ **1,281 px** on a dark look and
≈ **1,306 px** on a light one, where D4's switch is ≈ 25 px higher than the hint beside it.

`TemplatePicker` gets `capped?: boolean` (only Design passes it; the welcome flow, `welcome-screen.tsx:680`, and the prototype, `poster/dashboard.tsx:142`, stay as they are). With
`capped`:

- Grid from `lg`: `lg:grid-cols-4 lg:@prose:grid-cols-6` instead of 3/4/5 (`template-picker.tsx:101`). Below `lg` the row that scrolls stays, but its cards follow the room:
  `auto-cols-[38%] @creator:auto-cols-[26%]` in place of `sm:auto-cols-[26%]`.
- **The chosen look stands first**, fixed when the picker opens: `const [lead, setLead] = useState(value)`, order `orderTemplates(lead ? [lead] : [])`. Picking another one does not
  reorder.
- **Folded** is the start: `const [open, setOpen] = useState(false); const folded = capped && !open && ids.length > 12;`. One rule for the card at `index`:
  `folded && id !== value && (index >= 12 ? "lg:hidden" : index >= 8 ? "lg:hidden lg:@prose:grid" : undefined)`. `display: none` takes a card out of the arrow keys too. No card
  leaves the page, so counts in tests hold. The chosen card is never hidden: after an undo from outside it may show as a 13th card in a third row until the next visit.
- The card's description is `lg:hidden` and the text's `px-1` becomes `max-lg:px-1` ("Leuchttisch" must fit a card of ≈ 84 px at 1200): the line under the grid names and describes
  the chosen look (`:143-151`).
- The line under the grid becomes a row, `flex flex-wrap items-center justify-between gap-x-4 gap-y-2`: the text (still `aria-live`), and at its end
  `<Button variant="ghost" size="sm" aria-expanded={open} aria-controls={gridId} className="max-lg:hidden">` with "Alle 17 Vorlagen zeigen" (count from `TEMPLATE_IDS.length`) and
  `icons.expand`, turned by `rotate-180` when open with the classes of `app/disclosure.tsx:44` (reduced motion: no turn). A press toggles `open`; folding again also calls
  `setLead(value)`, so the choice is first again. The words do not change; `aria-expanded` says the state. Focus stays on the button. Not drawn while the filter shows 12 or fewer
  ("Portfolio" has 7).
- A second constant beside the first in `template-previews.ts:52`: `TEMPLATE_PREVIEW_SIZES_CAPPED = "(min-width: 64rem) 10rem, (min-width: 40rem) 30vw, 45vw"`, used only when `capped`.
  The first stays for the welcome flow, the prototype and the team's Vorlagen (`admin/templates-screen.tsx:9, 21`).

In `design-screen.tsx` and `work-screen.tsx`:

- **Room, not window.** `Tabs` of the panel "Anpassen" stands in `<div className="@container min-w-0">`. `sm:grid-cols-4` (226) → `@creator:grid-cols-4`, `sm:grid-cols-3` (246) →
  `@creator:grid-cols-3`. `WorkLayoutControl` (on Design and on Arbeiten) gets the same wrapper around its fieldset, and `sm:grid-cols-2` (`work-screen.tsx:157`) → `@creator:grid-cols-2`.
  `@creator` is 560 px: a window of 640 px has 576 px in the panel, so windows without the column look as today. `sm:` on the segmented controls (212, 262) stays: they fit 319 px.
- **"Hintergrund" with D4's switch.** D4 puts the switch "Im Dunkelmodus dunkel zeigen" after the hint (`:218`) while `mode === "light" && autoFits(resolved.layout)`. Name that
  condition `auto`. Under the `h3`: `<div className={cn("grid min-w-0 grid-cols-1 gap-3", auto && "@prose:grid-cols-2 @prose:items-start @prose:gap-6")}>`; its first child is a grid with the
  segmented control and the hint, the second D4's `SwitchRow`, unchanged. Without the switch one column, as today. Without this the page would be ≈ 1,390 px on a light look.
- "Auf Vorlage zurücksetzen" (`:319-335`) adds 73 px once something is customised. From `lg` it moves into the panel's title row:
  `Panel action={<span className="flex min-h-control-sm items-center">…</span>}` with the button `size="sm"` there, `max-lg:hidden`, and the old place `lg:hidden`. The row keeps its
  height (32 px) with and without the button, so nothing moves when the first colour is picked.
- A page with projects also shows "Projekte" (`WorkLayoutControl`), about 200 px more; the limit is measured on a page without projects.

### 4.4 Pictures of the looks in en and ar (design)

Today every language sees German words inside the 17 pictures. `scripts/capture-example-shots.mjs:93-101`: `template(id, locale = "de")` writes `<id>.webp` for de, `<id>.<locale>.webp`
otherwise, and opens the prototype in that language (its sample has all three, `loadSamplePage(locale)`); new arguments `templates:en`, `templates:ar` and `template:<id>:<locale>`.
All of them skip `atelier` (another tool owns it), and `templates` skips it from now on too. Result: **32 new files**.
Take them on a build that holds D4's packages first and look (they change what the prototype draws). Then run `templates` as well and compare by eye: a German file is replaced only where its
picture visibly differs, so that one look shows the same page in all three languages; otherwise it keeps its bytes.
`template-previews.ts` exports `templatePreview(id, locale): StaticImageData | undefined` (its language, else German) and keeps `TEMPLATE_PREVIEWS`; `template-picker.tsx:104` and
`admin/templates-screen.tsx:18` call it with `useLocale()`. The test asks for en and ar of every look but `atelier`, WebP, under 120,000 B. A person looks at the 32 pictures before the
commit: no cut words, Latin digits, Arabic mirrored.

### 4.5 Tablets: the page beside Page, Arbeiten and Design (design)

- `use-media-query.ts`: `SIDE_PREVIEW_QUERY = "(width >= 48rem) and (height > 30rem), (width >= 75rem)"`, built from `breakpoint.md`, `viewport.short` and `breakpoint.desk`. The
  height keeps a phone held sideways as it is.
- `Screen`'s `preview` becomes `boolean | "tablet"`. Page (`editor-screen.tsx:244`), Arbeiten (`work-screen.tsx:303`) and Design (`design-screen.tsx:272`) pass `"tablet"`. In the shell that
  draws `<PreviewAside from="md" />`; `PreviewAside` and `PreviewColumn` get `from?: "desk" | "md"` (default `desk`: Home, Settings and the media kit do not change). Outside the shell (the
  team area) `"tablet"` is the same as `true`: `PlainPreviewAside`, from `xl`.
- `PreviewColumn` mounts while its own query matches (`from="md"`: `SIDE_PREVIEW_QUERY`, else `DESK_QUERY`). With `from="md"` its classes are
  `md:flex md:w-[calc(var(--container-preview-compact)+var(--spacing-8))]` in place of the two `desk:` ones, and below `lg`, where the bars are,
  `max-lg:top-16 max-lg:h-[calc(100dvh-var(--spacing-32)-env(safe-area-inset-bottom))]`; from `lg` `top-0 h-dvh`, from `xl` the wide form, as today. Marker `data-preview-aside="md"`.
  The column shows a whole phone screen, so, as on laptops today, it does not scroll to the part being changed.
- App mode has no bars: in `src/app/globals.css`, inside the `max-lg` block of `:root[data-app="ios"]` (`:273`), `[data-preview-aside] { top: 0; height: 100dvh }`.
- Room left: ≈ 351 px at 768 (a phone's 358), ≈ 535 px at 1024. Arbeiten's covers stand two in a row in both (`COVERS`, `work-screen.tsx:282`), four from 1200; "Inhalte | Arbeiten" fits.
- **Preview button** on the three screens: `const beside = useMediaQuery(SIDE_PREVIEW_QUERY)`; `{inShell && beside ? null : <PreviewButton className={…as today} />}`. So in the shell it shows only
  from `lg` on a low window, and in the team area it stays until `xl`, where its own column begins. (Arbeiten exists only in the shell: there `beside` alone decides.) The sheets' own preview buttons (`edit-sheet.tsx:161`, `add-sheet.tsx:535`) stay: below `lg`
  a sheet covers the column.
- **Design's pinned copy** (`:282-289`): `wide || beside ? null : …`. `WIDE_QUERY` (47, 103) stays: on a low window from `lg` neither the copy nor the column shows, as today. The team area's
  copy (`:291-296`) stays as it is.
- `src/app/globals.css`, **before** the rule at `:91-101`, so that rule wins from `desk` and `xl`:

```css
:root:has([data-preview-aside="md"]) {
  @variant md { --toast-end: calc(var(--container-preview-compact) + var(--spacing-8)); }
  /* Below lg a sheet covers the whole width, so its backdrop must too. */
  @variant lg { --preview-column: calc(var(--container-preview-compact) + var(--spacing-8)); }
}
```

  At 1024 a side sheet (640 px) fits beside the column (352 px).
- `gate.tsx:149-157`: for `/app/editor`, `/app/work` and `/app/design` the loading frame draws the column from `md` (`max-desk:short:hidden`), with the top bar over the full width: the bar
  gets `md:-me-[calc(var(--container-preview-compact)+var(--spacing-8))]`, the column the marker `data-splash-aside` and `max-lg:mt-16 max-lg:h-[calc(100dvh-var(--spacing-32))]`; in app mode it has
  neither margin nor bars (same block of `globals.css`: `[data-splash-aside] { margin-top: 0; height: 100dvh }`). So nothing jumps when the screen arrives.
- Arabic: `border-s`, `me`, `end` mirror by themselves; the column stands at the left.

### 4.6 Media kit on phones (kit), below `lg` only

- **Overview**, new `app/media-kit/overview.tsx`, first in `ColumnGroups` as `<ListGroup title={t("overview.title")} titleId="kit-overview" className="lg:hidden">`: eight `ListRow`s in the order of the
  laptop's panel (`app/nav.tsx:293-302`): Status, Vorstellung, Reichweite, Publikum, Bisherige Kooperationen, Ausgewählte Arbeiten, Leistungen, Geschäftskontakt (the words of
  `mediaKit.sections`). `value`: for Status the Badge the group shows (`status-panel.tsx:179`, moved into a small `KitStateBadge`), else `icons.success` or `todoIcon` with the existing words
  `checklist.done` / `checklist.todo`. Words and shape, never colour alone. Each row is a button that opens its part and leads to its heading with `lead(id)` (`status-panel.tsx:40-46`, exported; it
  honours reduced motion). ≈ y 233 to 671 at 390×844, above the tab bar at 780.
- **Done** is a pure function with a test (`parts-done.ts`): intro = `kit.intro`, or a topic, or a language; reach, collabs, work, offer, audience = `kitChecklist(doc)`; contact =
  `kitReadiness(doc).email`.
- **Folding**: each of the seven parts after Status stands in a `div` with `folded && "max-lg:hidden"`. The set of folded parts is fixed when the screen opens (`useState(() => …)`), a part folds only
  while it is still done, and a tap in the overview opens it for this visit. **An address with a part in it opens that part**: the `useState` initialiser reads `window.location.hash` (guard:
  `typeof window`) and leaves a part whose id it names out of the set. It must be the initialiser: the shell's `useJumpToHash` (`nav.tsx:372-387`) runs in an effect and removes the hash. The DOM and
  the ids stay, so `lead()` and the fix buttons work; `lead(id)` opens the part first. "Stimmen", the address and "Auf deiner Seite" never fold. The `break-before-column` wrapper
  (`media-kit-screen.tsx:81`) is the audience part's `div` and keeps its place on laptops.
- The status group's checklist (`status-panel.tsx:223`) becomes `max-lg:hidden`: the overview says the same.
- Footer-link switch (`:364-371`): `busy={kit.on !== true}` (the row's `aria-disabled` with focus kept, `switch-row.tsx:63-68`) and, while off, the hint `status.footerLinkOff`. The row does not set
  `aria-busy`, so nothing says "loading".

### 4.7 Settings (settings)

- **One order, one list** (`routes.ts:233`): `SETTINGS_PANES = ["plan", "address", "legal", "visibility", "publishing", "account"] as const`, and beside it the pure
  `settingsPanes(publishing: boolean): readonly SettingsPane[]` (all, or all without `publishing`). The three lists call it with `usePublishing()?.available === true`, which is false with the flag off
  and where the database cannot do it: the section panel (`usePanelItems`, `nav.tsx:306-307`), the palette (`command-palette.tsx:104`) and the list on the screen. So nobody is led to a
  pane that can do nothing. `PANE_ICONS` (`command-palette.tsx:19`) gets `publishing: icons.live`.
- The list on the screen: the group "Seite" gets, after Sichtbarkeit,
  `<ListRow icon={icons.live} title={t("panes.publishing")} value={manual ? stateOn : stateOff} href="/app/settings/publishing" />` under the same condition.
- **The pane** `/app/settings/publishing` (`app/settings/publishing-screen.tsx`): `Screen` with `back` as `visibility-screen.tsx` has it, title `panes.publishing`, `preview`, not `grow` (one group: a second
  column would be empty), and `<ManualSwitch />`, which leaves `visibility-screen.tsx:213`. Somebody who types the address while `!publishing?.available` sees one `Panel` with
  `setting.unavailable` in place of the switch. The page file copies `settings/plan/page.tsx`. Visibility keeps `usePublishing()` for its notes.
- The switch's group loses `title` and `titleId` (`manual-switch.tsx:71-73`): the screen's h1 says "Veröffentlichen" already. The id `visibility-publishing` goes (only two specs used it, section 7);
  the words `publishing.setting.group` go. The switch keeps its id `manual-publishing`, its footer and its dialog.
- **Flag off: a real 404**: `gatedRouteMissing(area, segments, payments, bookings, publishing = manualPublishingEnabled)`: `first === "settings" && id === "publishing"` → `!publishing`. One row more in
  `production-shape.spec.ts:55-75` (`MUST_404`), for the three languages.
- **Lists that must know the pane**: `RouteTitle` and `ROUTES` (`routes.ts:57-104`), `HELP_FOR` → `"/app/settings/publishing": "veroeffentlichen"` with `HELP_REQUIRES.veroeffentlichen = "publishing"`;
  `client-error/shape.ts:31`. Not `grownPaths`.
- **No rows twice from `lg`.** The panel lists the panes, and the rail always shows the media kit, Invite and the team area. In the browser (`const twice = app ? undefined : …`; **in app mode nothing is
  newly hidden**, no panel and no rail is drawn there):

| Row or group | Class |
|---|---|
| Plan group | `lg:hidden lg:nav-folded:grid` |
| Address, publishing | `lg:hidden lg:nav-folded:list-item` |
| Legal | the same, only while it is complete; else always shown |
| Visibility | the same, only while the page is neither paused nor hidden from search; else always shown, because the panel shows no value |
| Account group (account, team area, Invite) | the group `lg:hidden lg:nav-folded:grid`; inside, team area and Invite `lg:hidden` (nothing is left of them on a laptop, folded or not) |
| Media-kit door | `lg:hidden` |

  With the panel folded the panes' rows are back. `PlanRow` (`app/settings/plan-screen.tsx:441`) needs nothing (its group carries the class); `KitDoor` (`app/media-kit/kit-door.tsx:27`) gets a
  `className` for its settings form. "Profil" stays first in its group and "Sprache der Seite" last, so no hairline (`list.tsx:18-22`) stands alone and no empty card is left.
- `boundaries.test.ts:65` names `publishing-screen.tsx` as the only importer of the switch; the comments in `manual-switch.tsx:26-27` and `publishing-context.tsx:22` name the pane.

### 4.8 Stats (home)

- Grid `items-start` (`analytics-screen.tsx:466`): short lists end where they end.
- **The label**, one pure function for Stats (`:283-286`) and Home's week (`home-screen.tsx:293`), `app/clicked-label.ts`:
  `clickedLabel(key, block, words: { block: (block: Block) => string; booking: () => string; removed: () => string })`: the block's label, else for `BOOKING_ACTION_ID` (`@linkyo/blocks/rules`) the
  words `booking.action.title` ("Termin buchen"; they reach the dashboard with the flag off too, `i18n/client-messages.ts:169`), else `removedBlock`.
- **"Buchungen"** (flag on, and `state.settings.revision > 0`): `app/bookings/stats-panel.tsx`, lazy, last in the grid so its late arrival moves nothing. It gets `Panel`, `from`, `to`, `clicks` as props and
  reads `useBookingsLive(locale)` itself. A `<dl>` with four lines: clicks on „Termin buchen“ (the sum of `booking-action` and of the page's booking blocks; left out in the demo when the sample has
  none), gebucht oder angefragt (`booked`), bestätigt (`confirmed`), abgesagt oder abgelehnt (`cancelled + declined`). Counts only, no percentage: a click and a booking may fall on two days, and page
  statistics use Berlin days, bookings the creator's (ADR 0110 §21). One line says that days are those of the booking.
- `BookingsClient.stats(from: Day, to: Day): Promise<BookingDayStats[]>` in `types.ts`; real: `rpc<unknown>("my_booking_stats", { from_day: from, to_day: to })` with `readDayStats` in `read.ts` (pattern
  `readExportRow`); demo: counts its rows by `createdAt` with the SQL's rules. `BookingDayStats` holds `day` and the four counts used (`booked`, `confirmed`, `cancelled`, `declined`). A failed read
  hides the panel.
- `sample-stats.ts:36`: `"booking"` joins `CLICKABLE`.
- The programme says "Taps auf Termin buchen"; the screen's word is "Klicks" (`app.analytics.clicks`), so the line says "Klicks".

### 4.9 Small ones (kit; the last line: settings)

- **Save pill** (`shell.tsx:181-213`): `SaveStatus` gets a third layout, `"bar"`, which only the phone's bar uses (both places in `BarSlot`); the 64 px rail keeps `compact` and its glyph. The comment at `:138-153`
  says so. For the four states below: a 44 px high target around
  `inline-flex h-control-sm items-center gap-1 rounded-full bg-tinted px-2 text-caption font-semibold text-tinted-fg` (the two failures `text-danger-strong`), glyph `size="sm"` and the short word; the word is
  `max-xs:sr-only`, so 320 px shows the glyph. ≈ 121 px wide; free are ≈ 136 at 360 and ≈ 166 at 390. `saved` stays words for screen readers; `unpublished` stays the publish button (`:251-261`).

| State | Seen | Read out |
|---|---|---|
| `saving` | `save.saving` | the same |
| `error` | `save.short.failed` | the same |
| `tooLarge` | `save.short.failed` (`aria-hidden`) | `save.tooLarge` (`sr-only`): the reason, once |
| `unsavedLegal`, a link | `save.short.failed` | that word, then `save.unsavedLegal` (`sr-only`): the visible word is in the link's name (WCAG 2.5.3), and so is the whole sentence three specs look for |

- **Motion picker** (`motion-picker.tsx:136`): `MotionPicker` gets `kind` (from `useSite().site.kind`, passed by `profile-form.tsx:107`). `clipsFor(kind, chosen)` (pure, tested): **no kind known → all clips, as
  today**; a kind → the clips whose `topic === kind`, plus the clip already chosen. All four clips are `warehouse` (`features/creator/motion-library.ts:21`): a musician sees "Ohne" and "Eigener Link", and the
  empty grid is not drawn.
- **Pro's words** and the welcome flow's import title: section 5. `e2e/plan-app.spec.ts:125-133` and `e2e/app.spec.ts:189` name them.

## 5. The words

Keys are under `app.` unless they start with `help.` or `sitePages.`. "new" and "text" (an existing key gets this text). Brand names in Arabic stand in `<bdi>` where the key is read with `t.rich`.

| Key | de | en | ar |
|---|---|---|---|
| `home.next.actions.links` (text) | Inhalte hinzufügen | Add content | أضف محتوى |
| `home.proposal.bodyTeam` (text) | Unser Team hat deine Seite gestaltet. Schau sie dir an. | Our team designed your page. Have a look. | صمّم فريقنا صفحتك. ألقِ نظرة عليها. |
| `home.proposal.bodyAi` (text) | Von unserer KI entworfen, von unserem Team geprüft. | Drafted by our AI, checked by our team. | صمّمها ذكاؤنا الاصطناعي وراجعها فريقنا. |
| `home.preparedTitle` (text, no `{name}`) | Deine Seite ist fertig | Your page is ready | صفحتك جاهزة |
| `home.preparedBody` (text) | Unser Team hat sie für dich vorbereitet. Schau sie dir an. | Our team prepared it for you. Have a look. | جهّزها لك فريقنا. ألقِ نظرة عليها. |
| `publishing.notice.title` (new) | Änderungen noch privat | Changes still private | تغييراتك ما زالت خاصة |
| `bookings.home.lapse.title` (new) | Antworte bis {time} | Answer by {time} | أجب قبل الساعة <bdi>{time}</bdi> |
| `bookings.home.lapse.body` (new) | Sonst verfällt die Terminanfrage von <bdi>{name}</bdi>. | Otherwise you lose the booking request from <bdi>{name}</bdi>. | وإلا تنتهي صلاحية طلب الحجز من <bdi>{name}</bdi>. |
| `bookings.home.lapse.bodyNoName` (new) | Sonst verfällt die Terminanfrage. | Otherwise you lose the booking request. | وإلا تنتهي صلاحية طلب الحجز. |
| `bookings.stats.title` (new) | Buchungen | Bookings | الحجوزات |
| `bookings.stats.lead` (new) | Gezählt an dem Tag, an dem gebucht wurde. | Counted on the day the booking was made. | تُحتسب في اليوم الذي تم فيه الحجز. |
| `bookings.stats.clicks` (new) | Klicks auf „Termin buchen“ | Clicks on “Book an appointment” | النقرات على «احجز موعدًا» |
| `bookings.stats.booked` (new) | Gebucht oder angefragt | Booked or requested | محجوز أو مطلوب |
| `bookings.stats.confirmed` (new) | Bestätigt | Confirmed | مؤكَّد |
| `bookings.stats.cancelled` (new) | Abgesagt oder abgelehnt | Cancelled or declined | ملغى أو مرفوض |
| `design.showAll` (new) | Alle {count} Vorlagen zeigen | Show all {count} templates | عرض كل القوالب ({count}) |
| `mediaKit.overview.title` (new) | Überblick | Overview | نظرة عامة |
| `mediaKit.status.footerLinkOff` (new) | Der Link erscheint, sobald dein Media-Kit eingeschaltet ist. | The link appears once your media kit is on. | يظهر الرابط عند تفعيل ملفك الإعلامي. |
| `save.short.failed` (new) | Ungespeichert | Not saved | غير محفوظ |
| `settings.panes.publishing` (new) | Veröffentlichen | Publishing | النشر |
| `publishing.setting.stateOn` / `stateOff` (new) | Manuell / Automatisch | Manual / Automatic | يدوي / تلقائي |
| `publishing.setting.unavailable` (new) | Manuell veröffentlichen geht gerade nicht. Deine Änderungen sind nach spätestens einer Minute öffentlich. | Publishing manually isn't available right now. Your changes are public within a minute. | النشر اليدوي غير متاح حاليًا. تصبح تغييراتك منشورة خلال دقيقة على الأكثر. |
| `palette.words.publishing` (new) | manuell automatisch privat live Änderungen | manual automatic private live changes | يدوي تلقائي خاص مباشر تغييرات |
| `settings.plan.soon` (text) | Pro kommt später. | Pro is coming later. | يأتي <bdi>Pro</bdi> لاحقًا. |
| `settings.plan.rewardSoon` (text) | Pro für immer gehört dir. Pro kommt später, und du zahlst nie dafür. | Pro for life is yours. Pro is coming later, and you'll never pay for it. | <bdi>Pro</bdi> مدى الحياة لك. يأتي <bdi>Pro</bdi> لاحقًا، ولن تدفع مقابله أبدًا. |
| `welcome.import.title` (text) | Hast du schon eine Linkseite? | Already have a link page? | هل لديك صفحة روابط بالفعل؟ |

**Used as they are:** `publishing.panel.body` ("Besucher sehen die Version vom {date}.") for the `changes` notice, `save.saving`, `save.tooLarge`, `save.unsavedLegal`, `mediaKit.sections.*`, `mediaKit.checklist.*`.
**Go:** `home.preparedView`, `home.preparedEdit`, `home.proposal.cta`, `publishing.setting.group`. **`help.articles.veroeffentlichen.body.0`:** only the place name changes: „Einstellungen“ › „Veröffentlichen“;
“Settings” › “Publishing”; «الإعدادات» › «النشر». The QR sentences keep „Sichtbarkeit“.

**Changelog** `sitePages.changelog.entries.dashboardFocus` (title, three lines; date = the day the work lands, on top; nothing switched off is named: no bookings, no publishing):

- de: "Ein aufgeräumtes Dashboard" · "Start zeigt oben immer nur einen Hinweis, dein nächster Schritt bleibt im Blick." · "Auf Tablets siehst du deine Seite beim Bearbeiten daneben; Design zeigt zuerst zwei Reihen Vorlagen." · "Einstellungen haben überall dieselbe Reihenfolge; auf Laptops stehen Plan, Seitenadresse, Impressum, Sichtbarkeit und Konto links in der Leiste."
- en: "A tidier dashboard" · "Home shows one notice at a time, so your next step stays in sight." · "On tablets your page sits beside you while you edit; Design starts with two rows of templates." · "Settings keep one order everywhere; on laptops, plan, page address, legal notice, visibility and account are in the sidebar on the left."
- ar: "لوحة تحكم أكثر ترتيبًا" · "تعرض الرئيسية تنبيهًا واحدًا فقط في كل مرة، فتبقى خطوتك التالية أمامك." · "على الأجهزة اللوحية ترى صفحتك بجانبك أثناء التعديل، ويبدأ التصميم بصفّين من القوالب." · "للإعدادات ترتيب واحد في كل مكان؛ وعلى الحاسوب تجد الخطة ورابط الصفحة والبيانات القانونية والظهور والحساب في الشريط على اليمين."

`changelog.test.ts` ("on top" test, `CHANGELOG[0]`) names the first entry: closing adapts it. In `messages/parity.test.ts` nothing named goes away; home adds `app.publishing.notice.title` to the list at `:172-190`.

## 6. Data and SQL

**No migration.** Used as they are: `my_bookings('requests')` and `my_booking_stats`, both in `20261220100000_bookings.sql`. On the live site neither is called: without the flag the booking chunk is not even
loaded. With the flag on and the migration missing, both reads fail quietly: no notice, no panel. `my_proposals()` is read as today; where it is missing, the answer is "none". Without the manual-publishing
migration the store says `publishing: "unavailable"` (`features/account/supabase-store.ts:464-486`): no row, no panel item, no palette entry, no notice, no offer. Nothing new is stored in the browser, and
nothing in the page document changes.

## 7. Tests

### Builds, and where a test runs

A spec named `*-app` runs in both Playwright projects (`desktop` 1440×900 and `mobile`, a Pixel 7; `playwright.config.ts:28-31`): a test that sets its own window skips `isMobile`, one about phones uses the mobile project or sets a
phone with touch. Four builds exist, no fifth is made: **demo** (flag off), **demo with bookings**, **real accounts** on the local stack (tests named `@real`), **production shape**. What only real accounts have is answered in the
browser on the real-accounts build with `page.route`, as `e2e/team-fixes-app.spec.ts:273-286` does.

### One per acceptance line (each fails on the base)

| Acceptance | Test | Build |
|---|---|---|
| NextStep's button above y = 400 at 390×844 with every notice on | `home-notices-app`: a request that lapses, `prepared`, private changes, the install offer (`OFFER` of `pwa-app`): exactly one `[data-home-notice]` (`request`), button y < 400; then each goes in turn (`request` → `prepared` → `changes` → install hint) and y stays < 400; an account from before manual publishing: `prepared` → the publishing offer → the install hint; de, en, ar. The two edges of 4.1 (30-letter name in de and ar; the health step), each with a notice: y ≤ 440 | demo with bookings |
| the same with bookings off | same file: `prepared` → `changes` → install hint; no booking word in the page | demo |
| a proposal comes first, and costs no install hint | same file, `@real`: `**/rest/v1/rpc/my_proposals` answers one proposal after a delay: `[data-home-notice=proposal]`, and `localStorage["linkyo.installHint"]` is still unset; answered with none: the hint shows | real accounts |
| Home in two columns | same file: 768×1024, 1024×768, 1280×800, building and ready: the first two groups side by side, no sideways scroll, nothing cut in the week card, the link card and the invite row (`scrollWidth ≤ clientWidth`), de and ar | demo |
| Design ≤ 1.5 screens at 1440×900 | `dashboard-layout-app`: `document.documentElement.scrollHeight <= 1350` for Nocturne and Daylight (a dark look, and a light one with D4's switch), each plain and customised, page without projects | demo |
| Two rows, nothing lost | `dashboard-layout-app`: open, pick a look of row three, fold: it is first; undo: the look that is chosen again is visible and checked | demo |
| Media-kit overview in the first screen | `media-kit-overview-app`: at 390×844 the eighth row ends above the tab bar; a done part is hidden, its row opens it and its heading has focus; `/app/media-kit#kit-reach` with a done reach opens it | demo |
| Tablets | `tablet-app`: 768×1024 and 1024×768 on Page, Arbeiten and Design: `[data-preview-aside]`, no `[data-sticky-preview]`, no preview button, no sideways scroll; switching "Inhalte \| Arbeiten" keeps the column; 844×390 (phone sideways) and 1024×460 as before, app mode at 768 without the bars' room; a sheet's backdrop covers the column at 768, a side sheet stands beside it at 1024 | demo |
| Settings | `settings-panes-app`: panel, palette and list in the same order; at 1440 no `#main` row that the panel or the rail lists, folded (`localStorage["linkyo.navPanel"] = "folded"`) the panes' rows are back; app mode at 1440 keeps them. `@real`: the first read of `/rest/v1/sites` (its `select` names `site_releases`) is answered 400 `{ "code": "PGRST200" }`: none of the three lists has "Veröffentlichen", and the typed address shows `setting.unavailable` | demo, real accounts |
| No pane without the flag | `production-shape`: `/app/settings/publishing` is a 404 | production shape |
| Save pill | `save-pill-app`: failed save at 320, 360, 390 in de, en, ar: the word visible from 360, back label whole, targets 44 px; the link's name holds the visible word and the sentence | demo |
| Stats | `stats-bookings-app`: `**/api/collect?days=*` answered with a `booking-action` entry: Home and Stats say "Termin buchen", not "Entfernter Block"; `my_booking_stats` answered with an error: no panel (both `@real`, the second with bookings on). In the demo the panel shows with the flag and is absent without it | real accounts, both demos |
| Motion picker | `motion-picker-app`: kind `music`: only "Ohne" and "Eigener Link"; kind `warehouse`: four clips; its present tests (no kind) stay as they are | demo |

Units: `homeNotice` table; `lapsingRequest` (2 h edge, lapsed, several, none, no `expiresAt`); `readDayStats` and the demo's `stats` against the SQL's rules; `clickedLabel`; `clipsFor` (no kind, a kind, a chosen clip of
another kind); `parts-done`; `settingsPanes(true)` and `(false)`; `gatedRouteMissing` with the fifth argument; `templatePreview`; the picker's class rule (the chosen look is never hidden, 12 and 8 others show).

**SA-2/3/4** in one new spec, `e2e/dashboard-matrix-app.spec.ts` (closing), through `e2e/matrix.ts` (phase name `d5`), as `admin-bookings-app.spec.ts:651` does it: `matrix({ widths: MATRIX_WIDTHS, forcedColors: true })`, one
test per cell that opens Home, Page, Arbeiten, Design, Settings, Publishing, Media kit and Stats, takes a picture and runs axe; forced colours look at the tab bar, the rail, the segmented controls, the notice and the overview's
done/open.

### Existing specs that change, and why

| Spec | Package | Change |
|---|---|---|
| `bookings-setup-app:434-460` | home | title and order ("the interim order" → one notice); the card now stands under the step; y < 400 stays |
| `publishing-app` | settings, then home | settings: the switch's ten addresses → `/settings/publishing`; `:254-256` read `#manual-publishing` and its section's `[role=status]`. **Stays on Visibility:** 656 (needs another switch and the header with "Einstellungen"). home: Home headings `panel.title` → `notice.title` (248, 348, 378, 554), the preview link is now in the sheet. With the bookings flag on, the demo's requests are emptied first (`localStorage linkyo.demoBookings.<account>`, `bookings: []`), or the request notice comes first |
| `nav-panel-app:152`, `285-292` | settings | new order with Publishing; a content row that pushes a pane needs the folded panel at 1440 |
| `nav-fixes-app:47-140` | settings | rows in `#main` on desktop → the panel's links or the folded panel |
| `nav-fixes-app:243-275` | design | the column now starts at `md`: 767×900 the copy and no column; 768×900, 1023, 1024 and 1199 the column, no copy, no button; 1024×460 neither copy nor column, the button; 1200 as today |
| `visibility-app:98-117` | settings | the row on desktop: only while paused (156 stays); publishing is no longer among the titles (`:113-115`) |
| `plan-app:125-150, 481-497` | settings | the plan row on phones and folded; "Pro kommt später." |
| `settings-fixes-app:136` | settings | the legal row at desktop once the notice is complete |
| `contracts-app:251` (`@real`) | settings | "Seitenadresse" in `#main` at desktop: fold the panel first |
| `media-kit-editor-app:634-650` | settings | the door in Settings is a phone's: this test gets a phone viewport |
| `media-kit-editor-app` (mobile) | kit | tests that start with filled parts open the part first: 248, 293, 313, 332, 357, 555, 652, 697, 774 |
| `dashboard-layout-app:166-213` | design | six per row, 12 visible of 17 in the DOM, the button shows the rest; the chosen look is first |
| `dashboard-layout-app:270-280` | design | at 1024 two covers in a row (the page stands beside them now), at 1280 and 1440 four |
| `ui-fixes-app`, after `:205` | design | one test more: the team area at 1024 px keeps the toolbar's "Preview" button on Page and Design |
| `dashboard-polish:100-140` | design | the chosen look is first and in the window (its old claim "below the window" is gone); the page still never scrolls by itself |
| `dashboard-polish:738`, `489-497` | settings | the address list gets the pane; the count takes only groups that are drawn (width over 0), because the media kit's overview is in the DOM but hidden on laptops |
| `orders-app:138-144`, `pwa-app:399-450` | home | the notice is the link itself; the hint stands under the step |
| `app:189`, `app:732` | settings, home | the import box's new name; the prepared page's notice is called "Deine Seite ist fertig" |
| `app-mode-app:284, 376`, `security-headers-app:216`, `errors.test.ts:43`, `shape.test.ts`, `routes.test.ts:40-80, 263-290` | settings | the new pane and the new order |

Must stay green unchanged: `console-theme-app`, `palette-app`, `desktop-qr-app`, `bookings-dashboard-app`, `welcome` specs, all of Chili's.

## 8. Budgets (gzip; estimates until measured)

Limits as `91637d49` has them. "Last recorded" of Settings, Page and the media kit is from before D2's last part, so the base is measured first.

| Route | Last recorded | Expected | Limit | Basis |
|---|---|---|---|---|
| `/[locale]/app` | 334,865 B | ≈ 334,700–335,300 B | 335,500 B | out: markup of the prepared banner, proposal card, install hint and intro card (≈ 110 lines of JSX, −0.5 to −0.9 KB); in: `Notice` and the four notices, `notice-order.ts`, `offers.tsx`, `pending` (≈ +0.5 KB), the pane's route and `settingsPanes` (≈ +0.1 KB), the pill (≈ +0.12 KB), the preview query and `clickedLabel` (≈ +0.14 KB) |
| `/app/design` | 467,100 B | ≈ +4 to +5 KB, and ≈ +0.3 KB of D4's | 476,500 B | 32 picture entries (address, size, blur) at ≈ 140 B; ≈ 4 KB stay free |
| `/app/media-kit` | 489,706 B | ≈ +0.7 KB | 499,600 B | overview and folding |
| `/app/settings`, `/app/editor` | 479,039 / 515,862 B | ≈ +0.1 KB (editor also ≈ +0.2 KB of D4's) | 488,700 / 526,200 B | |
| the welcome flow, `/admin/templates`, Stats, the publishing pane | — | +4 to +5 KB for the first two (the pictures' entries) | — | no ratchet; the stats panel is a lazy chunk |

Measure `/[locale]/app` after **each** package, in the demo, with real accounts and in the production shape. If it is over the limit, in this order: load `useWaitingProposal`'s read through `import()` inside its effect; then
draw the install hint's card through `next/dynamic` (what decides it stays in `InstallHint`; the cards under it would move, the next step would not). Never raise the ratchet. If Home ends lighter, closing lowers it to the measured number + 100 B. INP on Design (picking a look) and
Settings not worse than before (G.1's probe).

## 9. Gates

SA-1: `pnpm lint`, `pnpm typecheck`, `pnpm test`, blocks and tokens tests, a build without secrets in `.next/static`, Playwright `desktop` and `mobile`. **The four builds of section 7:** demo with the flag off (all specs); demo with it on
(all booking specs, `home-notices-app`, `stats-bookings-app`, `publishing-app`); real accounts on the local stack (`publishing-app`, `orders-app`, `contracts-app`, `home-notices-app`, `settings-panes-app`, `stats-bookings-app`,
`bookings-*-real`); production shape with its forced check (SA-7). SA-5 budgets and Lighthouse; SA-6 for `my_booking_stats` (one visitor booking made on the local stack shows as 1 in the panel); SA-8 byte-equal, no difference expected: D5 changes no
creator page. Screens looked at by a person, Arabic above all.

## 10. Questions for the owner

1. **Words under the icons of the left bar** (ADR 0063, programme D5.2)? *Why:* icons alone must be learned; on touch there is no tooltip. *Meanwhile:* icons with tooltips, as today. *Recommended:* yes, for touch screens and from 1200 px.
2. **"Hinzufügen" as the main button on top of Page on laptops** (ADR 0061)? *Why:* today Add is only the plus in the left bar. *Meanwhile:* as today. *Recommended:* yes; the plus then leaves the bar on that screen, so there is still one Add.
3. **On phones: Design as a second view of Page, and its tab for Buchungen** (ADR 0061, decision 18)? *Why:* whoever takes bookings opens them daily; Design is opened rarely. *Meanwhile:* five tabs as today, Buchungen through Home and search. *Recommended:* yes, but only once bookings are live.
4. **A row "Buchungen" in Settings** (ADR 0061, decision 18)? *Meanwhile:* not there. *Recommended:* no, or only as a line that shows "an" or "aus" and leads to Buchungen: one place per thing.
5. **Pro's words**: is "Pro kommt später" right inside the dashboard too, as on the website? *Built:* yes.

## 11. Records (closing)

- **One new ADR, next free number at the merge** (0129–0132 belong to D3; D4 and D6 take more), "One notice at a time, tablets and one order of settings". It records: the order of notices; offers under the next step; `y < 400` and its two edges;
  "Nächste Buchungen" under an open step; Home's second read; the side preview from `md` on three screens; the pane and its place in the order; two rows of looks at six per row; "Klicks", not "Taps"; the "Nicht erschienen" line left out and why; what stays with the owner.
- **It amends existing ones, and each gets a note in its status line** (and the row in `docs/DECISIONS/README.md` says so):

| ADR | What changes |
|---|---|
| 0079, decision 2 | Home's two columns from a 640 px container (`prose`), not from `column-wide`: also on tablets and on laptops from 1200 px |
| 0079, decision 3 | Design's grid: two rows at four or six per row, the rest behind a button; tablets have the page beside the screen, no small copy, no preview button |
| 0079, decision 4 | Arbeiten stays the second view of Page; its covers stand two across below 1200 px, because the page stands beside them |
| 0082, points 1, 2 and 5 | on Design and Home the column counts above; the pinned copy only below `md`; Page, Arbeiten and Design end at the preview from `md`. `ColumnGroups` stays |
| 0098 | the switch is in Settings › Veröffentlichen, not in Sichtbarkeit; Home's offer holds its place under the step; Home's panel is a notice |
| 0110 §14 | Home may read `my_bookings('requests')` while a request is open |
| 0061 | tablets are no longer "not built" (`:141`) |

- `docs/PROGRAMME.md` D5: "Status", "Differs" (every row of section 2 that changed the plan), owner table rows 17–19 untouched.
- Skills: `linkyo-creator-dashboard` (Home, widths, tablets, line 83 Sichtbarkeit and the new pane, template picker 3–5 columns → four or six and two rows, `PublishPanel` no longer on Home 259, the offer 281), `linkyo-bookings` (Home, `stats`),
  `linkyo-media-kit` (overview, folding), `linkyo-poster-template` (pictures in three languages), `linkyo-qa-release` (new specs), `linkyo-analytics` (`booking-action`'s name).

## 12. Beside the other phases

D4 (creator pages, gallery), D5 and D6 (team console) are built at the same time, each on its own branch.

- **D4 merges before D5.** `settings`, `home` and `kit` need nothing of D4 and start at once. `design` begins once D4's package "look" can be merged or rebased in; its pictures (4.4) also need D4's package "first". Before `closing`, the whole
  branch takes in D4 as merged, and only then are the budgets and the 1,350 px measured.
- **D6 may merge before, between or after.** Whoever comes second brings the main branch in, runs its own specs on the merged tree and measures Home again.

| File | D5 | The other phase | How to stay clear |
|---|---|---|---|
| `app/design-screen.tsx` | design: columns, container variants, "Hintergrund" split, preview, reset | D4 look: the switch after the hint (`:218`) | D5 design starts from D4's version and moves D4's `SwitchRow` as it is |
| `messages/{de,en,ar}.json` | the keys of section 3 | D4: `creator.opening`, `app.design.auto`, `examples.design`, `preview.sampleTitle`. D6: `admin.*`, `auth.login.team*` | no key is shared; only `app.design` holds keys of two phases (`showAll`, `auto`). New keys at the end of their object; in a conflict keep both sides |
| `src/app/globals.css` | design: a new rule before `:91`, the app-mode block (`:273`) | D4 gallery: one comment near `:1929` | different places |
| `features/admin/templates-screen.tsx` | design: `DesignThumb` (`:18-32`) takes its picture by language | D6 frame: `back` on `<Screen>` in `TemplatesScreen` | different lines |
| `app/command-palette.tsx` | settings: `PANE_ICONS` (`:19`), the panes (`:104`), the `usePublishing` import | D6 frame: cuts `useReturnFocus` (`:25-57`) out into `app/return-focus.ts` and drops two names of the import in `:5` | different lines. In a conflict D5's side wins, then the cut is made again; `palette-app` proves both |
| `e2e/ui-fixes-app.spec.ts` | design: one new test after `:205` | D6 frame: one word in `:166` | different lines (D6's contract still says D5 leaves this file alone; this row counts) |
| `scripts/check-route-budgets.mjs` | closing lowers numbers | D4 and D6 do not edit it | only D5 writes; if D6 is merged by then, measure with it: its `live.ts` is in the dashboard's first load |
| `docs/PROGRAMME.md`, `docs/DECISIONS/README.md`, ADR numbers | the D5 section, one row | D4 and D6: their own section and rows | numbers are taken at the merge, never before |
| `.claude/skills/linkyo-{creator-dashboard,bookings,poster-template,qa-release}` | the lines of section 11 | D4: the switch, the opening line, auto mode, its specs | each adds its own lines; D5 comes second and keeps D4's |

**Read by D6 or drawn by it, changed by D5:** `Screen` (`preview="tablet"` is `true` outside the shell) and `use-media-query.ts`; the team area's Page and Design (checked by the new test in `ui-fixes-app`); `TemplatePicker` without `capped` stays as it is.
After the second merge the console's pictures are taken anew. **Not touched by D5, because another phase has them:** `i18n/client-messages.ts`, `lib/supabase/database.types.ts`, `docs/SUPABASE_SETUP.md`, everything else under `features/directions/poster/`
(D4); everything else under `features/admin/` (D6). D5 has no migration, so the order of D4's and D6's on the hosted project does not matter to it.

## 13. Risks

| Risk | Kept small by |
|---|---|
| Home has ≈ 635 B left, and D6 changes a module of the same first load | measured after each package and after the merge; two named ways out (section 8) |
| A notice that arrives late (proposal, request) pushes the next step down by ≈ 117 px, as the proposal card does today | offers no longer do; a second notice replaces the first in place |
| D4 is late | only `design` and `closing` wait; the other three packages can be merged without it |
| Somebody looks for "Manuell veröffentlichen" in Sichtbarkeit | the switch was never on the live site; the palette's words, the help article and the pane's name lead there |
| Two builders, one e2e file | order in section 3 (†) |
| The arithmetic is off (fonts, Arabic line heights) | y = 400 and 440, 1,350 px and the overview are tests. If a Home state is over, shorten the notice's words, never NextStep; if Design is over, the pictures' cards lose their `gap-3` for `gap-2` |
| Laptops from 1200 to 1398 px get two narrow columns on Home | they are as wide as a phone; the 1280×800 test looks for cut words |
| The base changes with D4 | the line numbers here are of `15b7a677`: search for the quoted code |

## 14. Not checked

No browser: all "≈" pixels. No build: the byte lines. No database: `my_booking_stats` was read, not run. Not looked at: a real iPad, and the pictures of 4.4.
