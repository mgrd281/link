# H1 — performance: build contract

Base: the published site with D4, D5 and D6 joined in, as in the worktree `/tmp/claude-0/s/479666850261/scratchpad/spec-h/tree`. Those three
phases still move, so look for the quoted code, not for the line. H1 is built after them, H2 rest and H3 rest after H1 or beside it
(section 9 says which files two phases share).
Programme text: `docs/PROGRAMME.md:1644-1678`, acceptance rows `:57-92`, baseline `:93-117`. Paths without a prefix are under
`apps/web/src/`; `web/` is `apps/web/`; `blocks/` is `packages/blocks/`, `tokens/` is `packages/tokens/`, `ui/` is `packages/ui/`;
`app/…` route folders are written with their brackets, `features/app/…` is the dashboard's code.

**Where the numbers come from.** Two builds of 23 December 2026.
- "Measured" means: read from a finished demo build of D6's lists package (13:19), counted the way `web/scripts/check-route-budgets.mjs` counts
  (gzip at the default level, 1 KB = 1,000 B, `br` = brotli).
- "Other machine" means `measures.md` (beside this file): a build of `c22b5eb2` with the Supabase variables, in a browser of 390 px, 4 CPUs. Its
  first loads are ours to within 0.4 KB (`/app/settings` 2.1 KB). It alone knows what happens in the first five seconds and what Lighthouse says.
- "Computed" means: our build's modules with the named ones taken out and each remaining chunk set compressed again.
- "Compiled" means: the real Tailwind 4.3.5 run on the real files. "Estimate" is said where it is one.

The closing package measures everything again and those numbers decide.

## 1. Goal, and what ships

Every page fetches less before it answers a tap. No page looks different, no function goes away.

| Item | What | Saves (gzip) | Risk | Drop it if … |
|---|---|---|---|---|
| **A** | Linkyo's own small message formatter in the browser | 8.8 KB on **every** page that has words in the browser, creator pages too; and the 50 to 70 ms a slow phone spends in the old one (other machine) | low: one file, one alias, a test over the whole catalogue | never: it wins the room the limits need |
| **B** | Imports that carry too much | about 26 KB on the team's lists, 4 KB on sign-up | very low: moved code, same code | never |
| **C** | The validation library (zod) out of what a page loads first | 90 to 96 KB on 27 routes | low: pure rules move, the server keeps every schema | never |
| **D** | Linkyo's own picture list out of the dashboard's first load | 28 to 35 KB on every dashboard and team screen that does not draw a page itself (eight do and keep it, item D) | low | never |
| **E** | Website: nothing fetched for a click nobody made | tried on the other machine: 548.7 → 262.1 KB in the first five seconds of `/de`, its blocking time 417 → 132 ms | low | never |
| **F** | Creator pages get a style sheet of their own | 38.0 → 19.5 KB br on `/<name>` | middle: a missing class would show; the picture baselines and two tests are there for that | never |
| **G** | Sign-up and login without the account library | after A and C another 44 KB on sign-up and 18 KB on login; 80 KB more with real accounts | middle | never |
| **H** | Clips: a small file for phones, start after the page | 0.1 to 0.8 MB per clip on phones | low | never |
| **I** | Team area asks who you are once, not twice | one or two database calls per opening | low | never |
| **J** | Home deck: the five hidden pictures wait until somebody is about to choose a page | 130 to 420 KB of pictures | low | the closing build shows less than 100 KB |
| **K** | Budgets, Lighthouse, records | — | — | never |
| **L** | Reserve, built only when a gate is missed (section 4, item L) | 9 to 38 KB | middle | the gate is met without it (expected) |

**Room first.** A, then C and D, win the room on the three routes whose limits are used up:

| Route | Today | Limit today | After |
|---|---|---|---|
| `/[locale]/app`, first load | 335,563 B | 335,500: **red** | about 296 KB |
| `/u/[username]`, page code | 32,096 B | 32,100 | about 23.3 KB |
| `/[locale]/p/[slug]`, page code | 34,974 B | a ratchet of 33,900: **red since the last work on Chili's page**; hard 35,000 | about 26.2 KB |

Package `base` (A and the pure parts of B and C) is therefore built and published alone, before the rest. It also takes the ratchet of
`/[locale]/p/[slug]` away: another tool grows that route for Chili's page, and all the room item A wins there is for it. Only the hard 35,000 counts from then on.

**What reaches Chili's page (`/de/p/chilimassage`), and nothing else does:** item A (its formatter) and H3 (its clips start after the page's `load`). It
keeps the global style sheet, gets no phone clips (its three are small already) and its HTML stays byte-equal apart from the names of script files.

## 2. What is there today

| Programme item | Where | Today | Left to do |
|---|---|---|---|
| 1 zod | `features/account/auth/signup-form.tsx:7,58`, `login-form.tsx:6,48`, `features/legal/cancel-form.tsx:6,11`, `withdraw-form.tsx:6,18` | `import { z } from "zod"` for one check, `z.email()`. The namespace object brings the whole library with its 50 languages: one module, 90,939 B gzip (362 KB), static in 27 routes. The languages alone are 41.5 KB | item C |
| 1 | `blocks/src/rules.ts:293-300` | `isKitEmail` already **is** zod's own e-mail pattern, with at most 254 characters | use it |
| 1 | `features/contact/form.ts`, `features/app/legal.ts:15` | already free of zod, each with a rule of its own | nothing |
| 1 | `features/directions/poster/client-imports.test.ts` | a guard already forbids zod in the **creator pages'** client code (phase G.5) | the same for the rest |
| 2 | `lib/supabase/browser.ts` last line; `features/account/deferred-store.ts:4,51` | with real accounts the Supabase library (68.5 KB gzip) loads the moment any page with the account store runs, also for people who are not signed in | item G |
| 2 | `features/account/supabase-store.ts:514-535` | **done:** the code, its check, the password and the name check already go through our own routes (`/api/auth/code`, `/api/auth/verify`, `/api/auth/password`, `GET /api/username`). Only `referral_inviter` (`:1547`) and taking over the session need the library | item G |
| 2 | `features/marketing/header-session.ts:19,63` | **done for the website's header:** without the session cookie nobody is signed in "and the account code is not even loaded" | the same rule in the store itself |
| 2 | `features/account/auth/draft-thumbnail.tsx:15` | the page renderer in it is lazy already; the rest is not | item G |
| 3 prefetch | `features/marketing/header.tsx:59`, `mobile-menu.tsx:113,116`, `header-signup.tsx:44`, `strip.tsx:63` | no `prefetch` set: the logo fetches the home page again, "Anmelden" and "Loslegen" fetch 123.5 and 154.6 KB. The phone's button is fetched even while it is invisible | item E |
| 3 | `components/locale-switch.tsx:33-57`, in the header from 640 px (`features/marketing/header.tsx:81`), the footer and the phone's menu | `next-intl`'s link leaves the two other languages alone but fetches the page you are on once more, for the current language's own link | item E |
| 4 home | `features/marketing/playground.tsx`, the effect with `requestIdleCallback(() => void import("./try-phone"), { timeout: 5000 })` | every visitor fetches 221.7 KB gzip (8 files) for the try-out phone within five seconds, although the same effect loads it when the section is one screen away | item E |
| 4 | `features/marketing/hero-deck.tsx:109-113` | after the first picture all ten pages' pictures are fetched | item J |
| 4 | `features/marketing/picture.tsx` | **done** (D1): the deck's `<img>` has a trimmed `srcset` and no blurred preview | nothing |
| 5 CSS | `app/globals.css` (1,968 lines), imported by all three root layouts | one sheet of 29.7 KB br for everything. `/u/[username]` loads 37,960 B br: that sheet, the typefaces (1,280) and a third file of 6,973 B: Chili's six style files, which Next joined with our 217-byte `creator-motion.css`. Every real creator's page downloads them for nothing | item F |
| 6 clips | `features/directions/shared/motion-island.tsx`, `web/public/media/motion/` | **done:** the still under a clip is its poster; `preload="none"`; a clip starts only in view; Chili's three clips are 173 to 236 KB with a test (`features/previews/chili.test.ts:322-329`). **Open:** eleven others weigh 364 KB to 1.03 MB | item H |
| 7 console | `features/app/command-palette.tsx`, `sheets-lazy.tsx` | **done:** the palette and the edit sheets are lazy; the charts are our own code, no chart library is loaded | item B |
| 7 | `features/admin/session.tsx:75-84`, `live.ts` | on opening, the gate reads the team twice and the customers a second time | item I |
| 8 budgets | `web/scripts/check-route-budgets.mjs:109-125` | ratchets of phase G, two of them red today (section 1, "Room first"); no limit for CSS, `/login` or the console | item K |
| 8 | `web/lighthouserc.json`, `lighthouserc.desktop.json` | **done for accessibility and best practices of `/de` on the phone** (errors). Performance of `/de` and everything about `/de/templates` are warnings; Chili's page is not in the list of pages at all | item K |

Known and not planned here: two Arabic designs shift while loading because their Arabic display face arrives late. D4 fixes that
(its item 4); H1 only keeps its result (section 8, SA-8).

## 3. Decisions

| Question | Decision | Why |
|---|---|---|
| How does the message formatter leave the browser? | One alias in `next.config.ts`, for the browser only. The server, the e-mails and the tests keep the original | next-intl's own switch (`experimental.messages.precompile`) fails on lists in the catalogue and has no `t.raw`; we use both (about 28 lists, 15 places) |
| `zod/mini` instead of moving the rules (programme 1)? | No | It would still load 15 to 28 KB everywhere for checks the page needs only when something is saved, and changes every schema. The checks move to where they are used; the schemas stay on the server and in the sheets that load later |
| Sign-up through new server routes (programme 2)? | No new route | They exist already. The inviter's name is asked with one plain request to the same database function as today |
| `?look=`, `?kind=`, `?template=` read on the server (programme 2)? | No, in the browser, but the code for it loads only when one of them is in the address | Reading them on the server would turn two static pages into pages made anew for every visitor |
| Playground alive only when it comes near (programme 4)? | Reserve (item L) | Item E alone brings the blocking time of `/de` to 132 ms (target 300), and items A to E its script to about 253 KB. React moves such a section's text to the end of the page, which costs calm for little |
| Deck pictures at quality 60, Arabic word as a drawing (programme 4)? | Dropped | Quality 60 changes what people see and saves 29 KB on the first picture; the Arabic letters load only when that tile is near. The pictures' quality is question 3 for the owner |
| `/de` a Lighthouse error at 0.9 (programme 8)? | An error, at the number the page really holds (rule in item K) | On the other machine item E brought it from 0.77 to 0.86. What is left is not script but the largest picture, there after 3.7 s on the simulated slow phone. A limit that fails by chance would soon be ignored |
| A `marketing.css` of its own (programme 5)? | No: two sheets, one for the website, dashboard and team, one for creator pages | Inside one root layout two Tailwind sheets would load after each other and overrule each other |
| `admin_bootstrap()` (programme 7)? | No new database function, so **H1 has no migration** | The doubled calls are a fault in the browser code and go away there. H2.4 replaces the big reads |
| A hard limit for Chili's page in CI? | No, a measurement in the closing run. Its page code has only the hard 35,000 B | Another tool owns that page; our gate must not stop it |

## 4. The design, item by item

### Item A — Linkyo's message formatter in the browser

**Files:** `web/next.config.ts`, new `i18n/format-message-browser.ts`, new `i18n/format-message-browser.test.ts`.

1. `next.config.ts`, in `config` beside `images`:

```ts
  // The browser formats Linkyo's messages with a small formatter of our own (i18n/format-message-browser.ts): next-intl's
  // is 12 KB gzip on every page. The server keeps the original; a test holds both to the same words.
  turbopack: { resolveAlias: { "use-intl/format-message": { browser: "./src/i18n/format-message-browser.ts" } } },
```

   next-intl's plugin merges its own aliases into this object (`next-intl/dist/esm/production/plugin/getNextConfig.js`), and
   `use-intl/dist/esm/{development,production}/initializeConfig-*.js` imports exactly this name. The path must start with `./`.
2. `i18n/format-message-browser.ts`, as tried and tested:

```ts
type Values = Record<string, unknown>;
/** Text, `#`, `{name}`, `<name>…</name>`, or `{name, plural|select, …}`. */
type Node = string | 0 | { name: string; children?: Node[]; plural?: boolean; options?: Record<string, Node[]> };
interface Options {
  locale: string;
  formatters: { getNumberFormat: (locale: string) => Intl.NumberFormat; getPluralRules: (locale: string, options: Intl.PluralRulesOptions) => Intl.PluralRules };
}

const NAME = /\s*([\w-]+)\s*/y;

function parse(text: string): Node[] {
  let at = 0;
  const fail = (): never => {
    throw new Error(`Unsupported message at ${String(at)}: ${text}`);
  };
  const word = (pattern: RegExp): string => {
    pattern.lastIndex = at;
    const found = pattern.exec(text) ?? fail();
    at = pattern.lastIndex;
    return found[1] ?? "";
  };
  const expect = (char: string) => {
    if (text[at] !== char) fail();
    at += 1;
  };
  /** Until the closing brace, the closing tag or the end; `counted` inside a plural, where `#` is the number. */
  const nodes = (counted: boolean): Node[] => {
    const list: Node[] = [];
    let literal = "";
    const push = (node?: Node) => {
      if (literal) list.push(literal);
      literal = "";
      if (node !== undefined) list.push(node);
    };
    while (at < text.length && text[at] !== "}") {
      const char = text[at] ?? "";
      if (char === "'" && /['{}<#|]/.test(text[at + 1] ?? "")) fail();
      if (char === "#" && counted) {
        at += 1;
        push(0);
      } else if (char === "{") {
        at += 1;
        push(argument(counted));
      } else if (char === "<" && text[at + 1] === "/") {
        break;
      } else if (char === "<" && /[a-z]/i.test(text[at + 1] ?? "")) {
        at += 1;
        const name = word(NAME);
        expect(">");
        const children = nodes(counted);
        at += 2;
        if (word(NAME) !== name) fail();
        expect(">");
        push({ name, children });
      } else {
        literal += char;
        at += 1;
      }
    }
    push();
    return list;
  };
  const argument = (counted: boolean): Node => {
    const name = word(NAME);
    if (text[at] === "}") {
      at += 1;
      return { name };
    }
    expect(",");
    const kind = word(NAME);
    if (kind !== "plural" && kind !== "select") fail();
    expect(",");
    const options: Record<string, Node[]> = {};
    while (text[at] !== "}") {
      const key = word(/\s*(=?[\w-]+)\s*/y);
      expect("{");
      options[key] = nodes(kind === "plural");
      expect("}");
      word(/(\s*)/y);
    }
    at += 1;
    return { name, plural: kind === "plural", options };
  };
  const all = nodes(false);
  if (at < text.length) fail();
  return all;
}

const parsed = new Map<string, Node[]>();

function render(list: Node[], values: Values, options: Options, count?: number): unknown[] {
  const out: unknown[] = [];
  const add = (part: unknown) => {
    const last = out.length - 1;
    if (typeof part === "string" && typeof out[last] === "string") out[last] += part;
    else out.push(part);
  };
  for (const node of list) {
    if (typeof node === "string") add(node);
    else if (node === 0) add(options.formatters.getNumberFormat(options.locale).format(count ?? 0));
    else {
      if (!(node.name in values)) throw new Error(`The value "${node.name}" is missing.`);
      const value = values[node.name];
      if (node.children) {
        const made: unknown = (value as (chunks: unknown[]) => unknown)(render(node.children, values, options, count));
        for (const part of Array.isArray(made) ? made : [made]) add(part);
      } else if (node.options) {
        const pick = (key: string) => (Object.hasOwn(node.options ?? {}, key) ? node.options?.[key] : undefined);
        const chosen =
          (node.plural ? (pick(`=${String(value)}`) ?? pick(options.formatters.getPluralRules(options.locale, { type: "cardinal" }).select(value as number))) : pick(String(value))) ?? pick("other");
        if (!chosen) throw new Error(`No text for "${node.name}".`);
        for (const part of render(chosen, values, options, node.plural ? (value as number) : undefined)) add(part);
      } else add(typeof value === "object" && value !== null ? value : value || value === 0 ? (typeof value === "string" || typeof value === "number" ? String(value) : value) : "");
    }
  }
  return out;
}

export default function formatMessage(_path: string, message: unknown, values: Values | undefined, options: Options): unknown {
  if (typeof message !== "string") throw new Error("Not a message.");
  if (!values && !/'[{}<#|']/.test(message)) return message;
  let list = parsed.get(message);
  if (!list) parsed.set(message, (list = parse(message)));
  const out = render(list, values ?? {}, options);
  return out.length > 1 ? out : (out[0] ?? "");
}
formatMessage.raw = true;
```

   Add the header comment: what it knows (text, `{name}`, `<tag>…</tag>`, `{n, plural, =0 {…} one {…} other {# …}}`,
   `{x, select, …}`, nested), what it refuses with an error (quotes, `{n, number}`, dates, `selectordinal`, `offset`), and that
   the test below reads the whole catalogue. An error behaves as today: next-intl's `onError` and the key as text.
3. The test runs **every string of `messages/{de,en,ar}.json`** through both formatters (the original is imported as
   `use-intl/format-message`; Vitest does not know the alias) with the values 0, 1, 2, 3, 5, 11, 100 and 1234 for numbers, a text, an
   empty text, and real React elements for tags, and expects equal results (`toEqual`). It also fails, naming the key, on a message
   the small formatter cannot read, so nobody can add one without noticing. Tried: 21,138 strings, 105,736 runs, equal; the only
   seven differences came from made-up objects that are not React elements.

**Unchanged:** the message files, `t.raw`, all server output, e-mails, the HTML, so the browser takes over exactly the text it finds.

### Item B — imports that carry too much

Moved code only; every old name keeps working where a table says "re-exports".

| New file | Takes from | Re-exported by | Who changes its import |
|---|---|---|---|
| `features/account/auth/auth-heading.tsx` | `AuthHeading` (`auth-shell.tsx`) | nobody | `signup-form.tsx:21`, `login-form.tsx:13`, `code-step.tsx:8`. `auth-shell.tsx` then stays on the server |
| `features/app/brand-splash.tsx` | `BrandSplash` (`gate.tsx:17-28`) | `gate.tsx` | `features/admin/session.tsx:9`, the mock in `session.test.tsx:31` |
| `features/app/plain-screen.tsx` | from `screen.tsx`: `ShellBackContext`, `BackLink`, `ColumnGroups`, `Panel`, the type `ScreenProps` and `PlainScreen` (exported as **`Screen`**, without `preview`) | `screen.tsx` re-exports `ShellBackContext`, `BackLink`, `ColumnGroups`, `Panel`, and draws `<PlainScreen {...props} aside={props.preview ? <PlainPreviewAside /> : null} />` outside the shell | all 23 files in `features/admin/` that import `@/features/app/screen` (11 take `Panel` and `Screen`, 8 `Screen`, 4 `Panel`): none of them passes `preview`; and the mock in `overview-screen.test.tsx:57` |
| (no new file) | `useNow` lives in `features/directions/poster/live-island.tsx:31` | `poster/live.tsx:10` (stays) | `overview-screen.tsx:9`, `customers/data.ts:8`, `reports-screen.tsx:27`, `queues.tsx:5`, `creators-screen.tsx:10`, `bookings/booking-screen.tsx:12`, `activity-screen.tsx:9`, and the two mocks in `activity-screen.test.tsx:32`, `overview-screen.test.tsx:56` |
| (no new file) | `PlatformGlyph`, `LinkGlyph`, `platformName`, `mediaSizes` live in `features/directions/shared/platforms.tsx` | `shared/creator-kit.tsx:12` (stays) | `features/app/{editor-screen.tsx:37,welcome-screen.tsx:33,block-form.tsx:35}`, `features/ai/{build-input.tsx:11,review.tsx}` |

`PlainScreen`'s new prop `aside?: ReactNode` stands where `{preview ? <PlainPreviewAside /> : null}` stands today; class names, order
and focus stay letter for letter.

**Tokens in two files.** The format `linkyo/typescript` (`tokens/scripts/build.mjs:606-722`) writes `tokens` and
`creatorTokens` into one generated file, so every page with a class name helper (`cn`) carries the creator designs.
- The format is cut in two. `linkyo/typescript` keeps `tokens` and the types `Tokens` and `SemanticColor`. A second format,
  `linkyo/typescript-creator`, writes the same header, `creatorTokens` and the five types `CreatorButtonShape`, `CreatorButtonStyle`, `CreatorPairingId`,
  `CreatorPresetId` and `CreatorTemplateId`. What only the creator half reads (`shapes`, `cardShapes`, `buttonStyles`, `pairings`, `presets`, `templates`,
  `swatches`, `creatorText`, and the helpers `withStack` and `arabicFaces`) moves into it. The platform `ts` (`:932-936`) gets a second entry in `files`: `{ destination: "creator-tokens.ts", format: "linkyo/typescript-creator" }`.
- `src/index.ts` exports the same nine names as today, `creatorTokens` and the five types from `./generated/creator-tokens`.
- `src/creator/theme.ts:1-9` takes `tokens` from `../generated/tokens` and the rest from `../generated/creator-tokens`.
- Four tests of the package read `creatorTokens` from `../src/generated/tokens` and name the new file: `template-use`, `palette`, `creator-tone`,
  `arabic-companions`. `tokens.test.ts` and `print.test.ts` use only `tokens` and stay.
- `turbo.json` outputs and `.gitignore` cover the folder already.

Saves 3.8 KB on every route without the colour engine.

`TEMPLATE_IDS` (`src/creator/theme.ts:204`) and `isTemplate` (`:226`) move to a new `src/creator/templates.ts`, which imports only
`../generated/creator-tokens`. `theme.ts` uses both itself and imports them from `./templates`; `creator/index.ts` gets `export * from "./templates";`, so nobody
else changes a line. New package export: `"./creator/templates": "./src/creator/templates.ts"`.

### Item C — zod out of the first load

**C1. One e-mail rule.** New `lib/is-email.ts`:

```ts
import { isKitEmail } from "@linkyo/blocks/rules";

/** An address a person can be written to: Zod's own e-mail pattern without Zod (packages/blocks/src/rules.ts), at most 254 characters. */
export const isEmail = (value: string): boolean => isKitEmail(value.trim());
```

Used instead of `z.email()` in `signup-form.tsx:58`, `login-form.tsx:48`, `cancel-form.tsx:11`, `withdraw-form.tsx:18` (in the two forms of
`features/legal` only the import and that one line change, no text), `features/moderation/form.ts:48`, `features/admin/creator-screen.tsx:458`,
`creators-screen.tsx:248`, `team-screen.tsx:351`, and `features/account/local-store.ts:181` (no longer `await import("zod")`; its two
callers drop `await`). `lib/is-email.test.ts` compares it with `z.email()` on 40 addresses. The looser rule of the legal notice
(`features/app/legal.ts:15`) and the contact form's own rule stay as they are.

**C2. `packages/blocks`: rules without the schemas.**
- `package.json`: add `"sideEffects": false` after `"type"`. Without it whoever takes one name from `@linkyo/blocks` loads the whole package, schemas too.
- From `schema.ts` to `rules.ts`, unchanged, with their types and comments: `LINK_ICONS`, `APP_STORES`, `APP_PRICING`, `VIDEO_PLAYBACK`,
  `CODE_LANGS`, `CONTACT_KINDS`, `BLOCK_ORIGINS`, `AI_PROFILE_FIELDS`, `SEARCH_TITLE_MAX`, `SEARCH_DESCRIPTION_MAX`; new there
  `DISPLAY_NAME_MAX = 60`, read by the schema (`displayName`, `schema.ts:777`). `schema.ts` imports them.
- `hasAiContent` moves to `project.ts`; `isBlockActive` goes away as a second copy: `project.ts:387` already has the same function, so
  `project.ts` adds `export const isBlockActive = blockActive;`. Five tests of the package take these names from `../src/schema` (`project`,
  `media-kit`, `detect`, `schema-bar-action`, `schema-origin`): only their import lines change; `media-kit.test.ts:322`, which compared the two copies, goes.
- `ai-plan.ts:5` imports `LINK_ICONS` from `./rules`. `index.ts` stays `export *` of the five files: every importer keeps its line.
- `schema.ts` and `ai-plan.ts` stay the only two files of the package that import zod. `instrumentation-client.ts` stays too: the
  sheets still load zod later, and it must not try to compile code then.

**C3. The dashboard's own rules.**

| File | Change |
|---|---|
| new `features/app/page-rules.ts` | from `validate.ts`: `FieldErrors`, `SchemaIssue`, `zodFieldErrors`, `MAX_CODE_LINES`, `inPage` with its `pages` map (and a `blocksOf(block)` reader for `validateBlock`), `slugProblem`, `PageProblem`, `PAGE_SIZE_WARNING`, `storedSize`, `validatePage` |
| `features/app/validate.ts` | keeps `validateBlock` (the schema) and re-exports nothing |
| importers | `editor-screen.tsx:60`, `work-screen.tsx:41`, `add-sheet.tsx:59`, `block-form.tsx:53`, `project-form.tsx:36`, `show-order.ts:3`, `media-kit/{audience,collab,reach,offer}-sheet.tsx`, `media-kit/validate-kit.ts:6` name `page-rules`; `edit-sheet.tsx:18` and `block-editor.tsx:15` take `validateBlock` from `validate`, the type from `page-rules` |
| `features/app/profile-form.tsx:39` | `const validName = (name: string) => { const length = name.trim().length; return length >= 1 && length <= DISPLAY_NAME_MAX; }` |
| `features/admin/creator-screen.tsx:532`, `creators-screen.tsx:240` | `!isUsernameFormat(username)` from `@linkyo/blocks/rules`: length and pattern as in the schema (`schema.ts:776`); it is there already (`rules.ts:12`) |
| `features/admin/creator-screen.tsx:29,31`, `orders/proposal-editor-screen.tsx:9,10` | `AddSheet`, `EditSheet` from `@/features/app/sheets-lazy` |
| `features/app/editor-screen.tsx:51`, `settings-screen.tsx:39` | `ProfileSheet` from `./profile-sheet-lazy` |
| `features/app/settings-screen.tsx:34,129,140` | `importedKit` moves to a new `features/app/imported-kit.ts` (with `storedKit` only); `ImportedSite` is a type import; `parseImport` is loaded when a file was chosen (below) |
| new `features/app/media-kit/sheets-lazy.tsx` | the six sheets of `media-kit-screen.tsx:9-25` with `next/dynamic`, `{ ssr: false }`, after the pattern of `sheets-lazy.tsx`; the lines `:91-96` that mount and unmount them stay, with their `key` |
| new `features/app/media-kit/kit-errors.ts` | `useKitErrorText`, `useFocusFirstError` (from `reach-sheet.tsx:27-45`) and `contactEmailError` (from `validate-kit.ts:210`); importers `contact-group.tsx:17,19` and the five sheets |
| `features/ai/limits.ts` | takes `ABOUT_MAX`, `TEAM_ABOUT_MAX`, `SOURCES_MAX`, `PASTED_MAX` from `request.ts:10-13`, which re-exports them; `build-input.tsx:15` imports from `./limits` |
| `features/app/orders/briefing-rules.ts` | `briefingSchema` moves to new `features/app/orders/server/briefing-schema.ts` (`import "server-only"`); importers `app/api/orders/[id]/briefing/route.ts:1`, the test |
| `features/moderation/form.ts` | `reportInputSchema`, `ReportInput`, `trimmed` move to new `features/moderation/server/input.ts` (`import "server-only"`, the name H2.6 uses); importers `app/api/reports/route.ts:2`, `form.test.ts:3` |

**The import of a page file** (`settings-screen.tsx`, `chooseImport`):

```ts
    const [file] = await pickFiles({ accept: "application/json,.json" });
    if (!file) return;
    let rules: typeof import("./import");
    try {
      // The page's whole rule book (zod): loaded only by who brings a file.
      rules = await import("./import");
    } catch {
      toast({ title: tApp("invite.sheet.errors.serverError"), tone: "danger" });
      return;
    }
    const parsed = rules.parseImport(await file.text());
```

**Behaviour that must stay:** every check runs on the same keystroke or the same press as before; the first wrong field takes the focus;
a sheet opens with its movement and returns the focus to its button; a sheet whose file cannot be loaded shows the dashboard's
existing view "Diese Ansicht ließ sich nicht laden" with "Neu laden", as the block sheets do today. Offline nothing changes: no script
is stored on the device today either (ADR 0086), so a lazy sheet needs the network as a change of screen does.

**The guard.** New `lib/client-closure.ts` (used by tests only) answers what a page's first load reaches:

- *Where it starts:* a `page.tsx` and every `layout`, `template`, `error`, `not-found` and `loading` file above it. From there it follows static imports
  through the server's files to the first files marked `"use client"`; those are the entries. A server file's own imports never count.
- *How it walks on:* from the entries along static imports, through the app and the workspace packages' `exports`. `import type` and `export type` are skipped, and
  so is every `import()` (also inside `next/dynamic`). A named import from `@linkyo/blocks` counts only for the file of the package that declares the name; that is
  true in the browser's files only because C2 sets `"sideEffects": false`, so the test also reads that line in the package's `package.json`.
- *What it returns:* each file reached, with the chain of imports that led there. `stopAt`, a list of files, is not entered.

How to parse and to resolve is there to copy: `features/directions/poster/client-imports.test.ts:43-140` (that file stays as it is; it also follows `import()`, which
is right for creator pages).

| Test | Pages | Fails, with the chain, when it reaches | Today → after |
|---|---|---|---|
| new `features/app/first-load.test.ts` (package `dashboard`) | all under `app/[locale]/app` and `app/[locale]/admin`, 43 | `zod` | 13 pages → 0 |
| the same file, second case | the same | `features/directions/shared/media.ts` (item D), with `stopAt` the three files that draw a page | 40 pages → 0 |
| new `features/account/auth/first-load.test.ts` (package `public`) | all others under `app/`, 40 | `zod` | 5 pages → 0 |

All three were tried with this method on the tree, with the planned imports taken out: 0 left in all three. (The built files carry zod on 27 routes although only these 18 pages ask for it: without `sideEffects` any one name from `@linkyo/blocks` brings the whole package.) The proof on the built files is item K.

### Item D — Linkyo's picture list out of the dashboard's first load

`features/directions/shared/media.ts` knows the size, address and blurred preview of 322 pictures of ours: 317 KB, 28 to 31 KB gzip. A
creator's own picture is a plain address and needs none of it; only a starter's or an example's picture (`sample:…`) does.

Whoever draws a whole page needs the list, and keeps it: the pages drawn by `features/directions/poster/renderer.tsx`, `features/media-kit/page.tsx` and
`features/examples/gallery-card.tsx`. That is so on eight screens, which therefore save nothing here: `/app/build`, `/app/preview`, `/app/preview/media-kit`,
`/app/proposals/[id]`, `/admin/creators/[slug]`, `/admin/orders/[id]`, `/admin/templates`, `/admin/preview/[slug]`. Everywhere else the page preview loads later already
(`features/app/preview.tsx:21`, `media-kit/kit-preview.tsx:20`). Those three files are the guard's `stopAt` list (item C); nothing in them changes.

New `features/app/owner-picture.ts`:

```ts
"use client";

import type { StaticImageData } from "next/image";
import { useEffect, useSyncExternalStore } from "react";

type Table = typeof import("@/features/directions/shared/media");

let table: Table | null = null;
let asked = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function ask() {
  if (asked) return;
  asked = true;
  import("@/features/directions/shared/media").then(
    (module) => {
      table = module;
      for (const listener of listeners) listener();
    },
    // Offline: the empty tile stays, and the list is asked for again as soon as the network is back.
    () => {
      asked = false;
      window.addEventListener("online", ask, { once: true });
    },
  );
}

/**
 * A picture on an owner's screen (dashboard, team area). An address is used at once. A picture of Linkyo's own
 * (`sample:…`) is looked up in a list that loads only when a page has one; until it is here the answer is undefined
 * and the screen shows its empty tile or the initials.
 */
export function useOwnerPicture(src: string | undefined): StaticImageData | string | undefined {
  const sample = src?.startsWith("sample:") === true;
  const known = useSyncExternalStore(subscribe, () => table, () => null);
  useEffect(() => {
    if (sample) ask();
  }, [sample]);
  if (!sample) return src === "" ? undefined : src;
  const found = known?.resolveMedia(src ?? "");
  return typeof found === "string" ? undefined : found;
}

/** The same for a plain `<img>` (the avatar). */
export function useOwnerPictureSrc(src: string | undefined): string | undefined {
  const found = useOwnerPicture(src);
  return typeof found === "object" ? found.src : found;
}

/** The same for a canvas: the file behind a picture. Undefined when it is one of ours and the list cannot be loaded (offline). */
export async function ownerPictureFile(src: string): Promise<string | undefined> {
  if (!src.startsWith("sample:")) return src;
  const list = await import("@/features/directions/shared/media").catch(() => null);
  return list?.plainImageSrc(src);
}
```

(Turbopack forgets a file that failed to load, so asking again fetches it again; read in its runtime.)

`remoteImageProps` moves unchanged from `shared/media.ts:88` to `shared/remote-images.ts` (with `import type { StaticImageData } from "next/image"`); the files below import it
from there, never from `media.ts`, or the list comes along. Nobody else uses it, so `media.ts` does not re-export it. `resolveMedia` and `plainImageSrc` stay in `media.ts`.

| Place | Change |
|---|---|
| `features/app/shell.tsx:102`, `settings/visibility-screen.tsx:263` | `useOwnerPictureSrc(hasImage(avatar) ? avatar.src : undefined)`, called at the top of the component, not in the JSX |
| `form.tsx:179` (the picture field) | `const resolved = useOwnerPicture(present ? image.src : undefined)`; in the button `resolved ? <Image …/> : present ? null : <Icon …/>` |
| `form.tsx:734` (`ItemThumb`) | the same with `hasImage(image)` in place of `present` |
| `project-form.tsx:529` (`Thumbnail`), `focal-input.tsx:44` (both of its `<Image>`), `media-kit/work-list.tsx:35` (`WorkThumb`) | `const resolved = useOwnerPicture(image.src)`; `{resolved ? <Image …/> : null}` |
| `editor-screen.tsx:435`, `work-screen.tsx:336` | the line stands behind a condition, where a hook may not: the `<Image>` becomes a small component of the same file, `BlockPicture({ src })` and `WorkPicture({ src })`, which calls the hook and returns the picture or null |
| `motion-picker.tsx:139` | the still is also the `poster` of the `<video>` beside it. Both lines move into `ClipStill({ poster, playing, url })` in the same file: `const still = useOwnerPicture(poster)`, then `{still ? <Image …/> : null}` and, while `playing && url`, the `<video>` with `poster={typeof still === "object" ? still.src : still}`. Classes and order as today |
| `share-image-sheet.tsx:61-63` | `const file = hasImage(photoSource) ? await ownerPictureFile(photoSource.src) : undefined;` and `const photo = file ? await loadImage(file) : null;`. An address never waits for the list, and a list that does not come never leaves the sheet without a card: it is drawn without the photo, as today with any picture that does not load |
| `features/admin/creators-screen.tsx:39` | `const src = useOwnerPictureSrc(hasImage(avatar) ? avatar.src : undefined)` and `src={src}` |

The frame around each picture (`bg-canvas-muted`, its size) stands from the start, so nothing jumps.

A picture that has an address but no list yet never shows the "add a picture" symbol: `hasImage(image)` still decides that.

### Item E — the home page fetches nothing for a click nobody made

Measured on `/de`: the page itself 261.8 KB; in the first five seconds 568,304 B on a laptop and 552,687 B on a phone (19 December). Other machine, phone:
548.7 KB, of which 223 are the try-out phone and 63 the pages behind links.

**E1. The try-out phone** (`playground.tsx:359-381`, the effect "The phone loads a screen before the playground is in view"). Everything after
`observer.observe(element);`, from the comment "Once the page is idle" to the end of the clean-up function, becomes:

```ts
    // Its code comes with the visitor's first scroll, not before: most of those who never scroll never need it, and
    // a fast scroll does not wait for it either. Not ahead of time when the browser asks to save data.
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const ahead = () => void import("./try-phone").catch(() => undefined);
    if (!saveData) window.addEventListener("scroll", ahead, { once: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", ahead);
    };
```

The observer above it (one screen ahead) stays: a jump to `#try`, the Tab key and a restored scroll position load it as before.

**E2. Links that are fetched only when somebody means them.** New `features/marketing/intent-link.tsx`:

```tsx
"use client";

import { useState, type ComponentProps } from "react";

import { Link } from "@/i18n/navigation";

/**
 * A link whose page is fetched ahead once somebody is about to open it: the pointer is over it, a finger is on it, or it
 * has the focus. Never because it is on the screen. It looks and works like `Link`.
 */
export function IntentLink({ onMouseEnter, onFocus, onTouchStart, ...props }: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [meant, setMeant] = useState(false);
  return (
    <Link
      {...props}
      prefetch={meant ? null : false}
      onMouseEnter={(event) => {
        setMeant(true);
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        setMeant(true);
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        setMeant(true);
        onTouchStart?.(event);
      }}
    />
  );
}
```

`prefetch={false}` alone would never fetch, not even under the pointer (Next 16.4.6, `client/app-dir/link.js`); `null` is the default and
makes Next fetch at once, because the link is in view.

| Link | Becomes |
|---|---|
| `header.tsx:59` the logo | `<Link prefetch={false}>`: on the home page it leads to the page itself; elsewhere home is one short load |
| `mobile-menu.tsx:113,116` "Anmelden", "Loslegen" in the header | `IntentLink`, same `data-login`, `data-signup`, classes |
| `header-signup.tsx:44` the phone's button | `IntentLink`, same attributes |
| `strip.tsx:63` "Alle Vorlagen" | `IntentLink` inside `<Button asChild>` (the button hands it its class and handlers) |
| `components/locale-switch.tsx:33` all three languages | `<Link prefetch={false} …>`. For the two other languages `next-intl` does this already (`BaseLink`, and it complains only about a `prefetch` that is not false); the third is the page one is on |
| `features/account/auth/auth-shell.tsx:30` the logo | `<Link prefetch={false}>` |
| `signup-form.tsx:383`, `login-form.tsx:185`, the links between sign-up and login | `IntentLink` |

Everything else stays: `/app` in `mobile-menu.tsx:76,96` (only for who is signed in, and fetched for them on purpose), the plain `<a>` links of the navigation and of
the legal line (they never fetch ahead), and the links further down (`pricing-summary.tsx`, `faq.tsx`, `footer.tsx`, `bookings-section.tsx`), which are fetched when they come near.

Expected after E1 and E2: 262 KB, measured on the other machine with the two causes switched off in the same two places; after A about 253 KB. If the test in section 8 finds
another page of ours fetched in the first five seconds, that link becomes an `IntentLink` too.

### Item F — a style sheet for creator pages

**F1. Three parts, same words.** `app/globals.css` is cut into three files, each cut where the comment block around the named line begins:

| New file | Holds |
|---|---|
| `app/styles/base.css` | from "The dashboard's section panel is folded" to just before "Poster: scroll-driven hero": the two `@custom-variant` lines, `@layer base`, the app mode rules, and whatever D5 added there |
| `app/styles/poster.css` | from there to just before "Marketing site motion"; **and, as its last block, `@utility mk-no-scrollbar` with its comment** "A swipeable row without a scrollbar …" (`globals.css:1540-1547`), which today stands among the website's rules |
| `app/styles/marketing.css` | the rest |

`mk-no-scrollbar` moves because creator pages need it in spite of its name: every sideways rail of a poster page wears it (`railTrack`,
`features/directions/poster/styles.ts:87-89`). Left in `marketing.css`, each rail on `/<name>` would show a scrollbar. The name stays; five files of the website use it too.

The `stylelint-disable`/`enable` comments stay with their block; `poster.css` closes its own after the moved block. `globals.css` keeps:

```css
@import "tailwindcss";
@import "@linkyo/tokens/tailwind.css";
@import "./styles/base.css";
@import "./styles/poster.css";
@import "./styles/marketing.css";

/* Scan shared packages for classes. */
@source "../../../../packages/ui/src";
```

The website, the dashboard, the team area and `/[locale]/p/…` (Chili's page among them) keep loading this sheet. **Check:** the CSS built
before and after the cut is byte-equal (tried on a copy of the tree with these very files, the moved block included: 248,880 B, equal; Tailwind sorts utilities itself).

**F2. `app/creator.css`:**

```css
/*
 * Creator pages (/<name>, its projects and its media kit): the same tokens, base rules and poster rules as globals.css, and
 * only the classes their own code uses. Nothing is found by itself (`source(none)`): code drawn on these pages from a new
 * folder needs a line here, and creator-sources.test.ts names the file that has none.
 */
@import "tailwindcss" source(none);
@import "@linkyo/tokens/tailwind.css";
@import "./styles/base.css";
@import "./styles/poster.css";
@import "./creator-motion.css";

@source "./u";
@source "../features/directions/poster";
@source "../features/directions/shared";
@source "../features/creator";
@source "../features/media-kit";
@source "../features/documents/miniature.tsx";
@source "../../../../packages/ui/src/brand/logo.tsx";
@source "../../../../packages/ui/src/button.tsx";
@source "../../../../packages/ui/src/icon.tsx";
@source "../../../../packages/ui/src/spinner.tsx";
@source not "../features/**/*.test.ts";
@source not "../features/**/*.test.tsx";
@source not "../features/**/*.json";
@source not "../features/directions/poster/{template-picker,dashboard}.tsx";
```

`app/u/[username]/layout.tsx:14-15` imports only `"../../creator.css"`.

**F3. `app/b/[key]/booking.css`**, the creator sheet and what the booking pages add:

```css
/* The booking pages (/b/<name>): the creator sheet and the classes of the booking flow. The same rule: a new folder needs a line. */
@import "../../creator.css";

@source ".";
@source "../../../features/bookings/visitor";
@source "../../../../../../packages/ui/src/{banner,calendar,card,icon-button,sheet,stepper,tooltip}.tsx";
@source "../../../../../../packages/ui/src/lib/console-surface.ts";
```

`app/b/[key]/layout.tsx:11-13` imports `"./booking.css"` and `"./flow.css"`.

**Why this is safe.** `/<name>`, `/b/…` and `/[locale]/…` have different root layouts: a move between them is a new document, so the two
sheets never meet. `global-error.tsx:3` keeps `globals.css`; its address stands in the page's data but is fetched only when that view is
drawn (`next/dist/server/app-render/create-component-styles-and-scripts.js` asks for no preload; `app-render.js:1254`).

**Compiled** on a copy of the tree, with the folder names in brackets as they are: creator sheet 136,293 B, 23,211 B gzip, **18,228 B br**; booking sheet 145,988 B, 24,819 B gzip,
19,411 B br. `.mk-no-scrollbar` is the only `mk-` class in either. With the typefaces (1,280 B br) `/<name>` loads about 19.5 KB br instead of 38.0, `/b/…` about 20.7. If the closing build says more than 20.0 KB for `/<name>`: move the
dashboard's own base rules (`data-tabbar`, `data-grouped`, `data-app-toolbar`, `data-sticky-preview`, `data-preview-aside`) from `base.css` to a
fourth part `styles/dashboard.css`, imported by `globals.css` only (−274 B), then the console palette (−140 B).

**What notices a missing class.** New `app/creator-sources.test.ts`, with the walker of item C from the pages under `app/u` and `app/b`, this time also through server files and `import()`:
1. every `.tsx` file reached that holds `className`, and every `.ts` file reached whose name is `styles.ts` or ends in `-classes.ts`, lies under an `@source` line of `creator.css` (for `app/b`: or of `booking.css`)
   and under no `@source not` line. One exception, named in the test with its reason: `packages/ui/src/toast.tsx`, which comes along with `sheet.tsx`; the booking pages draw no toasts;
2. no `@utility` name defined in `styles/marketing.css` stands in one of those files.

Both were tried on the tree: 209 files behind `app/u`, 154 behind `app/b`; the first finds nothing but that exception, the second names `mk-no-scrollbar` as long as it stands in the website's part.

And in a browser, because Playwright hides all scrollbars in its pictures: the new `creator-css-app.spec` reads `scrollbar-width: none` from a rail.

**Never touched:** the six `features/previews/chili*.module.css`. They stay on `/[locale]/p/[slug]` only.

### Item G — sign-up and login without the account library

**G1. Who is not signed in loads nothing.** New `lib/supabase/session-cookie.ts` with the pattern of `header-session.ts:19`, now
exported once, and `hasSessionCookie(cookie = document.cookie): boolean`; `header-session.ts` imports the pattern.
`lib/supabase/browser.ts`, last line: start loading only `if (supabaseEnabled && typeof window !== "undefined" && hasSessionCookie())`. Who is
signed in keeps today's head start on every page.

`features/account/deferred-store.ts`:

```ts
const SIGNED_OUT: AccountSnapshot = { status: "signedOut" };

  /** No session cookie: nobody is signed in, and nothing is loaded to find that out. */
  private absent = false;
  private watching = false;

  /** Looks for the cookie again whenever the page is shown: a sign-in in another tab, a link from an e-mail. */
  private readonly look = () => {
    if (this.real || this.loading) return;
    const absent = !hasSessionCookie();
    if (!absent) void this.load().catch(() => undefined);
    if (absent === this.absent) return;
    this.absent = absent;
    this.notify();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (typeof window !== "undefined") {
      if (!this.watching) {
        this.watching = true;
        document.addEventListener("visibilitychange", this.look);
        window.addEventListener("focus", this.look);
        window.addEventListener("pageshow", this.look);
      }
      this.look();
    }
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AccountSnapshot => this.real?.getSnapshot() ?? (this.absent ? SIGNED_OUT : LOADING);
```

The rest of the class stays; its doc comment and the one in `lib/supabase/browser.ts` ("it starts loading as soon as this module runs") say that both wait for the cookie.
React reads the snapshot again right after subscribing, so the change from "loading" to "signed out" is seen. The dashboard's gate
(`features/app/gate.tsx:183`) then sends a signed-out visitor to the login at once instead of after 80 KB.

**G2. Asking without the library.** New `features/account/auth-requests.ts`, used by both stores. From `supabase-store.ts` move, unchanged but for the name:
`ServerResult` and `DeviceContext` (`:58-59`), `post` (`:500-511`) as `postAuth(path: string, body: object, device: DeviceContext): Promise<ServerResult>`, and `codeBody` (`:517-523`). The real store calls
them with `this.device`. New there is `askInviter(code)`, and `SupabaseAccountStore.referralInviter` becomes `return askInviter(code)`:

```ts
/** Who invited this visitor: the public page name behind a code, asked without the Supabase library (as the save on leaving). */
export async function askInviter(code: string): Promise<{ name: string | null } | null> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/referral_inviter`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        // Older keys are tokens and are sent as one, as supabase-js does (its lib/fetch.ts); the new ones never.
        ...(SUPABASE_PUBLISHABLE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code }),
    });
    const data: unknown = response.ok ? await response.json() : null;
    if (typeof data !== "object" || data === null) return null;
    const { name } = data as { name?: unknown };
    return { name: typeof name === "string" && name ? name : null };
  } catch {
    return null;
  }
}
```

The address is in the content policy already (`connect-src`), the function's rights do not change
(`supabase/migrations/20261204100000_manual_publishing.sql:616`: `anon` may run it).

In `DeferredAccountStore`, while the real store is not there:
- `requestCode`: `postAuth("/api/auth/code", codeBody(input), browserDevice)`; the answer `{ ok: true, pending }` or `{ ok: false, error }` is passed on as it is. That route never answers with a
  session. On success it calls `this.warm()`: the next step needs the real store.
- `usernameStatus`: `checkUsername(input)` (`./username-check`); `referralInviter`: `askInviter(code)`. Neither ever loads the library.
- `verifyCode`, `signInWithPassword`: `await this.load()` first. When that fails, `{ ok: false, error: "serverError" }`: the existing
  sentence "Gerade klappt die Verbindung zu Linkyo nicht. …" (today the button would stay busy for good).
- `warm = (): void => { void this.load().catch(() => undefined); };`, a method of this class only (the interface `AccountStore` and the two other stores do not change).

`features/account/store.ts` exports how the login form reaches it; `login-form.tsx` calls it where the team's password field opens:

```ts
/** Starts loading the real account code ahead of a step that will need it; the demo has nothing to load. */
export const warmAccount = (): void => {
  if (accountStore instanceof DeferredAccountStore) accountStore.warm();
};
```

**G3. The sign-up form.**
- `isEmail` (C1). `AuthHeading` (B). `PageWall` (`features/marketing/page-wall.tsx`) draws `PlainImage`
  (`features/directions/shared/plain-image.tsx`) instead of `next/image`, with the same props: same `<img>`, no code in the browser. The blurred
  preview stays behind the picture; the captures are opaque, so it is never seen. `/templates` uses the same wall and gains too.
- New `features/account/try-draft-key.ts`: `TRY_DRAFT_KEY = "linkyo.try"` and `hasTryDraft()` (reads `sessionStorage`, false when it is
  closed). `try-draft.ts` takes the key from it and `isTemplate` from `@linkyo/tokens/creator/templates`.
- New `features/account/auth/start-from.ts`, loaded only when the address names something:

```ts
export interface Asked { kind: string; look: string; template: string; accent: string }
export interface Start { kind: CreatorKind; theme: CreatorThemeConfig; example: boolean }

/** What the new page starts from: an example's look, the look tried on the home page, or a kind's own. Null: nothing named. */
export function startFrom({ kind, look, template, accent }: Asked): Start | null {
  const found = findLook(look);
  if (found) return { kind: found.kind, theme: found.theme, example: true };
  const tried = isTemplate(template) ? { template, ...(accent.length === 6 ? { accent: `#${accent}` } : {}) } : null;
  // From the playground the whole look waits in the draft (page color, type, buttons); the address has its template and accent.
  if (isKind(kind)) return { kind, theme: tried ? (readTryDraft()?.theme ?? tried) : STARTERS[kind].theme, example: false };
  return tried ? { kind: "other", theme: readTryDraft()?.theme ?? tried, example: false } : null;
}
```

  In `signup-form.tsx` the imports of `isTemplate`, `isKind`, `STARTERS`, `findLook`, `readTryDraft` go, and `look`, `tried`, `kind` with them. Instead:

```ts
  const asked: Asked = { kind: kindParam, look: lookParam, template: templateParam, accent: accentParam };
  const wanted = Boolean(kindParam || lookParam || templateParam);
  /** Whether the look in the address is one of ours: known once its list is here; until then any plain word counts. */
  const [checked, setChecked] = useState<{ look: string; known: boolean } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    import("./start-from").then(
      ({ startFrom }) => {
        if (live) setChecked({ look: lookParam, known: startFrom({ kind: "", look: lookParam, template: "", accent: "" })?.example === true });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [lookParam, wanted]);
  const fromTemplate = checked?.look === lookParam ? checked.known : /^[a-z0-9-]{1,64}$/.test(lookParam);
```

  The lead is `t(fromTemplate ? "signup.fromTemplate" : "signup.lead")`. On submit, right after `setBusy(true)`, the draft being read as late as today:

```ts
    let start: Start | null = null;
    if (wanted) {
      try {
        start = (await import("./start-from")).startFrom(asked);
      } catch {
        setBusy(false);
        setBanner("serverError");
        return;
      }
    }
```

  and the request's `start` is `start ? { kind: start.kind, theme: start.theme, displayName: displayName || undefined } : undefined`, as today.
- `DraftThumbnail` through `next/dynamic` with `{ ssr: false }`, drawn only when there is no `invite` and `hasTryDraft()`
  (`useSyncExternalStore(noop, hasTryDraft, () => false)`).

**G4. What must stay, word for word:** the field ids `signup-email`, `signup-username`, `login-email`, `login-password` and their
`autoComplete` values `email`, `username`, `current-password`, `one-time-code` (password managers and the phone's code suggestion);
`name`-less fields as today; the busy guard; the focus on the first wrong field; the status roles; sending the code by itself at the
sixth digit; "Neuer Code" after 30 seconds; the second try with another made-up address.
**Arabic digits.** `CodeField` keeps only 0 to 9 (`code-step.tsx`, `replace(/\D/g, "")`), so ٤٢ typed on an Arabic keyboard is thrown away
today. "Must keep working" is therefore not enough: the field now turns them into 0 to 9 first, with a new `lib/latin-digits.ts`
(`value.replace(/[٠-٩۰-۹]/g, (digit) => String((digit.codePointAt(0) ?? 0) & 15))`), before `\D` takes out the rest (the same turn exists in the AI's rules, `features/ai/content-rules.ts:26`, which stays). The team's code entry
(`features/admin/mfa/code-entry.tsx`) uses the same field and gets it too. `maxLength` stays.

**Computed:** `/signup` 340.1 → 196 to 199 KB, `/login` 308.9 → about 191 KB (demo build). With real accounts the 80 KB of Supabase and its
store are no longer there before the code step. The limit is 200,000 B, so this is tight: item L1 is the reserve.

### Item H — clips on phones

**H1. A small file for phones.** Beside each of the eleven clips that weigh more than 250,000 B stands `<key>-phone.mp4`, made once by the new
`web/scripts/clips-phone.sh` and committed:

```sh
#!/usr/bin/env bash
# Makes <key>-phone.mp4 beside every clip over 250,000 B: as wide and as sharp as fits into 250,000 B. Chili's clips fit already.
set -euo pipefail
cd "$(dirname "$0")/../public/media/motion"
LIMIT=250000
for clip in *.mp4; do
  case "$clip" in chili-* | *-phone.mp4) continue ;; esac
  [ "$(stat -c %s "$clip")" -gt "$LIMIT" ] || continue
  own=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$clip")
  small="${clip%.mp4}-phone.mp4"
  # Never wider than the clip itself; a clip narrower than 540 px starts at its own width.
  for wide in $(printf '%s\n' "$own" 540 432 360 288 | awk -v own="$own" '$1 <= own && $1 <= 540' | sort -rnu); do
    for crf in 28 29 30 31 32 33 34; do
      ffmpeg -v error -y -i "$clip" -vf "scale=$wide:-2" -an -c:v libx264 -preset slow -crf "$crf" -pix_fmt yuv420p -movflags +faststart "$small"
      if [ "$(stat -c %s "$small")" -le "$LIMIT" ]; then
        echo "$small: $wide px, crf $crf, $(stat -c %s "$small") B"
        continue 3
      fi
    done
  done
  echo "$clip does not fit" >&2
  exit 1
done
```

The trial (the script tries more steps than the trial did, so a file may come out a little better):

| Clip | Today (B) | Tried for the phone |
|---|---|---|
| lagerarbeit | 1,026,562 | 540 wide, crf 34: 279,093, so 432 wide: crf 31 261,462, crf 34 202,392 |
| palette-packen | 899,209 | 540, crf 34: 243,002 |
| mara | 819,302 | 540, crf 31: 243,723 |
| lina | 790,805 | 540, crf 28: 247,276 |
| buchan-puffer | 672,205 | source 360 wide; 288, crf 32: 228,876 |
| barcode-scannen | 458,750 | 540, crf 28: 207,697 |
| clara | 429,402 | 540, crf 28: 138,126 |
| buchan-fleece | 426,922 | source 270 wide, crf 32: 217,398 |
| timo | 401,584 | 540, crf 28: 129,012 |
| ware-scannen | 394,345 | 540, crf 30: 149,555 |
| buchan-rain | 364,208 | 270, crf 32: 184,340 |

Chili's three clips are under the limit, get no second file and are not touched. The stills stay, they are frame 0 of both files. Whoever
builds this looks at each clip beside its original on a phone-sized window and says so in the commit.

**H2. Choosing it.** `features/directions/shared/motion-source.ts` gets
`export const PHONE_CLIPS: ReadonlySet<string>` (the eleven keys) and `phoneMotion(src: string): string | undefined`, which answers `/media/motion/<key>-phone.mp4` for a `sample:motion-<key>`
in that set and nothing for any other address. `HeroMotionIsland` gets the prop `phone?: { src: string; media: string } | undefined`. `motion.tsx` passes it, only when there
is one, as `phone={{ src, media: `(width < ${String(tokens.breakpoint.md / 16)}rem)` }}` in `HeroMotion`, `ClipMotion` and `BlockMotion`; it runs on the server
for a public page, so nothing is added for clips without a phone file and Chili's HTML stays byte-equal. In `motion-island.tsx`, first line of
the effect:

```ts
    // A phone plays the small file: chosen before the first byte is asked for (`preload="none"`).
    if (phone && window.matchMedia(phone.media).matches) element.src = phone.src;
```

The effect depends on `phone?.src` and `phone?.media`, not on the object. React writes `src` again only when `url` changes, and then the effect runs again.

The HTML keeps `src={url}`, so the page without script and the unit tests that read the markup stay.

**H3. After the page.** Also in `motion-island.tsx`:

```ts
/** Once the page itself has loaded: a clip never takes the line from the picture and the words. */
const pageLoaded = (): Promise<void> =>
  document.readyState === "complete" ? Promise.resolve() : new Promise((resolve) => window.addEventListener("load", () => resolve(), { once: true }));
```

In the observer the call becomes:

```ts
        void pageLoaded()
          .then(() => (visible && !stopped.current ? play() : null))
          .then((started) => {
            // Refused (Low Power Mode), not merely skipped: the first tap starts it.
            if (started !== false) return;
            document.addEventListener("pointerup", onFirstTap, { once: true });
            document.addEventListener("touchend", onFirstTap, { once: true });
          });
```

The effect's clean-up sets `visible = false` first, so a clip that left the page before `load` neither plays nor listens. The play button does not wait. Reduced motion, data saver, Low Power Mode, pausing out of view: as today.

**H4. Tests that hold it:** `motion-source.test.ts`: every file `*-phone.mp4` is in `PHONE_CLIPS` and the other way round; every file in the folder
that is not `chili-*` and weighs more than 250,000 B has one; every phone file weighs at most 250,000 B.

### Item I — the team area asks once

`features/admin/live.ts`: in `liveStore`, `if (newest === read) { newest = null; show(next); } else await newest;`, and the store also returns
`reading: () => newest` ("the read on its way, or null"). New:

```ts
/** The team for this account: a read on its way counts when it brings this account's team; anything else is asked for once more. */
export async function readTeamFor(account: string): Promise<void> {
  const under = team.reading();
  if (under) {
    await under;
    const shown = team.get();
    if (shown.status === "ready" && shown.account === account) return;
  }
  await refreshLive();
}
```

So an answer "not on the team" or "failed" that belongs to the person before is never shown to the next one: for whoever is really not on the team it costs one more `admin_me`, as today.

`session.tsx:77`: `void readTeamFor(account.id).then(…)` instead of `refreshLive()`. A first opening then sends `admin_me` and `admin_team` once (today
twice) and does not start the customers' list a second time. Not changed: `admin_team` waits for `admin_me`, because a session without its
second step may ask nothing else (`live.ts`, comment at `mfa && !mfa.ok`). `live-customers.ts` belongs to H2.4.

**Console, computed after B, C, D and I** (gzip / uncompressed; today in brackets): customers 332.8 / 1,031 KB (396.1 / 1,481), orders
329.0 / 1,025 (395.7 / 1,479), activity 319.6 / 995 (385.7 / 1,449), creators 318.1 / 1,020 (480.0 / 1,851), team 323.2 / 1,031 (479.0 / 1,847), overview 343.5 /
1,068 (409.0 / 1,519), reports 345.6 / 1,070 (412.4 / 1,523), bookings 348.1 / 1,080 (414.8 / 1,531). `AuthHeading` takes another 5 KB gzip, 36 KB uncompressed: customers 995 KB, orders 989, activity 959, creators 984, team 995.
The "Vorlagen" screen shows the gallery's own pictures and stays near 1.4 MB: it is no list and gets a ratchet instead.

### Item J — the deck's hidden pictures wait

`hero-deck.tsx`: `warmUp` only sets `first`. Then five of the ten pages have a picture: the front one and two on each side. `warm` is set by a new function:

```ts
  /** Someone is about to choose a page: the pictures still out of sight come too. Not when the browser asks to save data. */
  const fetchAll = () => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (!connection?.saveData) setWarm(true);
  };
```

It is called by `choose` and by `onPointerEnter` and `onFocusCapture` on the row of faces (`role="tablist"`, `:272`). **Not by `advance`:** when the deck turns by itself, the page two places ahead comes
near and fetches its own picture (`near`, `:194`), so the next page is always there; one far picture on the other side goes, out of sight. A tap on a far face still finds its picture asked for as soon as the pointer or
finger is there; until it is painted the phone shows its own colour, as today.

The component's comment "Every page's picture is fetched ahead, so the page is there the moment it is chosen" (`:60`) and the one above `warmUp` (`:104-108`) say this instead.
AVIF sizes of all ten at the phone's width (640): 847,846 B; five of them wait.

### Item K — limits, Lighthouse

`web/scripts/check-route-budgets.mjs` (and `.d.mts`: the new constants, and `raw: number` beside `gzip` in the type of `total`):
- `BUDGETS.authFirstLoad = 200_000` for `/[locale]/signup` and `/[locale]/login`; `BUDGETS.editorFirstLoad = 420_000` for `/[locale]/app/editor`, `/design`,
  `/settings`, `/media-kit`. Rows like those of `BOOKINGS_ROUTES`.
- `BUDGETS.creatorCss = 20_000` for the three `/u` routes and `BUDGETS.bookingCss = 21_000` for `/b/[key]`, brotli. Tried on our build: it gives the 37,960 B of today.

```js
/**
 * The style sheets a page's HTML loads, in bytes of brotli (what Vercel sends): the CSS of every entry of its client
 * reference manifest but the global error and not-found pages', which load theirs only when drawn.
 */
function cssSize(distDir, appPath) {
  const entries = clientManifest(distDir, appPath)?.entryCSSFiles ?? {};
  const files = new Set(Object.entries(entries).flatMap(([entry, css]) => (/\/app\/global-(?:error|not-found)$/.test(entry) ? [] : css.map((file) => file.path))));
  return files.size === 0 ? Number.NaN : [...files].reduce((sum, file) => sum + brotliCompressSync(readFileSync(join(distDir, file))).length, 0);
}
```

  `clientManifest` is the first half of `clientEntries` (`:221-227`), which then returns its `entryJSFiles`. A page without CSS is an error, not a zero.
- `FIRST_LOAD_FORBIDDEN`: on `/[locale]`, `/signup`, `/login`, `/melden`, `/widerruf`, `/kuendigen`, `/app`, `/app/editor`, `/app/design`, `/app/settings`, `/app/media-kit` (each below `/[locale]`) no script of the first
  load may contain `$ZodType` (the test `LAUFBAHN_FORBIDDEN` has).
- `RAW_BUDGETS`, uncompressed, checked in `ratchetResults` against `routes[route].total.raw` in a row `first load <route> (uncompressed)`; H2.6 adds `/melden` to it. For the five lists `/[locale]/admin/customers`, `/orders`,
  `/activity`, `/creators`, `/team`: 1,000,000 B where the closing build measures at most 985,000, else the measured value + 15,000 (H2.4 brings 10,000 B of new code to some of them). For `/admin`, `/admin/reports`,
  `/admin/bookings`, `/admin/templates`: the measured value + 15,000.
- Ratchets: every number in `FIRST_LOAD_RATCHETS` goes down to the measured value + 2 %; `/login`, `/admin`, `/admin/customers` join. `PAGE_CODE_RATCHETS["/u/[username]"]`: measured + 100 B.
  Measured means the larger of the demo build and the build with real accounts. `/[locale]/p/[slug]` has no ratchet any more (package `base`): only the hard 35,000.

`web/lighthouserc.json`, `/de$` and `/de/templates$`: accessibility and best practices are errors at 1 (for `/de` they are already). **Performance becomes an error at a number the page holds**, by this rule:

1. The closing run opens the page five times with the job's own settings (`lhci autorun --collect.numberOfRuns=5`, mobile) on the finished build and takes the median.
2. 0.92 or more: the limit is 0.9, as on every other page.
3. Less: `/de/templates` gets L3 first and is measured again. If it is still less, and for `/de`, the limit is the median less 0.04, rounded down to two digits, never under 0.8. The update of ADR 0085 names the median, what
   takes the time, and that the number may only go up.
4. A median under 0.84: the entry stays a warning at 0.9, and the closing report tells the owner so.

If the job then fails on CI's own machine although nothing else changed, the same rule is applied to CI's median. To expect: about 0.82 for `/de` (0.86 on the other machine after item E). Nobody has measured `/de/templates` yet.

`/de$` also gets `"total-blocking-time": ["warn", { "maxNumericValue": 300 }]` (a shared CI machine is no judge; the closing run is). `lighthouserc.desktop.json`, `/de$`: all three to `error`, the performance by
the same rule. The comment above the desktop job in `.github/workflows/ci.yml:427-428` ("a warning until H1") goes. `e2e/home-speed-app.spec.ts:125`: `HOME_JS_5S` to the measured bytes + 2 %, at most 300,000 each, and its comment.

### Item L — reserve

Built by the closing package only when the named gate is missed; otherwise recorded as "not needed".

- **L1, when `/signup` or `/login` is over 200,000 B:** `DIRECTIONAL` (`ui/src/icons.ts:246`) into `ui/src/directional.ts`, imported by `icon.tsx:6`, so
  that one icon no longer brings the list of all; the auth files take the few glyphs by name from a new `ui/src/auth-icons.ts`. About 9 KB.
- **L2, when `/de` has more than 300 ms blocking time in the local throttled Lighthouse run** (not expected: 132 ms on the other machine with item E alone; it does not help the largest picture, so a low score is no reason to build it): the try-out section wakes when it comes near. New
  `features/marketing/playground-gate.tsx`: `lazy(() => (typeof window === "undefined" ? load() : untilNear("try").then(load)))` inside `<Suspense fallback={null}>`, `untilNear`
  resolving on an IntersectionObserver with `rootMargin: "100% 0%"`, or the first `focusin` or `pointerdown` inside `#try`; `features.tsx:320` draws the
  gate. The server still writes the whole section; React puts its HTML at the end of the page and moves it in with a line of script
  (`react-dom-server`, sections over 12,800 B). Another 38 KB.
- **L3, when the median of `/de/templates` is under 0.92 (item K):** the gallery's cards get their pictures resolved in `gallery-items.ts`, without the blurred preview (each
  is 880 letters long; home shows none either), and draw them with `PlainImage`: 28.6 KB of script and about 30 KB of page data less.

## 5. The words

No new sentence. Existing ones shown in new places:

| Key | Where now | de | en | ar |
|---|---|---|---|---|
| `app.invite.sheet.errors.serverError` | the import of a page file, when its rules cannot be loaded | Das hat nicht geklappt. Versuch es gleich noch einmal. | That didn't work. Try again in a moment. | لم ينجح ذلك. حاول مجددًا بعد قليل. |
| `auth.errors.serverError` | sign-up and login, when the next step cannot be loaded | Gerade klappt die Verbindung zu Linkyo nicht. Versuch es in einem Moment noch einmal. | We can't reach Linkyo right now. Try again in a moment. | تعذّر الاتصال بـ Linkyo الآن. حاول مرة أخرى بعد لحظات. |
| `app.crash.title`, `.retry` | a media kit sheet that cannot be loaded (as the block sheets) | Diese Ansicht ließ sich nicht laden · Neu laden | This view couldn't load · Reload | تعذّر عرض هذه الشاشة · إعادة التحميل |

`messages/*.json` and `i18n/client-messages.ts` are not touched: the sign-up's and the settings screen's words already travel with them.

## 6. Data

None: no migration, no new function, no new column, no new route. The live site needs nothing from the owner. The guard and rollback
rules for migrations therefore do not apply. If H2.4 later wants one call for "who am I and the team", it can build `admin_bootstrap()` from
`admin_me()` and `admin_team()`; `supabase/tests/team_mfa.test.sql:73` would then need its name in the list of exceptions.

## 7. Packages, order, ownership

```
D4, D5, D6 joined  →  base (published alone)  →  dashboard ∥ public ∥ creator  →  close
```

`base` is one short piece for one builder. Then three builders at the same time; no file is in two of the three (only `close`, which runs after them,
opens the budget script and `home-speed-app` once more for the final numbers). Two builders: `creator` goes
to whoever is ready first. `close` runs alone.

| Package | Items | Files |
|---|---|---|
| **base** | A; B tokens; C1 the file, C2; the guard's walker | `web/next.config.ts`; `i18n/format-message-browser.ts` and test; `blocks/{package.json,src/{schema,rules,project,ai-plan}.ts}` and its tests; `tokens/{package.json,scripts/build.mjs,src/index.ts,src/creator/{theme,templates,index}.ts}` and the four tests of item B; `lib/{is-email,latin-digits,client-closure}.ts` and tests; `web/scripts/check-route-budgets.mjs` and `lib/route-budgets.test.ts` (the box below) |
| **dashboard** | B console and dashboard; C3 without moderation; D; I | `features/app/**` (new: `plain-screen.tsx`, `brand-splash.tsx`, `page-rules.ts`, `imported-kit.ts`, `owner-picture.ts` and test, `media-kit/{sheets-lazy.tsx,kit-errors.ts}`, `orders/server/briefing-schema.ts`, `first-load.test.ts`); `features/admin/**`; `features/ai/{limits,request}.ts`, `build-input.tsx`, `review.tsx`; `features/directions/shared/{media,remote-images}.ts`; `app/api/orders/[id]/briefing/route.ts`; e2e `settings-panes-app`, `media-kit-editor-app`, new `console-once-stub-app` |
| **public** | B auth; C1 in the forms; C3 moderation; E; G; J | `features/account/**` (new: `auth-requests.ts`, `try-draft-key.ts`, `auth/{auth-heading.tsx,start-from.ts,first-load.test.ts}`); `lib/supabase/{browser,session-cookie}.ts`; `features/marketing/**` (new `intent-link.tsx`); `components/locale-switch.tsx`; `features/legal/{cancel-form,withdraw-form}.tsx` (import and one line); `features/moderation/{form.ts,form.test.ts,server/input.ts}`; `app/api/reports/route.ts`; e2e `home`, `home-speed-app`, `referral-signup`, new `auth-speed-app` |
| **creator** | F, H | `app/{globals,creator}.css`, `app/styles/*.css`, `app/u/[username]/layout.tsx`, `app/b/[key]/{layout.tsx,booking.css}`, `app/{motion-at-rest,creator-sources}.test.ts`, `features/app-mode/app-mode.test.ts`; `features/directions/shared/{motion.tsx,motion-island.tsx,motion-source.ts,motion-source.test.ts}`; `web/public/media/motion/*-phone.mp4`; `web/scripts/clips-phone.sh`; e2e new `creator-css-app`, new `clips-phone-app`, and the clip addresses in `own-clips-app`, `picture-clip-app`, `stars`, `templates` |
| **close** | K, L when needed, records | `web/scripts/check-route-budgets.{mjs,d.mts}`, `lib/route-budgets.test.ts`, `web/lighthouserc*.json`, the comment in `.github/workflows/ci.yml`, the numbers in e2e `home-speed-app`; `docs/**`, `.claude/skills/**`; any file for item L |

**What `base` changes in the budget script.** `FIRST_LOAD_RATCHETS["/[locale]/app"]` and `PAGE_CODE_RATCHETS["/u/[username]"]` go down to what its build measures (+ 2 %, + 100 B). The entry `"/[locale]/p/[slug]"` leaves
`PAGE_CODE_RATCHETS`, and the comment above it says: only the public page; the example page grows with prepared pages (Chili's), so the 35 KB of every creator page are its limit. In `route-budgets.test.ts` the list at `:66` becomes
`["/u/[username]"]`, `example` (`:79`, `:80`) goes, and the last case ("a route the build lacks") takes `/u/[username]` away instead. `BUDGETS.creatorPageCode` and `CREATOR_ROUTES` stay.

- `dashboard` changes `gate.tsx`, `public` changes `deferred-store.ts`: neither waits for the other.
- `dashboard` needs `lib/is-email.ts` and `lib/client-closure.ts`, `public` these and `lib/latin-digits.ts`: all are in `base`.
- `public` leaves `features/directions/shared/plain-image.tsx` as it is and only uses it.
- Every package is correct on its own and may go live alone.

**Never touched:** files and blocks named `chili*`, the `atelier` design and its samples, `NEXT_PUBLIC_BOOKINGS`, the legal texts, anything in the
hosted database. Shared files Chili's page uses (`motion*.tsx`, `next.config.ts`, the global sheet) change only so that its page's HTML
stays byte-equal apart from the names of script files: `chili-page-app.spec`, `chili.test.ts` and its entries in `poster/markup-golden.json` stay unedited and green.

## 8. Tests, budgets, gates

### One test per acceptance line; each fails before the change

| Line | Test |
|---|---|
| Room on the full routes; A | `format-message-browser.test.ts` (missing file today); budget report after all packages: `/app` ≤ 300 KB, page code `/u` ≤ 24 KB, `/p/[slug]` ≤ 35 KB (after `base` alone: about 327, 23.3 and 26.2) |
| `/signup` ≤ 200 KB | new `e2e/auth-speed-app.spec.ts`: scripts of the first 5 s on `/de/signup`, `/de/login`, `/ar/signup` ≤ 200,000 B with `recordScripts` of `e2e/perf.ts` (today 340 and 309 KB before prefetches); in the build against the stand-in (`E2E_STUB=1`) none of them contains `GoTrueClient` until the code is asked for |
| The next step still works | same file: code asked, right code, welcome; a script refused at that moment shows the sentence of `auth.errors.serverError` and the button works again; Arabic digits `٤٨٢٩١٣` arrive as `482913`; signing in in a second tab moves the first one on. For the last one: first assert that the first tab still shows the form and has loaded no `GoTrueClient`; then, because Playwright keeps every page "in focus", send the return by hand with `focusAgain` (`e2e/bookings-dashboard.ts:107`), and once more in a second run with a `pageshow` event as `theme-app.spec.ts:78-81` does |
| `?look=`, `?kind=`, `?template=` | same file: the lead sentence of a known and an unknown look; the sent request's `start` for each of the three, equal to the one recorded before the change |
| `/de` ≤ 300 KB in 5 s | `home-speed-app.spec.ts`, `HOME_JS_5S` at most 300,000 (measured 568,304 and 552,687). New case, for a laptop and a phone window: in five seconds no request with the header `next-router-prefetch` leaves the page (today: the logo and the phone's button; on the laptop also "Anmelden", "Loslegen" and the language one reads). After hovering "Loslegen", or the focus on it, one does |
| Editor and siblings ≤ 420 KB, no zod | budget report (`editorFirstLoad`, `FIRST_LOAD_FORBIDDEN`), the two `first-load.test.ts` of item C |
| Creator CSS ≤ 20 KB br | budget report (`creatorCss`); new `e2e/creator-css-app.spec.ts` (stand-in): `/<name>`, a project, the media kit and the booking page load the creator sheet and the typefaces, never the global sheet, no rule of a `chili` module and no `mk-` class but `mk-no-scrollbar`; a sideways rail on `/<name>` (a page with a shorts block) computes `scrollbar-width: none`; `creator-sources.test.ts` (item F) |
| Clips | `motion-source.test.ts`; new `e2e/clips-phone-app.spec.ts` on `/de/p/timo-lacht`: the phone asks for `timo-phone.mp4` and never for `timo.mp4`, the laptop the other way round, and neither before the page's `load` |
| Team area asks once | `live.test.ts`: `readTeamFor` during a read, for another account, after a failure, and "the person before was not on the team, then a member signs in in another tab"; new `e2e/console-once-stub-app.spec.ts`: one `admin_me` and one `admin_team` on a first opening (today two) |
| Own pictures | `owner-picture.test.tsx`: an address at once, `sample:` later, an unknown key never; the list refused once, then the `online` event brings it. `ownerPictureFile`: an address without asking for the list, `sample:` its file, and undefined, not an error, when the list is refused; e2e `media-kit-editor-app`: the frame of a work picture has its size before the picture is there |
| Deck | `home.spec.ts:175` (runs on the laptop only): 5 pictures after the first; after the deck has turned by itself still 5, and the front, next and previous page each have one; 10 once the pointer or the focus is on the row of faces |
| `/de` TBT ≤ 300 ms (other machine: 417 before, 132 with item E) | closing run, `CHROME_PATH=/opt/pw-browsers/…`, Lighthouse mobile, five runs, the median, before and after on the same machine; recorded in ADR 0085's update |
| `/de/p/chilimassage` LCP ≤ 2.5 s, performance ≥ 0.85 | the same run. **When it misses:** H1 changes nothing on that page. The closing report says "not met", with the number, the largest element and what blocks, and gives it to the owner for the tool that owns the page (question 2). H1 is finished all the same |

The new specs end in `-app.spec.ts`, so `web/playwright.config.ts` runs them on the phone and the laptop without a change. What needs the stand-in (all of `creator-css-app` and `console-once-stub-app`, the two named cases of `auth-speed-app`) is skipped
unless `E2E_STUB=1`, as in `stub-app.spec.ts:33`, which also describes the build and the start of the stand-in.

### Existing tests that change, and why

`deferred-store.test.ts` (a store without a cookie says "signed out" and loads nothing; the old cases set the cookie), `header-session.test.ts` (import), `session.test.tsx:31`,
`activity-screen.test.tsx:32`, `overview-screen.test.tsx:56-57` (moved modules), `validate.test.ts`, `blocks.test.ts`, `validate-kit.test.ts`, `block-form.test.ts`, `gallery-fields.test.ts` (import paths),
`briefing-rules.test.ts`, `moderation/form.test.ts` (schema's new place), `motion-at-rest.test.ts:19` and `app-mode.test.ts:80` (read the parts, joined), `route-budgets.test.ts` (section 7, new rows),
`home.spec.ts:175`, the five tests of `packages/blocks` named in C2 and the four of `packages/tokens` named in B (import lines). 

The clip addresses, once a page has run its script:
- `own-clips-app.spec.ts:54` and `picture-clip-app.spec.ts:21` (`CLIP`) open a 390 px window in every project: always `-phone.mp4`.
- `stars.spec.ts:112,130,138` and `templates.spec.ts:506`: `-phone.mp4` in the project `mobile`, the full file in `desktop`.
- `stars.spec.ts:84-86` reads the address once, before or after the script: the pattern becomes `(palette-packen|lagerarbeit|ware-scannen)(?:-phone)?\.mp4` and the key is read with `/motion\/([a-z-]+?)(?:-phone)?\.mp4/`.
- `stars.spec.ts:103-105` reads the raw HTML and stays: it holds the full file. `motion-picker-app.spec.ts:77` stays: the picker plays the full file.

No assertion is loosened; one test that compared two copies of the same function goes with the second copy.

### Budgets, before and after

| What | Before | After | Limit after | Basis |
|---|---|---|---|---|
| `/app` first load | 335.6 KB (limit 335.5) | 296 | measured + 2 % | computed |
| `/app/editor` · `/design` · `/settings` · `/media-kit` | 517.9 · 467.8 · 480.6 · 491.2 | 384 · 333 · 345 · 357 | 420 | computed |
| `/signup` · `/login` | 340.1 · 308.9 | 196–199 · 191 | 200 | computed |
| `/melden` · `/widerruf` · `/kuendigen` | 306.0 · 314.3 · 296.3 | 206 · 215 · 197 | — (H2.6) | computed |
| `/de` first load · first 5 s | 261.8 · 568 (laptop), 553 (phone) | 253 · about 253 | 300 | computed; 5 s: 262.1 measured on the other machine with item E, less A |
| `/de/templates` · `/de/preise` first load | 328.8 · 212.5 | about 320 · 200 | — | other machine, less A (and the creator tokens on `/de/preise`) |
| page code `/u/[username]` · `/p/[slug]` | 32.1 · 35.0 | 23.3 · 26.2 | measured + 100 B · only the hard 35 | computed |
| CSS `/u` · `/b` (br) | 38.0 · 38.1 | 19.5 · 20.7 | 20 · 21 | compiled |
| CSS of the website and `/p/…` | 38.0 | the same | — | byte-equal |
| team lists, uncompressed | 1.45–1.85 MB | 0.96–1.0 | 1.0 MB, or measured + 15 KB (item K) | computed |
| HTML of `/de` | 56.0 KB (57.5 with real accounts) | the same | 60 | measured; other machine |
| Lighthouse `/de`, phone: blocking time · score | 417 ms · 0.77 | 132 · 0.86 with item E | 300 · rule in item K | other machine, median of 5 |

D5 and D6 may add a few kilobytes on the dashboard before H1 starts; the limits above leave more than that.

### Gates (package close)

1. The QA skill's list, on this lane's own ports: `pnpm lint && pnpm typecheck && pnpm test`, both package suites, the production build, the search for secrets in
   `.next/static`, `node scripts/check-route-budgets.mjs`, Playwright `desktop` and `mobile` (demo), the `E2E_STUB=1` build, the bookings build.
2. Real accounts on the local stack (one per machine, `flock /tmp/linkyo-db.lock`): sign-up with a mail code, login, the team's password and second step, an invite link, log-out in one of two tabs, the
   booking flow.
3. SA-8: the picture baselines of set `s3` with `/root/linkyo-s4m-baseline` **before F is merged and after it**: byte-equal, except where D4 already renewed them.
4. SA-2 and SA-3 on what items D, F and G touch: `/<name>` in Laufbahn, Aura, Signal and Studio, a project, the media kit, `/b/…`, `/signup`, `/login`, `/app`, `/app/work`, `/app/media-kit` with each sheet; 320, 360, 390, 768,
   1024, 1440; de, en, ar; light and dark where the area has it; axe with and without reduced motion. SA-4: nothing new is selected or pressed. SA-7: the production shape build stays green with no new row.
5. Lighthouse as in the table and by the rule of item K, on a machine that does nothing else meanwhile. The values of `measures.md` stand beside ours in the ADR.
6. Search the built creator sheet for `mk-`: `mk-no-scrollbar` and nothing else.
7. After publishing, whoever publishes asks Google's PageSpeed for the live `/de` on a phone: at least 95 for speed and 100 for accessibility (the programme's line; 99 to 100 and 100 before H1).

## 9. Beside the other phases

D4, D5 and D6 are in before H1 starts:
- **D4** owns the Arabic display face on load, `gallery-card.tsx` and `gallery-items.ts`; H1 leaves them alone (L3 excepted). Its comment in `globals.css` near "data-fonts" moves with `marketing.css`.
- **D5** writes into `globals.css` (base layer and app mode); H1 cuts the file only after D5 is in. The dashboard ratchets D5 lowers are lowered again here.
- **D6** takes the activity log out of `live.ts` before H1 changes the same store; `readTeamFor` does not depend on it, and `console-once` counts only `admin_me` and `admin_team`.

**H2 rest and H3 rest** (`H2-BUILD-SPEC.md`, section 17; `H3-BUILD-SPEC.md`, section 13) are built on branches of their own, partly at the same time. H1 brings no migration, no new word and no generated database type, so there it meets
nobody. **One rule for all three: nobody edits on the branch of another phase; the later one is put on top of the merged earlier one.** Every file that H1 and another phase change:

| File | H1 | H2 rest | H3 rest | So that nothing collides |
|---|---|---|---|---|
| `web/next.config.ts` | `base`: the `turbopack` key | `policy`: import, constant, headers | — | different places. H1 does not touch `images.qualities`: H2 needs the 75 in it |
| `web/scripts/check-route-budgets.mjs`, `.d.mts`, `lib/route-budgets.test.ts` | `base`, `close` | `limits`: one row for `/melden` in `RAW_BUDGETS` | — | `RAW_BUDGETS` comes with H1's `close`. If H2's `limits` is in before it, H2 brings the constant and its check under that name and `close` only adds rows |
| `.github/workflows/ci.yml` | `close`: one comment | `policy`: a job of its own | `vitals`: a switch in another job | different places |
| `features/directions/shared/{media,remote-images}.ts` and tests; `features/app/owner-picture.ts`, `share-image-sheet.tsx`, `form.test.ts`; `features/admin/creators-screen.tsx` | `dashboard` (item D) | `policy`, its 5.3: pictures of other hosts through our own address | `prepared-console`: `creators-screen.tsx` | H2's `policy` waits for H1's `dashboard`; "The pictures" below |
| `features/admin/{overview,customers-list,customer-detail,security,subscriptions,analytics}-screen.tsx`, `customers/data.ts`, `bookings/{bookings,booking}-screen.tsx`, `live.test.ts`, `overview-screen.test.tsx` | `dashboard`: import lines (item B), new cases in `live.test.ts` | `console`: what the screens ask | `vitals`: `analytics-screen.tsx`; `prepared-console`: `overview-screen.tsx` and its test | H2's `console` starts after H1's `dashboard` is merged |
| `features/admin/{session,creator-screen,preview-screen,activity-screen}.tsx`, `session.test.tsx`, `activity-screen.test.tsx` | `dashboard`: import lines; in `session.tsx` also the line with `refreshLive()` | — | `prepared-console` | H3's `ground` waits for H1's `dashboard`; in `session.tsx` other lines |
| `features/account/{deferred-store,supabase-store,local-store}.ts` and tests | `public` (items C1 and G) | `limits`: `signOutOthers`, also in `types.ts` | — | H2's `limits` starts after H1's `public` and adds one method behind H1's; in the deferred store it loads the real store like `logOut()` |
| `features/moderation/{form.ts,form.test.ts,server/input.ts}`, `app/api/reports/route.ts` | `public` (C3) | `limits`: step 1 of its section 8, and the limit in the route | — | with H1 in, that step is done and only the limit is left |
| `lib/is-email.ts` | `base` | `limits` makes it only when it is missing | — | H1's is there first |
| `app/u/[username]/layout.tsx` | `creator`: the style import | — | `vitals`: one line beside the counter's | different lines |
| `docs/**`, `.claude/skills/**` | `close` | `close` | `ground`, `close` | one phase after the other; the number of an ADR is taken at the merge |

Files one might expect here and that H1 does **not** change: `messages/*.json`, `lib/supabase/{database.types,browser-client}.ts`, `app/[locale]/layout.tsx`, `app/[locale]/admin/layout.tsx`, `app/[locale]/p/**`, `features/admin/live-customers.ts`,
`features/account/server/**`, `web/playwright.config.ts`, `turbo.json`, `e2e/stub/supabase-stub.mjs` (`console-once` counts the browser's requests).

**What may run at the same time as H1:** H2's `base`; H3's `backups`; and the new files both contracts list as having no neighbour. H2's `policy` and `console` follow H1's `dashboard`, H2's `limits` follows H1's `public`, H3's `vitals` follows H1's `creator`.
So `dashboard` and `public` are the packages others wait for: they are merged as soon as each is green, not together. `creator` holds up nobody but H3's `vitals`.

**The pictures (item D here, 5.3 in H2).** H2 puts its rule for addresses into its own small file `shared/own-image.ts` and calls it at two places H1 makes: `useOwnerPictureSrc` answers an address through `ownImageSrc`, and the share sheet loads
`canvasImageSrc(file)`. `useOwnerPicture` and `ownerPictureFile` stay as item D has them. `remoteImageProps` stands in `remote-images.ts` from H1 on; H2 only changes its body.

**What new code of H2 and H3 in the team area keeps to,** or H1's tests turn red: `Screen` and `Panel` from `features/app/plain-screen`, `useNow` from `poster/live-island`, `isEmail` from `lib/is-email`, a picture through `useOwnerPictureSrc`, and everything that
needs zod behind an `import()`. Where the two contracts still quote an earlier state of this one: the test they call `client-zod.test.ts` is `first-load.test.ts`; `/[locale]/p/[slug]` has only the hard 35,000 B; the limit of the team's lists is in item K.

**H3's switch for loading times** puts about 2.4 KB of script into the HTML of `/de`, which is 57.5 KB with real accounts and has a limit of 60. H1 adds nothing to that HTML; H3 measures with real accounts before the switch is turned on.

## 10. Questions for the owner

None blocks the build.

1. *Clips on phones:* for phones the clips are made smaller (at most 250 KB), so they are a little softer there. **Built:** smaller. **Recommendation:** keep it; nobody compares them side by side, and mobile data is saved.
2. *Chili's page:* its speed is measured and written down, but our automatic check does not stop anybody because of it. If it is slower than the programme wants, you get the number and the reason, and the tool that owns the page should mend it. **Built:** measured only. **Recommendation:** keep it so while another tool works on that page.
3. *The home page's pictures:* after H1 the page answers a tap much sooner, but its big picture still arrives after more than three seconds in the test with a slow phone. So it gets about 0.86 of 1 there instead of the 0.9 the programme names, and our automatic check holds it at what it reaches. Coarser pictures would come a little earlier. **Built:** the pictures stay as sharp as they are. **Recommendation:** keep them; people look at exactly these pictures, and Google's own test of the live page gave 99 to 100.

## 11. Records

- One new ADR (next free number): "What a page loads first": the formatter and its limits, rules without schemas in the browser, the two style sheets and `source(none)`, links fetched on intent, no account library without a session cookie, phone clips. It names
  what was dropped and why (section 3).
- ADR 0008 (budgets) and 0085 (speed) get an update with the measured numbers, 0085 also with the Lighthouse numbers and the rule of item K; ADR 0110 §24 a line that the example page has no page-code ratchet any more, and why; ADR 0062 stays.
- `docs/PROGRAMME.md`: status and "Differs" note of H1; the baseline table's H1 column.
- Skills: `linkyo-qa-release` (new budget rows, CSS row, ratchets, Lighthouse now an error), `linkyo-creator-dashboard` (rules in `page-rules.ts`, sheets lazy, `useOwnerPicture`), `linkyo-team-console` (`plain-screen`, `readTeamFor`, list limit),
  `linkyo-design-tokens` and `linkyo-poster-template` (where CSS goes; a new folder on creator pages needs an `@source` line), `linkyo-media-assets` and `linkyo-motion-graphics` (phone file, the recipe), `linkyo-supabase` (cookie first, then the library), `linkyo-portfolio` where it names `schema.ts` for the moved lists.
- Messages: a line in the message rules (`linkyo-qa-release` or `docs/ARCHITECTURE.md`): which forms of ICU messages the browser reads.

## 12. Risks

| Risk | Answer |
|---|---|
| A message form the small formatter does not know comes in later | the catalogue test names the key; the original stays one alias away |
| A class used on a creator page is missing from its sheet, or a creator page takes a website class again | `creator-sources.test.ts` (both halves), the scrollbar check in `creator-css-app.spec`, the picture baselines, SA-2; undo is one import line in the layout |
| Turbopack cuts files anew when a lazy part shares code with the first load (ADR 0104) | the lazy parts here are whole sheets; the budget report shows it at once. If a route grows, hand the part what it needs as props |
| A `sample:` picture appears a moment later in the dashboard | the frame stands, nothing jumps; only pages that still use a starter's picture |
| A signed-in person without the cookie pattern (another project name) | the pattern is the library's own and the header relies on it today; `supabase.spec` covers it |
| The sign-up limit is close | item L1 |
| The try-out phone comes a moment later to who scrolls at once | its code starts with the first scroll and one screen ahead; the section stands at its size meanwhile, as today |
| `/de` stays under the Lighthouse score the programme names | the rule in item K; question 3 |
| Other people's work in the same files | section 9 |

## 13. Left out, and why

`admin_bootstrap()` (no database change needed); `zod/mini` (section 3); new sign-up routes (they exist); server-read `?look=` (the pages stay static); a separate `marketing.css`; deck pictures at quality 60 and cropped (changes the picture, small gain);
the Arabic word as a drawing (loads late already); lazy charts (own code, small); the dashboard's own fetching ahead (262 to 604 KB on the other machine: the pages behind the tab bar and the side bar): it makes those steps instant, it shrinks by itself with C and D, and no target of the programme counts it;
the pages behind the footer of short pages such as `/melden` (347 KB, fetched because the footer is in view at once): the same; splitting the demo store out of real builds (5 KB on two pages, many files); the Arabic display face (D4).

## 14. Not checked

- No build, browser, Lighthouse or test run was made for this contract by its writer. Checked by running code: the budget script on two finished builds, the CSS count on one, the formatter over the whole catalogue, the style sheets with Tailwind itself, 21 trial encodes, the
  size of each module group, the import walks of item C. The other machine measured in a browser (`measures.md`) and tried item E and a hand-written e-mail check there, nothing else of H1.
- The sizes "computed" leave out how Turbopack cuts the new files; expect 1 to 3 % either way. For `/signup` that is as much as the room left.
- Our build holds D6's lists, the other machine's what was joined at `c22b5eb2`: neither is all of D4, D5 and D6.
- What the largest picture or text of `/de` is, and why it takes 3.6 s there: not looked at.
- `/de/templates` and `/de/p/chilimassage` have no Lighthouse number yet; the first loads of both are measured.
- `clips-phone.sh` was not run as it stands here; its commands were.
- The trial clips were checked for size, not looked at by a person.

## 15. After the contract: what a trial build on another machine showed (2026-12-23, 16:10 UTC)

Numbers and catches in `measures.md`, "Trials of 2026-12-23, 16:10 UTC". For the builders:

1. **zod:** where a page still needs zod (editor, settings, design, media kit, the server's own code), `import * as z from "zod"` instead of `import { z } from "zod"` alone takes 50.8 KB gz off (English messages stay, types and 636 block tests green). It is one line per file (53 files) and adds to item C, which takes zod out of the first load. Do it in `base`, with a lint rule or a test that finds `import { z } from "zod"`.
2. **`/u` and `globals.css`:** in the trial `/u/[username]` with a sheet of its own STILL FETCHED the whole `globals.css`, against what item F says about `global-error.tsx`. Look at the network of a finished build before believing either. If it is fetched, `global-error.tsx` gets a small sheet of its own in the same package, or item F brings nothing on `/u`.
3. **Classes:** a folder list without `features/creator` and `features/documents` lost 22 classes (desktop QR, link-button, paused page, legal, not-found, miniature). Compare item F's list with that.
4. **Pictures:** `admin/overview` and `admin/queues` reach the registry too (`directions/poster/live` -> `creator-kit` -> `media`), and `/app` and `/admin` ask for none of its pictures on the first screen.
5. **Amiri's two files, 108 and 100 KB, can be 50 KB each** (for package `creator`, beside item F). On a slow phone they come after the first paint and re-wrap the lines of an Arabic page (CLS 0.128 on /ar/p/elena-novak at 1.6 Mbit/s, on the live site as well). Cut with `pyftsubset … --layout-features='*' --no-hinting` to the letters of Arabic, Persian, Urdu, Kurdish, Uyghur and Maghrebi writing with vowel signs, digits, punctuation and spaces (tried: 1,643 of 5,429 glyphs, 49,440 B; tools in `scratchpad/amiri/v`). The `unicode-range` of these two faces in `src/fonts.ts` must say exactly the same characters, or a missing letter would break a joined word; compare drawings before and after at 390 and 1440 on every Arabic page in Amiri, with vowel signs too. Put the command into a script beside the fonts, as the licence note asks for nothing else (OFL, no reserved name). Then order: the name's face is asked for BEFORE Plex's four weights on an Arabic page.

## 16. Findings of the other machines on "base" (2cb27f3e). The closer repairs these too; look again before you finish

- (20:08) UNIT, red: `src/features/errors/interpolated-errors.test.ts` "are the ones somebody has looked at": `apps/web/src/lib/client-closure.ts` has two interpolated errors that are not on the known list. It is a helper for tests: list them there with a word why, or give the errors a fixed text.
- (20:08) `e2e/home-speed-app.spec.ts` desktop, HOME_JS_5S: ADR 0137 itself says 586,806 against 579,700. A gate may not be red when the package goes live alone: find the 7 KB, or say exactly why the number is right and which later package brings it down.
- Budgets on the other machine: all green (/p/[slug] 26.1 KB, /u 23.3 of 23.4, /app 326.0, /signup 281.2). Lint, types green.
- (20:32) BUILD CONFIG, red on a clean checkout: `pnpm typecheck` fails with "Cannot find module './generated/creator-tokens'" (8 x TS2307) in @linkyo/tokens when `packages/tokens/src/generated` does not exist yet: the file is made by tokens#build, but turbo's `typecheck` (and `test`, `lint`) only depend on `^build`, so the package's own check runs beside its own build. Give @linkyo/tokens its own dependency on its build (a package task in turbo.json or `packages/tokens/turbo.json`) for typecheck, test and lint, and prove it: delete `packages/tokens/src/generated` and `packages/tokens/dist`, then `pnpm typecheck --force`, `pnpm lint --force`, tokens' units. Two machines ran into this.

## 17. State when the three packages start (23 December, 22:30 UTC; wins over the sections above)

- "base" is closed at b9d703a7 (merged). The tree the packages start from is `trial/next` (1bc32ddd): live site + D6 + H1 base + H2 base + D5 as far as its closer was (fe9b90f7) + the built H2 package "limits" (d6ee993b). Type errors in `e2e/dashboard-fixes-app.spec.ts` (`leadProgress`) are D5's open work, not yours.
- `zod-import.test.ts`: only `import * as z from "zod"`; `/login` already lost 55 KB with that one line. Numbers now: /login 245.9 KB, /signup 281.2, /de first five seconds 531.1 KB on a laptop and 505.1 KB on a phone.
- H2 "limits" has already taken zod out of the report form (`features/moderation/{form.ts,form.test.ts,server/input.ts}`, `app/api/reports/route.ts`), added `signOutOthers` to the three account stores and a raw budget row for `/melden`. "public" builds on that and does not do it again; both rules hold.
- Whoever lowers a ratchet does it only in "close".
- Amiri (section 15, point 5) belongs to "creator".
- "dashboard" starts when D5 is closed.
- (22:24, another machine, /de on a laptop, c24cd48b against 3655050e, source maps) The UI kit's first chunk (`tokens.ts`, `button.tsx`, radix slot, cva, lucide builders; about 11 KB gz) is now fetched THREE times: once for the document and once each for the prefetched /login and /signup (+22 KB). Before "base" one chunk served all. Turbopack stopped sharing it, the reason was not looked for. "public" (item E ends most prefetches) and "close": look at the chunk list of the finished build and see whether a visitor who goes from /de to /signup or from /signup to /app still loads copies; if so find what splits it (an import that differs by one module is enough) or name it as open.

## 18. State when "dashboard" starts (23 December, 23:55 UTC; wins over the sections above for this package)

- The tree it starts from is `trial/next2` (aa611798): live site fc235409 + the CLOSED phase D5 (947ad31f) + H2 base + H2 "limits" (867ea8a1, under review) + H2 "console" (a0aaa4b9, its builder still makes small repairs) + H3 "backups". So H2's "console" is in BEFORE this package, not after it as section 9 says: its new files (`features/admin/**` reads, `live.ts`, lists that ask page by page) follow the rules of section 9's last paragraphs already or are brought to them here; `readTeamFor` (item I) is written against its `live.ts`, and what the console does not ask any more is not asked by you either.
- H2 "limits" already took zod out of the report form (C3's row for `features/moderation`): done.
- `lib/zod-import.test.ts` allows `import * as z from "zod"` only and lists the known exceptions in `KNOWN`. This package takes `features/admin/{creator-screen,creators-screen,team-screen}.tsx` off zod and off that list. `account/local-store.ts` belongs to "public".
- D5 changed many files this contract quotes: look for the quoted code. Its budgets on its own tree: Home at most 335,500 B, Design 476,500 B.
- Item I: count again with a browser what a first opening of the team area asks today; "console" may have changed it.
- One thing more for this package, from D5's strangers (phone-3): with bookings on, Home moves on its first load (layout shift 0.261 at 390 px, 0.288 at 320 px): first the bookings row arrives in the list, then the request notice pushes the next-step card down. For an account whose page has bookings, hold the notice's place and the row from the first drawing until the answer is there, and give the place back without a jump when there is nothing to say (for example keep what was known at the last visit on this device, as the store already does inside a visit). A test measures the shift: below 0.1 at 390 and 320 px, with bookings on; nothing changes for an account without bookings.
- Ratchets are lowered in "close" only; report the exact bytes.

## 19. Found by the runs on other machines (for the closers of "creator", "public", "dashboard")

- **creator** — `e2e/clips-phone-app.spec.ts:42` ("a phone plays its own file…") fails 3 of 12 alone: Playwright can report
  the request of the clip before its own "load" event, both fall into the same millisecond. Timed in the page on 12 runs,
  play() always comes with readyState "complete" and the request's startTime is at or after loadEventStart, so the product
  is right and the test is not. Judge by the page's own performance entries (the clip's `startTime` >= the navigation's
  `loadEventStart`), not by the order of Playwright's events; show that it still fails when the clip is asked for early.
- Two axe tests outside these packages were steadied on `work/next` with `settle()` of `e2e/matrix.ts`: use the same helper
  in new specs before axe.
- **public** — `e2e/home-speed-app.spec.ts:186` ("/de first screen answers a tap") failed once in a shard with
  `measured.count` 0, alone 6/6: Event Timing reports nothing that took less than its 16 ms threshold (`e2e/perf.ts`), so
  three very quick answers leave nothing to count. A count of 0 must pass, but only when the tap verifiably happened and did
  something (the menu, the field, whatever was tapped, has answered); never drop the check that the tap arrived.
