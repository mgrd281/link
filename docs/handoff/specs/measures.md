# Measures for H1, taken on another machine on c22b5eb2 (23 Dec 2026), "real" build with Supabase variables

Method: next start (4 CPUs), cold context 390 px, 5 s after navigation, service worker blocked; KB = 1000 B; gzip level 6, brotli q11 from the
served bodies. Real = Supabase URL/key, PAYMENTS=test, MANUAL_PUBLISHING=1, signed-in routes against e2e/stub. Demo first load equals real within
0.3 KB (except /u: 153.4 demo, 168.4 real); supabase-js is only in real.

## 1. JS / CSS / HTML (gz/br KB). html = scripts in the document; lazy = imported later (prefetches aborted); pre = extra JS from prefetching (gz)
route | html JS gz/br (files) | lazy | pre | CSS gz/br | HTML gz/br | requests
/de | 261.7/226.5 (20) | 222.6 | 63 | 41.3/31.3 | 57.5/36.0 | 65
/de/preise | 212.5/183.0 (16) | 0 | 209 | 41.3/31.3 | 32.4/22.0 | 39
/de/templates | 328.8/282.9 (25) | 0 | 222 | 41.3/31.3 | 70.4/43.5 | 83
/de/signup | 340.0/288.4 (20) | 78 | 94 | 41.3/31.3 | 28.4/18.6 | 43
/de/login | 308.9/261.1 (18) | 78 | 125 | 41.3/31.3 | 28.2/18.4 | 43
/de/melden | 305.9/258.5 (17) | 0 | 347 | 41.3/31.3 | 25.3/19.0 | 73
/de/app | 335.2/289.6 (27) | 80 | 445 | 41.3/31.3 | 73.7/57.8 | 85
/de/app/editor | 517.5/443.9 (36) | 78 | 262 | 41.3/31.3 | 74.0/58.0 | 83
/de/app/design | 467.6/399.8 (31) | 189 | 216 | 41.3/31.3 | 73.8/57.8 | 94
/de/app/media-kit | 490.9/419.1 (33) | 78 | 338 | 41.3/31.3 | 78.2/60.5 | 90
/de/app/settings | 478.5/408.8 (32) | 78 | 604 | 41.3/31.3 | 74.1/58.1 | 135
/de/admin | 411.1/356.3 (37) | 78 | 124 | 41.3/31.3 | 101.6/77.9 | 80
/de/admin/customers | 398.1/345.1 (36) | 78 | 137 | 41.3/31.3 | 101.6/77.9 | 75
/de/p/ronja-feldkamp | 171.2/147.7 (13) | 0 | 0 | 49.2/38.3 | 39.3/25.6 | 27
/u/<demo> | 168.4/145.1 (12) | 0 | 0 | 49.2/38.3 | 10.5/9.1 | 19
/de/p/chilimassage | 171.2/147.7 (13) | 0 | 0 | 49.2/38.3 | 47.0/30.5 | 37
RSC prefetch requests (gz KB): /de, /preise, /templates, /signup, /login 6 (47); /melden 19 (146); app routes 14-31 (85-195); admin 8 (104); creator pages 0.
next-intl messages sit in the HTML, not the JS: 19.5 raw / 7.5 gz KB, 9 namespaces (/u: 5.6/2.5).

## 2. What is in it (html JS only, gz KB, from source maps)
route | next+react-dom | zod+locales | radix | app/app | assets (data-URL images in JS) | intl | tokens | ui | lucide | tw-merge | blocks | other
/de | 143 | 0 | 8.9 | - | - | 12.7 | 12.8 | 6.2 | 12.2 | 8.9 | 3.5 | marketing 19.1, simple-icons 9.3
/preise | 137 | 0 | 8.9 | - | - | 12.7 | 8.5 | 5.8 | 9.1 | 8.9 | 1.4 |
/templates | 143 | 0 | 25.3 | - | 30.8 | 12.7 | 12.8 | 13.7 | 12.1 | 8.9 | 3.1 | examples 13
/signup | 143 | 45.3+39.2 | 1.2 | - | - | 12.8 | 12.7 | 5.6 | 8.9 | 8.9 | 6.1 | account 12.4, previews 6.6
/login | 141 | 45.3+39.2 | 1.2 | - | - | 12.8 | 8.5 | 4.7 | 8.9 | 8.9 | 1.2 | account 10.4
/melden | 137 | 45.3+39.2 | 8.9 | - | - | 12.7 | 8.5 | 7.5 | 9.1 | 8.9 | 0 |
/app | 137 | 0 | 22.7 | 40.6 | 30.7 | 12.5 | 12.9 | 8.2 | 10.0 | 8.9 | 6.7 |
/app/editor | 143 | 45.3+39.2 | 30.6 | 62.4 | 30.7 | 12.5 | 12.9 | 16.2 | 14.2 | 8.9 | 11.6 |
/app/design | 142 | 45.3+39.2 | 27.2 | 54.8 | 33.2 | 12.5 | 12.9 | 13.1 | 12.0 | 8.9 | 11.9 |
/app/media-kit | 143 | 45.3+39.2 | 32.2 | 59.1 | 30.7 | 12.5 | 12.9 | 16.2 | 12.8 | 8.9 | 13.5 |
/app/settings | 142 | 45.3+39.2 | 27.1 | 49.7 | 30.7 | 12.5 | 12.9 | 15.8 | 12.8 | 8.9 | 13.9 |
/admin | 140 | 0 | 30.5 | 22.1 | 34.8 | 12.7 | 12.6 | 14.6 | 14.4 | 8.9 | 6.7 | admin 47.5, directions 9.9
/admin/customers | 140 | 0 | 30.5 | 22.1 | 34.8 | 12.7 | 12.6 | 20.0 | 12.8 | 8.9 | 6.7 | admin 31.2
creator pages | 134 | 0 | 0.2 | - | - | 10.7 | 0 | 0 | 0 | 0 | 0 | directions 12-13
motion: 0 and no chart library on any of these. Biggest single files: react-dom 63.7, zod core schemas 9.8, tokens.ts 8.5-9.1, lou-ferreira.jpg data-URL module 8.5, simple-icons 9.3.
Lazy JS: /de 222.6 = directions 80 + zod 45 + locales 39 + assets 22 + rest (the Playground's idle preload of try-phone, playground.tsx:376). signup/login/app/admin 78 = supabase-js 45.3 + realtime 15.1 + account 8 + next 6.
Import chains (67 'use client' files reach zod statically): 56 via @linkyo/blocks schema.ts (editor-screen -> @blocks/index -> schema -> zod; settings-screen -> app/import.ts -> schema; media-kit sheets -> validate-kit -> schema); direct: signup-form, login-form, cancel-form, withdraw-form, admin creators/creator/team screens; moderation/report-form -> form.ts (that is /melden); ai/request.ts; orders/briefing-rules.ts.
Realtime: only lib/supabase/browser.ts -(import())-> browser-client.ts -> @supabase/ssr -> supabase-js -> realtime-js.

## 3. CSS at 390 px (CDP rule usage), raw KB used/total
Same 2 files on all site and dashboard routes: 264 raw / 41.3 gz / 31.2 br. Creator pages: 4 files, 308 / 49.3 / 38.4.
route: mk, poster, lb, rest, used%: /de 3.7/10.7, 0/6.8, 0/3.0, 38.5/236.6, 16% | /preise 12% | /templates 14% | /signup, /login 8% | /melden 10% | /app 11% (mk 0) | editor 10% | design 13% (poster 0.7) | media-kit, settings 11% | admin 10%, customers 9%
ronja 0/10.7, 0.6/8.0, 0/3.0, 29.5/277.3, 10% | /u 7% | chilimassage 0, 1.2/8.0, 0, 55.7/277.3, 19%

## 4. Main thread, real build. Lighthouse 13 mobile, simulated throttling, median of 5
/de TBT 417 ms (295-524), FCP 1367, LCP 3640, TTI 7830, score 0.77 (target TBT <= 300) | /de/signup TBT 332 (235-382), LCP 1214, 0.92 | /de/app TBT 342 (288-531), LCP 1514, 0.92
Long tasks /de: 305@9068 1q5olp1h.js, 238@5360 0hkvt.js, 161 document, 117 unattributed, 117 0hkvt.js.
Causes (CPU profile, 4x CPU, median run of 5; TBT there /de 754, signup 383, app ~0):
/de: 382 ms module instantiation (Turbopack instantiateModule 204, zod core) from features/marketing/hero-deck.tsx:319 | 201 module instantiation 153 | 147 React commit, marketing/picture.tsx | 115 browser "(program)" | 100 intl-messageformat resolveLocale 72, hero-deck.tsx:70
/signup: 247 instantiateModule 125 + resolveLocale 52, auth/shared.tsx:76, signup-form.tsx:130 | 197 instantiateModule 116 | 89 supabase chunk via lib/supabase/browser.ts:21
/app: 326 React render 96, app/use-scrolled.ts:27 46, admin/live.ts:182 | 163 instantiateModule 97 | 97 supabase instantiation, errors/gated-route-check.tsx:16 | 83 app/bookings/panes.ts:18
(Line numbers from source maps of minified code: the neighbourhood.)

## 5. Savings, tried in a checkout and restored (real build, gz KB)
a+b) hand-written e-mail check in the 4 forms + realtime-js aliased to a stub: /signup html JS 340.6->249.5 (-91), lazy -17; /login 309.4->218.4 (-91), lazy -17; /app lazy -17; /melden unchanged (its zod comes via moderation/form.ts).
c+d) prefetch={false} on header logo and header sign-up + no idle preload in playground.tsx: /de all JS in 5 s 548.7->262.1 (meets <= 300), requests 64->45, RSC prefetches 6->0; html JS unchanged. Lighthouse /de TBT 417->132 ms (75-190), LCP 3640->3746 (noise), TTI 7830->4505, score 0.77->0.86. Of the 287 KB, ~223 is the preload, ~63 prefetch. Trade-off: the phone's code then loads only within one screen of the Playground. Removing only prefetches leaves 485 KB.
Not tried, estimates: zod/mini (or no locales) in blocks and the rest: ~75-85 on editor/design/media-kit/settings/melden (all 84.5 is zod+locales; mini keeps a few KB). Locales alone are 39.2. supabase only on the server for signup/login: the whole lazy 78 goes, html unchanged. So /signup after zod is still ~250 against a target of 200: next candidates tokens 12.7, account 12.4, tw-merge 8.9, lucide 8.9, previews 6.6, blocks 6.1; next+react alone is 143. /app/editor 517.5-84.5 = ~433, still over 420; its 30.7 of image data-URL modules would take it to ~402 (same ~31 on /app, design, media-kit, settings, templates, ~35 admin).
CSS split: removing all mk/poster/lb rules saves only 3.3 br on the site sheet (31.2->27.9) and 3.5 on creator (38.4->34.9); <= 20 br on creator routes needs the utility sheet itself scoped by @source (rest is 237-277 raw with ~10% used). Not tried.

## Trials of 2026-12-23, 16:10 UTC (session A, commit c22b5eb2, build with real accounts, first-load script, gz)

**1. zod** (signup, melden, editor, settings, design, media-kit; today 340.6, 306.4, 518.8, 479.5, 468.6, 492.0; zod is 84.5 of each)
- a) alias `../locales/index.js` to English only: -36.9 (303.7, 269.5, 481.9, 442.6, 431.7, 455.1). Rests on a relative alias string.
- b) `import * as z from "zod"` instead of `import { z }` (53 files, one line each): **-50.8** (289.8, 255.5, 468.0, 428.7, 417.8, 441.2). Nothing breaks: types, blocks 636/636, lint, English messages still there.
- c) zod/mini: -64.3 (276.3, 242.0, 454.5, 415.3, 404.3, 427.7). 602 calls in 15 files, hand fixes, no default messages: not worth 13.5 KB more.
- Would do b at once, everywhere; then the hand-written e-mail check in the four public forms (sign-up 249.5 in an earlier trial).

**2. Pictures** are not pictures: one registry object per image `{src,width,height,blurDataURL}`; blur strings from static imports, about 900 characters each. `/app` and `/templates`: 287 objects, 21.6 KB gz (blur alone 16.1); `/admin` 25.1.
`resolveMedia` (`features/directions/shared/media.ts`) spreads exampleMedia, starMedia, previewMedia, clipStills; reached from `app/shell.tsx`, `app/editor-screen.tsx`, `admin/overview`, `admin/queues` (-> poster/live -> creator-kit -> media), `gallery-card`. Without the four spreads -26 to -27 on `/app`, `/templates`, `/admin`. First screens of `/app` and `/admin` ask for no registry picture; `/templates` for 32, all needed.

**3. CSS for creator pages** (own sheet with `@import "tailwindcss" source(none)` and narrow `@source`)
- today main sheet 39.9 gz / 29.9 br, all creator CSS 38.4 br. Folder list without `features/creator`, `features/documents`: 27.9 br but 22 classes missing (desktop QR, link-button, paused page, legal, not-found, miniature). Every file the routes import: 26.9 br, 0 missing, pictures identical at 390 and 1440 (ronja, /u, chili in pairs).
- First paint (150 ms, 1.6 Mbit/s, 4x CPU, median of 5): ronja 1456 -> 1176 ms, chili 1540 -> 1336.
- **Catch 1:** `/u` with its own layout sheet still loaded the whole `globals.css`, most likely through `app/global-error.tsx`; without splitting that, `/u` gains nothing. **Catch 2:** `/[locale]/p` stands under `[locale]/layout`, which imports `globals.css`: it needs a root layout of its own to gain. **Catch 3:** hover, open sheets and run-time classes were not compared.
- The rest: 7.1 KB br is the second creator sheet (creator-motion.css), 1.3 fonts. 20 KB is not reached by the sheet alone.
- Use folders (add `features/creator`, `features/documents`, `app/u`, `app/[locale]/p`) and a test that fails when a creator route imports a file outside them.
