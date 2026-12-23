# D4 — creator pages and the templates gallery: build contract

Base: branch `work/d3` at `15b7a677` (B8, D2 and D3 are in it). It lacks D2's last commits up to `91637d49` (branch `work/d2`), which lower the byte limits of the dashboard; the merged branch D4 is built on must contain them. They change none of the
code named here, only line numbers in a few files: look for the quoted code, not for the line. Programme text: `docs/PROGRAMME.md:1492-1533`. Paths without a prefix
are under `apps/web/src/`; `poster/`, `shared/`, `gallery/` and `stage/` are under `features/directions/`; `e2e/` is `apps/web/e2e/`;
`tokens/` is `packages/tokens/`; `blocks/` is `packages/blocks/`. Every line number was read in that tree. No build, browser, test run
or database was used: pixel and byte numbers marked "≈" are estimates and the test named beside them decides.

## 1. Goal, and what ships

Creator pages whose first button is in view on a laptop, an opening status that is never wrong, and a gallery that says which design a page uses.

| Ships now, no answer needed | Waits for the owner (section 10) |
|---|---|
| 1 A lower picture on laptops, so the first button is in the first view | 1b The wide desktop layout for every portrait page (ADR 0093) |
| 2 The time of a show on its own line, never cut | 5 One bar at the foot of example pages (ADR 0094, 0101) |
| 3 "Jetzt geöffnet · bis 20:00", worked out in the visitor's browser | 9 Removing the designs Gallery, Stage and Mosaic (ADR 0011) |
| 4 Creator pages load only the typefaces they show | |
| 6 The browser tab of an example names the person | |
| 7 Gallery: design name, design filter, calmer phone screen, fewer typefaces | |
| 8 A switch "dark in dark mode" for creators | |

## 2. What is there today

| Item | Where | Today | Left to do |
|---|---|---|---|
| 1 | `poster/hero.tsx:791` | a hero with links or a contact button is capped at `100svh − 192 px` (ADR 0094): 576 px at 768 high, 700 px at 900 high; first button ≈ 744 and ≈ 868 px down | a cap for wide, low screens |
| 1 | `poster/hero.tsx:696, 725, 755-756, 766-767` | Studio, Marquee, Signal and Bloom draw their pictures without any cap; Aura (`:739`) already fits (≈ 613) | the same |
| 1b | `poster/desk.ts:18`, `features/previews/registry.ts:180,196` | canvas only on Elijah's and Chili's page | nothing |
| 2 | `poster/events.tsx:42-45` | venue and time in one `truncate` line: a long venue hides the time | own line |
| 3 | `poster/laufbahn-hero.tsx:138` | the pill's dot is always green, whatever the owner wrote; used in the head (`:406`) and the closing band (`laufbahn-contact.tsx:136`) | neutral dot |
| 3 | `shared/booking-parts.tsx:80-113`, `poster/booking.tsx:44` | the block's week list, drawn on the server, the same for every design; headed "Buchungszeiten" | the opening line |
| 3 | `supabase/migrations/20261220100000_bookings.sql:794-815` | `booking_hours_for` answers the weekly hours without exceptions, and does not say whether they are opening hours. The owner's answer is stored (`hours_are_opening`, dashboard `features/app/bookings/hours-pane.tsx:383-405`) | one migration |
| 4 | `fonts.ts:7-12` | Geist is preloaded on every page of the app, creator pages too, because next/font puts it in the shared manifest | hint per layout |
| 4 | `font-mono` in twelve places of the renderers (section 4, item 4) | Geist Mono (71,212 B) loads for a clip's "1:23" | body face |
| 5 | `app/u/[username]/page.tsx:120-131` passes no `dock` | creators' own pages never show two bars; only examples do | nothing |
| 6 | `messages/*.json:5310`, used once at `app/[locale]/p/[slug]/page.tsx:85` | the title is the only one without the name; concept, project, media kit, booking and social titles already have it | one sentence |
| 7 | `features/examples/gallery.tsx`, `gallery-card.tsx:17-37`, `app/[locale]/templates/page.tsx` | no design name, no filter; `setFaces(true)` right after `load` (`gallery.tsx:328-333`) loads eleven typefaces (490 KB) | see item 7 |
| 8 | `tokens/src/creator/palette.ts:149` | anything that is not `"dark"` or `"vivid"` becomes the light palette, so `"auto"` already draws light there | types, one CSS rule, one switch |
| 9 | `features/directions/registry.ts:4` | Gallery, Stage, Mosaic: 6 files, 1,985 lines; ADR 0011 still "Proposed" | nothing |

Already done by earlier phases and dropped here: the gallery's "Terminbuchung" chip (B8), the home page's example strip and the start
line (D3), icons only from `@linkyo/ui` (D2), `short` weekday names in the booking block (B4).

## 3. Decisions

| Question | Decision | Why |
|---|---|---|
| Which pages get the lower picture (1)? | Those whose hero holds something to tap (opening links or the contact button), on landscape screens from 1024 px. Classes only | The programme's condition ("when `opening` is set") plus the four designs whose hero carries the contact button. All other pages, phones, upright tablets and the canvas pages look as they do |
| Where is a photo cut when nobody set its focal point (1)? | At 35 % from the top, only under the lower picture | The middle (today's default) cuts 126 px off the top, where heads are. The media kit already uses 35 % for the same reason (`blocks/src/media-kit.ts:96-97`). Creators cannot set a focal point for their portrait |
| `<time>` for the show's hour (2)? | No, a `<span data-event-time>` | Five specs count `[data-events] time[datetime]` as one show each; the row's own `<time>` (`events.tsx:34`) keeps the machine-readable date. Differs from the programme, recorded |
| Where does the opening line stand (3)? | In the booking block's week list, under its heading, in every design. **Not** in Laufbahn's head | One place, one source (ADR 0110 §7), and the creator already decides there whether hours show (`hours: true`). In the head it would push the first button down 32 px. Differs from the programme, recorded |
| How is it computed (3)? | An inline script in the HTML, written only into pages that have opening hours, like the visit counter (`features/analytics/beacon-script.ts`) | 0 B of page code (the route has 5 B left). The cached page holds only words that are always true |
| Are weekly hours enough (3)? | No. The database hands out the next 14 real days, with holidays, days off and special days | "Jetzt geöffnet" on 25 December would be a lie |
| Which file (3)? | New server file `features/bookings/opening.ts`; only types in `blocks/src/booking.ts` | That module is in `/app`'s first load, which has some 635 B left (334,865 of 335,500 B, `scripts/check-route-budgets.mjs` at `91637d49`), and D5 and D6 need them |
| Geist (4) | `preload: false` for all, and a hint from the layouts that need it | A change in `/u`'s layout alone does nothing: `global-error` puts the shared preload into every page |
| Auto (8) | Light palette on the root, dark palette in one `@media` rule with `!important`. Precedent: `features/media-kit/paper.ts:43-76` | Safe with cached HTML, no script, 0 B page code |
| Left out of auto (8) | Pulse (duotone, named by the programme) and **Laufbahn** | Laufbahn's head is black in both modes and picks its parts on the server (`laufbahn-hero.tsx:383`, `renderer.tsx:327`, `signposted.tsx:148`). Recorded as a difference |
| Gallery typefaces (7) | They load after the visitor's first scroll, tap or key, and only for cards near the view | Loading the first row at once is ≈ 245 KB more and breaks the 200 KB line |

## 4. The design, item by item

### Item 1 — first view on laptops (`poster/hero.tsx`)

After `const start` (`:612`):

```ts
// Something to tap stands in this hero. On a wide, low screen the picture gives way, so it is in the first view (D4.1).
const acts = !desk && (opening || Boolean(contact && primary));
```

Each class is a new line in the `cn()` of the element named (a plain `className` string becomes `cn("…", acts && "…")`):

| Hero (designs) | Line | Added when `acts` | First button at 768 / 900 high, before → after (≈) |
|---|---|---|---|
| portrait, mono, duotone (Nocturne, Daylight, Atelier, Pulse, Mono; Marquee without a logo) | after `:791` | the cap below (448 px) | 744 / 868 → 616 to 685 |
| the same | `:811`, `:814` | the crop below | – |
| logo (Marquee) | `:725` | `@prose:lg:landscape:max-h-[calc(3*var(--spacing-24))]` (288 px) | 841 → 569 |
| the same | `:731` (`<h1>`) | `@prose:lg:landscape:w-1/3` (else the logo, 336 px, is cut by the 288 px box) | – |
| frame (Signal) | `:755`, `:756` | `@prose:lg:landscape:pt-8`, `@prose:lg:landscape:w-2/5` | 821 → 677 |
| arch (Bloom) | `:766`, `:767` | `@prose:lg:landscape:pt-6`, `@prose:lg:landscape:w-1/3` | 994 → 678 |
| cinema (Studio) | `:696` | `@prose:lg:landscape:aspect-auto @prose:lg:landscape:max-h-none @prose:lg:landscape:min-h-[min(100dvh,calc(7*var(--spacing-24)))]` (672 px; the box grows with long words and never cuts them) | ≤ 716 / ≤ 848 → ≤ 620 |
| the same | `:702` (the words' box) | `@prose:lg:landscape:pt-24` (long words never run under the Share button or the label at the top) | – |
| halo (Aura) | – | none | 613 |

The cap. `min()` keeps today's cap where the window is lower than 640 px, so no page ever gets a taller picture than it has:

```ts
acts &&
  (short
    ? "@prose:lg:landscape:max-h-[min(calc(100svh-3*var(--spacing-24)),calc(4*var(--spacing-24)+var(--spacing-16)))]"
    : "@prose:lg:landscape:max-h-[min(calc(100svh-2*var(--spacing-24)),calc(4*var(--spacing-24)+var(--spacing-16)))]"),
```

The crop. The picture becomes 560 × 448 px instead of 560 × 700: it loses about a third of its height. In the same branch:

```tsx
// No focal point set: faces sit in the top third (as the media kit's clips), so the lower crop keeps that part.
const face = acts && !photo.focal ? "@prose:lg:landscape:object-[50%_35%]" : undefined;
// :811 picture   className={cn(heroTone(treatment, photo.tone), face)}
// :814 clip      className={cn(treatment === "mono" && "grayscale", face)}
```

- Column pages only: `desk` keeps the two canvas pages as they are, **Chili among them, byte-equal** (`fade: "short"` is used only there). `@prose` keeps the dashboard's 390 px preview as it is. The token guard accepts these classes (checked with `findRawValue`).
- `-mt-16` and the fade stay: the name overlaps the picture's last part as it does on a phone.
- The numbers assume a two-line sentence, a status line and a one-line name. The e2e decides; if a design is over 700 px, lower its value by one spacing step (`spacing-8`).
- **Pictures are a condition of this package**: all pages below at 1440 × 900 and 1366 × 768, before and after, looked at one by one. No forehead, chin or eyes cut, no face under the fade more than today. The fix for a page
  that fails is its photo's focal point, never the class: `focal: [x, y]` in `features/examples/catalog-{a,b,c,d,e}.ts` (field `Persona.focal`, `build.ts:17`), and for a concept page a new optional `focal` in `Star` (`features/previews/stars.ts:49`), handed on in `image`
  (`:82`) and set in `stars-data.ts`. A focal point also moves the crop on phones and on the gallery card: look at both, and set one only where it is needed.
- Pages that change at 1024 px and wider, landscape (read from the built HTML, `data-hero-links`): the examples (33) kai-moreno, kfz-kaya, kings-cut, leon-park, lou-ferreira, moritz-albrecht,
  noel-amadi, nordlicht-sneaker, theo-baptiste, tomas-reyes, elias-navarro, excel-ahmed, felix-deals, fenja-roth, hanna-berger,
  lina-beauty, lukas-weber, salma-rahhal, sarah-neumann, studio-atem, zahnarzt-klein, daniel-okafor, golden-day, malik-immobilien,
  maya-finds, miriam-hoffmann, noah-sarkis, oud-boutique, studio-mira, brightfunnel, elif-demir, halawiyat-alsham, yousef-codes, and the concept pages (6) cristiano, donald-trump, friedrich-merz, jeff-bezos, messi, mrbeast.
  Nine of the examples have a focal point already; only lina-beauty has a clip, and no focal point, so picture and clip are cut alike.
- Phones, upright tablets, Arabic (nothing sideways in it), dark, reduced motion, keyboard: unchanged.

### Item 2 — the time of a show (`poster/events.tsx:42-45`)

The status label under it (`:46-50`) stays, after the time.

```tsx
<span dir="auto" className={cn(pageSide, "truncate text-small text-creator-fg-muted")}>{place}</span>
{event.time ? (
  <span data-event-time="" className="text-small text-creator-fg-muted tabular-nums">
    {f.date(event.date, { weekday: "short" })} · {event.time}
  </span>
) : null}
```

`event.time` is always "HH:MM" (`blocks/src/schema.ts:199`). A row without a time stays as it is. At 320 px the words have ≈ 124 px, "Sa · 20:00" needs ≈ 70,
"السبت · 20:00" ≈ 85; at twice the letter size it wraps after the dot instead of being cut (no `whitespace-nowrap`). Rows are drawn on the server and handed to the
month tabs as nodes (`events.tsx:114`): 0 B. Rows with a time grow by one line (≈ 21 px).

The hour now stands outside the masks of the two picture comparisons, and the weekday changes with the rolling dates: `[data-event-time]` joins `e2e/portfolio-baseline.review.spec.ts:81`
(`{ selector: "[data-event-time]", reason: "the weekday rolls with the show dates (ADR 0097)" }`) and `e2e/laufbahn-baseline.review.spec.ts:63` (a string).

### Item 3 — opening status

**Neutral dot.** `poster/laufbahn-hero.tsx:138`: `bg-success` → `bg-white opacity-secondary`. Nothing else: the owner's words carry the meaning.

**The line.** In `BookingWeekList`, between the heading and the `<dl>`: `{week.opening ? <OpeningLine /> : null}`. A function of its own in the same file, so only a page that draws the line reads its words:

```tsx
/** Whether the studio is open right now: resting words that are always true; the page's own script writes the state (features/bookings/opening.ts). */
function OpeningLine() {
  const t = useTranslations("creator.opening");
  return (
    <p data-opening="" suppressHydrationWarning className="group/opening -mt-2 flex min-w-0 items-start gap-2 text-small font-medium">
      <span aria-hidden className="flex h-lh shrink-0 items-center">
        <span className="size-dot rounded-full bg-creator-fg-muted group-data-open/opening:bg-success" />
      </span>
      {/* The script writes into the last child. */}
      <span suppressHydrationWarning className="min-w-0">{t("label")}</span>
    </p>
  );
}
```

- Server and visitors without JavaScript read "Das sind auch die Öffnungszeiten", grey dot. After `load` the script writes the state. At normal letter size it is one line before and after, so nothing moves; at twice the letter size the words
  wrap and the dot stays at the first line (the same construction as `features/media-kit/cover.tsx:102`). The words carry the state, so forced colours lose nothing. No live region: it is not news to somebody reading.
- States: open ("Jetzt geöffnet · bis 20:00", green dot); open around the clock ("Jetzt geöffnet", green dot); closed today with a later start ("Öffnet heute 14:00"); closed, opening within six days ("Öffnet Mo 09:00"); nothing in the next
  six days, a longer holiday ("Zurzeit geschlossen"). Only when the visitor's day is not among the 14 the page knows (an old copy) do the resting words stay. Times are the studio's (its zone stands under the list). Redrawn every 30 s and when the tab is shown again.
- The dashboard's preview shows no line (`features/app/bookings/preview-merge.ts` reads the hours by itself): nothing to build.

**Files.** New `features/bookings/opening.ts` (server only):

```ts
export type OpeningDays = [day: string, weekday: string, ranges: [number, number][]][];
/** `hours.opening` of public_page_extras(), read strictly; null for anything else. */
export function readOpening(rawHours: unknown, lang: BookingLang): { zone: string; days: OpeningDays } | null;
/** The inline script for a page, or null: words from creator.opening in the page's language. */
export async function openingScript(rawHours: unknown, locale: string): Promise<string | null>;
/** The weekly hours of the sample page with fourteen days from `now`, in the shape the database answers. */
export function sampleOpening(hours: BookingHours, now: Date): { timeZone: string; days: BookingHours["days"]; opening: { day: string; ranges: [number, number][] }[] };
```

- `readOpening` accepts `{ timeZone, opening: [{ day, ranges: [[from, to], …] }, …] }`: a zone `isTimeZone` knows, 1 to 31 days "YYYY-MM-DD" that follow each other, whole minutes `0 ≤ from < to ≤ 1440` in rising order. One wrong part: null, so no line and no script.
- Days and zones come from `lib/time/zoned-core.ts` (`dayIn`, `addDays`, `weekdayOf`, `isTimeZone`), weekday words from `daysText(lang, { from: n, to: n })` (`block-text.ts:78`: "Mo", "Mon", "الاثنين"), `lang` from `blockLang(locale)`.
- `openingScript` returns the source below, then `(`, the argument, `);`. The argument is `JSON.stringify({ z: zone, d: days, w: { label, open, always, today, day, closed } })` with `<` escaped as in `beacon-script.ts`. The six words are read with `t.raw()`: the script fills `{time}` and `{day}` itself.

The source, tried in plain Node on 16 moments (before, between and after opening; over midnight; midnight; round the clock; six and ten days ahead; no hours at all; a day the page does not know), all right. With 14 days and the words ≈ 2.4 KB, ≈ 1.1 KB gzip:

```js
(function(o){
var doc=document,all=[];
o.d.forEach(function(x,n){x[2].forEach(function(r){
var s=n*1440+r[0],e=n*1440+r[1],l=all[all.length-1];
if(l&&l[1]===s)l[1]=e;else all.push([s,e])})});
function two(n){return(n<10?"0":"")+n}
function clock(m){m=m%1440||(m?1440:0);return two(Math.floor(m/60))+":"+two(m%60)}
function state(){
var p={},i=0,k,s,e,now;
new Intl.DateTimeFormat("en-CA",{timeZone:o.z,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value});
while(i<o.d.length&&o.d[i][0]!==p.year+"-"+p.month+"-"+p.day)i++;
if(i===o.d.length)return null;
now=i*1440+ +p.hour*60+ +p.minute;
for(k=0;k<all.length;k++){
s=all[k][0];e=all[k][1];
if(now>=e)continue;
if(now>=s)return{open:true,text:e-now>1440||e===o.d.length*1440?o.w.always:o.w.open.replace("{time}",clock(e))};
if(Math.floor(s/1440)-i>6)break;
if(Math.floor(s/1440)===i)return{open:false,text:o.w.today.replace("{time}",s%1440?clock(s):"00:00")};
return{open:false,text:o.w.day.replace("{day}",o.d[Math.floor(s/1440)][1]).replace("{time}",s%1440?clock(s):"00:00")}}
return{open:false,text:o.w.closed}}
function draw(){
if(doc.hidden)return;
var now=null;try{now=state()}catch(e){}
[].forEach.call(doc.querySelectorAll("[data-opening]"),function(line){
line.lastElementChild.textContent=now?now.text:o.w.label;
if(now&&now.open)line.setAttribute("data-open","");else line.removeAttribute("data-open")})}
function start(){draw();setInterval(draw,30000);doc.addEventListener("visibilitychange",draw)}
if(doc.readyState==="complete")start();else addEventListener("load",start)
})
```

**Types.** `blocks/src/booking.ts:75` `BookingHours` and `:152` `BookingWeek` each get `opening?: true | undefined` (types only, 0 B).
`blocks/src/booking-merge.ts:137`: the object gets `...(ctx.hours.opening ? { opening: true as const } : {})`.

**The sample.** `features/bookings/sample-offer.ts:52`: `HOURS` becomes the exported `SAMPLE_HOURS`; `withSampleBooking` (`:72`) passes `hours: { ...SAMPLE_HOURS, opening: true }`. Chili's page does not use this file. Until `closing` has wired the script, the sample shows the resting words.

**Wiring (package `closing`), three places:**

1. `features/creator/public-page.ts:237-240`, `withBooking`: `const hours = readBookingHours(booking.hours);` and `hours: hours && Array.isArray(booking.hours?.opening) ? { ...hours, opening: true } : hours`. No import: that file stays free of the script's module.
2. `app/u/[username]/page.tsx`: last child of the fragment (after `CreatorLegal`), only when a booking block of `page.blocks` has `bookingView(block)?.hours?.opening`:
   `<script data-opening-script="" dangerouslySetInnerHTML={{ __html: script }} />` with `const script = … ? await openingScript(found.booking?.hours, locale) : null`; nothing when it is null.
3. `app/[locale]/directions/[direction]/page.tsx`: after the renderer, for every direction, when `?page=booking`: the same element with `await openingScript(sampleOpening(SAMPLE_HOURS, now), locale)`; `resolveRoute` returns `booking` for it.

The CSP allows inline scripts (`lib/csp.ts:95`).

### Item 4 — typefaces

| File | Change |
|---|---|
| `fonts.ts:7-12` | `geist`: `preload: false`; the comment above says who hints it |
| `arabic-font-preload.ts` | new `preloadLinkyoFace()`: `preload(nextFontAddress(new URL("../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2", import.meta.url).href, { metricFallback: true }), …)`, options as in `preloadArabicFace` |
| `app/[locale]/layout.tsx:77`, `app/b/[key]/layout.tsx`, `app/global-not-found.tsx` | call it, in every language, so every page there keeps today's hint. `global-error.tsx` does not (it is a last resort) |
| `creator-font-preload.ts:26-41` | `FACE_FILES` gets `geist` (the comment "Geist needs no hint" goes); `creatorFaceAddresses(theme, { only }: { only?: "display" } = {})` and `preloadCreatorFaces(theme, { only })`: with `only: "display"` just the pairing's display face |
| `app/u/[username]/page.tsx`, `[project]/page.tsx`, `media-kit/page.tsx` | `preloadCreatorFaces(theme, { only: "display" })` right after `theme` in the page function, before the paused page returns |
| `features/bookings/visitor/flow-view.tsx:122` | unchanged call; a pairing with Geist now names Geist through two calls, React keeps one hint per address |

`font-mono` goes from `poster/cards.tsx:260`, `:284`, `link-code.tsx:23`, `apps.tsx:60`, `:173`, `:209`, `projects.tsx:332`, `:652`, `project-page.tsx:333`,
`:505`, `gallery/renderer.tsx:250`, `stage/renderer.tsx:262`. In its place `tabular-nums` for durations (`cards`, `gallery`, `stage`); nothing for the rest (codes keep
`font-semibold tracking-wide`; commands stay `<code>`). It stays in `poster/code-box.tsx:44,52`. The mock dashboards `*/dashboard.tsx` are not
creator pages and stay. Designs whose pairing names Geist Mono (`tech`: Signal, Logbuch) keep it as their body face; their display face is Geist, and that is what the hint names.

Nothing on `/u` is set in Linkyo's face (the bar that is, `shared/dock-island.tsx:84`, stands only on example pages). If `creator-live-real.spec` still sees Geist asked for on a page whose pairing does not have it, the element it names gets `font-creator-body`.

### Item 6 — the title of an example

`app/[locale]/p/[slug]/page.tsx:85`: `t("sampleTitle", { name, kind: label })` (`name` is there already, `:77`). Words in section 5.

### Item 7 — the gallery

| Part | Exact change |
|---|---|
| Data | `GalleryItem` (`gallery-card.tsx:17`) gets `design: { id: string; label: string }`; `gallery-items.ts` sets it in `item()` (`:30`) and `personItem()` (`:58`) from the look's `theme.template` and `creatorTokens.templates[…].label`. The client gets names, never the token file. `gallery-bookable.test.tsx:17` builds an item by hand: add the field, and the new prop to its render |
| Words | the gallery gets them from the server page as a prop `design={{ filter, all, name }}`, as it gets `bookable` |
| Preview | in the panel (the `Card` with `previewHandle`, `gallery.tsx:758`), after the badge note (`:778`), directly before the main button, at every width: `<p className="text-small text-fg-secondary">{design.name} <bdi>{current.design.label}</bdi></p>` |
| Filter | kit `Select` (`packages/ui/src/select.tsx`): `label={design.filter} hideLabel`, `size="auto"`, `placeholder={design.all}`, `value=""` for all. One option per design in `items`, sorted by name, as "Nocturne · 21" (a dot, not brackets: a bracket after a number stands on the wrong side in Arabic). Native list, so phone picker, keyboard and screen reader come with it |
| Its place | twice, like the search field, with two ids (`examples-design-phone`, `examples-design`): phones `className="md:hidden"` full width under `SearchField` (`:588`); from 768 px at the end of the results row (`:580-585`), `className="max-md:hidden md:w-(--container-sidebar)"` (that end is free there: the language filter is `md:hidden`). Not in the sticky bar |
| State | `const [picked, setDesign] = useState<string \| null>(null)`; `chosenDesign = picked ?? askedDesign ?? ""`. `askedDesign` reads `?design=` with `useSyncExternalStore(stayPut, …, () => null)` exactly as `askedCategory` (`:271-275, 293`); a design no item has counts as none. Choosing does `setDesign(value)`, `setLimit(STEP)`, `settle()`; it does not rewrite the address (as with the category). `reset()` calls `setDesign("")`, not null: null would bring the address's design back |
| Counting | `found` = today's `matching` (language and search, `:374-378`). `matching = chosenDesign === "" ? found : found.filter((item) => item.design.id === chosenDesign)` feeds the category chips, `canBook` and `shown` as today. The number behind a design = `found`, narrowed by the chosen category as `shown` does it, with that design; 0 makes the option `disabled` |
| Typefaces | `faces` and its effect (`:308-309`, `:328-333`) go, and `data-fonts` on the `<ul>` (`:618`). Each `<li>` has a constant `data-fonts="later"`; the effect below takes it off. The rule in `globals.css:1929` works for a card as for the list and stays; its comment (`:1925-1928`) says what happens now |
| Cards | `CardFace` gets `deferred?: boolean`; with it `[content-visibility:auto]` on its root (`:62`). Only the gallery's grid passes it: the console and `/portfolio` use the same card and stay as they are. The root has a fixed shape and clips already, and the focus ring and the lift are on the element around it |
| Phones, no stats | `templates/page.tsx:119`: `flex` → `hidden sm:flex` |
| Phones, one button | `:102-107`: the "Vorlagen ansehen" button gets `max-sm:hidden` |
| Phones, one count | the results line (`gallery.tsx:581`) gets `max-sm:sr-only` while nothing is set (category "all", language "all", no design, no search): the heading already says the number. With any of the four it shows. It stays the live region. The language filter gets `ms-auto`. "12 von 95" stays beside "mehr anzeigen", where it belongs |

```tsx
const listKey = `${category}|${language}|${chosenDesign}|${settled}`; // the <ul>'s key as well
/** Whether the visitor has moved on this page: from then on cards near the view get their page's own typefaces. */
const moved = useRef(false);
useEffect(() => {
  const list = grid.current;
  if (!list) return;
  const signs = ["scroll", "pointerdown", "keydown"] as const;
  let watcher: IntersectionObserver | undefined;
  const stop = () => signs.forEach((name) => window.removeEventListener(name, watch));
  function watch() {
    moved.current = true;
    stop();
    watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.removeAttribute("data-fonts");
          watcher?.unobserve(entry.target);
        }
      },
      { rootMargin: "100% 0px" },
    );
    for (const card of list?.querySelectorAll(":scope > li[data-fonts]") ?? []) watcher.observe(card);
  }
  if (moved.current) watch();
  else signs.forEach((name) => window.addEventListener(name, watch, { passive: true }));
  return () => {
    stop();
    watcher?.disconnect();
  };
}, [limit, listKey]);
```

React never writes a constant attribute again, so a card keeps its face until the list's key changes.
Tab order: search, design, (language), categories, cards. Arabic mirrors by itself (logical classes only). No reduced-motion or dark-mode work: kit parts.

### Item 8 — "auto"

**Types.** `tokens/src/creator/theme.ts:22`: `mode?: ThemeMode | "auto"`; `:343` and `palette.ts` `PaletteInput.mode` accept the same; `ThemeMode` and
`palette.mode` stay (`"auto"` resolves to `"light"`). Type-only: 0 B.

**New `features/creator/auto-mode.ts`:**

```ts
/** A design whose head is not drawn for one mode only. */
export const autoFits = (layout: { hero: HeroStyle }): boolean => layout.hero !== "duotone" && layout.hero !== "bleed";
/** The dark twin of a page: `config` resolved with mode "dark". Null unless its mode is "auto" and the design fits. */
export function autoDark(config: CreatorThemeConfig, options: { rtlScript: boolean }): ResolvedCreatorTheme | null;
/** The rule that puts it on: only the variables that differ from the light theme. "" for null. */
export function schemeStyle(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): string;
/** `color-scheme` for the viewport. */
export function schemeOf(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): "light" | "dark" | "light dark";
/** `theme-color`: the page's colour, or one for each scheme. */
export function schemeColor(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): NonNullable<Viewport["themeColor"]>;
```

`schemeStyle` answers `@media screen and (prefers-color-scheme:dark){html{color-scheme:dark}html,body{background-color:<dark bg>}[style*="--creator-bg:"]{--creator-bg:… !important;…}}`.
The selector meets every root that carries a theme (`renderer.tsx:577`, `creator-legal.tsx:25`, `desktop-qr-view.tsx:74`, `paused-page.tsx:21`,
`features/media-kit/page.tsx:110`, `project-page.tsx:194`, `flow-view.tsx` `data-booking-frame`, `/b`'s `<body>`) without a change to their markup. `!important` because
`themeStyle()` is inline. `screen` keeps paper light: `paper.ts` resolves its own palette with `mode: "light"`. React does not escape quotes in `<style>`. Values come from the engine only, never from the creator's text.
The QR code beside the page stands on a white tile of its own (`desktop-qr-view.tsx:57`) and stays readable for a camera: nothing to change.

| Place | Change |
|---|---|
| `poster/browser-top.ts:48-65` | `browserThemeColor(profile, theme, dark = null)`: without a photo colour `schemeColor(theme, dark)`; with one `[PHONE photo, WIDER and light, WIDER and dark]`. `rootBackground(profile, theme, dark = null)`: base, then `schemeStyle`, then the phone's photo rule. Without the third argument both answer the same text as today |
| `app/u/[username]/page.tsx:75-76, 96, 119` | `dark = autoDark(found.theme, …)`; third argument; `colorScheme: schemeOf(theme, dark)` |
| `[project]/page.tsx:68-69, 92`, `media-kit/page.tsx:70-71, 91` (all under `app/u/[username]/`) | `themeColor: schemeColor(theme, dark)`, `colorScheme: schemeOf(theme, dark)`; `schemeStyle` appended to their one-line style |
| `features/bookings/visitor/flow-view.tsx:169`, `frame()` | `{dark ? <style>{schemeStyle(theme, dark)}</style> : null}` as first child of `data-booking-frame`; `dark` right after `theme` (`:120`) |
| `features/creator/public-page.ts:167` | `MODES` gets `"auto"` |
| `app/[locale]/directions/[direction]/page.tsx:94, 111, 125` | `?mode=auto` gives `{ ...config, mode: "auto" }`; `resolveRoute` returns `dark`; `isThemeMode` and the review toolbar stay. This is where all designs are tested |
| `app/[locale]/directions/[direction]/work/[project]/page.tsx:33, 53, 66` | the same. Links do not carry the mode there today and still do not (`:35-37`) |
| `app/[locale]/p/*` | nothing (no example uses it) |

**The switch.** `features/app/design-screen.tsx`, right after the hint under "Hintergrund" (`:218`), in the same grid, only while `mode === "light" && autoFits(resolved.layout)`:

```tsx
<SwitchRow label={t("auto.label")} description={t("auto.hint")} checked={theme.mode === "auto"} onChecked={(on) => setTheme({ mode: on ? "auto" : "light" })} />
```

`SwitchRow` is `./switch-row`. The hint above it stays. The row makes the screen ≈ 75 px higher; D5 puts it beside the hint on wide screens (section 9). `mode` (`:135`) comes from the resolved palette, so "Hell" stays pressed. Choosing "Dunkel", "Farbig" or another design ends it. A fourth part in the
segmented control does not fit 320 px. The dashboard's preview, share picture, link card, QR code and e-mails show the light side; the hint says so for the preview.
Saving: the theme is stored as JSON and no SQL checks `mode`: no migration. An older version of the site ignores the value and shows the design's own mode.

## 5. The words

Plain sentences, no technical words. Files `messages/{de,en,ar}.json`. "+" means: the sentence is added at the end of the paragraph that is there, so the number of paragraphs stays.

| Key | de | en | ar | Package |
|---|---|---|---|---|
| `creator.opening.label` | Das sind auch die Öffnungszeiten | These are also the opening hours | هذه هي ساعات العمل أيضًا | first |
| `creator.opening.open` | Jetzt geöffnet · bis {time} | Open now · until {time} | مفتوح الآن · حتى {time} | first |
| `creator.opening.always` | Jetzt geöffnet | Open now | مفتوح الآن | first |
| `creator.opening.today` | Öffnet heute {time} | Opens today {time} | يفتح اليوم {time} | first |
| `creator.opening.day` | Öffnet {day} {time} | Opens {day} {time} | يفتح {day} {time} | first |
| `creator.opening.closed` | Zurzeit geschlossen | Closed at the moment | مغلق حاليًا | first |
| `app.bookings.hours.opening.lead` + | Hast du ein Studio und zeigst die Zeiten auf deiner Seite, steht dort auch, ob gerade geöffnet ist. | If you have a studio and show the times on your page, it also says whether you are open right now. | إذا كان لديك استوديو وتعرض الأوقات على صفحتك، فسيظهر هناك أيضًا إن كان مفتوحًا الآن. | first |
| `help.articles.buchungszeiten.body[0]` + | Sind das auch deine Öffnungszeiten, antworte dort mit „Ja“: Mit einem Studio und „Zeiten zeigen“ im Block auf deiner Seite steht dann dort, ob gerade geöffnet ist. | If these are your opening hours too, answer “Yes” there: with a studio and “Show times” in the block on your page, the page then says whether you are open right now. | إذا كانت هذه ساعات العمل لديك أيضًا، فأجب هناك بـ«نعم»: مع وجود استوديو وتفعيل «عرض الأوقات» في القسم على صفحتك، يظهر عليها إن كان مفتوحًا الآن. | first |
| `app.design.auto.label` | Im Dunkelmodus dunkel zeigen | Show it dark in dark mode | اعرضها داكنة في الوضع الداكن | look |
| `app.design.auto.hint` | Für alle, deren Gerät auf dunkel gestellt ist. Die Vorschau bleibt hell. | For everyone whose device is set to dark. The preview stays light. | لكل من ضبط جهازه على الوضع الداكن. تبقى المعاينة فاتحة. | look |
| `help.articles.design.body[1]` + | Bei einem hellen Hintergrund kannst du „Im Dunkelmodus dunkel zeigen“ einschalten: Dann sehen Besucher deine Seite dunkel, wenn ihr Gerät auf dunkel gestellt ist. Pulse und Laufbahn haben das nicht. | With a light background you can switch on “Show it dark in dark mode”: visitors then see your page dark when their device is set to dark. Pulse and Laufbahn don’t have this. | مع خلفية فاتحة يمكنك تفعيل «اعرضها داكنة في الوضع الداكن»: عندها يرى الزوار صفحتك داكنة إذا كان جهازهم مضبوطًا على الوضع الداكن. لا يتوفر ذلك في <bdi>Pulse</bdi> و<bdi>Laufbahn</bdi>. | look |
| `examples.design.filter` | Nach Design filtern | Filter by design | التصفية حسب التصميم | gallery |
| `examples.design.all` | Alle Designs | All designs | كل التصاميم | gallery |
| `examples.design.name` | Design: | Design: | التصميم: | gallery |
| `preview.sampleTitle` (changed) | {name} · Beispielseite für {kind} · Linkyo | {name} · Example page for {kind} · Linkyo | {name} · صفحة مثال لـ{kind} · Linkyo | gallery |

- "HH:MM" keeps its order inside Arabic text.
- `app.design.auto` is written right after `modeHints`, `examples.design` right after `categories`, `creator.opening` right after `desktopQr`: not at the end of `app.design`, where D5 writes (section 9).
- No new words for the browser: package `first` adds `"!creator.opening"` to `CREATOR_ISLANDS` (`i18n/client-messages.ts:12`), package `gallery` adds `"!examples.design"` to `SITE_EXCLUDES` (`:73`), because the site's
  Arabic words have a 9,000 B limit (`client-messages.test.ts:70`). Each line comes with its words: the tests of that file fail on a path that has none yet.

## 6. Data: one migration

`supabase/migrations/20261227100000_booking_opening.sql` (the newest there is `20261226100000`; D6 takes `20261228100000`). Additive: one new internal function, one function replaced with one more key.
**Not run**: written against the tables of `20261220100000_bookings.sql:259-304`. The first thing the builder does with it is to run it on the local stack.

```sql
-- The opening hours a creator page may show (programme D4 item 3; ADR 0110 §7).
--
-- New: booking_opening_days(uuid, date, integer), internal: the real opening times of the next days, in the account's zone:
--   the weekday's hours or the date's own (booking_day_overrides), without holidays and time off.
-- Changed: booking_hours_for(uuid, jsonb), copied whole from 20261220100000_bookings.sql: beside timeZone and days it answers
--   'opening' (14 days), only when the owner said the booking hours are the opening hours and the account has a studio.
--   Every other account's answer is the same as before.
--
-- Tests: supabase/tests/bookings.test.sql.
-- Hosted: docs/SUPABASE_SETUP.md (entry and go-live row of this file). Never apply it to the hosted project without the
-- founder's go-ahead. The app works without it: no 'opening', no opening line.
--
-- Rollback: run booking_hours_for's definition from 20261220100000_bookings.sql again as `create or replace`, then
--   drop function public.booking_opening_days(uuid, date, integer);

do $$
begin
  if to_regprocedure('public.booking_hours_for(uuid, jsonb)') is null
    or to_regprocedure('public.booking_holidays(text, date, date)') is null then
    raise exception 'booking_opening needs 20261220100000_bookings.sql first';
  end if;
end;
$$;

create function public.booking_opening_days(account uuid, first_day date, day_count integer) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('day', d.day,
      'ranges', case when c.closed then '[]'::jsonb else coalesce(r.ranges, '[]'::jsonb) end) order by d.day)
  from public.booking_settings s
  cross join lateral (
    select first_day + g.n as day from generate_series(0, least(greatest(day_count, 1), 31) - 1) as g (n)
  ) d
  cross join lateral (
    select exists (
      select 1 from public.booking_holidays(s.holiday_region, d.day, d.day) hd
      left join public.booking_holiday_overrides ho on ho.profile_id = s.profile_id and ho.day = hd.day
      where (not hd.partial and coalesce(ho.open, false) = false) or (hd.partial and ho.open = false)
    ) or exists (
      select 1 from public.booking_time_off t where t.profile_id = s.profile_id and t.days @> d.day
    ) as closed
  ) c
  cross join lateral (
    select jsonb_agg(jsonb_build_array(p.from_minute, p.to_minute) order by p.from_minute) as ranges
    from (
      select
        (extract(epoch from ((lower(piece.span) at time zone s.time_zone) - d.day::timestamp)) / 60)::integer as from_minute,
        (extract(epoch from ((upper(piece.span) at time zone s.time_zone) - d.day::timestamp)) / 60)::integer as to_minute
      from (
        select w.start_minute, w.end_minute from public.booking_hours w
        where w.profile_id = s.profile_id and w.weekday = extract(isodow from d.day)::smallint
          and not exists (select 1 from public.booking_day_overrides o where o.profile_id = s.profile_id and o.day = d.day)
        union all
        select o.start_minute, o.end_minute from public.booking_day_overrides o
        where o.profile_id = s.profile_id and o.day = d.day
      ) h
      cross join lateral (
        select (d.day + make_interval(mins => h.start_minute)) at time zone s.time_zone as opens,
          (d.day + make_interval(mins => h.end_minute)) at time zone s.time_zone as closes
      ) edge
      -- A change of clocks can turn a short range around: greatest() keeps it a range (then empty), never an error.
      cross join lateral unnest(
        tstzmultirange(tstzrange(edge.opens, greatest(edge.opens, edge.closes)))
        - coalesce((
            select range_agg(t.span) from public.booking_time_off t
            where t.profile_id = s.profile_id and t.span && tstzrange(edge.opens, greatest(edge.opens, edge.closes))
          ), '{}'::tstzmultirange)
      ) as piece (span)
    ) p
    where p.from_minute < p.to_minute
  ) r
  where s.profile_id = account;
$$;

revoke execute on function public.booking_opening_days(uuid, date, integer) from public, anon, authenticated;

create or replace function public.booking_hours_for(account uuid, shown jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when shown is null or jsonb_typeof(shown -> 'page') is distinct from 'object' or public.booking_hidden(account) then null
    else (
      select jsonb_build_object('timeZone', s.time_zone, 'days', d.days)
        || case
          when s.hours_are_opening and exists (
            select 1 from public.booking_places p where p.profile_id = s.profile_id and p.kind = 'studio')
          then jsonb_build_object('opening',
            public.booking_opening_days(s.profile_id, (now() at time zone s.time_zone)::date, 14))
          else '{}'::jsonb
        end
      from public.booking_settings s
      cross join lateral (
        select jsonb_agg(jsonb_build_object('weekday', w.weekday, 'ranges', w.ranges) order by w.weekday) as days
        from (
          select h.weekday, jsonb_agg(jsonb_build_array(h.start_minute, h.end_minute) order by h.start_minute) as ranges
          from public.booking_hours h
          where h.profile_id = s.profile_id
          group by h.weekday
        ) w
      ) d
      where s.profile_id = account and d.days is not null)
  end;
$$;
```

`create or replace` keeps the function's revoked rights. `public_page_extras` and `booking_offer` call it as before. `lib/supabase/database.types.ts:3050` gets
`booking_opening_days: { Args: { account: string; day_count: number; first_day: string }; Returns: Json };`.

**pgTAP** (`supabase/tests/bookings.test.sql`). Add `'booking_opening_days'` to the list of internal functions (`:268-276`), which checks that nobody from outside may run it. The block below stands after `:447`
("and everything back in place opens it again"), before the comment on the AVV grace. It uses Chili's fixture (Berlin, region DE-BE from `:326`, Monday 9–13 and 14–20, a studio). A page hidden by the team is covered at `:436-439`.

```sql
-- Opening hours for the page (programme D4 item 3): only after the owner's yes, with a studio, and on real days.
-- The dates below are used by no other test, and every row is taken back.
select ok(not (public.booking_offer('chili-b2') -> 'hours' ? 'opening'), 'without the owner''s yes the hours are not called opening hours');
update public.booking_settings set hours_are_opening = true where profile_id = pg_temp.uid('chili');
select is(jsonb_array_length(public.booking_offer('chili-b2') -> 'hours' -> 'opening'), 14, 'with it the answer has the next 14 days');
select is(public.booking_offer('chili-b2') -> 'hours' -> 'opening' -> 0 ->> 'day', (now() at time zone 'Europe/Berlin')::date::text,
  'the first is today in the studio''s zone');
select is(public.public_page_extras('chili-b2') -> 'hours', public.booking_offer('chili-b2') -> 'hours', 'the page gets the same');
update public.booking_places set kind = 'visit' where id = pg_temp.place('chili', 'Studio');
select ok(not (public.booking_offer('chili-b2') -> 'hours' ? 'opening'), 'without a studio there are no opening hours');
update public.booking_places set kind = 'studio' where id = pg_temp.place('chili', 'Studio');
update public.booking_settings set health_answer = 'yes' where profile_id = pg_temp.uid('chili');
select ok(public.booking_offer('chili-b2') -> 'hours' ? 'opening', 'they stay while nobody can book');
update public.booking_settings set health_answer = 'no', hours_are_opening = false where profile_id = pg_temp.uid('chili');

select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 7) -> 0,
  '{"day": "2027-06-07", "ranges": [[540, 780], [840, 1200]]}'::jsonb, 'a Monday has the weekday''s hours');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 7) -> 6,
  '{"day": "2027-06-13", "ranges": []}'::jsonb, 'a Sunday without hours has none');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-05-17', 1) -> 0 -> 'ranges', '[]'::jsonb, 'a statewide holiday is closed');
insert into public.booking_holiday_overrides (profile_id, day, open) values (pg_temp.uid('chili'), '2027-05-17', true);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-05-17', 1) -> 0 -> 'ranges', '[[540, 780], [840, 1200]]'::jsonb, 'unless the owner opens it');
delete from public.booking_holiday_overrides where profile_id = pg_temp.uid('chili') and day = '2027-05-17';
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-06-08', 600, 720);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-08', 1) -> 0 -> 'ranges', '[[600, 720]]'::jsonb, 'a day with other hours has only those');
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-06-08';
insert into public.booking_time_off (profile_id, days) values (pg_temp.uid('chili'), '[2027-06-14,2027-06-15)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-14', 1) -> 0 -> 'ranges', '[]'::jsonb, 'a day off is closed');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-21', 1) -> 0 -> 'ranges', '[[540, 780], [840, 1200]]'::jsonb, 'and the Monday after it is not');
insert into public.booking_time_off (profile_id, span) values (pg_temp.uid('chili'), '[2027-06-07 12:00+02,2027-06-07 15:00+02)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 1) -> 0 -> 'ranges', '[[540, 720], [900, 1200]]'::jsonb, 'a few hours off are cut out');
delete from public.booking_time_off where profile_id = pg_temp.uid('chili')
  and (days = '[2027-06-14,2027-06-15)' or span = '[2027-06-07 12:00+02,2027-06-07 15:00+02)');
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-03-28', 135, 190);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-03-28', 1) -> 0 -> 'ranges', '[]'::jsonb,
  'a range the change of clocks turns around is empty, never an error');
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-03-28';
```

**While the hosted project has not run it** the answer has no `opening`: `readOpening` gives null, no line, no script, the week as today. No order with the web release is needed. Rollback needs no web release either. One thing notices it: the launch check of the bookings
(O.7f, `scripts/check-bookings-live.mjs:93-135`) reads what the repository's migrations leave behind and says "FIX" until this one has been run. That is right, and the go-live row says so.

## 7. Packages, order, ownership

```
base (D2 with 91637d49, D3)  →  first ∥ look ∥ gallery  →  closing
```

Three builders at the same time; **no file is in two of these three packages**, with two exceptions that merge by themselves: `i18n/client-messages.ts` (`first` adds one line to `CREATOR_ISLANDS`, `gallery` one line to `SITE_EXCLUDES`) and the
three message files (each package only its keys of section 5). `closing` runs alone and may edit any file.

| Package | Builds | Files |
|---|---|---|
| **first** (items 1, 2, 3) | first view, show time, neutral dot, opening line, SQL | `poster/hero.tsx`, `poster/hero-first-view.test.ts`, `poster/events.tsx`, `poster/events.test.tsx`, `poster/long-lists.test.ts`, `poster/laufbahn-hero.tsx`, `poster/laufbahn.test.ts`, `shared/booking-parts.tsx`, `features/bookings/{opening.ts,opening.test.ts,sample-offer.ts}`, `blocks/src/{booking,booking-merge}.ts`, `blocks/test/booking.test.ts`, only for a cut face: `features/examples/catalog-{a,b,c,d,e}.ts`, `features/previews/{stars,stars-data}.ts`; the migration, `supabase/tests/bookings.test.sql`, `lib/supabase/database.types.ts`, `docs/SUPABASE_SETUP.md`, `i18n/client-messages.ts` (one line); e2e `hero-first-view-app`, new `first-view-desktop`, new `event-time`, the two baseline specs (masks) |
| **look** (items 4, 8) | typefaces, auto mode, the switch | `fonts.ts`, `arabic-font-preload.ts`, `creator-font-preload.ts`, their tests, `app/[locale]/layout.tsx`, `app/b/[key]/layout.tsx`, `app/global-not-found.tsx`, `app/u/[username]/{page,[project]/page,media-kit/page}.tsx`, `features/creator/{public-page.ts,public-page.test.ts,auto-mode.ts,auto-mode.test.ts}`, `poster/browser-top.ts` and its test, `features/media-kit/paper.test.ts`, `features/bookings/visitor/flow-view.tsx`, new `features/bookings/visitor/flow-auto.test.ts`, `app/[locale]/directions/[direction]/page.tsx` and `…/work/[project]/page.tsx`, `tokens/src/creator/{theme,palette}.ts`, `tokens/test/palette.test.ts`, `features/app/design-screen.tsx`, `poster/{cards,link-code,apps,projects,project-page}.tsx`, `poster/link-code.test.ts`, `gallery/renderer.tsx`, `stage/renderer.tsx`, `app/mono-latin-only.test.ts`; e2e `arabic-font-preload-app`, new `auto-mode`, new `creator-fonts` |
| **gallery** (items 6, 7) | gallery, title | `features/examples/{gallery,gallery-card}.tsx`, `gallery-items.ts`, `gallery-bookable.test.tsx`, new `gallery-design.test.tsx`, `app/[locale]/templates/page.tsx`, `app/globals.css` (one comment), `app/[locale]/p/[slug]/page.tsx`, `i18n/client-messages.ts` (one line); e2e `templates` |
| **closing** (the builder of look, after all three are merged) | wiring of item 3, its tests, golden, records, gates | the three wired files (item 3), `poster/markup-golden.json`; e2e `booking-block`, new `creator-live-real`; `docs/PROGRAMME.md`, `docs/DECISIONS/**`, skills |

- `first` and `look` leave `poster/markup-golden.json` red on their own branches, for the reasons in section 8. Nobody rewrites it before `closing`; every other entry than the expected ones must be equal.
- `gallery` depends on nobody: `GalleryItem` is filled in one place (`gallery-items.ts`), and its other readers (`features/admin/templates-screen.tsx`, `features/marketing/portfolio/fields.tsx`) take the items as they come.

Never touched: every file and block named `chili*` or `atelier*`, the Atelier entry in `tokens.json`, Chili's sample data, `NEXT_PUBLIC_BOOKINGS`, `features/legal`.
Shared files above change only where Chili's page prints the same markup: its entries in `markup-golden.json` must not move, and `chili-page-app.spec` and `chili-booking-preview-app.spec` stay unedited.

## 8. Tests, budgets, gates

### One test per acceptance line; each fails on `15b7a677`

| Acceptance | Test (package) | Fails today because |
|---|---|---|
| first button's top ≤ 700 px at 1366 × 768 and 1440 × 900, every column design | new `e2e/first-view-desktop.spec.ts` (first): loops all 17 ids on `/de/directions/poster?page=portfolio&chrome=0&template=<id>` (this sample has the contact button), first of `[data-hero-links] a, [data-hero-actions] a`; asserts the ten column designs (nocturne, daylight, marquee, pulse, atelier, mono, studio, aura, signal, bloom), only writes down the seven wide ones; Arabic for the ten; the examples lou-ferreira, lukas-weber, noah-sarkis, elif-demir. Studio again with `?page=portfolio-long`, de and ar: the top of the `h1` is inside the hero's box and under the Share button. Marquee's logo is inside its box. axe on two | Nocturne ≈ 868 at 900 |
| `/de/templates` fonts ≤ 200 KB | `e2e/templates.spec.ts` (gallery): sum of `.woff2` bodies after `load` and a quiet network ≤ 200,000 B; after a scroll a pairing's face arrives and the first card has no `data-fonts` | 490 KB |
| Lou's fonts ≤ 120 KB | `e2e/creator-live-real.spec.ts` (closing), test (c) below: the real page. Before that, new `e2e/creator-fonts.spec.ts` (look): `/de/p/lou-ferreira` asks for no Geist Mono and ≤ 160,000 B (its label is in Geist); unit: each of `/u`'s three pages names the display face only | Geist and Geist Mono load |
| show time never cut at 320 and 390 | new `e2e/event-time.spec.ts` (first), de and ar, music sample and `?page=long-lists`: every `[data-event-time]` stands below its venue, `scrollWidth ≤ clientWidth`, inside the screen; at 320 px also with `largeText(page)` (`e2e/admin-bookings.ts:101`, every letter at twice its size). Unit `events.test.tsx`: a sold-out show with a time prints venue, time, "Ausverkauft" in this order | no such element |
| auto: axe 0 in both schemes, every opted-in design and `/b` | new `e2e/auto-mode.spec.ts` (look): 15 designs on `/de/directions/poster?mode=auto`, light and dark, and one project page (`/work/…`) in both: background of every root with `--creator-bg` equals the palette of that scheme, axe 0; Pulse and Laufbahn the same in both. The switch, in the demo dashboard (sign up as `e2e/dashboard-layout-app.spec.ts:30-44` does, with a copy of those lines), at 390 and 1440 px, de and ar: Daylight shows it; on, reload: still on and "Hell" still pressed; "Dunkel" takes it away; Pulse and Laufbahn never show it; axe 0. New `flow-auto.test.ts`: `BookingFlow` with `mode: "auto"` prints the rule inside `data-booking-frame`, and with no mode prints exactly today's markup (rendered as `features/bookings/busy-words.test.ts:1-160` does: same mocks, `exampleFlow("moritz-albrecht")`, `renderToStaticMarkup`). `paper.test.ts`: `mode: "auto"` prints the same paper as `"light"`. The real `/b`: test (b) below | `mode=auto` is ignored |
| status honest | unit `opening.test.ts` (first): runs the source against a fake page as `beacon.test.ts` does, with every state of item 3, midnight, round the clock and an unknown day; broken answers give null. `e2e/booking-block.spec.ts` (closing, build with bookings), sample `?page=booking`: in the raw HTML the text inside `[data-opening]` is the resting line, there is no `data-open`, and outside `<script>` nothing says "Jetzt geöffnet" (the script's own words do); then with `page.clock.setFixedTime` on the first Monday after today at 10:00 and 13:30 and the first Saturday after today at 15:00, Berlin time (`wallToInstant` from `lib/time/zoned.ts`; both days are inside the sample's 14): "Jetzt geöffnet · bis 13:00", "Öffnet heute 14:00", "Öffnet Mo 09:00"; the block's height is the same before and after at 390 px and normal letter size; at 320 px with `largeText` nothing is cut; de and ar | no line |
| title names the person | `templates.spec.ts` (gallery): `/de/p/lou-ferreira` has the title "Lou Ferreira · Beispielseite für …" | no name |
| gallery | `templates.spec.ts` and `gallery-design.test.tsx` (gallery): `?design=nocturne`; choosing, a design with 0 is disabled, reset after an address with a design shows all; chips and count follow; "Design:" in the preview at 390 and 1440; phone 360 without stats, second button and count; axe | none of it is there |

**New `e2e/creator-live-real.spec.ts`** (closing; `@real`, needs a build with bookings and the migration on the local stack; built like `e2e/booking-action-real.spec.ts`: `seedBookingAccount` from `e2e/bookings.ts`, `session` and `literal`, `removeBookingAccount` after each). Everything is written to the database **before** the first visit, because the page is cached for 60 s. The seed is open around the clock, so (a) needs no clock.

- (a) Opening line. Block `{ id: "book", type: "booking", visible: true, highlight: false, title: "Termine", hours: true }`. With `hours_are_opening = true`: resting words in the raw HTML, `[data-opening-script]` once, then "Jetzt geöffnet" and `data-open`. Without it: neither.
- (b) Auto. `sites.theme = '{"template": "daylight", "mode": "auto"}'`: `/<username>` and `/<username>/termin` in both colour schemes: background of that scheme's palette, axe 0.
- (c) Typefaces. Lou's look (`features/examples/looks.ts:64`: `{"template":"nocturne","accent":"<ruby>","mode":"vivid","pairing":"elegant","buttonShape":"pill"}`, the accent read from the code): no request for a Geist or Geist Mono file, `.woff2` bodies together ≤ 120,000 B.

### Existing tests that change, and why

| Test | Change |
|---|---|
| `poster/hero-first-view.test.ts:67,95,109` | `CAP` and the class string stay for Elijah's page (canvas): it must **not** get the laptop cap; the portfolio sample in Atelier (`:107-109`) must have both. `CAP` is not a part of the new class's text, so the "not" checks stay right |
| `e2e/hero-first-view-app.spec.ts:26` | one new test at 1366 × 768: Shop ends in the first view of Elijah's page. Not in `SIZES`: that loop checks the phone photo's height. The tight Arabic case (640.625 of 641) must read the same |
| `poster/laufbahn.test.ts:188,202` | stay; one more: a page with a status has no `bg-success` |
| `creator-font-preload.test.ts:36-43` | tech gives Geist Mono and Geist, grotesk gives Geist, classic, elegant and arabic as today; with `only: "display"`: elegant gives Playfair alone, tech gives Geist alone |
| `poster/link-code.test.ts:71` | the class without `font-mono` |
| `app/mono-latin-only.test.ts` | new case: among the renderers and their shared parts only `code-box.tsx` names `font-mono` |
| `e2e/arabic-font-preload-app.spec.ts` | de/en pages hint exactly Geist, once, the very file of the `@font-face` rule |
| `gallery-bookable.test.tsx:17` | its item gets `design`, its render the new prop |
| `templates.spec.ts:169` | the stats list is checked on desktop; on the phone project it is hidden |
| the two `*-baseline.review.spec.ts` | one mask more (item 2) |
| `poster/markup-golden.json` | rewritten once in closing (`GOLDEN=write`), reason in the commit: items 1 (classes on heroes with something to tap), 2 (rows with a time) and 4 (`font-mono` gone); also the neutral dot of item 3 |
| `tokens/test/palette.test.ts` | both palettes of every fitting design, de and ar, pass the contrast audit |

Five specs that count shows by `[data-events] time[datetime]` stay as they are (`stub-app:616`, `event-feeds-app:203`, `past-events-app:178,564`, `event-feeds-real:158`, `bookings-sa8-real:79`): item 2 adds no `<time>`.

### Budgets (`apps/web/scripts/check-route-budgets.mjs`; no number is raised)

| Budget | Now | After (≈) | Basis |
|---|---|---|---|
| `/u/[username]` page code | 32,095 of 32,100 B | ±0 | items 1 to 4 are server markup, item 3 is an inline script, item 8 is CSS |
| `/[locale]/p/[slug]` page code | over 33,900 B (known, Chili) | ±0 | no island changes |
| `/app` first load | 334,865 of 335,500 B (at `91637d49`) | ±0 | only types in `blocks/booking.ts` and in the theme engine |
| `/app/design` | 467,100 of 476,500 B (at `91637d49`) | +0.3 KB | switch row and `autoFits` |
| `/app/editor` | 515,862 of 526,200 B | +0.3 KB | class names and the opening line in the preview's renderer |
| `/templates` (no budget) | – | +1 KB | Select and the observer |
| HTML of a page with opening hours | – | +1.1 KB gzip | script and 14 days; every other page 0 |
| fonts `/de/templates` | 490 KB | 112 KB | Geist 69.5, Plex 400 42.8 (three Arabic cards) |
| fonts of Lou's look | 228 KB | `/u` 85 KB; `/de/p/lou-ferreira` 155 KB | file sizes in `node_modules` |

If a page-code ratchet moves by a single byte, find the client component that took it in; never raise the number.

### Gates (package closing)

- SA-1 in full, including `pnpm --filter @linkyo/blocks test` and `pnpm --filter @linkyo/tokens test`, and a second build with bookings for `booking-block`.
- SA-2 and SA-3 at the six widths, de/en/ar, light and dark: the music and portfolio samples of the ten column designs, `/templates`, `/app/design`, `/b`. The 39 pictures of item 1 are looked at in `first`, again here only where a focal point changed.
- SA-4: the switch, the design filter and the opening line with forced colours. SA-5: budgets and the Lighthouse entries (creator pages ≥ 0.9 / 1 / 1, the booking flow LCP ≤ 1.8 s and CLS 0). SA-7: green; the opening line needs bookings, so nothing of it is visible.
- SA-6: `supabase/tests` on the local stack and `creator-live-real.spec`.
- SA-8, set `s3` (102 pictures): allowed differences are only: item 1 on `/de/p/messi` at 1440 px; item 2 on the pages with show rows (the row is one line taller; day and time are masked); item 4 where a duration, code, app, repository name or command stands. A focal point set for item 1 may move that page's phone picture. Chili is not in the set: its pages are compared separately, before and after, and must be equal.

## 9. Beside the other phases

D4, D5 (creator dashboard) and D6 (team console) are built at the same time, each on its own branch. **D4 is merged before D5.** D5's packages settings, home and kit need nothing of D4 and start at once; its package design starts from a base that holds
D4's package `look` (both edit the Design screen), and its pictures need `first` as well. So `look` is merged as early as it is ready. D6 needs neither of the two and may come before, between or after. Whoever merges second takes the other side of a conflict,
puts its own lines in again, and runs both phases' specs for that file on the merged tree. Files that two phases change:

| File | D4 | The other phase | How to stay clear |
|---|---|---|---|
| `messages/{de,en,ar}.json` | `creator.opening`, `app.design.auto`, `app.bookings.hours.opening.lead`, `help.articles.design.body[1]`, `help.articles.buchungszeiten.body[0]`, `examples.design`, `preview.sampleTitle` | **D5:** `app.settings.{panes,plan}`, `app.welcome.import`, `app.palette.words`, `app.publishing.{setting,notice}`, `app.home`, `app.bookings.{home,stats}`, `app.design.showAll`, `app.mediaKit`, `app.save`, `help.articles.veroeffentlichen`, `sitePages.changelog`. **D6:** `admin.*`, `auth.login.team*` | no key is shared. In `app.design` D4 writes right after `modeHints`, D5 at the end of the object |
| `features/app/design-screen.tsx` | `look`: the switch after the hint (`:218`) and one import | **D5** design: grids, "Hintergrund" in two columns, preview, reset button | D5 starts from D4's version and moves D4's `SwitchRow` as it is. D5's limit of 1,350 px for this screen is D5's test, measured with the switch shown |
| `app/globals.css` | `gallery`: the comment at `:1925-1928` | **D5** design: a rule before `:91` and the app-mode block (`:273`) | different places |
| `lib/supabase/database.types.ts` | `booking_opening_days` | **D6** log: `admin_activity_page` | generated: whoever merges second runs `pnpm db:types` on the merged tree instead of merging by hand |
| `supabase/migrations/` | `20261227100000_booking_opening.sql` | **D6:** `20261228100000_activity_pages.sql` | two numbers, neither needs the other, either may run first. `closing` checks before the merge that no other branch holds D4's number |
| `docs/SUPABASE_SETUP.md` | one list entry and one go-live row, and the missing entry of `20261226100000_reserved_preise.sql` | **D6:** one of each | whoever merges second numbers its own anew |
| `docs/PROGRAMME.md`, `docs/DECISIONS/README.md`, ADR numbers | D4's section, two rows | **D5, D6:** their own | a number is taken at the merge, never before (0129 to 0132 belong to D3) |
| `.claude/skills/linkyo-{creator-dashboard,bookings,poster-template,qa-release}` | the switch; opening line; cap, auto, faces; new specs | **D5:** Home, widths, stats, pictures of the looks, new specs | each adds its own lines |

Touched by one phase and seen by the other:

- D5's 32 new pictures of the looks (en, ar) are taken on a build with D4's `first` and `look`: the show rows and the typefaces of durations change what they show. D5 decides then whether a German one is taken anew.
- `features/examples/gallery-card.tsx`, `i18n/client-messages.ts` and everything in `features/directions/poster/` but the template picker and its pictures are D4's alone. `features/admin/templates-screen.tsx` is D5's and D6's: it receives `design` in its items and does not draw it, and its cards stay as they are because `deferred` is not passed.
- `apps/web/scripts/check-route-budgets.mjs` is D5's: D4 changes no number and takes nothing of the 635 B `/app` has left.
- D4 only reads `features/app/switch-row.tsx`, `features/app/bookings/{hours-pane,preview-merge}` and `e2e/admin-bookings.ts` (`largeText`).

## 10. Questions for the owner

1. **Wide desktop layout for all portrait pages (ADR 0093, item 1).** *Meanwhile:* only the two pilot pages have it. *Recommended:* yes, after looking at the 95 examples at 1440 px, because words beside the photo use a laptop better than one column.
2. **One bar instead of two at the foot of example pages (ADR 0094, 0101, item 5).** *Meanwhile:* both keep their place. *Recommended:* yes, one row, because two bars hide a good part of a small phone's screen; creators' own pages never have two.
3. **The old designs Gallery, Stage and Mosaic (ADR 0011, item 9).** *Meanwhile:* they stay and nobody has to do anything. *Recommended:* remove them once you confirm ADR 0011, because no creator can choose them (they show only on our own comparison pages under `/directions`) and they are 2,000 lines to look after.
4. **Running the migration.** Not a decision, a step: the opening line appears only after `20261227100000_booking_opening.sql` has been run on the hosted project, together with the other booking steps. *Recommended:* in the same window as the bookings start, before the switch is turned on: from the day D4 is merged, the launch check (`scripts/check-bookings-live.mjs`) compares the live database with the files in the repository and says "FIX" until this one has been run too.

## 11. Records

- **ADRs, numbers "next free" at the merge** (0129 to 0132 belong to D3): (a) "Automatic light and dark on creator pages" (opt-in, which designs, the CSS rule, what stays light); (b) "Creator pages load only their own typefaces" (hints per layout, `font-mono` for code only, the gallery's faces after the first move). A row each in `docs/DECISIONS/README.md`.
- **Notes in existing ADRs:** 0094 item 1 (the laptop cap and the crop at 35 %); 0096 or the events section (time line); 0110 §7 `:655-668`, §20 `:1541-1545` and "Open" `:2552-2553` (built, where, from which data); 0093 stays as it is.
- **`docs/PROGRAMME.md`:** "Status" under D4 and this "Differs": no opening status in Laufbahn's head; Laufbahn has no auto mode; the show's hour is a `<span>`, not a second `<time>`; Lou is measured on `/u` (the example page carries Linkyo's own label in Geist and has 155 KB); `/ar/templates` stays above 200 KB, because an Arabic page needs its four Arabic weights; pages whose hero has nothing to tap keep their tall photo; card names in the gallery stand in Linkyo's typeface until the first scroll.
- **`docs/SUPABASE_SETUP.md`** (written by `first`): list entry and go-live row, both next free (the list ends at 30, `:173`; the rows at 19, `:262`). `20261226100000_reserved_preise.sql` has no entry there yet: add it before D4's, in the same edit.
- **Skills:** `linkyo-poster-template` (laptop cap, auto mode, faces), `linkyo-example-page` (title, design filter, focal point for the laptop crop), `linkyo-bookings` (opening line, new function), `linkyo-design-tokens` (`font-mono` rule on creator pages), `linkyo-creator-dashboard` (the switch), `linkyo-qa-release` (the new specs).

## 12. Risks

| Risk | Answer |
|---|---|
| The lower photo cuts a face on one of the 39 pages, or on a creator's own page nobody here sees | the crop follows the focal point, else 35 % from the top; all 39 are looked at; the fix is the photo's focal point, not the class. A focal point for creators' own portraits does not exist yet: noted as a later wish |
| A pixel estimate is wrong | the e2e over the designs decides; one spacing step down |
| `create or replace booking_hours_for` runs on every creator page once bookings are on; an error there would also cost the page its tour dates (`public-page.ts:304-319`) | no path can raise (ranges are kept in order, tested with the change of clocks); rollback is two statements |
| A creator's hours contradict their notice text ("nach Vereinbarung") | the line needs three yeses: the owner's answer, a studio, and "Zeiten zeigen" in the block |
| A preload hint that names the wrong file loads Geist twice | the address rule is the one already in use; `arabic-font-preload-app.spec` compares it with `@font-face` and counts requests |
| Safari 26 takes its bar colour from boxes, not from `theme-color` | both boxes read the same variables, so they follow; one look on an iPhone in dark mode |
| `[style*="--creator-bg:"]` misses a future root | `auto-mode.spec` compares the background of every root on the page |
| D3 or D2's last part is merged differently than read | look for the quoted code; first in `client-messages.ts`, `templates/page.tsx` and `messages/*.json` |

## 13. Not checked

No browser: all "≈" pixels, and how the 39 faces stand in the lower picture. No build: the byte lines. No database: the SQL and its cases are written, not run. The opening script ran in plain Node only, not in a page. Not looked at: a real iPhone.
