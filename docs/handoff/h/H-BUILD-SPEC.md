# H2.1 + H3.1 + H3.3: build contract ("Before the bookings flag")

Phase of `docs/PROGRAMME.md:1208-1249`. This one file replaces `spec-mfa.md`, `spec-errors.md` and `spec-system.md`: where
they differ from it, it wins. Read against branch `claude/busy-darwin-5ybtm0` at `c70ce586` (B7 nearly done). Line
numbers were taken at `443d3868` and may have moved by a few lines: go by the names.

Everything below lies in `/tmp/claude-0/s/479666850261/scratchpad/h/` (written `H/` from here on).

**Ready files.** They are part of the contract; copy them, then change only what this file or a failing test asks for.

| File | What | How far it was checked |
|---|---|---|
| `H/sql/20261224100000_team_mfa.sql`, `H/sql/20261224110000_client_errors.sql`, `H/sql/20261224120000_system_state.sql` | the three migrations (also in Appendix A) | applied on top of all 26 repo migrations in an in-memory Postgres (PGlite with stand-ins for `auth`, `storage`, `vault`, `cron`, `net`); the 18 older pgTAP files give the same results before and after, but for the cron list in `ai.test.sql`; the headers' rollbacks bring back exactly the old functions, columns, rights, policies and jobs |
| `H/sql/tests/team_mfa.test.sql` (211 tests), `client_errors.test.sql` (76), `system_state.test.sql` (43) | the pgTAP files | all green in the same database. **Not** run on the local Supabase stack: that is B1's first job (there, `auth`, `cron` and `net` are the real ones) |
| `H/words/{de,en,ar}.json` | every new word, nested as in `messages/*.json` | same keys in all three, every ICU message formatted with 0, 1, 2, 5, 11 and 100, Arabic Latin runs in `<bdi>` |
| `H/code/client-error/*` | scrubber, shape, reporter, island, receiver | compiled and linted against a copy of the repo's sources: the only two errors are the names of the new functions, which come with `pnpm db:types`; scrubber run on 59 vectors and 600,000 random strings |
| `H/code/system/{route,server}.ts` | the System card's route and site facts | compiled and linted the same way |

Nothing was built, and none of the repository's own tests ran on the new code. A number marked "estimate" must be measured.

---

## 0. Shared rules

1. **Nobody is locked out.** After the migrations nobody's access differs. `mfa_required` is off; it refuses to go on until
   every member has the second step; off and reset work from the SQL editor without any factor. While it is off, every
   step of the gate can be skipped.
2. **Only the owner** touches the hosted Supabase project, secrets, Vercel variables, accounts, `NEXT_PUBLIC_BOOKINGS` and
   legal texts. The builders work on the local stack. Legal drafts carry `[vom Anwalt zu prüfen]` (`REVIEW.check`) and
   show on no live page. Never Chili's files.
3. **Production runs ahead of its database** (it has migrations 1–13 of the go-live list). Every piece works while its
   migration is missing: `missingInDatabase()` (`lib/supabase/missing.ts`) or a missing key in an answer.
4. **Migrations** are append-only, newer than `20261223100000`, with header (New / Changed / Tests / Hosted / Rollback) and a
   precondition block; functions `security definer set search_path = ''`, exact revokes and grants; a changed function is
   copied whole from its newest file. RLS on every table. The cron list in `ai.test.sql` grows by one job.
5. **The team console is teal and light:** never `data-console` under `features/admin/**`. No `<select`, `<details`, `<summary`
   there, comments included (`console-controls.test.ts`). Tokens only, no shadows, no underlines, 44 px targets, 390 px
   first, de / en / ar with RTL, reduced motion, WCAG 2.2 AA.
6. **Register:** German "du" in the console and dashboard, "Sie" on the website and in the Datenschutz; Arabic masculine singular
   as in `admin.gate`; English "email". Arabic Latin names and figures in `<bdi>` (`t.rich(key, { bdi })`,
   `t.markup(key, { bdi: isolate })`, `features/admin/bidi.tsx`).
7. **Never log, store or send:** a TOTP key, an `otpauth://` address, a code, an error object, message or stack (only an error
   **code** may go into the server log), a variable's value or length.
8. **Local runs:** `flock /tmp/linkyo-db.lock` around every `db:*` command and every `@real` / `@global` run;
   `unset ANTHROPIC_BASE_URL PW_REUSE_SERVER`; `git checkout -- apps/web/next-env.d.ts` after a build; your own lane's ports;
   stop only servers you started. Commit by explicit path with the session's trailer.
9. **This phase starts after B7 is merged and green** (its migration, `connections`, both job routes). Look at B7's last commits
   before copying anything that names `booking-calendars`, `connections` or `calendar_stale_minutes`.

---

## 1. Migrations

| Order | File | Item | Setup entry | Go-live row |
|---|---|---|---|---|
| 1 | `supabase/migrations/20261224100000_team_mfa.sql` | H2.1 | 27 | 16 |
| 2 | `supabase/migrations/20261224110000_client_errors.sql` | H3.1 | 28 | 17 |
| 3 | `supabase/migrations/20261224120000_system_state.sql` | H3.3 | 29 | 18 |

If B7 or another lane adds a later file first, move all three behind it, in the same order (the version stands in the
file name, in the tests' first lines and in this contract's docs only). Number 3 reads the tables of the others but
does not need them.

**What each one adds or changes** (complete text in Appendix A):

- **team_mfa.** Tables `team_settings` (one row, `mfa_required`; select for `service_role` only) and `team_mail_proofs` (nobody);
  `team_members.mfa_factor_id`, `mfa_since`. New functions and who may call them:

  | Function | May be called by | Answers |
  |---|---|---|
  | `team_mfa_required()`, `team_mfa_session()`, `team_mfa_state(member uuid) jsonb`, `session_code_at()`, `team_mail_fresh()`, `require_step_up(always boolean default false)`, `team_mfa_clear(member uuid)` | nobody from outside | – |
  | `team_mfa_ok() boolean` | authenticated (a policy runs as the reader) | whether this session may use the team area |
  | `team_mfa_register(factor uuid)` | authenticated | `linkyo:forbidden`, `linkyo:mfaRequired` (42501); `linkyo:resetRequired`, `linkyo:mailCodeRequired` (P0001) |
  | `admin_reset_member_mfa(member uuid)` | authenticated (`team.manage` + step-up) | `linkyo:notFound` |
  | `team_mail_proof(member uuid, signed_in_session uuid) boolean` | service_role | true when kept |
  | `team_mfa_require(required boolean) jsonb`, `team_mfa_reset(member_email text)` | the database owner in the SQL editor only | `linkyo:notEnrolled: <addresses>`, `linkyo:notFound` |

  Changed, same signature and grants: `has_permission`, `require_permission`, `admin_me`, `admin_team`, and with a step-up right after
  `require_permission()`: `admin_add_member`, `admin_set_role`, `admin_remove_member`, `admin_delete_customer`, `admin_set_subscription`
  (only when it takes a running Pro away or cancels it), `admin_set_reward` (only when it takes Pro for life away), `admin_refund_order`,
  `admin_resolve_withdrawal`, `admin_resolve_cancellation`, `admin_pro_refund_target`, `admin_pro_subscription_target`. With the new reset
  that is **12**. The policy "team members see the team" asks for `team_mfa_ok()`.
  `admin_me()` gains `mfa: { required, ok, here, state, factor, mailFresh }`; `admin_team()` rows gain `mfa` (the state) and `mfaSince`.
- **client_errors.** Table `client_errors` (no policy); `client_error_record(report jsonb) text` and `client_errors_purge() integer` for
  `service_role`; `admin_client_errors(days integer default 7) jsonb` for authenticated with `team.manage`; cron job
  `linkyo-purge-client-errors`, `7 4 * * *`.
- **system_state.** `admin_system_state() jsonb` for authenticated: `team.manage` **and** the owner role. No table, no job.

`supabase/tests/ai.test.sql` (the cron list, ~:298): add `'linkyo-purge-client-errors'` between `'linkyo-event-feeds-sweep'` and
`'linkyo-purge-form-limits'`; "fourteen" → "fifteen". `supabase/config.toml:321-323`: `[auth.mfa.totp] enroll_enabled = true`,
`verify_enabled = true` (local only). `pnpm db:types` once, after all three.

---
## 2. H2.1: the team's second step

### 2.1 What Supabase does, and what it does not

Read in the source of Auth v2.197.0 (the local stack's) and auth-js 2.119.0.

- `aal`, `amr` (`[{method, timestamp}]`) and `session_id` are in every access token. An `amr` time is written at sign-in and at each
  factor check only; a refresh copies it. So a `totp` entry not older than 10 minutes means a code typed in the last 10 minutes.
- **Every link and every code of ours gives the same `amr` method `otp`:** the typed code (`/api/auth/verify`), the link in the e-mail
  (`/api/auth/confirm`) and the iPhone app's hand-off, whose link is made from a live session without anybody opening the
  mailbox. So `amr` cannot prove "the person has the mailbox". The database therefore keeps its own proof (2.2, point 3).
- Enrolling works at `aal1` while the account has no verified factor (a stolen password would do); afterwards only at `aal2`.
  Unverified factors are dropped after 300 s; friendly names are unique per account.
- Verifying raises the session to `aal2`, writes `auth.sessions.factor_id` and **ends every `aal1` session of the account**, the iPhone
  app's included. An `aal2` session may add or remove factors without a new code.
- `PUT /user` with a new e-mail on an account with a verified factor needs `aal2` (`insufficient_aal`), whatever our switch says.
- Deleting a factor does not end issued tokens (up to 1 h). A code is accepted again within its 30 s window (and one step of
  skew). Limit: 15 challenge/verify requests a minute per address.
- After a session was ended elsewhere, auth-js answers `AuthSessionMissingError` (or the code `session_not_found`).

### 2.2 The design

1. `team_settings.mfa_required` (off): the switch, written by the database owner only, through `team_mfa_require(true)`.
2. `team_members.mfa_factor_id`: the member's **registered** factor, one per member. Only a session raised by exactly that factor counts.
3. **Registering needs the mailbox:** the 6-digit code from the e-mail, typed in this very session in the last 60 minutes. Only
   `/api/auth/verify` records it (`team_mail_proof`), so a password, a link or the hand-off never counts.
4. Switch on: `has_permission()` is true only for a session of the registered factor; every team function, policy and route stands on it.
5. `require_step_up()`: a code typed in the last 10 minutes, in 12 functions. Nothing while the switch is off. B8 calls
   `require_step_up(true)`, always strict (ADR 0110 §15).
6. States of a member, one source (`team_mfa_state`): `none`, `registered`, `foreign` (a verified factor nobody registered), `lost`
   (registered, gone at Supabase). `foreign` with a fresh proof can be confirmed by its owner; `lost` needs a reset.
7. A lost phone: another owner resets it on the Team screen; the only owner runs one line in the SQL editor.

### 2.3 `features/admin/mfa/answers.ts` (B2, first commit of all: B3 and B4 import it)

```ts
/** What the database refuses for want of the second step (20261224100000_team_mfa.sql). */
export type MfaRefusal = "mfaRequired" | "stepUpRequired";
/** Reads `linkyo:mfaRequired` / `linkyo:stepUpRequired` out of a database error's message. */
export function mfaRefusal(error: { message?: string | undefined } | null | undefined): MfaRefusal | null;

export type MfaStep = "none" | "registered" | "foreign" | "lost";
export interface MfaState { required: boolean; ok: boolean; here: boolean; step: MfaStep; factor: string | null; mailFresh: boolean }
/** `admin_me().mfa` (`step` is its `state`); null while the migration is missing (no such key) or the answer is not readable. */
export function readMfa(me: unknown): MfaState | null;
/** Whether the member's session may use the team area: true on a database without the second step. */
export const mfaPassed = (me: unknown): boolean => readMfa(me)?.ok ?? true;
```

Pure, no import. `readMfa` null never opens anything the database would refuse. Tests: each step, missing key, `mfa: null`, wrong types,
an unknown state.

### 2.4 The proof (B2)

`features/account/server/auth.ts`, beside `recordSignIn`:

```ts
/**
 * Keeps that this person just typed the code from their mailbox (H2.1): a team member may then set up the second step in
 * this session. The database ignores everybody who is not on the team. Never throws: a database without the function
 * keeps nothing, and signing in goes on.
 */
export async function teamMailProof(service: Db, userId: string, sessionId: string | null): Promise<void> {
  if (!sessionId) return;
  const { error } = await service.rpc("team_mail_proof", { member: userId, signed_in_session: sessionId });
  if (error && !missingInDatabase(error)) console.error("team_mail_proof failed", error.code);
}
```

`app/api/auth/verify/route.ts`, on success, beside `recordSignIn` (one round trip for both):
`await Promise.all([recordSignIn(…), teamMailProof(service, data.user.id, sessionId)]);` with `const sessionId = sessionIdOf(…)`.
**Nowhere else:** not in `/api/auth/confirm`, `/api/auth/password`, `/api/auth/handoff*`. A test in `app/api/auth/verify/route.test.ts`: the call and
its arguments after a good code, none after a wrong one or a suspended account, a missing function changes nothing; and a
source test: `team_mail_proof` is named in `auth.ts` only and `teamMailProof(` called in `verify/route.ts` only.
(Someone who becomes a member while signed in has no proof yet: the gate sends them to sign in once more.)

### 2.5 The routes (B2)

Both refusals are HTTP 403 with their own word. In every mapper `mfaRefusal` stands **before** the "forbidden" / 42501 line.

| File | Change |
|---|---|
| `features/admin/billing.ts` | `"mfaRequired"`, `"stepUpRequired"` in `BillingError` and `ERRORS`; in `refusal()` after `missingFunction`: `const second = mfaRefusal(error); if (second) return { status: 403, error: second };` |
| `app/api/admin/contracts/[kind]/[id]/route.ts` | first line of `refusal(message)` |
| `app/api/admin/orders/[id]/refund/route.ts` | after `missingFunction` |
| `app/api/admin/orders/[id]/deliver/route.ts` | in the mapping; when the proposal row is not found, `admin_me()` first: `mfaPassed` false → 403 `mfaRequired`, else 404 as today |
| `app/api/admin/orders/[id]/ai/route.ts` | `admin_order` **before** `has_permission`, its `mfaRequired` mapped. An unknown order then answers 404 where a member without the right got 403: harmless, only members get that far |
| `app/api/admin/customers/[id]/delete/route.ts`, `…/status/route.ts` | `error: mfaRefusal(error) ?? <as today>` |
| `features/moderation/server/decide.ts`, `features/moderation/types.ts` | `"mfaRequired"` in `refusal` and `DecideError` (moderation has no step-up) |
| `app/api/admin/prepared/route.ts`, `app/api/prepared/route.ts` | the demo's team token only in the demo: `if (!supabaseEnabled && checkToken(…))`; the member's answer also needs `mfaPassed(data)` |

`logMoneyDone` runs after a passed step-up: unchanged. Tests: `answers.test.ts`; `billing.test.ts` both words; `api/prepared/route.test.ts`
(real accounts + token → 404, the token case moves to the demo); `api/admin/prepared/route.test.ts` (real accounts + token → 401,
`mfa.ok` false → 403, no `mfa` key → 200). The rest is covered by G2–G4.

### 2.6 The gate (B3)

`features/admin/live.ts`: `LiveTeam` "ready" gets `mfa: MfaState | null`; `LiveMember` gets `mfa?: MfaStep` and `mfaSince?: string | null` (absent keys while
the migration is missing). `mfa && !mfa.ok` → status "ready" with empty `members` and `activity`, no `admin_team` / `admin_activity` call (the
entry in the account menu stays). The customers store: `if (!mfaPassed(me.data)) return { ...NO_CUSTOMERS, ready: true, now: Date.now() };` before
`customerAccess()`; else the empty permissions read as an old database. `live.ts` imports only `answers.ts` (it is in `/app`'s bundle).

`features/admin/mfa/gate-step.ts` (pure):

```ts
export type GateStep = "open" | "setup" | "code" | "foreign" | "mail" | "lost";
export function gateStep(mfa: MfaState | null, skipped: boolean): GateStep {
  if (mfa === null || mfa.here || (!mfa.required && skipped)) return "open";
  if (mfa.step === "registered") return "code";
  if (mfa.step === "lost") return "lost";
  if (mfa.step === "none") return "setup"; // explains first; its button leads to "mail" when mailFresh is false
  return mfa.mailFresh ? "foreign" : "mail";
}
```

Test, as an invariant: for all five steps and both values of `mailFresh`, `required: false` + `skipped: true` is "open"; `required: true` is never
"open" without `here`.

`features/admin/session.tsx`, in `LiveTeamGate` after the "none" line: `const step = gateStep(team.mfa, skipped); if (step !== "open") return <MfaGate … />;`.
`skip.ts`: a module store in memory (`useSkipped(accountId)`, `skipForNow(accountId)`, `askAgain()`); another account or a full load asks again.
`GateCard` moves unchanged to `features/admin/gate-card.tsx`. `DemoGate` is untouched.

`features/admin/mfa/client.ts`:

```ts
export type CodeError = "wrong" | "tooMany" | "network" | "off" | "blocked" | "session" | "failed";
/** Pure, tested: an auth-js error as our word. */
export function codeError(error: { name?: string; code?: string; status?: number } | null): CodeError;
export async function startSetup(): Promise<{ ok: true; id: string; secret: string; uri: string; until: number } | { ok: false; error: CodeError }>;
export async function verifyCode(factorId: string, code: string): Promise<{ ok: true } | { ok: false; error: CodeError }>;
export async function register(factorId: string): Promise<{ ok: true } | { ok: false; error: "mail" | "reset" | "network" | "failed" }>;
```

- `codeError`: `AuthSessionMissingError` or `session_not_found` → `session`; `mfa_verification_failed` → `wrong`; `over_request_rate_limit` or 429 → `tooMany`;
  `mfa_totp_enroll_not_enabled`, `mfa_totp_verify_not_enabled` → `off`; `insufficient_aal`, `too_many_enrolled_mfa_factors` → `blocked`; no status →
  `network`; else `failed`.
- `session` in any card or the step-up dialog: `accountStore.logOut()` and the toast `errors.session`; `LiveGate` then goes to the sign-in.
- `startSetup`: `listFactors()`, `unenroll` every **unverified** totp factor, `enroll({ factorType: "totp", friendlyName: "Linkyo " + <random>, issuer: "Linkyo" })`;
  `until` = now + 5 min. `verifyCode`: `challengeAndVerify`, once more by itself on `mfa_ip_address_mismatch` or `mfa_challenge_expired`.
- Never `unenroll` a verified factor, never `getAuthenticatorAssuranceLevel()` (it can read a stale session): `admin_me()` is the truth.

`features/admin/mfa/gate.tsx`, one card per step on `GateCard`:

| Step | What the member sees and does |
|---|---|
| `setup` | An explanation with "Jetzt einrichten" (nothing is created by opening the console). `mailFresh` false → the `mail` card. Else: QR, the key as text with a copy button, the six boxes, "Einrichten"; after `until` "Neuen Code zeigen". Then `verifyCode`, `register`, `refreshLive()`; `register` answering `mail` → the `mail` card |
| `mail` | Says to type the 6-digit code, not to open the link; "Abmelden und neu anmelden" → `accountStore.logOut()`; the sign-in returns by `?next=` |
| `code` | The six boxes; "Handy verloren oder neu?" with `code.lostBody`, for owners also `code.lostOwner` |
| `foreign` | The six boxes for the factor nobody registered (`mfa.factor`), then `register`; `foreign.notMine`, for owners also `code.lostOwner` |
| `lost` | `lost.lead`, for owners also `code.lostOwner` |

**While `required` is false every one of the five cards has a way past** ("Später"; on `code` "Ohne Code weiter"): `skipForNow()`. Every card has
`NoAccess`'s two ways out (back to the dashboard, another account).

- Six boxes: `CodeField` from `features/account/auth/code-step.tsx`; it sends itself at six digits, once per code.
- QR: `features/admin/mfa/setup-qr.tsx`, `qrModules(uri)` from `lib/qr.ts` drawn as `features/app/share-qr.tsx` does, `role="img"` with a label,
  `next/dynamic` without SSR. Not `totp.qr_code` (foreign SVG), and do not import `share-qr.tsx`.
- The key: `dir="ltr"`, groups of four, `select-all`, in a `bg-canvas-muted` box; copying strips the spaces; a failed copy says `setup.copyFailed`.
- Focus goes to the first field, or the heading (`tabIndex={-1}`), when the card changes; errors through `CodeField`; `aria-busy` while checking.

### 2.7 The step-up (B3)

`features/admin/mfa/step-up.tsx`: `StepUpHost`, rendered once in `LiveTeamGate`, and

```ts
/** What an action answers when the member closed the code dialog, or the gate took over: say nothing more. */
export const STEP_UP_CANCELLED = "stepUpCancelled";
export function askStepUp(): Promise<boolean>;
/** Runs an action; if the database wants a fresh code, asks for it and runs the action once more. */
export async function withStepUp<T>(run: () => Promise<T>, refused: (answer: T) => MfaRefusal | null): Promise<T | typeof STEP_UP_CANCELLED>;
/** A call refused for want of the second step at all: the skip ends and the gate takes over. */
export async function backToGate(): Promise<void>; // askAgain(); await refreshLive();
```

`withStepUp`: no refusal → the answer; `mfaRequired` → `backToGate()`, then `STEP_UP_CANCELLED`; `stepUpRequired` → `askStepUp()`, refused → `STEP_UP_CANCELLED`,
else `run()` once more, whose answer counts (a second refusal is an error, never a loop). Running again is safe: the database refused before
it read or changed anything, and Stripe's idempotency keys stay the same.

The dialog is `ConfirmDialog` (`packages/ui/src/dialog.tsx`) with `destructive={false}`, `initialFocus="first-field"`, `CodeField` in a `<form>`; it stays open on
a wrong code (ignore `onOpenChange(false)` while a code is checked) and sits after the action's own dialog, which has closed by then.
Closing it: one neutral toast "Nichts geändert." The factor is `team.mfa.factor`.

**`STEP_UP_CANCELLED` is a truthy string: every `if (done)` on these actions must test `=== true` or for it first.**

| Where | Change |
|---|---|
| `features/admin/actions.ts` | `ok()` keeps the error and becomes `(run: () => PromiseLike<{ error }>) => Promise<boolean \| STEP_UP_CANCELLED>` through `withStepUp`, for **every** action that uses it (so each `mfaRequired` reaches the gate): `subscription`, `verified`, `note`, `blockIp`, `unblockIp`, `setRole`, `removeMember`, new `resetMember(email)` (`admin_reset_member_mfa`; on success for your own address `accountStore.logOut()`). `signOut`, `exported`, `addMember`, `remove` (reads the route's `error`), `refund`, `stripeSubscription` likewise |
| `features/admin/customer-status.ts` | `StatusAnswer` false side gets `error?: MfaRefusal`; `status()` goes through `withStepUp` |
| `customer-detail-screen.tsx` (`run`, `runBilling`, status, deletion), `customers-list-screen.tsx` (export), `security-screen.tsx`, `team-screen.tsx` (role, remove, add sheet) | no toast for `STEP_UP_CANCELLED`; the deletion's `router.push` only on `true` |
| `features/admin/orders/orders-data.ts` `post()` | 403 `stepUpRequired`: `askStepUp()`, then the same request once; cancelled or `mfaRequired` (after `backToGate()`) → `ApiError("stepUpCancelled", 403)`. Its reads: `mfaRequired` → `backToGate()` |
| `order-detail-screen.tsx`, `contracts-panel.tsx`, `proposal-editor-screen.tsx` | no toast for that code |
| `features/referrals/team.ts` | `done()` through `withStepUp` (`setReward` can ask); `rpcJson` reads: `mfaRequired` → `backToGate()` |
| `features/moderation/team.ts`, `features/admin/reports-screen.tsx` | `"mfaRequired"` in `KNOWN_ERRORS`; `decide` answers it → `backToGate()`, no toast; `rpc()` reads the same |

### 2.8 Team screen, log, settings (B3)

- `team-screen.tsx`, only when the member has `mfa` (migration there), a third line: `registered` "Zweiter Schritt seit {date}", `none` "Zweiter Schritt fehlt",
  `foreign` "Zweiter Schritt nicht bestätigt", `lost` "Zweiter Schritt nicht mehr verbunden". For `team.manage`, on **every state but `none`** and also
  for yourself: `IconButton` (`KeyRound`) → `ConfirmDialog` → `actions.resetMember(email)`; `mfaResetSelf` as the text for yourself.
- `types.ts` `ActivityEvent["action"]` and `ICONS` in `activity-screen.tsx`: `member.mfa`, `member.mfa_reset` (`KeyRound`), `team.mfa_on` (`ShieldCheck`),
  `team.mfa_off` (`ShieldOff`).
- `features/account/supabase-store.ts`, changing the e-mail: `insufficient_aal` → `{ ok: false, error: "secondStepFirst" }`; the word in
  `AuthError` (`features/account/types.ts`); the resend in `account-screen.tsx` alike.

### 2.9 Unit tests (B3)

`gate-step.test.ts` (invariant above); `codeError` (every code, `AuthSessionMissingError`); `withStepUp` (no refusal, cancelled, right after one code, second refusal,
`mfaRequired`); `skip` (another account asks again); a component test: `session` logs out; each card with `required: false` shows its way past and with
`required: true` does not; `live` with and without the `mfa` key makes the same calls as today / none.

---
## 3. H3.1: failure reports of the dashboard and the team console

### 3.1 The design

1. Off by default: build flag `NEXT_PUBLIC_ERROR_REPORTS`, exactly `"1"`. Production gets it only from the owner.
2. Only `/app` and `/admin` report. Creator pages, `/b`, `/termin`, the website, sign-up and checkout never do.
3. A small island in the two layouts listens; `instrumentation-client.ts` stays byte-identical (Next puts that file into **every** route, creator
   pages included).
4. What builds, scrubs and sends a report loads with `import()` after the first failure.
5. `POST /api/client-error` scrubs again and answers 204 whatever happened (429 past the limit, 404 without the flag).
6. One row per kind of failure and Berlin day with a counter; at most 200 kinds a day and 10,000 of a kind; 30 days.
7. The owner reads them on the Overview (`admin_client_errors`, `team.manage`). The Datenschutz section exists only with the flag.

Why the boundaries hand errors over themselves: in production Next gives no `window` event for an error a boundary caught. What stays
unseen: failures before the layout has hydrated, a report whose code cannot load, browsers with GPC or DNT.

### 3.2 What is sent

| Key | Holds | Limit |
|---|---|---|
| `k` | `screen` (crash inside the frame), `page` (`ErrorScreen`), `root` (`global-error`), `error`, `promise`, `chunk` (a file of ours did not load) | closed list |
| `n` | the error's name | `^[A-Z][A-Za-z]{0,39}$`, else `"Error"` |
| `m` | the message, scrubbed | 200 characters |
| `s` | at most 5 frames of our own chunks, `file.js:line:column` | 474 characters |
| `p` | the route's **pattern** (`/app/orders/:id`), never the address | closed list |
| `l` | `de`, `en`, `ar` | |
| `d` | Next's digest, when there is one | `^[\w-]{1,40}$` |

The server adds the Berlin day, the browser **family**, the device **class** and its release (7 hex digits). Never sent or stored: account, e-mail,
username, order id, address, query, referrer, IP, user agent.

### 3.3 The files (B2)

| Path under `apps/web/src/` | From |
|---|---|
| `features/errors/client-error/scrub.ts` | `H/code/client-error/scrub.ts` (Appendix B) |
| `features/errors/client-error/shape.ts` | `H/code/client-error/shape.ts` (its list equals the `page.tsx` folders at `c70ce586`) |
| `features/errors/client-error/report.ts` | `H/code/client-error/report.ts` (Appendix B) |
| `features/errors/client-error/island.tsx` | `H/code/client-error/island.tsx` |
| `features/errors/client-error/server/receive.ts` | `H/code/client-error/server/receive.ts` |
| `app/api/client-error/route.ts` | below |

Replace `ADR <n>` in the comments with the phase's number.

```ts
import { receive } from "@/features/errors/client-error/server/receive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Failure reports of the dashboard and the team area (ADR <n>). No cookie is read or set. */
export const POST = receive;
```

Exports the rest of the code relies on: `scrubText(raw: string): string`, `framesOf(stack: string): string`; `KINDS`, `ErrorKind`, `ClientErrorReport`, `NAME`,
`DIGEST`, `FRAMES`, `ROUTES`, `localeOf(pathname)`, `routeOf(pathname): string | null`; `buildReport(kind, error, pathname)`, `report(kind, error)`,
`reportEvent(event)`; `ClientErrorIsland()`; `MAX_BODY` 2048, `REPORT_LIMIT` (20 a minute and address), `parseReport(text)`,
`recordOf(report, userAgent, commit)`, `receive(request)`.

**The fetch** uses `keepalive`, `credentials: "omit"` and `referrerPolicy: "origin"`. Not `sendBeacon` (it sends the session cookie). Without the
referrer policy the site's own `strict-origin-when-cross-origin` would put the whole address, order id and query, into `Referer`.

**Answers of the route, in this order**

| Case | Status | Database asked |
|---|---|---|
| Flag off (production today) | 404, empty | no |
| 21st request of one address within a minute | 429, empty, `Retry-After`, `no-store` | no |
| Demo build | 204 | no |
| Foreign or missing origin, prefetch, bot, no user agent; `Sec-GPC: 1`, `DNT: 1` | 204 | no |
| Over 2,048 bytes, no JSON, array, unknown `k` or `p` | 204 | no |
| Function or table missing | 204, nothing logged | yes |
| Database error, unreachable, slower than 3 s | 204, one log line `client-error: not stored <code>` | yes |
| Stored, counted, capped, invalid | 204 | yes |

### 3.4 Scrubbing: the vectors (`scrub.test.ts`, one `it.each` row each)

Order matters: Postgres' DETAIL and browsers' unquoted echoes first, then quotes, URLs, e-mails, handles, hosts, IP addresses, paths, queries, tokens,
ids, numbers, and last every word that is not ASCII.

| In | Out |
|---|---|
| `Cannot read properties of undefined (reading 'map')` | `Cannot read properties of undefined (reading map)` |
| `Cannot read properties of undefined (reading 'mila')` | `Cannot read properties of undefined (reading <text>)` |
| `undefined is not an object (evaluating 'a.profile.displayName')` | `undefined is not an object (evaluating <text>)` |
| `Unexpected token 'H', "Hallo Mila"... is not valid JSON` | `Unexpected token <text>, <text>... is not valid JSON` |
| `Unexpected token 'H', "Hallo Mila Sommer, wie` | `Unexpected token <text>, <text>` |
| `Failed to load https://linkyo.app/de/app/orders/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f?email=mila@example.com#x now` | `Failed to load <url> now` |
| `Failed to load linkyo.app/mila?src=qr now` | `Failed to load <url> now` |
| `mila.sommer+x@example.co.uk is gone` | `<email> is gone` |
| `mila%40example.com is gone` | `<text> is gone` |
| `call +49 (0) 151 – 234 567 89 now` | `call <number> now` |
| `رقم ٠٥٠١٢٣٤٥٦٧ now` | `<text> <number> now` |
| `token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln bad` | `token <token> bad` |
| `row 3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f missing` | `row <token> missing` |
| `artist K8vZ9Tf0001 missing` | `artist <id> missing` |
| `user @mila.sommer missing` | `user <name> missing` |
| `saveFailed for Café Mündüng today` | `saveFailed for <text> today` |
| `order 20261223 and 12345 but 418` | `order <number> and <number> but 418` |
| `/de/mila/termin?day=2026-12-24 failed` | `<path> failed` |
| `GET (/api/bookings/mira) failed` | `GET (<path>) failed` |
| `Can't find variable: foo` | unchanged |
| `Failed to load chunk /_next/static/chunks/0a1b2c3d4e5f6071.js from module 12345` | `Failed to load chunk <path> from module <number>` |
| `name=mila&email=x` | `<query>` |
| `Intl.ListFormat broke for mila@example.com, @mila-sommer, +49 151 23456789, https://linkyo.app/mila?token=abc123 and "Mila Sommer"` | `Intl.ListFormat broke for <email>, <name> <number>, <url> and <text>` |
| `bookings: failed (Failing row contains (3f2a9c1e, Anna Sommer, anna@example.com, 2026-12-24).)` | `bookings: failed (<text>` |
| `bookings: failed (Key (username)=(mila) already exists.)` | `bookings: failed (<text>` |
| `bookings: conflict` | `bookings: conflict` |
| `bookings: limit (calendar_adds)` | `bookings: limit (calendar_adds)` |
| `Request to www.mila-sommer.de failed` | `Request to <url> failed` |
| `Request to mila-sommer.de failed` | `Request to <url> failed` |
| `Request to Mila-Sommer.photography failed` | `Request to <url> failed` |
| `Request to www.mila-sommer.wedding failed` | `Request to <url> failed` |
| `Request to müller.de failed` | `Request to <text> failed` |
| `refused 91.12.3.4 now` | `refused <ip> now` |
| `refused 91.12.3.4:8080 now` | `refused <ip> now` |
| `refused 2a02:8109:9a40::1 now` | `refused <ip> now` |
| `refused ::1 now` | `refused <ip> now` |
| `URL constructor: mila-sommer.de is not a valid URL.` | `<text> is not a valid URL.` |
| `URL constructor: Mila Sommer is not a valid URL.` | `<text> is not a valid URL.` |
| `Mila Sommer is not a valid URL.` | `<text> is not a valid URL.` |
| `Failed to execute 'querySelector' on 'Document': '#mila sommer' is not a valid selector.` | `<text> is not a valid selector.` |
| `Invalid regular expression: /Mila Sommer(/: Unterminated group` | `Invalid regular expression: <text>` |
| `Cannot convert Mila Sommer to a BigInt` | `Cannot convert <text> to a BigInt` |
| `Cannot convert undefined or null to object` | `Cannot convert undefined or null to object` |
| `Cannot read properties of undefined (reading 'at')` | `Cannot read properties of undefined (reading at)` |
| `e.map is not a function` | `e.map is not a function` |
| `e.at is not a function` | `e.at is not a function` |
| `t.items.at is not a function` | `t.items.at is not a function` |
| `e.info is not iterable` | `e.info is not iterable` |
| `Intl.ListFormat is not a constructor` | `Intl.ListFormat is not a constructor` |
| `window.app is not defined` | `window.app is not defined` |
| `Element.animate: something odd` | `Element.animate: something odd` |
| `at 12:34:56 it broke` | `at <ip> it broke` |
| `Minified React error #418; visit https://react.dev/errors/418?args[]=HTML for the full message` | `Minified React error #418; visit <url> for the full message` |
| `Failed to load chunk /_next/static/chunks/x.js from module 1` | `Failed to load chunk <path> from module 1` |
| `Loading chunk 123 failed. (error: https://linkyo.app/_next/static/chunks/x.js)` | `Loading chunk 123 failed. (error: <url>` |
| `upload to media failed: new row violates row-level security policy` | `upload to media failed: new row violates row-level security policy` |
| `Unable to preload CSS for /_next/static/chunks/x.css` | `Unable to preload CSS for <path>` |
| `NetworkError when attempting to fetch resource.` | `NetworkError when attempting to fetch resource.` |
| `The quota has been exceeded.` | `The quota has been exceeded.` |
| `Cannot destructure property 'name' of 'e.data' as it is undefined.` | `Cannot destructure property <text> of <text> as it is undefined.` |
| 400 letters in quotes, then words, with an e-mail address crossing character 500 | no part of the address remains |
| empty, blanks | empty |

Also: a `sb_secret_` key becomes `<token>`; scrubbing twice equals once and every result passes the table's message checks for 5,000 strings from a
seeded generator over ``ab1 @?=/.:'"%<>-_+()éش9,&#eyJ``; 100,000 characters take under 50 ms. `framesOf` on a stack with a `?dpl=` frame, a plain
frame, an extension frame and a Safari `foo@https://…` frame gives `0a1b2c.js:1:2345\nzz~9.js:12:7\n0a1b2c.js:1:99`.
Accepted: a clock time with seconds reads `<ip>` (`at 12:34:56 it broke`).

**What scrubbing cannot catch:** a plain ASCII word without quotes in a message our own code builds, `` new Error(`no page ${username}`) ``. So:

- `BookingsError` (`features/app/bookings/types.ts`) puts its detail into the message only when it is one of our own words, because
  `real-client.ts` passes Postgres' DETAIL there: `` super(`bookings: ${code}${detail && /^[A-Za-z_]+$/.test(detail) ? ` (${detail})` : ""}`) ``. The `detail` field stays as it is.
- `interpolated-errors.test.ts` lists every ``new …Error(`…${``, ``super(`…${`` and `new …Error(<not a string literal>)` in all folders `/app` and `/admin`
  load (`features/{app,app-mode,admin,account,referrals,moderation,share,search,creator,bookings,documents}`, `lib`, `packages/ui/src`,
  `packages/tokens/src`; tests, `server/` folders and files with `server-only` left out) by file and count. A new one fails until a person has looked at it. Found at
  `443d3868`, none with a person's words: `admin/orders/orders-data.ts` 10, `referrals/team.ts` 1, `moderation/team.ts` 1, `app/media-upload.ts` 1,
  `app/proposals/proposal-screen.tsx` 1, `app/bookings/{calendars-group.tsx 1, real-client.ts 3, types.ts 1}`, `app/images.ts` 1, `share/jpeg.ts` 1,
  `search/people-store.ts` 1, `account/supabase-store.ts` 2, `app-mode/store-bridge.ts` 1, `creator/public-page.ts` 2, `creator/jpeg-luma.ts` 1,
  `bookings/slots.ts` 1, `documents/print-tokens.ts` 1, `documents/font/ttf.ts` 1, `documents/pdf/*`, `lib/ics.ts` 3, `lib/time/zoned-core.ts` 1,
  `lib/time/zoned.ts` 1, `lib/rate-limit.ts` 1, `packages/tokens/src/creator/color.ts` 1, `packages/ui/src/lib/days.ts` 3. Count again when writing the test.

### 3.5 The island and the crash screens (B2)

- `app/[locale]/app/layout.tsx`: after `<GatedRouteCheck area="app" />`, `{errorReportsEnabled ? <ClientErrorIsland /> : null}`; `app/[locale]/admin/layout.tsx` the same.
- `app/[locale]/app/(shell)/error.tsx` stays eager and looks the same; takes `{ error, reset }`, plus

  ```tsx
  // The boundary keeps the error to itself: hand it to the layout's island (features/errors/client-error).
  useEffect(() => { dispatchEvent(new ErrorEvent("linkyo:crash", { error })); }, [error]);
  ```
- `app/[locale]/admin/(shell)/error.tsx` passes `error` on; `ShellError({ error, retry })` in `features/errors/shell-screens.tsx` has the same effect.
- `features/errors/error-screen.tsx` (`ErrorScreen`: `/app/build`, `/app/welcome`, `app/[locale]/error.tsx`, where the island is gone):

  ```tsx
  useEffect(() => {
    if (!errorReportsEnabled || area === "site") return;
    import("./client-error/report").then((module) => { module.report("page", error); }).catch(() => undefined);
  }, [area, error]);
  ```
- `app/global-error.tsx`: `GlobalError({ error, retry })`, `error` into both screens; `PlainScreen` ignores `error?: unknown`;
  `features/errors/global-error-screen.tsx`:

  ```tsx
  useEffect(() => {
    // Only the dashboard and the team area report. Checked before the import, so no other page loads anything more.
    if (!errorReportsEnabled || !/^\/(?:(?:de|en|ar)\/)?(?:app|admin)(?:\/|$)/.test(location.pathname)) return;
    import("./client-error/report").then((module) => { module.report("root", error); }).catch(() => undefined);
  }, [error]);
  ```
- `app/b/[key]/error.tsx`, checkout, website, sign-up: unchanged.

### 3.6 The flag (B2; `ci.yml` is B5's)

`lib/flags.ts`:

```ts
/**
 * Failure reports of the dashboard and the team area (ADR <n>): only for exactly "1". Off: no listener, no report,
 * POST /api/client-error does not exist (404) and the Datenschutz does not mention them. Production gets it through the
 * owner's step, after the migration is applied and the Datenschutz passage approved. With the flag and no real accounts
 * (the demo) the listeners stand, but nothing is sent.
 */
export function readErrorReports(value: string | undefined): boolean {
  return value === "1";
}
export const errorReportsEnabled: boolean = readErrorReports(process.env.NEXT_PUBLIC_ERROR_REPORTS);
```

`.env.example`; `turbo.json` `tasks.build.env`; `FORCED` in `apps/web/scripts/check-production-shape-forced.mjs`; in `ci.yml` at job level in `quality`, `e2e`, `e2e-bookings`,
`real-e2e`, `real-e2e-bookings`, never in `production-shape`. Local gates export `NEXT_PUBLIC_ERROR_REPORTS=1` before the build and Playwright.
`build-production-shape.mjs` drops every `NEXT_PUBLIC_*` flag already.

### 3.7 Budgets (B2)

- `/[locale]/app` holds 339,228 B with 51 B free (demo) and 30 B free (production shape). Estimates: crash event +39, island +229, `error` through
  `global-error` +7; paid by making the dashboard's `ShellNotFound` lazy (454 B out, 137 in): net about −42 B. New `features/errors/lazy-shell.tsx`:

  ```tsx
  "use client";

  import dynamic from "next/dynamic";

  /** The dashboard's "not found" inside its frame, loaded when it is shown: a segment's not-found file comes with every route below it (ADR 0008). */
  export const ShellNotFound = dynamic(() => import("./shell-screens").then((module) => module.ShellNotFound));
  ```

  used by `app/[locale]/app/(shell)/not-found.tsx` only. The crash screen stays eager: it must show when files do not load.
- Measure with `check-route-budgets.mjs --json` on the demo build and the real build (flag on) and the production shape (flag off). Over? In this order: fold the
  island into `features/app/install/service-worker-island.tsx`; drop `error` from `global-error.tsx`; last, a raise of at most 300 B, in this phase's ADR
  and as a dated note in ADR 0110 §24. `PAGE_CODE_RATCHETS` (`/u/[username]` 19 B free, `/[locale]/p/[slug]` 56 B free) are never raised: over there, drop
  `error` from `global-error.tsx` at once.
- Two new rows, computed inside `readRoutes()` / `summarize()` over **all** first-load files, the framework's included: routes outside `/[locale]/app` and
  `/[locale]/admin` whose first load contains `linkyo:crash` (budget 0, `count: true`); routes, all of them, whose first load contains
  `/api/client-error` (budget 0). Cases in `lib/route-budgets.test.ts`, types in `check-route-budgets.d.mts`.

### 3.8 The Datenschutz draft (B2; on no page until the owner turns the flag on)

`features/legal/options.ts`: `errorReports?: boolean`; `legalOptions()` adds `errorReports: errorReportsEnabled && supabaseEnabled`. `features/legal/texts.ts`: after the second
paragraph of "Konten und Datenbank", before `h2("E-Mails")`: `...(options.errorReports === true ? fehlerberichte() : []),`.

```ts
/**
 * The failure reports of the dashboard and the team area (ADR <n>), as the code does it. Part of the privacy statement
 * only while they are on (NEXT_PUBLIC_ERROR_REPORTS with real accounts). Keep in step with features/errors/client-error
 * (shape.ts, scrub.ts, server/receive.ts) and the client_errors migration.
 */
function fehlerberichte(): LegalBlock[] {
  return [
    h2("Fehlerberichte aus dem Dashboard", "fehlerberichte"),
    p(
      "Stürzt im Dashboard oder im Teambereich etwas ab, sendet Ihr Browser einen kurzen Fehlerbericht an unseren eigenen Server, damit wir den Fehler finden und beheben können. " +
        "Creator-Seiten und Buchungsseiten senden keine Fehlerberichte.",
    ),
    p("Ein Fehlerbericht enthält:"),
    list(
      "die Art des Fehlers und die technische Fehlermeldung; E-Mail-Adressen, Telefonnummern, IP-Adressen, Kennungen, Internetadressen und Texte in Anführungszeichen, die unser Programm darin erkennt, ersetzt es vor dem Senden und noch einmal vor dem Speichern durch Platzhalter;",
      "die Stelle in unserem Programm (Dateiname und Zeile), die Programmversion und, wenn vorhanden, die Fehlernummer;",
      "den Bereich des Dashboards, zum Beispiel die Einstellungen, nie die vollständige Adresse;",
      "die Sprache der Seite, den Namen des Browsers ohne Version und die Geräteart (Smartphone, Tablet oder Computer);",
      "den Zeitpunkt, zu dem der Fehler an einem Tag zum ersten und zum letzten Mal auftrat.",
    ),
    p(
      "Ihr Konto, Ihre IP-Adresse und die vollständige Browserangabe speichern wir dabei nicht; die IP-Adresse nutzen wir nur kurz im Arbeitsspeicher des Servers, um Missbrauch zu begrenzen. " +
        "Gleiche Fehler eines Tages zählen wir zusammen. Wir setzen dafür keine Cookies und speichern nichts auf Ihrem Gerät. Nach 30 Tagen löschen wir die Berichte.",
    ),
    p(
      "Rechtsgrundlage ist unser berechtigtes Interesse an einem fehlerfreien Dashboard (Art. 6 Abs. 1 lit. f DSGVO). " +
        "Sie können dieser Verarbeitung jederzeit widersprechen (Art. 21 DSGVO), am einfachsten, indem Sie „Do Not Track“ oder „Global Privacy Control“ in Ihrem Browser einschalten: " +
        `Dann sendet er keine Fehlerberichte. ${REVIEW.check}`,
    ),
  ];
}
```

"Speicherdauer": directly after `"Anmeldeprotokolle: 30 Tage."`: `...(errorReports ? ["Fehlerberichte aus dem Dashboard: 30 Tage."] : []),` (not lower: `texts.test.ts` reads
`items.at(-2)`). `features/legal/live-guard.ts` `every` gains `errorReports: true`; the launch guard's count stays (`REVIEW.check` is in its set already).

### 3.9 The owner's panel (B4)

`features/admin/client-errors.tsx`: `<ClientErrors />`, a `Panel` with `id="client-errors-title"`, the last child of `<Screen>` on the Overview; the System card's `clientErrors.fix`
names it. `features/admin/client-errors-answer.ts`: `parseClientErrors(json): ClientErrorsAnswer | null` (pure; drops rows it cannot read):

```ts
export interface ClientErrorRow {
  kind: ErrorKind; route: string; name: string; message: string; stack: string; digest: string | null; release: string | null;
  locale: "de" | "en" | "ar"; browsers: string[]; devices: string[]; hits: number; firstAt: string; lastAt: string;
}
export interface ClientErrorsAnswer { today: { kinds: number; hits: number; capped: boolean }; total: { kinds: number; hits: number }; rows: ClientErrorRow[] }
```

- Nothing at all when `role !== "owner"`, in the demo, without the flag, while loading, and when the call fails or the function is missing.
- `browserSupabase().rpc("admin_client_errors", { days: 7 })` once when mounted; `mfaRequired` → `backToGate()`.
- Title, lead, summary (`today.hits`, `total.hits`), the "capped" line, then the ten latest kinds as a `<ul>`: kind in words and the route; the message in
  `<code dir="ltr" className="break-words">`; a caption with count, `timeAgo`, release, browsers; with frames a `Button variant="ghost" size="sm"` with
  `aria-expanded`, `aria-controls` and a name of its own (`aria-labelledby` of button and row), opening
  `<pre dir="ltr" tabIndex={0} role="region" aria-label={t("details")}>` that scrolls sideways itself. Then `more`. No `details` / `summary` elements.
- Every string from the database is text, never markup. Route, release and browser names in `<bdi dir="ltr">`.

### 3.10 Tests (B1 the SQL, B2 the rest, B4 the panel)

- `scrub.test.ts` (3.4); `shape.test.ts`: `ROUTES` equals the `page.tsx` folders, `routeOf` (`/de/app/` → `/app`, `/app/orders/abc` → `/app/orders/:id`, `/de/admin/creators/mila/x` → `/admin/*`,
  null for `/apple`, `/de`, `/de/p/mila`, `/mila`, `/b/x`), every pattern passes the SQL route expression read from the migration file.
- `report.test.ts`: the exact JSON; every kind; null for `AbortError`, a `NEXT_` digest, "ResizeObserver loop…", "Script error.", `null`, `{}`, an extension's stack, an address outside;
  same failure once; the sixth not sent; nothing with GPC, DNT, offline, flag off, no accounts; **`credentials: "omit"`, `keepalive: true`, `referrerPolicy: "origin"`**; a rejected fetch
  leaves no unhandled rejection.
- `server/receive.test.ts`: every row of 3.3's table with status, empty body, `no-store`, no `Set-Cookie`, database asked or not; scrubbed again; 20 pass, the 21st 429
  with `Retry-After: 60`, another address passes; the log never holds text from the body; names and classes equal the migration's checks. (No row in `api/limits.test.ts`:
  its loop reads a JSON body.)
- `island.test.ts`: both layouts render it behind the flag and before their gate; no other file imports it; `instrumentation-client.ts` equals its text of today; only `island.tsx`,
  `error-screen.tsx`, `global-error-screen.tsx` name `client-error/report`, inside `import()`; nothing under `features/creator`, `features/directions`, `features/bookings`,
  `app/b` imports `features/errors/client-error`.
- `lib/flags.test.ts` (on only for `"1"`; named in `.env.example`, `turbo.json`, the CI jobs of 3.6, not in `production-shape`); `legal/texts.test.ts` (`legalOptions()` gains `errorReports: false`; with it the
  section and the retention item in place, without it the document equals today's); `live-guard.test.ts` (`errorReports: true`, same number of markers); `BookingsError` with a
  Postgres DETAIL keeps `detail` and leaves it out of the message.
- `client-errors.test.tsx`: normal, none, capped, 11 kinds; nothing for a non-owner, null, the demo; `<b>` in a message stays text.

---
## 4. H3.3: the owner's System card

### 4.1 Rules of its own

- It only reads, never gates: a failing card leaves the rest of the Overview as it is. Owners only, by the database.
- Neither the function nor the route answers an id, a name, an address, a URL, an error text, a variable's value or its length.
- Without `admin_system_state()` the owner sees the environment part and one line that the migration is missing. That is a **recorded exception** to
  the programme's rule that nothing unfinished shows: it is for the owner alone and names the step that is his.

### 4.2 The route and the site facts (B4)

`app/api/admin/system/route.ts` = `H/code/system/route.ts`, `features/admin/system/server.ts` = `H/code/system/server.ts` (Appendix B). Why a route: `/admin`'s HTML is static and
the same for everybody, so page props would publish the facts; the route asks the database **as the member**.

| Case | Answer |
|---|---|
| No session / sign-in service out | 401 / 503 (`requireUser`) |
| Owner | 200 `{ ok: true, database, site }`, `no-store` |
| Owner without the second step | 403 `mfaRequired`: the card calls `backToGate()` |
| Anybody else | 403 `forbidden`, no `site` |
| Function missing, `has_permission('team.manage')` true / false / failing | 200 `database: "missing"` / 403 / 502 |
| Any other error, null, an array | 502 `database`, no message |

`capture` on Vercel is `broken`: that sender refuses every e-mail there (`features/email/capture-sender.ts:31`).

### 4.3 The client's types and thresholds (B4), `features/admin/system/state.ts`

Pure: no React, no `Date.now()`. `readSystem(json)` checks every field; a part of a wrong shape becomes null ("Unbekannt"); a missing `at`, `has` or `site` makes the whole
answer null ("could not be loaded"). All ages are `at` minus the time: the database's clock on both sides.

```ts
export interface SystemSite {
  serverKey: boolean; email: "sending" | "test" | "off" | "broken"; bookingEmail: boolean; payments: PaymentsMode; statistics: boolean;
  bookings: boolean; reminders: boolean; publishing: boolean; tourDates: boolean; errorReports: boolean;
}
export interface MailCounts { sent: number; delivered: number; undeliverable: number; failed: number; expired: number; unknown: number }
export interface Heartbeat { job: string; lastRunAt: string | null; lastOkAt: string | null }
export interface CronJob { job: string; schedule: string; active: boolean; lastRunAt: string | null; lastOkAt: string | null; lastStatus: "succeeded" | "failed" | null }
export interface SystemDatabase {
  at: string;
  has: Record<"reports" | "statistics" | "publishing" | "tourDates" | "bookings" | "calendars" | "clientErrors", boolean>;
  heartbeats: Heartbeat[] | null;
  outbox: { queued: number; due: number; oldestDueAt: string | null; retrying: number; maxAttempts: number; day: MailCounts; week: MailCounts } | null;
  calendars: { connected: number; stale: number; broken: number } | null;
  /** Sums of hits: Berlin's yesterday and today; the last seven Berlin days. */
  clientErrors: { sinceYesterday: number; week: number } | null;
  cron: CronJob[] | null;
}
export interface SystemAnswer { database: SystemDatabase | "missing"; site: SystemSite }

export type Level = "ok" | "look" | "act" | "idle" | "unknown";
export type SetupId = "reports" | "email" | "bookingEmail" | "payments" | "statistics" | "bookings" | "reminders" | "publishing" | "tourDates" | "errorReports";
export type ProblemId =
  | "schedulerDown" | "bookingsJobNever" | "bookingsJobFailing" | "bookingsJobNeverOk" | "bookingsJobStale" | "cronTick" | "calendarsJobNever" | "calendarsJobStale"
  | "bookingEmailOff" | "emailBroken" | "emailOff" | "emailTest" | "mailsRetrying" | "mailsWaiting" | "mailsFailed" | "parityMismatch" | "parityNever" | "parityLate"
  | "databaseOld" | "calendarsStale" | "reportsNoDatabase" | "reportsNoKey" | "switchNoDatabase" | "cronLate" | "clientErrors";
export interface Problem { id: ProblemId; level: "look" | "act"; count?: number; when?: string; jobs?: string[]; stale?: number; connected?: number; what?: SetupId }
export interface Judged {
  level: "ok" | "look" | "act";
  problems: Problem[]; // act first, then look, each in the order of ProblemId above
  tiles: { job: Level; mails: Level; cron: Level; errors: Level };
  setup: Record<SetupId, { level: Level; state: StateId }>;
  cron: (CronJob & { level: Level })[];
  /** Tasks that ran at least once: how many are fine, of how many. A daily task on its first day counts in neither. */
  cronFine: number; cronAll: number;
}

export const LIMITS = {
  bookingsJobMinutes: 15,     // booking_job_fresh('bookings', 15), REMINDERS_HEARTBEAT_MINUTES (a test holds them equal)
  calendarsLookMinutes: 30,   // calendar_stale_minutes: from here creators' free times may be wrong
  calendarsActMinutes: 45,    // three missed runs of the */15 job
  parityHours: 48,            // it runs once in 24 hours
  queueLookMinutes: 15,       // three runs of the */5 job
  queueActMinutes: 60,
  retryLookAttempts: 2,       // the provider refused twice: about 6 minutes
  retryActAttempts: 4,        // about 25 minutes (waits of 1, 5, 15, 60, 60 minutes, then it gives up)
  lostActCount: 5,
  lostActShare: 0.2,
  bouncedLookCount: 3,
  bouncedLookShare: 0.1,
  staleCalendars: 3,
  staleCalendarsShare: 0.5,
  clientErrors: 10,
  cronSlackMinutes: 10,
  cronDailyMinutes: 26 * 60,
} as const;
```

`everyMinutes(schedule)`: `* * * * *` → 1; `*/N * * * *` → N; `M * * * *` → 60; `M H * * *` → 1440; anything else → null (never judged). Late: no `lastRunAt` younger than
`every < 1440 ? 2 * every + 10 : 26 * 60` minutes.

### 4.4 `judge()`: red, amber, green, grey

"Bookings on" = `site.bookings && has.bookings`. Rules read top down; the first that matches wins per row.

| Check | act (red) | look (amber) | ok (green) | idle (grey) |
|---|---|---|---|---|
| **databaseOld** | | `database === "missing"`: this one line; every part that needs the database is `unknown` | | |
| **scheduler** | bookings on and the "look" case: `schedulerDown` | `cron` has tasks of 60 minutes or less and **no** task ever ran: `schedulerDown`; `cronTick` and `cronLate` are then left out | | `cron` null: `unknown`; `[]`: idle |
| **bookings job** (`bookings`) | bookings on and `lastOkAt` null or 15 min old or older. No row → `bookingsJobNever`; `lastRunAt` younger than 15 min → `bookingsJobFailing` (`bookingsJobNeverOk` when `lastOkAt` is null); else `bookingsJobStale` | | younger than 15 min, flag on or off | bookings off and not fresh. **Never amber or red while bookings are off** |
| **parity** (`bookings-parity`) | bookings on and a row with `lastOkAt` null or `< lastRunAt`: `parityMismatch` | bookings off with a mismatch; bookings on and the job fresh: no row → `parityNever`, `lastOkAt` older than 48 h → `parityLate` | else, with a row | bookings off, no row |
| **calendars job** (`booking-calendars`) | bookings on, `connected > 0`, `lastOkAt` null or ≥ 45 min: `calendarsJobNever` / `calendarsJobStale` | the same from 30 min | fresh | bookings off, no calendars, `connected === 0` |
| **stale calendars** | | bookings on, the calendars job fresh, `stale >= 3` and `stale >= connected / 2`: `calendarsStale` | | else (counts only, in the details: a creator's old address is not our fault) |
| **provider refuses** | bookings on, `retrying > 0` and `maxAttempts >= 4`: `mailsRetrying` (`count` = `retrying`) | from `maxAttempts >= 2` | else | bookings off |
| **backlog** | bookings on and `oldestDueAt` 60 min old or older: `mailsWaiting` (`count` = `due`) | from 15 min | nothing due for 15 min | bookings off |
| **lost** (`ours` = failed + expired + unknown of the day; `lost` = `ours` + undeliverable; `tried` = `ours` + sent) | bookings on, `lost >= 5` and `lost >= 0.2 × tried`: `mailsFailed` (`count` = `lost`) | bookings on and (`ours >= 1`, or undeliverable ≥ 3 and ≥ 0.1 × `tried`) | else | bookings off |
| **sender for bookings** | bookings on and not `bookingEmail`: `bookingEmailOff` | | `bookingEmail` | bookings off |
| **e-mail** | `broken`: `emailBroken`; `off` / `test` while bookings are on or payments are `live`: `emailOff` / `emailTest` | `off` / `test` while the report form takes reports or payments are `test` | `sending` | `off` / `test` and nothing needs it yet |
| **report form** | | `has.reports` false: `reportsNoDatabase`; else no `serverKey`: `reportsNoKey` | both there | |
| **scheduled tasks** | `linkyo-booking-tick` bad while bookings are on: `cronTick` | any other bad task: one `cronLate` for all, `jobs` = their labels, `count` | ran in time and succeeded | a daily task that never ran; a schedule we do not judge. **Neither counts in `cronAll`** |
| **browser errors** | never | `sinceYesterday >= 10`: `clientErrors` | fewer | `site.errorReports` false: grey, the value is the word "Aus", **never a green 0**; switched on and `clientErrors` null: `unknown` |
| **switches** (statistics, publishing, tour dates, bookings, error reports) | | on in the environment and its `has` false: `switchNoDatabase` with `{what}` | on and there | off |
| **payments** | | | `live`; `test` with the word "Test" | `off` |
| **reminders** | | | on and bookings on | else |
| **other heartbeats** | | | | shown with the raw name, never judged |

A task is *bad* when it is late, inactive, last `failed`, or never ran with an interval of 60 minutes or less.
While the bookings job is `act`, `mailsWaiting`, `mailsRetrying` and the parity lines are left out (the job is their cause). `tiles.mails` = the worst of retrying, backlog, lost, sender.
**Overall:** `act` if any, else `look` if any, else `ok`. Grey and "Unbekannt" never count, but `databaseOld` itself is `look`.
Two facts for the skill: a parity mismatch stays red up to 24 h after the repair (the next daily check clears it), and a bounce counts by the day the e-mail was sent, so one that
comes later shows in the seven days only.

### 4.5 Reading: `read.ts` (`"use client"`, `useSystem()`)

- `useLoad(read, "system")` from `features/admin/orders/load.tsx`. Demo → `sampleSystem(Date.now())`, **no request**. Real → `accessToken()`, then `fetch("/api/admin/system", { headers: { Authorization },
  cache: "no-store", signal: AbortSignal.timeout(10_000) })`; 403 `mfaRequired` → `backToGate()`; else not ok or `readSystem()` null → throws.
- On mount, on the button, every 60 s while the tab is visible, on return when the last answer is 60 s old. One read at a time. A failed refresh replaces the numbers with `LoadFailed`
  (an old green card would be a claim nobody can make). Nothing is kept in the browser; the hook unmounts with the card.

### 4.6 The card: `card.tsx`

`features/admin/overview-screen.tsx`: first child of `<Screen>`: `{role === "owner" ? <SystemCard /> : null}`; last child: `<ClientErrors />`. `role` is the role in view, so "Ansehen als" hides
both and stops their reads. Both stand outside `ready`.

```
Panel  title="System" id="system-title"  action=[IconButton refresh]
 ├ row      Badge(level, icon + word)            "Stand: 14:32"  <time>
 ├ dl       4 tiles   grid grid-cols-2 gap-3 lg:grid-cols-4
 ├ ul       problems (only when there are any)
 ├ Button   ghost sm, aria-expanded, aria-controls   "Alle Einzelheiten zeigen"
 ├ region   hidden until opened: Eingerichtet · Termine · Geplante Aufgaben
 ├ p        demo note (demo only)
 └ p.sr-only role="status"
```

- Test hooks: `<div data-system data-level={level}>`; tiles `data-system-check="bookings-job" | "booking-mails" | "cron" | "client-errors"` with `data-level`; problems `<li data-problem={id} data-level>`.
- Tiles, always four: `grid content-start gap-1 rounded-md p-3`; `dt` `text-caption`; value `text-title tabular-nums`; level with icon and word, allowed to wrap. Fill: ok, idle, unknown
  `bg-canvas-muted`; look `bg-warning-subtle`; act `bg-danger-subtle`. Text `text-fg` (`dt` `text-fg-secondary` on `canvas-muted`); only the icon is tinted (`text-success-strong`, …; idle
  `icons.unchanged`, unknown `icons.help`). Colour is never the only sign.
- Values: job `timeAgo(lastOkAt)` or `tiles.jobNever`; mails `tiles.mailsValue` (sent, 24 h), but with bookings off and `queued > 0` `tiles.mailsQueued` (after a switch-off
  queued e-mails stay where they are, and a rehearsed heartbeat may still be green); cron `tiles.cronValue` (`cronFine` of `cronAll`); errors the number, or `states.off`. Unknown "–".
- Problems: `<ul aria-label={t("problemsLabel")}>`; icon square as on the Overview, `what` `text-small font-medium`, `fix` `text-small text-fg-secondary`, an `sr-only` level word first, `min-w-0
  break-words`. No links.
- Details: `hidden`, not unmounted; closed on every visit. *Eingerichtet*: `dl`, order of `SetupId`. *Termine* (only when `has.bookings`): the three heartbeats and any other row, queued,
  due, retrying, calendars connected / stale / broken, and a `ChartTable` of the e-mails by result. *Geplante Aufgaben*: a `ChartTable` (label, raw name in `<bdi dir="ltr">`; state; last run).
  Both tables `defaultOpen` (they are inside something the person just opened).
- `StateId`: reports `on` / `missing` / `noKey`; email `sending` / `test` / `off` / `broken`; bookingEmail `set` / `unset`; payments `live` / `test` / `off`; switches `on` / `off` / `missing`; `unknown`.
- Announcing: one `sr-only` `role="status"`; after a press always `refreshed`; after an automatic refresh the summary only when the overall level changed.
- `{jobs}` = `Intl.ListFormat(locale, { type: "conjunction" })`; `{when}` = `timeAgo(…, Date.parse(at), locale)`, always after a colon; `{what}` = `setup.*`; `{time}` = the database's `at`
  in the reader's zone.
- 320 to 390 px: tiles 2 × 2, details one column, tables scroll in their frame, no sideways page scroll, also at 200 % text. 1024 px and up: four tiles in a row.

### 4.7 Demo: `sample.ts`

`sampleSystem(now)`: every task ran in time, heartbeats 2, 9 and 400 minutes old, 12 e-mails sent today (11 delivered) and 1 failed, 74 in the week, 2 due since 3 minutes, 7 calendars (1 stale), 3
browser errors, `errorReports: true`. `paymentsMode`, `bookingsEnabled`, `manualPublishingEnabled` as they are; the rest fixed. Without the bookings flag: no heartbeats, no queue, no e-mails, no
calendars; the card is green or grey. With it: amber with one line (`mailsFailed`, 1).

### 4.8 The heartbeat before the flag (B4, last, in a commit of its own, after B7 is merged)

**The gap.** O.7d and ADR 0110 §26 want a green "bookings" heartbeat *before* `NEXT_PUBLIC_BOOKINGS=1`, but both job routes are a 404 while the flag is off
(`app/api/maintenance/bookings/route.ts`, `…/booking-calendars/route.ts`), so no heartbeat can exist and `check-bookings-live` could never print "ready".

**The change.** Real accounts, flag off, and the caller holds `BOOKING_WORKER_SECRET` and only that one: 202, and the job *rehearses*.

- `lib/server/maintenance.ts`: `export function routeSecretAllowed(request: Request, name: RouteSecret): boolean`, the same digest comparison for that one secret; empty or unset is false.
- `features/bookings/server/rehearsal.ts` (new): `rehearseJob(job: "bookings" | "booking-calendars"): Promise<void>`. For `bookings`, ok = `bookingTransport()` is `tem` (or any while not on Vercel) and
  `bookingSecrets()` is not null; for `booking-calendars`, ok = the database answered. It calls `booking_heartbeat_beat(job, ok)` and logs `{ evt: "bookings_rehearsal", job, ok }`. No claim, no
  send, no poll, no reading of calendars, no parity.
- Both routes: `if (!bookingRoutesOn()) return supabaseEnabled && routeSecretAllowed(request, "BOOKING_WORKER_SECRET") ? rehearse() : absent();`.
- `MAINTENANCE_SECRET` and `CRON_SECRET` keep their 404 with the flag off (`e2e/production-shape.spec.ts:176`, `e2e/bookings-http-real.spec.ts:397` stay as they are). A visitor still sees no route.
- Tests (both `route.test.ts`): flag off + worker secret → 202, the real job never called, one beat; the other secrets → 404; the demo → 404; transport missing → a beat with `ok: false`.

If B7 is not merged when the rest is done, leave 4.8 out: the phase is complete without it, and B5 writes the other wording of O.7d (6.4).

### 4.9 Unit tests (B4)

`route.test.ts`: every row of 4.2, the 502 body without the message, `requireUser` called with `{ outage: "unavailable" }`. `server.test.ts`: e-mail unset / `console` → `off`, `capture` → `test`, `capture` with
`VERCEL` → `broken`, `tem` complete → `sending`, `tem` without `EMAIL_FROM` and `smtp` → `broken`; `bookingEmail`; `serverKey` for both names; `errorReports` only with real accounts; every variable a marker,
no marker in the JSON.

`state.test.ts`, one change per case from a base in which all is well:

1. base → ok, no problems, `cronFine === cronAll`; 2. job at 14:59 ok, at 15:00 `bookingsJobStale`; no row `Never`; run 2 min and ok 40 min `Failing`; run 2 min and ok null `NeverOk`;
3. **bookings off: the same rows give `idle`, never look or act**; a fresh row gives ok; 4. flag on, `has.bookings` false → one `switchNoDatabase`;
5. parity: equal ok; `lastOkAt < lastRunAt` act (bookings off: look); no row with the job fresh `parityNever`; 49 h `parityLate`; with the job stale only the job's line;
6. calendars 29, 30, 44, 45 min; `connected` 0; 3 of 6 stale look, 2 of 3 and 3 of 7 not; 7. backlog 14, 15, 59, 60 min; null ok;
8. **retrying: attempts 1 ok, 2 look, 4 act, with `due` 0**; 9. lost: 1 failed look; 1 undeliverable ok; 3 of 30 undeliverable look; 5 of 25 act; 5 of 26 look;
10. e-mail's four states × (nothing needs it, reports on, payments test, payments live, bookings on); 11. reports: no migration, no key, both;
12. tasks: late by a minute, just in time, inactive, failed; never ran with 5 and 60 minutes → look, daily → idle and in neither count; two bad → one line, `count` 2, two labels; the tick with
bookings on act, off look; **no task ever ran → exactly one line, `schedulerDown`**; 13. `everyMinutes` for every schedule in `supabase/migrations/*.sql`, `0 3 * * 1` → null;
14. browser errors 9 ok, 10 look, 10,000 look; `errorReports` false → idle whatever the number; on without its table → `switchNoDatabase`, tile unknown;
15. `"missing"` → look, one problem, tiles unknown, setup from the environment; 16. order and overall level; 17. `readSystem`: good, negative, fractional, bad date, unknown status, missing part,
extra key, extra heartbeat.

`words.test.ts`: same keys in three languages; every `linkyo-…` of `cron.schedule('…'` in the migrations that no later one unschedules has a label in `jobs`, and no other; every `ProblemId`, `SetupId`,
`StateId`, `Level` has its words. `sample.test.ts`: it survives `readSystem(JSON…)`; bookings off judges ok, on look.

---
## 5. Words

B5's first task: deep-merge `H/words/{de,en,ar}.json` into `apps/web/src/messages/{de,en,ar}.json` (new keys only; nothing existing changes) and add `"admin.mfa"` and
`"admin.clientErrors"` to `SCOPE` in `features/admin/arabic-bdi.test.ts`. From then on only B5 edits the message files; the others ask. The tables show the same words.
An Arabic reader checks the Arabic before publishing.

Reused: `auth.errors.tooManyAttempts` (`tooMany`), `admin.gate.network` (`network`), `admin.gate.backToApp`, `admin.gate.switchAccount`. `admin.activity.actions.*` uses the key form the file has today
(the dot of `member.mfa` as `_`; look at a neighbour). Variables, file names and command names are not translated.

### 5.1 `admin.mfa`: the gate and the step-up

| Key `admin.mfa.` | de | en | ar |
|---|---|---|---|
| `setup.title` | Zweiten Schritt einrichten | Set up your second step | إعداد الخطوة الثانية |
| `setup.lead` | Der Teambereich zeigt Daten von Kunden. Deshalb fragt er neben deiner E-Mail nach einem Code von deinem Handy. Das Einrichten dauert eine Minute. | The team area shows customer data. So besides your email it asks for a code from your phone. Setting it up takes a minute. | تعرض لوحة الفريق بيانات العملاء. لذلك تطلب، إلى جانب بريدك، رمزًا من هاتفك. يستغرق الإعداد دقيقة. |
| `setup.start` | Jetzt einrichten | Set it up now | الإعداد الآن |
| `setup.later` | Später | Later | لاحقًا |
| `setup.scan` | Öffne eine Authenticator-App auf deinem Handy und scanne diesen Code. | Open an authenticator app on your phone and scan this code. | افتح تطبيق مصادقة على هاتفك وامسح هذا الرمز. |
| `setup.qr` | QR-Code für deine Authenticator-App | QR code for your authenticator app | رمز <bdi>QR</bdi> لتطبيق المصادقة |
| `setup.key` | Kannst du nicht scannen? Gib diesen Schlüssel in die App ein: | Can't scan? Type this key into the app: | لا يمكنك المسح؟ أدخل هذا المفتاح في التطبيق: |
| `setup.copy` | Schlüssel kopieren | Copy key | نسخ المفتاح |
| `setup.copied` | Kopiert | Copied | تم النسخ |
| `setup.others` | Danach wirst du auf Geräten abgemeldet, auf denen du ohne diesen Code angemeldet bist. | After that you are signed out on devices where you signed in without this code. | بعدها يُسجَّل خروجك من الأجهزة التي دخلت منها دون هذا الرمز. |
| `setup.submit` | Einrichten | Set up | إعداد |
| `setup.expired` | Dieser Code zum Scannen ist abgelaufen. | This code to scan has expired. | انتهت صلاحية رمز المسح هذا. |
| `setup.again` | Neuen Code zeigen | Show a new code | إظهار رمز جديد |
| `setup.copyFailed` | Das Kopieren hat nicht geklappt. Du kannst den Schlüssel markieren. | Copying didn't work. You can select the key instead. | لم ينجح النسخ. يمكنك تحديد المفتاح يدويًا. |
| `code.label` | 6-stelliger Code aus der App | 6-digit code from the app | الرمز من التطبيق (<bdi>6</bdi> أرقام) |
| `code.title` | Gib deinen Code ein | Enter your code | أدخل رمزك |
| `code.lead` | Öffne deine Authenticator-App und nimm den Code für Linkyo. | Open your authenticator app and use the code for Linkyo. | افتح تطبيق المصادقة وخذ رمز <bdi>Linkyo</bdi>. |
| `code.submit` | Weiter | Continue | متابعة |
| `code.skip` | Ohne Code weiter | Continue without a code | المتابعة دون رمز |
| `code.lostTitle` | Handy verloren oder neu? | Lost your phone, or a new one? | فقدت هاتفك أو غيّرته؟ |
| `code.lostBody` | Bitte eine Inhaberin oder einen Inhaber, deinen zweiten Schritt unter „Team & Rechte“ zurückzusetzen. Danach richtest du ihn neu ein. | Ask an owner to reset your second step under “Team & roles”. Then you set it up again. | اطلب من أحد المالكين إعادة ضبط خطوتك الثانية من «الفريق والصلاحيات». بعدها تعدّها من جديد. |
| `code.lostOwner` | Gibt es außer dir niemanden mit dieser Rolle? Dann setzt du ihn in der Datenbank zurück. Wie das geht, steht in der Anleitung TEAM_MFA. | Is nobody else an owner? Then you reset it in the database. The guide TEAM_MFA says how. | ألا يوجد مالك غيرك؟ إذًا تعيد ضبطها في قاعدة البيانات. تجد الطريقة في الدليل <bdi>TEAM_MFA</bdi>. |
| `mail.title` | Bitte melde dich neu an | Please sign in again | يرجى تسجيل الدخول من جديد |
| `mail.lead` | Den zweiten Schritt richtest du kurz nach einer Anmeldung mit deiner E-Mail ein. Tippe dabei den 6-stelligen Code aus der E-Mail ein, statt auf den Link zu gehen. So kann es niemand anderes für dich tun. | You set up the second step shortly after signing in with your email. When you do, type in the 6-digit code from the email instead of opening the link. That way nobody else can do it for you. | تُعدّ الخطوة الثانية بعد وقت قصير من الدخول ببريدك. عند الدخول أدخل الرمز المكوّن من <bdi>6</bdi> أرقام من الرسالة بدل فتح الرابط. بذلك لا يستطيع أحد غيرك فعل ذلك. |
| `mail.submit` | Abmelden und neu anmelden | Sign out and sign in again | تسجيل الخروج ثم الدخول من جديد |
| `foreign.title` | Bestätige deinen zweiten Schritt | Confirm your second step | أكّد خطوتك الثانية |
| `foreign.lead` | Dein Konto hat einen zweiten Schritt, der noch nicht bestätigt ist. Hast du ihn gerade eingerichtet? Dann gib den Code aus der App ein. | Your account has a second step that isn't confirmed yet. Did you just set it up? Then enter the code from the app. | لحسابك خطوة ثانية لم تؤكَّد بعد. هل أعددتها الآن؟ أدخل إذًا الرمز من التطبيق. |
| `foreign.notMine` | Du warst das nicht? Dann gib nichts ein und bitte eine Inhaberin oder einen Inhaber, ihn zurückzusetzen. | Wasn't it you? Then enter nothing and ask an owner to reset it. | لم تكن أنت؟ لا تُدخل شيئًا واطلب من أحد المالكين إعادة ضبطها. |
| `lost.title` | Dein zweiter Schritt fehlt | Your second step is missing | خطوتك الثانية غير موجودة |
| `lost.lead` | Er ist nicht mehr mit deinem Konto verbunden. Bitte eine Inhaberin oder einen Inhaber, ihn zurückzusetzen. Danach richtest du ihn neu ein. | It is no longer connected to your account. Ask an owner to reset it. Then you set it up again. | لم تعد مرتبطة بحسابك. اطلب من أحد المالكين إعادة ضبطها. بعدها تعدّها من جديد. |
| `stepUp.title` | Zur Sicherheit: dein Code | To be safe: your code | للأمان: رمزك |
| `stepUp.lead` | Dafür brauchen wir einen frischen Code aus deiner Authenticator-App. | This needs a fresh code from your authenticator app. | يتطلب ذلك رمزًا جديدًا من تطبيق المصادقة. |
| `stepUp.submit` | Bestätigen | Confirm | تأكيد |
| `stepUp.cancel` | Abbrechen | Cancel | إلغاء |
| `stepUp.cancelled` | Nichts geändert. | Nothing changed. | لم يتغير شيء. |
| `errors.wrong` | Dieser Code passt nicht. Nimm den Code, den die App gerade zeigt, und prüfe die Uhrzeit auf deinem Handy. | This code doesn't match. Use the code the app shows right now, and check the time on your phone. | هذا الرمز غير مطابق. استخدم الرمز الظاهر الآن في التطبيق وتحقّق من الوقت على هاتفك. |
| `errors.off` | Der zweite Schritt lässt sich hier noch nicht einrichten. Geh mit „Später“ weiter. | The second step can't be set up here yet. Use “Later” to go on. | لا يمكن إعداد الخطوة الثانية هنا بعد. تابع باختيار «لاحقًا». |
| `errors.blocked` | Dein Konto hat schon einen zweiten Schritt. Bitte eine Inhaberin oder einen Inhaber, ihn zurückzusetzen. | Your account already has a second step. Ask an owner to reset it. | لحسابك خطوة ثانية بالفعل. اطلب من أحد المالكين إعادة ضبطها. |
| `errors.failed` | Das hat nicht geklappt. Bitte versuch es noch einmal. | That didn't work. Please try again. | لم ينجح ذلك. يرجى المحاولة مرة أخرى. |
| `errors.session` | Deine Anmeldung ist abgelaufen. Bitte melde dich neu an. | Your sign-in has ended. Please sign in again. | انتهت جلستك. يرجى تسجيل الدخول من جديد. |

### 5.2 Team screen, billing, log, settings

| Key | de | en | ar |
|---|---|---|---|
| `admin.team.mfaSince` | Zweiter Schritt seit {date} | Second step since {date} | الخطوة الثانية منذ {date} |
| `admin.team.mfaMissing` | Zweiter Schritt fehlt | No second step yet | لا خطوة ثانية بعد |
| `admin.team.mfaReset` | Zweiten Schritt von {name} zurücksetzen | Reset {name}'s second step | إعادة ضبط الخطوة الثانية لدى {name} |
| `admin.team.mfaResetTitle` | Zweiten Schritt von {name} zurücksetzen? | Reset {name}'s second step? | إعادة ضبط الخطوة الثانية لدى {name}؟ |
| `admin.team.mfaResetBody` | Die Person wird überall abgemeldet. Sie meldet sich mit dem Code aus der E-Mail an und richtet den zweiten Schritt neu ein. Tu das nur, wenn sie dich selbst darum gebeten hat. | They are signed out everywhere. They sign in with the code from their email and set up the second step again. Only do this if they asked you themselves. | يُسجَّل خروج الشخص من كل مكان. ثم يدخل بالرمز المرسل إلى بريده ويعدّ الخطوة الثانية من جديد. افعل ذلك فقط إذا طلبه منك بنفسه. |
| `admin.team.mfaResetSelf` | Du wirst überall abgemeldet. Melde dich mit dem Code aus der E-Mail an und richte den zweiten Schritt neu ein. | You are signed out everywhere. Sign in with the code from your email and set up the second step again. | يُسجَّل خروجك من كل مكان. ادخل بالرمز المرسل إلى بريدك وأعدّ الخطوة الثانية من جديد. |
| `admin.team.mfaResetConfirm` | Zurücksetzen | Reset | إعادة الضبط |
| `admin.team.mfaResetDone` | {name} kann den zweiten Schritt neu einrichten. | {name} can set up the second step again. | يمكن لـ {name} إعداد الخطوة الثانية من جديد. |
| `admin.team.mfaForeign` | Zweiter Schritt nicht bestätigt | Second step not confirmed | الخطوة الثانية غير مؤكَّدة |
| `admin.team.mfaLost` | Zweiter Schritt nicht mehr verbunden | Second step no longer connected | الخطوة الثانية لم تعد مرتبطة |
| `admin.customer.billingErrors.mfaRequired` | Gib zuerst deinen Code ein. Es hat sich nichts geändert. | Enter your code first. Nothing changed. | أدخل رمزك أولًا. لم يتغير شيء. |
| `admin.customer.billingErrors.stepUpRequired` | Dafür fehlt ein frischer Code. Es hat sich nichts geändert. | This needs a fresh code. Nothing changed. | يتطلب ذلك رمزًا جديدًا. لم يتغير شيء. |
| `admin.activity.actions.member_mfa` | {actor} hat den zweiten Schritt eingerichtet | {actor} set up the second step | {actor} أعدّ الخطوة الثانية |
| `admin.activity.actions.member_mfa_reset` | {actor} hat den zweiten Schritt von {target} zurückgesetzt | {actor} reset the second step of {target} | {actor} أعاد ضبط الخطوة الثانية لدى {target} |
| `admin.activity.actions.team_mfa_on` | Der zweite Schritt ist jetzt Pflicht im Team | The second step is now required for the team | أصبحت الخطوة الثانية إلزامية للفريق |
| `admin.activity.actions.team_mfa_off` | Der zweite Schritt ist im Team keine Pflicht mehr | The second step is no longer required for the team | لم تعد الخطوة الثانية إلزامية للفريق |
| `auth.errors.secondStepFirst` | Öffne zuerst den Teambereich und gib dort deinen Code ein. Danach kannst du die E-Mail ändern. | Open the team area first and enter your code there. Then you can change your email. | افتح لوحة الفريق أولًا وأدخل رمزك هناك. بعدها يمكنك تغيير البريد. |

### 5.3 `admin.clientErrors`: the error panel

| Key `admin.clientErrors.` | de | en | ar |
|---|---|---|---|
| `title` | Fehler im Dashboard | Dashboard errors | أخطاء لوحة التحكم |
| `lead` | Was in den Browsern der Creator und des Teams schiefging. Ohne Namen, Adressen und Konten, nach 30 Tagen gelöscht. | What went wrong in the browsers of creators and the team. Without names, addresses or accounts, deleted after 30 days. | ما تعطّل في متصفحات صنّاع المحتوى والفريق. بلا أسماء ولا عناوين ولا حسابات، ويُحذف بعد <bdi>30</bdi> يومًا. |
| `summary` | Heute {today, plural, =0 {kein Fehler} one {# Fehler} other {# Fehler}}, in 7 Tagen {week, plural, =0 {keiner} one {# Fehler} other {# Fehler}}. | Today {today, plural, =0 {no errors} one {# error} other {# errors}}, in 7 days {week, plural, =0 {none} one {# error} other {# errors}}. | اليوم {today, plural, =0 {لا أخطاء} one {خطأ واحد} two {خطآن} few {# أخطاء} many {# خطأً} other {# خطأ}}، وخلال <bdi>7</bdi> أيام {week, plural, =0 {لا أخطاء} one {خطأ واحد} two {خطآن} few {# أخطاء} many {# خطأً} other {# خطأ}}. |
| `none` | In den letzten 7 Tagen hat kein Browser einen Fehler gemeldet. | No browser reported an error in the last 7 days. | لم يبلّغ أي متصفح عن خطأ في آخر <bdi>7</bdi> أيام. |
| `capped` | Heute kamen 200 verschiedene Fehler an. Neue Arten zählen wir erst morgen wieder. | 200 different errors came in today. New kinds are counted again tomorrow. | وصل اليوم <bdi>200</bdi> خطأ مختلف. تُحسب الأنواع الجديدة من الغد. |
| `kind.screen` | Ansicht abgestürzt | Screen crashed | تعطّلت شاشة |
| `kind.page` | Ganze Seite abgestürzt | Whole page crashed | تعطّلت صفحة كاملة |
| `kind.root` | Grundgerüst abgestürzt | App frame crashed | تعطّل إطار التطبيق |
| `kind.error` | Skriptfehler | Script error | خطأ في البرنامج |
| `kind.promise` | Fehler im Hintergrund | Background error | خطأ في الخلفية |
| `kind.chunk` | Datei nicht geladen | File not loaded | لم يُحمَّل ملف |
| `hits` | {count, plural, one {#-mal} other {#-mal}} | {count, plural, one {# time} other {# times}} | {count, plural, one {مرة واحدة} two {مرتان} few {# مرات} many {# مرة} other {# مرة}} |
| `lastSeen` | zuletzt {when} | last {when} | آخر مرة {when} |
| `release` | Version {release} | Version {release} | الإصدار {release} |
| `details` | Technische Details | Technical details | تفاصيل تقنية |
| `more` | {count, plural, one {Noch eine weitere Art} other {Noch # weitere Arten}} in den letzten 7 Tagen. | {count, plural, one {One more kind} other {# more kinds}} in the last 7 days. | {count, plural, one {نوع آخر} two {نوعان آخران} few {# أنواع أخرى} many {# نوعًا آخر} other {# نوع آخر}} في آخر <bdi>7</bdi> أيام. |

### 5.4 `admin.overview.system`: the System card

| Key `admin.overview.system.` | de | en | ar |
|---|---|---|---|
| `title` | System | System | النظام |
| `refresh` | Systemstatus aktualisieren | Refresh system status | تحديث حالة النظام |
| `refreshed` | {summary}. Stand: {time}. | {summary}. As of {time}. | {summary}. الحالة عند الساعة {time}. |
| `asOf` | Stand: {time} | As of {time} | الحالة عند الساعة {time} |
| `demo` | Demo: Diese Werte sind erfunden. | Demo: these values are made up. | نسخة تجريبية: هذه القيم وهمية. |
| `summary.ok` | Alles läuft | Everything is running | كل شيء يعمل |
| `summary.look` | {count, plural, one {Ein Hinweis} other {# Hinweise}} | {count, plural, one {One notice} other {# notices}} | {count, plural, one {ملاحظة واحدة} two {ملاحظتان} few {# ملاحظات} many {# ملاحظة} other {# ملاحظة}} |
| `summary.act` | {count, plural, one {Eine Störung} other {# Störungen}} | {count, plural, one {One fault} other {# faults}} | {count, plural, one {عطل واحد} two {عطلان} few {# أعطال} many {# عطلًا} other {# عطل}} |
| `level.ok` | In Ordnung | OK | سليم |
| `level.look` | Hinweis | Notice | ملاحظة |
| `level.act` | Störung | Fault | عطل |
| `level.idle` | Nicht aktiv | Not active | غير مفعّل |
| `level.unknown` | Unbekannt | Unknown | غير معروف |
| `tiles.job` | Termin-Job, letzter guter Lauf | Booking job, last good run | مهمة المواعيد، آخر تشغيل ناجح |
| `tiles.jobNever` | Noch keiner | None yet | لا يوجد بعد |
| `tiles.mails` | Termin-E-Mails, 24 Stunden | Booking emails, 24 hours | رسائل المواعيد خلال <bdi>24</bdi> ساعة |
| `tiles.mailsValue` | {count} gesendet | {count} sent | أُرسل منها {count} |
| `tiles.cron` | Geplante Aufgaben | Scheduled tasks | المهام المجدولة |
| `tiles.cronValue` | {fine} von {all} | {fine} of {all} | {fine} من {all} |
| `tiles.errors` | Fehler im Browser seit gestern | Browser errors since yesterday | أخطاء المتصفح منذ أمس |
| `tiles.mailsQueued` | {count} warten | {count} waiting | في الانتظار: {count} |
| `problemsLabel` | Was du ansehen solltest | What to look at | ما يحتاج إلى مراجعتك |
| `problems.databaseOld.what` | Der Datenbank fehlt die Migration für diese Karte. Du siehst nur, was der Server selbst weiß. | The database doesn't have the migration for this card. You only see what the server itself knows. | ينقص قاعدة البيانات الملف الخاص بهذه البطاقة. ترى هنا فقط ما يعرفه الخادم نفسه. |
| `problems.databaseOld.fix` | Spiele die Migration system_state ein, wie es docs/SUPABASE_SETUP.md beschreibt. | Apply the system_state migration as docs/SUPABASE_SETUP.md describes. | طبّق الملف <bdi>system_state</bdi> كما يشرح <bdi>docs/SUPABASE_SETUP.md</bdi>. |
| `problems.bookingsJobNever.what` | Der Termin-Job ist noch nie gelaufen. Termin-E-Mails bleiben liegen. | The booking job has never run. Booking emails are not going out. | لم تعمل مهمة المواعيد من قبل، ورسائل المواعيد لا تُرسل. |
| `problems.bookingsJobNever.fix` | Prüfe worker_origin und worker_secret im Supabase Vault und BOOKING_WORKER_SECRET in Vercel. | Check worker_origin and worker_secret in Supabase Vault and BOOKING_WORKER_SECRET in Vercel. | راجع <bdi>worker_origin</bdi> و<bdi>worker_secret</bdi> في <bdi>Supabase Vault</bdi> و<bdi>BOOKING_WORKER_SECRET</bdi> في <bdi>Vercel</bdi>. |
| `problems.bookingsJobFailing.what` | Der Termin-Job startet, endet aber mit einem Fehler. Letzter guter Lauf: {when}. | The booking job starts but ends with an error. Last good run: {when}. | تبدأ مهمة المواعيد لكنها تنتهي بخطأ. آخر تشغيل ناجح: {when}. |
| `problems.bookingsJobFailing.fix` | Öffne in Vercel die Logs von /api/maintenance/bookings. Oft fehlt eine Einstellung für den E-Mail-Versand. | Open the logs of /api/maintenance/bookings in Vercel. Often a setting for sending email is missing. | افتح سجلات <bdi>/api/maintenance/bookings</bdi> في <bdi>Vercel</bdi>. غالبًا ينقص إعداد لإرسال الرسائل. |
| `problems.bookingsJobNeverOk.what` | Der Termin-Job startet, ist aber noch nie gut zu Ende gegangen. | The booking job starts but has never finished well. | تبدأ مهمة المواعيد لكنها لم تنتهِ بنجاح ولا مرة. |
| `problems.bookingsJobNeverOk.fix` | Öffne in Vercel die Logs von /api/maintenance/bookings. Oft fehlt eine Einstellung für den E-Mail-Versand. | Open the logs of /api/maintenance/bookings in Vercel. Often a setting for sending email is missing. | افتح سجلات <bdi>/api/maintenance/bookings</bdi> في <bdi>Vercel</bdi>. غالبًا ينقص إعداد لإرسال الرسائل. |
| `problems.bookingsJobStale.what` | Der Termin-Job läuft nicht mehr. Letzter guter Lauf: {when}. | The booking job has stopped. Last good run: {when}. | توقفت مهمة المواعيد. آخر تشغيل ناجح: {when}. |
| `problems.bookingsJobStale.fix` | Prüfe in Supabase unter Database → Cron Jobs die Aufgabe linkyo-booking-notify und im Vault worker_origin und worker_secret. | Check the task linkyo-booking-notify in Supabase under Database → Cron Jobs, and worker_origin and worker_secret in Vault. | راجع المهمة <bdi>linkyo-booking-notify</bdi> في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi>، وراجع <bdi>worker_origin</bdi> و<bdi>worker_secret</bdi> في <bdi>Vault</bdi>. |
| `problems.calendarsJobNever.what` | Die Kalender der Creator wurden noch nie gelesen. | The creators' calendars have never been read. | لم تُقرأ تقاويم صنّاع المحتوى من قبل. |
| `problems.calendarsJobNever.fix` | Prüfe in Supabase unter Database → Cron Jobs die Aufgabe linkyo-booking-calendars und in Vercel die Logs von /api/maintenance/booking-calendars. | Check the task linkyo-booking-calendars in Supabase under Database → Cron Jobs, and the logs of /api/maintenance/booking-calendars in Vercel. | راجع المهمة <bdi>linkyo-booking-calendars</bdi> في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi>، وسجلات <bdi>/api/maintenance/booking-calendars</bdi> في <bdi>Vercel</bdi>. |
| `problems.calendarsJobStale.what` | Die Kalender der Creator werden nicht mehr gelesen. Letzter guter Lauf: {when}. | The creators' calendars are no longer being read. Last good run: {when}. | لم تعد تقاويم صنّاع المحتوى تُقرأ. آخر تشغيل ناجح: {when}. |
| `problems.calendarsJobStale.fix` | Prüfe in Supabase unter Database → Cron Jobs die Aufgabe linkyo-booking-calendars und in Vercel die Logs von /api/maintenance/booking-calendars. | Check the task linkyo-booking-calendars in Supabase under Database → Cron Jobs, and the logs of /api/maintenance/booking-calendars in Vercel. | راجع المهمة <bdi>linkyo-booking-calendars</bdi> في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi>، وسجلات <bdi>/api/maintenance/booking-calendars</bdi> في <bdi>Vercel</bdi>. |
| `problems.calendarsStale.what` | {stale} von {connected} verbundenen Kalendern sind veraltet. | {stale} of {connected} connected calendars are out of date. | التقاويم القديمة: {stale} من أصل {connected} من التقاويم المتصلة. |
| `problems.calendarsStale.fix` | Einzelne alte Kalender sind normal. So viele auf einmal sprechen für einen Fehler beim Lesen: Sieh in Vercel in die Logs. | A few old calendars are normal. This many at once point to a fault in reading them: look at the logs in Vercel. | وجود بضعة تقاويم قديمة أمر عادي، أما هذا العدد معًا فيدل على خلل في القراءة. راجع السجلات في <bdi>Vercel</bdi>. |
| `problems.parityMismatch.what` | Server und Datenbank rechnen mit verschiedenen Zeitzonen-Regeln. Termine könnten zur falschen Uhrzeit stehen. | Server and database use different time zone rules. Appointments could show at the wrong time. | يستخدم الخادم وقاعدة البيانات قواعد مختلفة للمناطق الزمنية، وقد تظهر المواعيد في وقت خاطئ. |
| `problems.parityMismatch.fix` | Lass das Entwicklungsteam apps/web/scripts/check-zone-parity.mjs ausführen, bevor neue Termine dazukommen. Nach der Reparatur bleibt diese Zeile bis zu 24 Stunden stehen. | Have the build team run apps/web/scripts/check-zone-parity.mjs before new appointments come in. After the repair this line stays for up to 24 hours. | اطلب من فريق التطوير تشغيل <bdi>apps/web/scripts/check-zone-parity.mjs</bdi> قبل وصول مواعيد جديدة. بعد الإصلاح يبقى هذا السطر حتى <bdi>24</bdi> ساعة. |
| `problems.parityLate.what` | Der tägliche Zeitzonen-Vergleich ist überfällig. Letzter guter Vergleich: {when}. | The daily time zone check is overdue. Last good check: {when}. | تأخرت المقارنة اليومية للمناطق الزمنية. آخر مقارنة ناجحة: {when}. |
| `problems.parityLate.fix` | Er läuft zusammen mit dem Termin-Job. Bleibt das morgen so, sieh in Vercel in die Logs von /api/maintenance/bookings. | It runs with the booking job. If this is still here tomorrow, look at the logs of /api/maintenance/bookings in Vercel. | تعمل المقارنة مع مهمة المواعيد. إن بقي هذا التنبيه غدًا فراجع سجلات <bdi>/api/maintenance/bookings</bdi> في <bdi>Vercel</bdi>. |
| `problems.mailsWaiting.what` | {count, plural, one {Eine Termin-E-Mail liegt} other {# Termin-E-Mails liegen}} zu lange in der Warteschlange. Am längsten fällig: {when}. | {count, plural, one {One booking email has} other {# booking emails have}} been in the queue too long. Longest overdue: {when}. | {count, plural, one {رسالة موعد واحدة تأخر إرسالها} two {رسالتا موعد تأخر إرسالهما} few {# رسائل مواعيد تأخر إرسالها} many {# رسالة موعد تأخر إرسالها} other {# رسالة موعد تأخر إرسالها}}. موعد إرسال أقدمها: {when}. |
| `problems.mailsWaiting.fix` | Der Termin-Job läuft, kommt aber nicht nach. Öffne in Vercel die Logs von /api/maintenance/bookings. | The booking job runs but can't keep up. Open the logs of /api/maintenance/bookings in Vercel. | مهمة المواعيد تعمل لكنها لا تلحق بالرسائل. افتح سجلات <bdi>/api/maintenance/bookings</bdi> في <bdi>Vercel</bdi>. |
| `problems.mailsFailed.what` | {count, plural, one {Eine Termin-E-Mail ist} other {# Termin-E-Mails sind}} in den letzten 24 Stunden vielleicht nicht angekommen. | {count, plural, one {One booking email} other {# booking emails}} may not have arrived in the last 24 hours. | رسائل مواعيد ربما لم تصل خلال آخر <bdi>24</bdi> ساعة: {count}. |
| `problems.mailsFailed.fix` | Öffne die Einzelheiten. Dort steht, wie viele fehlgeschlagen, abgelaufen, unzustellbar oder ungeklärt sind. | Open the details. They show how many failed, expired, could not be delivered or are unclear. | افتح التفاصيل لترى كم رسالة فشلت أو انتهت مهلتها أو تعذّر تسليمها أو بقيت غير محسومة. |
| `problems.cronLate.what` | {count, plural, one {Eine geplante Aufgabe ist überfällig, abgeschaltet oder zuletzt fehlgeschlagen} other {# geplante Aufgaben sind überfällig, abgeschaltet oder zuletzt fehlgeschlagen}}: {jobs}. | {count, plural, one {One scheduled task is late, switched off or failed last time} other {# scheduled tasks are late, switched off or failed last time}}: {jobs}. | {count, plural, one {مهمة مجدولة واحدة متأخرة أو متوقفة أو فشلت آخر مرة} two {مهمتان مجدولتان متأخرتان أو متوقفتان أو فشلتا آخر مرة} few {# مهام مجدولة متأخرة أو متوقفة أو فشلت آخر مرة} many {# مهمة مجدولة متأخرة أو متوقفة أو فشلت آخر مرة} other {# مهمة مجدولة متأخرة أو متوقفة أو فشلت آخر مرة}}: {jobs}. |
| `problems.cronLate.fix` | Öffne in Supabase unter Database → Cron Jobs den Verlauf der Aufgabe. | Open the task's history in Supabase under Database → Cron Jobs. | افتح سجل المهمة في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi>. |
| `problems.cronTick.what` | Termine werden nicht mehr abgeschlossen und abgelaufene Zeiten nicht mehr freigegeben. | Appointments are no longer closed, and expired times are no longer released. | لم تعد المواعيد المنتهية تُغلق، ولم تعد الأوقات المنتهية مهلتها تُحرَّر. |
| `problems.cronTick.fix` | Prüfe in Supabase unter Database → Cron Jobs die Aufgabe linkyo-booking-tick. | Check the task linkyo-booking-tick in Supabase under Database → Cron Jobs. | راجع المهمة <bdi>linkyo-booking-tick</bdi> في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi>. |
| `problems.clientErrors.what` | {count, plural, one {Ein Fehler} other {# Fehler}} in den Browsern der Nutzer seit gestern. | {count, plural, one {One error} other {# errors}} in people's browsers since yesterday. | {count, plural, one {خطأ واحد} two {خطآن} few {# أخطاء} many {# خطأً} other {# خطأ}} في متصفحات المستخدمين منذ أمس. |
| `problems.clientErrors.fix` | Unter „Fehler im Dashboard“ auf dieser Seite siehst du, welche es sind. | “Dashboard errors” on this page shows which ones. | يعرض قسم «أخطاء لوحة التحكم» في هذه الصفحة تفاصيلها. |
| `problems.emailBroken.what` | Der E-Mail-Versand ist falsch eingestellt. Linkyo kann keine eigenen E-Mails senden. Anmelde-Codes sind nicht betroffen, die schickt Supabase. | Sending email is set up wrongly. Linkyo can't send its own emails. Sign-in codes are not affected: Supabase sends those. | إعداد إرسال البريد خاطئ، ولا يستطيع <bdi>Linkyo</bdi> إرسال رسائله. رموز تسجيل الدخول لا تتأثر، إذ يرسلها <bdi>Supabase</bdi>. |
| `problems.emailBroken.fix` | Prüfe in Vercel EMAIL_TRANSPORT, EMAIL_FROM und die drei SCW-Einträge. | Check EMAIL_TRANSPORT, EMAIL_FROM and the three SCW entries in Vercel. | راجع في <bdi>Vercel</bdi> القيم <bdi>EMAIL_TRANSPORT</bdi> و<bdi>EMAIL_FROM</bdi> وقيم <bdi>SCW</bdi> الثلاث. |
| `problems.emailOff.what` | Linkyo sendet noch keine eigenen E-Mails, braucht sie aber schon. Anmelde-Codes sind nicht betroffen, die schickt Supabase. | Linkyo doesn't send its own emails yet, but already needs to. Sign-in codes are not affected: Supabase sends those. | لا يرسل <bdi>Linkyo</bdi> رسائله بعد، مع أنه يحتاج إليها الآن. رموز تسجيل الدخول لا تتأثر، إذ يرسلها <bdi>Supabase</bdi>. |
| `problems.emailOff.fix` | Setze in Vercel EMAIL_TRANSPORT=tem, EMAIL_FROM und die drei SCW-Einträge. | Set EMAIL_TRANSPORT=tem, EMAIL_FROM and the three SCW entries in Vercel. | اضبط في <bdi>Vercel</bdi> القيمة <bdi>EMAIL_TRANSPORT=tem</bdi> و<bdi>EMAIL_FROM</bdi> وقيم <bdi>SCW</bdi> الثلاث. |
| `problems.emailTest.what` | E-Mails landen im Testordner und nicht bei den Empfängern. | Emails go to the test folder, not to the people they are for. | تصل الرسائل إلى مجلد الاختبار لا إلى أصحابها. |
| `problems.emailTest.fix` | Setze in Vercel EMAIL_TRANSPORT=tem. | Set EMAIL_TRANSPORT=tem in Vercel. | اضبط في <bdi>Vercel</bdi> القيمة <bdi>EMAIL_TRANSPORT=tem</bdi>. |
| `problems.bookingEmailOff.what` | Termin-E-Mails haben keinen Absender und gehen nicht hinaus. | Booking emails have no sender address and don't go out. | لا يوجد عنوان مُرسِل لرسائل المواعيد، لذلك لا تُرسل. |
| `problems.bookingEmailOff.fix` | Setze in Vercel BOOKING_EMAIL_FROM. | Set BOOKING_EMAIL_FROM in Vercel. | اضبط في <bdi>Vercel</bdi> القيمة <bdi>BOOKING_EMAIL_FROM</bdi>. |
| `problems.reportsNoDatabase.what` | Das Meldeformular nimmt keine Meldungen an, weil der Datenbank die Migration dafür fehlt. | The report form isn't accepting reports, because the database doesn't have its migration. | لا يستقبل نموذج البلاغات أي بلاغ، لأن قاعدة البيانات ينقصها الملف الخاص به. |
| `problems.reportsNoDatabase.fix` | Spiele 20261128100000_reports.sql ein, wie es docs/SUPABASE_SETUP.md beschreibt. | Apply 20261128100000_reports.sql as docs/SUPABASE_SETUP.md describes. | طبّق <bdi>20261128100000_reports.sql</bdi> كما يشرح <bdi>docs/SUPABASE_SETUP.md</bdi>. |
| `problems.reportsNoKey.what` | Das Meldeformular nimmt keine Meldungen an, weil dem Server der Schlüssel für die Datenbank fehlt. | The report form isn't accepting reports, because the server doesn't have the key for the database. | لا يستقبل نموذج البلاغات أي بلاغ، لأن الخادم ينقصه مفتاح قاعدة البيانات. |
| `problems.reportsNoKey.fix` | Setze in Vercel SUPABASE_SECRET_KEY und starte einen neuen Deploy. | Set SUPABASE_SECRET_KEY in Vercel and start a new deploy. | اضبط في <bdi>Vercel</bdi> القيمة <bdi>SUPABASE_SECRET_KEY</bdi> ثم انشر من جديد. |
| `problems.switchNoDatabase.what` | Eingeschaltet, aber der Datenbank fehlt die Migration: {what}. | Switched on, but the database doesn't have the migration: {what}. | مفعّل لكن قاعدة البيانات ينقصها الملف الخاص به: {what}. |
| `problems.switchNoDatabase.fix` | Spiele die Migration ein, wie es docs/SUPABASE_SETUP.md beschreibt, oder schalte es in Vercel wieder aus. | Apply the migration as docs/SUPABASE_SETUP.md describes, or switch it off again in Vercel. | طبّق الملف كما يشرح <bdi>docs/SUPABASE_SETUP.md</bdi> أو أوقف التفعيل في <bdi>Vercel</bdi>. |
| `problems.schedulerDown.what` | Der Zeitplaner der Datenbank läuft nicht. Noch keine geplante Aufgabe ist je gelaufen. | The database scheduler isn't running. No scheduled task has ever run. | المجدول في قاعدة البيانات لا يعمل. لم تعمل أي مهمة مجدولة من قبل. |
| `problems.schedulerDown.fix` | Prüfe in Supabase unter Database → Cron Jobs, ob die Aufgaben da und eingeschaltet sind. | Check in Supabase under Database → Cron Jobs whether the tasks are there and switched on. | تحقق في <bdi>Supabase</bdi> تحت <bdi>Database → Cron Jobs</bdi> من أن المهام موجودة ومفعّلة. |
| `problems.parityNever.what` | Server und Datenbank haben ihre Zeitzonen-Regeln noch nie verglichen. | Server and database have never compared their time zone rules. | لم يقارن الخادم وقاعدة البيانات قواعد المناطق الزمنية من قبل. |
| `problems.parityNever.fix` | Der Vergleich läuft einmal am Tag mit dem Termin-Job. Bleibt das morgen so, sieh in Vercel in die Logs von /api/maintenance/bookings. | The check runs once a day with the booking job. If this is still here tomorrow, look at the logs of /api/maintenance/bookings in Vercel. | تعمل المقارنة مرة كل يوم مع مهمة المواعيد. إن بقي هذا التنبيه غدًا فراجع سجلات <bdi>/api/maintenance/bookings</bdi> في <bdi>Vercel</bdi>. |
| `problems.mailsRetrying.what` | {count, plural, one {Eine Termin-E-Mail geht} other {# Termin-E-Mails gehen}} gerade nicht hinaus. Linkyo versucht es weiter und gibt nach sechs Versuchen auf. | {count, plural, one {One booking email isn't} other {# booking emails aren't}} going out right now. Linkyo keeps trying and gives up after six tries. | {count, plural, one {رسالة موعد واحدة لا تُرسل الآن} two {رسالتا موعد لا تُرسلان الآن} few {# رسائل مواعيد لا تُرسل الآن} many {# رسالة موعد لا تُرسل الآن} other {# رسالة موعد لا تُرسل الآن}}. يعيد <bdi>Linkyo</bdi> المحاولة ويتوقف بعد ست محاولات. |
| `problems.mailsRetrying.fix` | Meist liegt es am E-Mail-Anbieter. Sieh im Konto bei Scaleway nach und prüfe in Vercel die drei SCW-Einträge. | It is usually the email provider. Look at the account at Scaleway and check the three SCW entries in Vercel. | يكون السبب غالبًا لدى مزوّد البريد. راجع الحساب لدى <bdi>Scaleway</bdi> وقيم <bdi>SCW</bdi> الثلاث في <bdi>Vercel</bdi>. |
| `details.show` | Alle Einzelheiten zeigen | Show all details | عرض كل التفاصيل |
| `details.hide` | Einzelheiten ausblenden | Hide details | إخفاء التفاصيل |
| `details.setup` | Eingerichtet | Set up | الإعداد |
| `details.bookings` | Termine | Bookings | المواعيد |
| `details.cron` | Geplante Aufgaben | Scheduled tasks | المهام المجدولة |
| `setup.reports` | Meldeformular | Report form | نموذج البلاغات |
| `setup.email` | E-Mail-Versand | Email sending | إرسال البريد |
| `setup.bookingEmail` | Absender für Termine | Sender for bookings | عنوان مُرسِل المواعيد |
| `setup.payments` | Zahlungen | Payments | المدفوعات |
| `setup.statistics` | Statistik | Statistics | الإحصاءات |
| `setup.bookings` | Termine | Bookings | المواعيد |
| `setup.reminders` | Termin-Erinnerungen | Booking reminders | تذكيرات المواعيد |
| `setup.publishing` | Manuell veröffentlichen | Manual publishing | النشر اليدوي |
| `setup.tourDates` | Tourdaten | Tour dates | مواعيد الجولات |
| `setup.errorReports` | Fehlerberichte aus dem Dashboard | Dashboard error reports | تقارير أخطاء لوحة التحكم |
| `states.on` | An | On | مفعّل |
| `states.off` | Aus | Off | غير مفعّل |
| `states.test` | Test | Test | تجريبي |
| `states.live` | Live | Live | فعلي |
| `states.sending` | Sendet | Sending | يُرسل |
| `states.broken` | Falsch eingestellt | Set up wrongly | إعداد خاطئ |
| `states.missing` | Migration fehlt | Migration missing | ينقص الملف |
| `states.noKey` | Schlüssel fehlt | Key missing | ينقص المفتاح |
| `states.set` | Eingetragen | Set | مضبوط |
| `states.unset` | Fehlt | Missing | ناقص |
| `states.unknown` | Unbekannt | Unknown | غير معروف |
| `rows.bookingsJob` | Termin-Job, letzter guter Lauf | Booking job, last good run | مهمة المواعيد، آخر تشغيل ناجح |
| `rows.calendarsJob` | Kalender lesen, letzter guter Lauf | Reading calendars, last good run | قراءة التقاويم، آخر تشغيل ناجح |
| `rows.parity` | Zeitzonen-Vergleich, letzter guter Lauf | Time zone check, last good run | مقارنة المناطق الزمنية، آخر تشغيل ناجح |
| `rows.otherJob` | {job}, letzter guter Lauf | {job}, last good run | {job}، آخر تشغيل ناجح |
| `rows.never` | Noch keiner | None yet | لا يوجد بعد |
| `rows.queued` | E-Mails in der Warteschlange | Emails in the queue | الرسائل في قائمة الانتظار |
| `rows.due` | Davon jetzt fällig | Due now | المستحق منها الآن |
| `rows.connected` | Verbundene Kalender | Connected calendars | التقاويم المتصلة |
| `rows.stale` | Davon veraltet | Out of date | القديمة منها |
| `rows.broken` | Davon nicht lesbar | Can't be read | ما تعذّرت قراءته منها |
| `rows.retrying` | Davon nach einem Fehlversuch | To be tried again | منها ما تُعاد محاولته |
| `mails.caption` | Termin-E-Mails nach Ergebnis | Booking emails by result | رسائل المواعيد حسب النتيجة |
| `mails.show` | E-Mails nach Ergebnis zeigen | Show emails by result | عرض الرسائل حسب النتيجة |
| `mails.hide` | E-Mails nach Ergebnis ausblenden | Hide emails by result | إخفاء الرسائل حسب النتيجة |
| `mails.result` | Ergebnis | Result | النتيجة |
| `mails.day` | 24 Stunden | 24 hours | <bdi>24</bdi> ساعة |
| `mails.week` | 7 Tage | 7 days | <bdi>7</bdi> أيام |
| `mails.sent` | Gesendet | Sent | أُرسلت |
| `mails.delivered` | Zugestellt | Delivered | سُلّمت |
| `mails.undeliverable` | Unzustellbar | Undeliverable | تعذّر تسليمها |
| `mails.failed` | Fehlgeschlagen | Failed | فشلت |
| `mails.expired` | Abgelaufen | Expired | انتهت مهلتها |
| `mails.unknown` | Ungeklärt | Unclear | غير محسومة |
| `runs.caption` | Letzter Lauf jeder geplanten Aufgabe | Last run of each scheduled task | آخر تشغيل لكل مهمة مجدولة |
| `runs.show` | Läufe als Tabelle zeigen | Show runs as a table | عرض مرات التشغيل في جدول |
| `runs.hide` | Läufe ausblenden | Hide runs | إخفاء مرات التشغيل |
| `runs.job` | Aufgabe | Task | المهمة |
| `runs.state` | Zustand | State | الحالة |
| `runs.last` | Letzter Lauf | Last run | آخر تشغيل |
| `runs.never` | Noch keiner | None yet | لا يوجد بعد |
| `runs.none` | Es sind keine geplanten Aufgaben eingerichtet. | No scheduled tasks are set up. | لم تُضبط أي مهام مجدولة. |
| `runs.unknown` | Die Läufe lassen sich hier nicht lesen. | The runs can't be read here. | تتعذّر قراءة مرات التشغيل هنا. |
| `jobs.linkyo-ai-cleanup` | KI-Läufe aufräumen | Clean up AI runs | تنظيف تشغيلات الذكاء الاصطناعي |
| `jobs.linkyo-booking-calendars` | Kalender lesen | Read calendars | قراءة التقاويم |
| `jobs.linkyo-booking-notify` | Termin-E-Mails senden | Send booking emails | إرسال رسائل المواعيد |
| `jobs.linkyo-booking-purge` | Alte Termindaten löschen | Delete old booking data | حذف بيانات المواعيد القديمة |
| `jobs.linkyo-booking-tick` | Termine abschließen und freigeben | Close and release bookings | إغلاق المواعيد وتحرير الأوقات |
| `jobs.linkyo-cron-history` | Laufprotokoll kürzen | Trim the run log | تقليص سجل التشغيل |
| `jobs.linkyo-event-feeds-sweep` | Tourdaten aufräumen | Clean up tour dates | تنظيف مواعيد الجولات |
| `jobs.linkyo-purge-client-errors` | Alte Browserfehler löschen | Delete old browser errors | حذف أخطاء المتصفح القديمة |
| `jobs.linkyo-purge-form-limits` | Formularzähler löschen | Delete form counters | حذف عدادات النماذج |
| `jobs.linkyo-purge-page-stats` | Alte Statistik löschen | Delete old statistics | حذف الإحصاءات القديمة |
| `jobs.linkyo-purge-reports` | Alte Meldungsdaten löschen | Delete old report data | حذف بيانات البلاغات القديمة |
| `jobs.linkyo-purge-sign-ins` | Alte Anmeldungen löschen | Delete old sign-ins | حذف سجلات الدخول القديمة |
| `jobs.linkyo-purge-unconfirmed` | Unbestätigte Konten löschen | Delete unconfirmed accounts | حذف الحسابات غير المؤكدة |
| `jobs.linkyo-service-maintenance` | Aufträge abschließen und aufräumen | Close and clean up orders | إنهاء الطلبات وتنظيفها |
| `jobs.linkyo-settle-referrals` | Einladungen abrechnen | Settle invites | احتساب الدعوات |

---

## 6. End to end, CI, documents (B5)

### 6.1 `e2e/real.ts`

```ts
import { createHmac } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The 6-digit code an authenticator app shows for this key (RFC 6238: SHA-1, 30 s). */
export function totp(secret: string, at = Date.now()): string {
  const bits = [...secret.replace(/=+$/, "").toUpperCase()].map((char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}
```

| Helper | Does |
|---|---|
| `TeamMember extends RealAccount { factorId; secret }`, `createTeamMember(prefix, role)` | account + `addTeamMember` + `enrolTeamMember`; replaces four copies of `teamMember()` |
| `enrolTeamMember(account)` | a Node client signs in as `clientAs` does, then **the service client calls `rpc("team_mail_proof", { member, signed_in_session })`** with the session id from the token (a magic link alone does not count), `mfa.enroll`, `challengeAndVerify`, `rpc("team_mfa_register")` |
| `teamClientAs(member, { minutesAgo? })` | signs in, `challengeAndVerify` with `totp(secret)`; `aal2`, `autoRefreshToken: false`. `minutesAgo` ages the code: `update auth.mfa_amr_claims set updated_at = … where session_id = … and authentication_method = 'totp'` through `e2e/db.ts`, then `refreshSession()` (as `supabase_admin` if `postgres` may not, local only) |
| `signInTeam(page, member, next, { minutesAgo? })` | that session as first-party cookies through `@supabase/ssr`'s `createServerClient` (`setAll` → `context.addCookies`), then `page.goto(next)` |
| `setMfaRequired(on)` | `update public.team_settings …` through `e2e/db.ts`; `@global` specs only, put back in `afterAll` |

Never mix `aal1` and `aal2` sessions of one member in a test: each typed code ends the `aal1` ones.

### 6.2 Specs that change (eight)

`admin-money-app`, `orders-app`, `team-fixes-app`, `reports-app`, `publishing-app` (`pub-boss`), `public-page-app` (`prj-team`), `contracts-app` (`wd-team`): members through `createTeamMember` / `teamClientAs` / `signInTeam`.
**`supabase.spec.ts`** (:285-333, :414-427): enrol the owner after `make_owner()`; open the owner's pages with `signInTeam`. All pass with the switch off **and** on.
`admin-hosted-app.spec.ts` (stub, no `mfa` key): one line, no set-up card appears; seeded `missing: ["admin_system_state"]` with a role-aware `has_permission` in `e2e/stub/supabase-stub.mjs`: the owner's card says the
migration is missing, a viewer has no card. Demo specs stay as they are.

### 6.3 New specs

**`team-mfa-app.spec.ts`** (`@real`, desktop and mobile, switch off)

| # | Case |
|---|---|
| M1 | A new owner opens `/de/admin`: the set-up card; "Später" opens the console; a reload shows the card again |
| M2 | Signed in with the typed code (through the capture mailbox): "Jetzt einrichten" → QR with its label, key as text; the code → the console; Team screen "Zweiter Schritt seit …"; the log says so; one verified factor, its id on the member's row |
| M3 | A wrong code: message at the field, the card stays, the right one works |
| M4 | Next sign-in: the code card; "Ohne Code weiter" opens the console; after another sign-in the code opens it |
| M5 | Proof 61 minutes old (`update public.team_mail_proofs set proven_at = …`): "Jetzt einrichten" shows "Bitte melde dich neu an" with the words about the typed code, no QR, no factor; its button leads to the sign-in |
| M6 | **Password, link and hand-off do not count:** for each, a Node client enrols and verifies its own factor; `team_mfa_register` → `linkyo:mailCodeRequired`. The member then sees "Bestätige deinen zweiten Schritt", can go on with "Später", and an owner sees "nicht bestätigt" and can reset it |
| M7 | An owner resets a member: the row says "Zweiter Schritt fehlt", the member's next request to Auth fails and they are signed out (their open token still reads until it runs out while the switch is off), then set it up again |
| M8 | `/app` of an `aal1` member works, the menu entry to the team area is there |
| M9 | A session ended elsewhere while the code card is open: the toast "Deine Anmeldung ist abgelaufen", then the sign-in |
| M10 | axe on every card and the dialog, de / en / ar; Arabic mirrored, boxes left to right; 390 × 844 without sideways scrolling; targets ≥ 44 px; the QR code is not loaded before "Jetzt einrichten" |

**`team-mfa-global-app.spec.ts`** (`@real @global`, serial, switch on in `beforeAll`, off in `afterAll`)

| # | Case |
|---|---|
| G1 | An unenrolled member: no "Später"; `admin_customers()` with their token → 42501 `linkyo:mfaRequired` |
| G2 | With an owner's `aal1` token: `POST /api/admin/customers/<id>/{delete,status,billing/refund,billing/cancel,billing/resume}`, `/api/admin/orders/<id>/{refund,deliver,ai}`, `/api/admin/contracts/withdrawal/<id>`, `/api/admin/moderation`, `/api/admin/moderation/lift`, `GET /api/admin/system` → 403 `mfaRequired`; `/api/admin/prepared` 403, `/api/prepared` 404; no request at Stripe's mock. The old team token opens neither prepared route |
| G3 | **Step-up before a role change:** code 11 minutes old → the dialog; Abbrechen → "Nichts geändert.", the old role; again with the code → the new role, one log entry; a second change asks nothing |
| G4 | The same for a refund and a deletion: one Stripe request, one deletion. A hand-made cancel under the action name `plan` asks too |
| G5 | Storage: an enrolled editor uploads into `media/<customer>`; the same member at `aal1` is refused |
| G6 | **Recovery as `docs/TEAM_MFA.md` says it:** the only owner "loses" the phone → `team_mfa_reset('…')` → signs in with the typed code → sets it up → is in. `team_mfa_require(false)` opens the console without a code |
| G7 | A member's factor removed at Supabase: the open console refuses the next action, the gate says "Dein zweiter Schritt fehlt"; an owner resets it on the Team screen; the member sets it up again |

**`client-errors-app.spec.ts`** (demo build with the flag, skipped without; desktop and mobile). A crash without a test switch in the product: `features/app/settings/legal-screen.tsx` runs `new Intl.ListFormat(…)` on every
render, so the test replaces that browser function in `addInitScript` with one that throws `TypeError("Broken <word> for mila@example.com, @mila-sommer, +49 151 23456789, https://linkyo.app/mila?token=abc123 and \"Mila Sommer\"")`
(`<word>`: 8 random letters) and opens `/en/app/settings/legal`.

- The crash screen inside the frame; no request to `/api/client-error`; axe in en and ar. A `notFound()` still shows its screen in the frame.
- `/de/p/jonas-brandt`, `/de/p/taylor-swift`, `/de`, `/de/login`: an error thrown in a timer and a rejected promise → no request and **no new script**.

**`client-errors-real.spec.ts`** (`@real`, rows deleted by word)

- Opened as `/en/app/settings/legal?secret=abc`: one POST, keys exactly `k,l,m,n,p,s`, no `cookie` header, **`referer` absent or only the origin**, 204; one row, route `/app/settings/legal`, message
  `Broken <word> for <email>, <name> <number>, <url> and <text>`; the row as JSON holds none of `mila`, `sommer`, `23456789`, `linkyo.app`, `abc`, `?`, the account's address, name or id.
- "Try again": no second POST. After a reload `hits` 2, still one row. A rejection and a timer error give `promise` and `error`. GPC: no POST.
- An owner sees the row on the Overview, an admin does not; axe in de, en, ar. `/<username>`, `/<username>/termin`, `/b/<key>` with a thrown error: no POST and no new script.

**`stub-app.spec.ts`** (seed `missing: ["client_error_record"]`): the crash → 204, read from the stub's own list of calls; nothing in the console but the crash. **`rate-limit.spec.ts`**: 20 reports per address a minute (skipped
without the flag).

**`admin-system-app.spec.ts`** (demo, desktop and mobile): 1 "System" is the first `h2`, four tiles, demo note, no request to `/api/admin/system`; 2 "Ansehen als" Admin, Editor, Viewer: `[data-system]` gone, back: there;
3 keyboard: refresh keeps the focus and fills the status line, the details button opens and closes; 4 (desktop project only) the matrix of `e2e/matrix.ts` in de, en, ar, light and dark: no sideways scroll, axe, `capture`; 5 forced colours:
icon and word on every tile; 6 with the bookings flag the job's tile is not grey, without it "Nicht aktiv".

**`admin-system-real.spec.ts`** (`System card @real @global`, desktop, one worker; `setHeartbeat(job, { ok, run })` moved from `bookings-dashboard-real-app.spec.ts` into `e2e/bookings.ts`):

1. **Stale is red, fresh is green:** 16 minutes old → tile `act`, "Störung", line `bookingsJobStale`; fresh + refresh → `ok`, line gone. In a build without the flag: `idle`, then `ok`, never red. (Assert the tile, not the card's level.)
2. `bookingsJobFailing`; 3. `parityMismatch`; 4. admin, editor, viewer: no card, no request, the GET by hand 403 without `site`; no token 401;
5. the owner's answer holds none of the values this run knows (`SUPABASE_SECRET_KEY`, `MAINTENANCE_SECRET`, `BOOKING_WORKER_SECRET`, `BOOKING_TOKEN_SECRET`, `BOOKING_EMAIL_FROM`, `EMAIL_CAPTURE_DIR`; **skip the ones that are not set**), no address, no id;
6. by `page.route`: all green; `"missing"`; 502 → `[data-load-failed]` with the rest of the Overview there, "Neu laden" brings it back; one act and two looks. axe, de and ar, 390 and 1440;
7. `page.clock` 61 s later a second request; hidden: none.

### 6.4 CI and production shape

- `ci.yml`: the flag of 3.6 at job level; `real-e2e` takes the `@real` and `@global` specs by its greps; `real-e2e-bookings`: a step after "Buchungen's reminders on": `pnpm --filter @linkyo/web exec playwright test e2e/admin-system-real --grep @global
  --project desktop --workers=1` with `E2E_SUPABASE: 1` and `EMAIL_CAPTURE_DIR`; `e2e-bookings`: `e2e/admin-system-app.spec.ts` in its list.
- `production-shape.spec.ts`, two rows that fail in the forced run: `POST /api/client-error` with an own-origin header → 404, no body; `/de/datenschutz` has no `#fehlerberichte`. **No** row for the System card or the gate (the route is a 401 in both shapes);
  the row for the bookings job with `MAINTENANCE_SECRET` stays as it is.

### 6.5 Documents

- **`docs/TEAM_MFA.md`** (new, plain English, copyable): what it is and what asks again; that a typed code signs the member out on devices without one, the iPhone app included, and that a team account of its own is best;
  **switching on:** each member signs in with the typed code and sets it up, the owner asks each in person that the entry in the log was theirs, then

  ```sql
  -- Who has set it up (read-only). state: registered | none | foreign (not confirmed) | lost (needs a reset)
  select u.email, m.role, public.team_mfa_state(m.user_id) ->> 'state' as second_step, m.mfa_since
  from public.team_members m join auth.users u on u.id = m.user_id
  order by second_step, u.email;

  -- Switch it on. It refuses, and names who is missing, until everyone has it:
  select public.team_mfa_require(true);
  ```

  a member lost the phone (owner → Team & Rechte → the key button, after making sure by voice); **the only owner lost it:** `select public.team_mfa_reset('you@example.com');` then sign in with the typed code and set it up again;
  **nothing works:** `select public.team_mfa_require(false);`; a new phone; before switching on: a second owner, access to the Supabase dashboard from two devices with its own second factor; a removed member loses the factor with
  the role; not the dashboard's own "remove factors" (it leaves our registration: `lost`).
- **`docs/SUPABASE_SETUP.md`:** entries 27, 28, 29 with "needs" and rollback; go-live rows 16, 17, 18 with read-only checks:

  ```sql
  -- 16
  select mfa_required = false from public.team_settings;
  select not has_table_privilege('authenticated', 'public.team_settings', 'select') and not has_table_privilege('service_role', 'public.team_mail_proofs', 'select');
  select not has_function_privilege('service_role', 'public.team_mfa_require(boolean)', 'execute');
  select prosrc like '%team_mfa_ok%' from pg_proc where oid = 'public.has_permission(text)'::regprocedure;
  select has_table_privilege('postgres', 'auth.mfa_factors', 'delete') and has_table_privilege('postgres', 'auth.sessions', 'delete'); -- must be true before the switch goes on
  -- 17
  select to_regclass('public.client_errors') is not null and not has_table_privilege('authenticated', 'public.client_errors', 'select');
  select not has_function_privilege('authenticated', 'public.client_error_record(jsonb)', 'execute');
  select count(*) = 1 from cron.job where jobname = 'linkyo-purge-client-errors';
  -- 18
  select has_function_privilege('authenticated', 'public.admin_system_state()', 'execute') and not has_function_privilege('anon', 'public.admin_system_state()', 'execute');
  ```

  "Scheduled jobs": the row `linkyo-purge-client-errors` (daily 04:07), the count in the heading, "The System card shows the last run of each." Auth settings: TOTP on, phone off, "Secure email change" on. The link to `TEAM_MFA.md`.
- **`docs/PROGRAMME.md`:** the phase ticked. O.7c gains `BOOKING_WORKER_SECRET`. O.7d says `BOOKING_WORKER_SECRET`, **not** `MAINTENANCE_SECRET` (B5-R8: pg_net keeps the header where `anon` may read it); its check stays with 4.8, else
  "after O.7h, within 10 minutes". O.7e: `select public.team_mfa_require(true);`. New owner step before the bookings flag: approve the Datenschutz draft, then `NEXT_PUBLIC_ERROR_REPORTS=1` and a redeploy (check: `/de/datenschutz` shows "Fehlerberichte aus
  dem Dashboard", the Overview shows "In den letzten 7 Tagen hat kein Browser einen Fehler gemeldet.").
- **ADR 0128** (or the next free number at the merge; one for the phase): the decisions of 9, the measured bytes, the residual risks, how to read an error row (check out `release`, build, open the chunk at line and column); its line in `docs/DECISIONS/README.md`. **ADR 0110**, dated
  notes: §15 `require_step_up(true)`; §26 steps 6 and 7 `BOOKING_WORKER_SECRET`, step 10 the function; with 4.8 the rehearsal in §12 and §16; §24 only if a number changed.
- **Skills:** `linkyo-team-console` (gate, `withStepUp`, "a new function that moves money, deletes or changes rights calls `require_step_up()` right after `require_permission()`", `createTeamMember`, error panel, System card: "a new cron job needs its label, a new
  heartbeat its rule"), `linkyo-supabase` (three migrations, the owner's two functions, TOTP in `config.toml`), `linkyo-qa-release` (specs, the flag in the gates, the forced count), `linkyo-creator-dashboard` (never put a user's words into an `Error`),
  `linkyo-bookings` (the rehearsal).

---

## 7. Builders, files, order

| Builder | Owns (nobody else edits these) |
|---|---|
| **B1 database** | `supabase/migrations/20261224{100000_team_mfa,110000_client_errors,120000_system_state}.sql`; `supabase/tests/{team_mfa,client_errors,system_state,ai}.test.sql`; `supabase/config.toml`; `lib/supabase/database.types.ts` |
| **B2 server and error reports** | `features/admin/mfa/answers.ts`; `features/admin/billing.ts`; `features/moderation/server/decide.ts`, `features/moderation/types.ts`; the routes of 2.5; `app/api/auth/verify/*`, `features/account/server/auth.ts`; `features/errors/**`, `app/api/client-error/*`; `app/global-error.tsx`; the layouts, `error.tsx` and `not-found.tsx` of 3.5 and 3.7; `lib/flags.ts`; `features/legal/*`; `features/app/bookings/types.ts` (one line); `scripts/check-route-budgets.*`, `scripts/check-production-shape-forced.mjs`; `.env.example`, `turbo.json`; their tests |
| **B3 console: second step** | `features/admin/{session,live,actions,types,customer-status}.ts(x)`, `team-screen`, `customer-detail-screen`, `customers-list-screen`, `security-screen`, `activity-screen`, `reports-screen`; new `gate-card.tsx`, `features/admin/mfa/{gate-step,skip,client,gate,setup-qr,step-up}`; `features/admin/orders/*`; `features/referrals/team.ts`; `features/moderation/team.ts`; `features/account/{supabase-store,types}.ts`, `account-screen.tsx`; their tests |
| **B4 System card and error panel** | `features/admin/system/*`; `app/api/admin/system/*`; `features/admin/client-errors*`; `features/admin/overview-screen.tsx`; last: `lib/server/maintenance.ts`, `app/api/maintenance/{bookings,booking-calendars}/*`, `features/bookings/server/rehearsal.ts`; their tests |
| **B5 words, e2e, CI, documents** | `messages/{de,en,ar}.json`, `arabic-bdi.test.ts`; all of `e2e/`; `.github/workflows/ci.yml`; all of `docs/` and `.claude/skills/` |

**Order.**

1. At once, in parallel: **B1** (all of it); **B5** the words and `ci.yml`'s flag; **B2** `answers.ts`, `flags.ts`, `shape.ts`. Each its own commit.
2. After B1's types and B2's first commit: **B2** the rest, **B3**, **B4** (but 4.8), in parallel. B3 exports `backToGate()` from `features/admin/mfa/step-up.tsx` in its first commit; B4 needs it.
3. **B5** the e2e helpers and specs as soon as B1 is done; the specs run when B2–B4 are in. Documents alongside.
4. **B4** 4.8, alone, after B7 is merged.
5. The full gates, then two adversarial reviews: one reads the SQL (can any path give team data or money at `aal1`, or with a factor the member did not register?), one the gate and the reports (can any state leave a member without a way on, or the
   founder without a way back? can anything personal leave the browser?). Fix, gates again, publish.

## 8. Gates

- **B1:** `flock /tmp/linkyo-db.lock -c 'pnpm db:reset && pnpm db:test && pnpm db:lint && pnpm db:types'` (`db:stop` and `db:start` first: `config.toml` changed); each header's rollback once on the local stack, the older tests again, the
  migration again; `vitest run src/lib/supabase/migrations.test.ts`.
- **B2, B3, B4:** vitest of their files, `pnpm lint`, `pnpm typecheck`; B2 also the measured budgets of 3.7.
- **Everything** (skill `linkyo-qa-release`), with `NEXT_PUBLIC_ERROR_REPORTS=1` exported except for the production shape: `pnpm lint`, `pnpm typecheck`, `pnpm test`, the `blocks` and `tokens` tests; the demo build with `check-route-budgets.mjs` and Playwright desktop
  and mobile; the stub build; the real build without and with `NEXT_PUBLIC_BOOKINGS=1`, `@real`, then `@global` with one worker; **once** the eight changed specs with the switch on (one worker, put back after); no secret and no TOTP
  key in `.next/static`; the production shape and its forced run; screenshots of the five cards, the dialog, the Team screen, the error panel and the System card at 390 and 1440 in de, en, ar, looked at by a person.
- **After publishing** (code only; the owner applies the migrations later): `/api/admin/system` without a session 401; `POST /api/client-error` 404; `/de/datenschutz` unchanged; the skill's live check.

### Acceptance

| `docs/PROGRAMME.md:1236-1243` | Proof |
|---|---|
| Switch on: every `admin_*` refuses `aal1` | `team_mfa.test.sql` cases 6, 13 (46 functions found by name, so later ones are covered; `admin_me` is the one exception), G2 |
| Off: they behave as today | cases 4, 5; the 18 older pgTAP files unchanged; the eight specs |
| The switch only as the database owner | case 2 |
| Step-up refuses a code older than 10 minutes | cases 12–17, G3 |
| e2e: enrolment, sign-in with the code, step-up before a role change | M2, M4, G3 |
| The recovery document exists and was tried | `docs/TEAM_MFA.md`, G6 |
| Nobody locked out | case 24, the invariant of 2.6, M1, M6, G6, G7 |
| A forced dashboard crash writes one row without query string or address | `client-errors-real` |
| The beacon adds ≤ 0.3 KB to `/app`'s first load | 3.7, before and after |
| Creator pages and `/b` send nothing | the two budget rows, `island.test.ts`, both client-error specs |
| The card turns red with a stale heartbeat, green with a fresh one; absent for non-owners | `admin-system-real` 1, 4; `state.test.ts` 2, 3; `system_state.test.sql` 2, 3 |
| Each piece while its migration is missing | `answers.test.ts`, `admin-hosted-app`; `receive.test.ts`, `stub-app`; `route.test.ts`, `state.test.ts` 15; `system_state.test.sql` 12 |

---
## 9. Decisions

| # | Decision | Reason | Other way |
|---|---|---|---|
| D1 | The member's factor is registered in our table; registering needs the typed e-mail code in this session, kept by the server | Supabase lets a password session enrol first and gives links and the hand-off the same `amr` as a typed code; `aal2` alone proves "some factor", not "the member's" | Trust `aal2`: a stolen password wins the race |
| D2 | `admin_me()` answers at `aal1`, without permissions | The gate must know what to ask, `/app` who is on the team. The one exception to "every `admin_*`", by name in the test | A new function; an older console would meet a refusing `admin_me()` |
| D3 | The switch is `team_mfa_require(true)`, which refuses while someone is missing | Nobody locked out | The programme's bare `update`; it still works for the database owner |
| D4 | Owners reset members (and themselves) in the console with a fresh code, in every state but `none` | A new phone should not need the SQL editor; `lost` and `foreign` have no other way on | SQL only |
| D5 | Step-up does nothing while the switch is off; B8's functions are always strict | "Off: they behave as today"; ADR 0110 §15 | – |
| D6 | Step-up on 12 functions: money, deleting, rights, taking Pro away. Not on suspending, moderation, blocking, notes, giving Pro | The others can be undone and are often urgent | Add suspending |
| D7 | Every gate step can be skipped while the switch is off; it asks again on a full load | Members set it up before O.7e, nobody is stopped from working | Only an entry on the Team screen |
| D8 | One factor per member, no recovery codes; the reset is the recovery | Supabase's recovery codes are off and experimental | Two factors |
| D9 | The demo's team token opens nothing with real accounts | It would walk past the second step | Unset the variable by hand |
| D10 | `admin_add_member` gets the last-owner guard, the three team functions a lock | An existing way to lose the last owner, in functions copied whole anyway | A separate fix |
| D11 | Error reports behind `NEXT_PUBLIC_ERROR_REPORTS`, off | Else this release would put a new section on the live Datenschutz and start sending before the owner has read it | Live with the release |
| D12 | A layout island, not `instrumentation-client.ts`; `fetch` without cookies and with the origin as referrer, not `sendBeacon` | That file is in every page, creator pages included; `sendBeacon` sends the session cookie; the default policy leaks the address | The programme's text |
| D13 | `/app` and `/admin` only; the ratchet stays 339,228 B, paid by the lazy `ShellNotFound` | ADR 0110 §21; 51 B free | A raise of ≤ 300 B, in the ADR |
| D14 | Scrub in the browser, again on the server, and refuse in the table; keep 30 days, 200 kinds a day, 10,000 of a kind, 20 a minute | Three independent checks; same 30 days as sign-ins | – |
| D15 | Only owners read the errors; browser family and device class are kept, no version | "Only Safari" is often the answer | `security.view` |
| D16 | The card counts browser errors "since yesterday" | A row counts by Berlin day; "today" would turn green at midnight in the middle of an incident | A rolling 24 hours needs time rows |
| D17 | A failing provider is judged by attempts (2 look, 4 act), not by the queue's age | Each failure moves `due_at` into the future, so "due" never shows an outage | – |
| D18 | Booking parts show grey while bookings are off, to owners only | O.7 needs them; nothing public changes | Hide them |
| D19 | The job routes rehearse with `BOOKING_WORKER_SECRET` while the flag is off (4.8) | O.7d and ADR 0110 §26 want the heartbeat before the flag, and today's routes make that impossible. It sends nothing and keeps every public 404 | Documents only: the check moves behind O.7h |
| D20 | Owner = `team.manage` **and** the role itself for the card; no new permission | A permission given to admins later must not open it | – |
| D21 | One ADR for the phase, dated notes in ADR 0110 | – | – |

### 9.1 Only the owner can answer (building does not wait: the default is built)

| # | Question | Default until he answers |
|---|---|---|
| O1 | Is the Datenschutz passage on failure reports right (3.8)? For the lawyer: legal basis Art. 6 Abs. 1 lit. f, and § 25 TDDDG for reading the error in the browser | `NEXT_PUBLIC_ERROR_REPORTS` stays off; nothing is sent, the live page is unchanged |
| O2 | When are the three migrations applied to the hosted project (with O.7b, in order)? | Not applied; the console and the site behave as today |
| O3 | When does the second step become a must (`team_mfa_require(true)`, O.7e)? | Off; members see the set-up once the migration is there and can skip it |
| O4 | Who is the second owner (O.6)? | One owner; the reset then goes through the SQL editor (`TEAM_MFA.md`) |
| O5 | Does the Supabase dashboard account have its own second factor, reachable from two devices? It is the last way back in | Do not switch O3 on before |
| O6 | In hosted Auth: TOTP on (it is by default), "Secure email change" on, and Supabase's own e-mails "factor added / removed" once SMTP works? | Checked at go-live row 16; no e-mail from us |
| O7 | A team account separate from the one in the iPhone app? (Each code signs the app out) | Said in the set-up card and `TEAM_MFA.md`; no technical block |
| O8 | `BOOKING_WORKER_SECRET` in Vercel and as `worker_secret` in Vault (O.7c, O.7d) | Unset: the jobs answer 404 and the card shows them grey |

## 10. The critics' points and what became of them

Each was checked against the code or run; all were right.

| Point | Checked by | Settled in |
|---|---|---|
| **MFA 1.** The iPhone hand-off gives an `otp` session without the mailbox | `app/api/auth/handoff` returns a `token_hash` link from a live session | `team_mail_proofs`, 2.4, `mail` words, M5, M6; tests 18–20 |
| **2.** Nobody could reset a `lost` or `foreign` member | the draft showed the button only with `mfaSince` | `admin_team().mfa`, 2.8, M6, G7 |
| **3.** The `foreign` card had no way past | the draft's `gateStep` | 2.6's invariant, M6 |
| **4.** `supabase.spec.ts` opens the console as an unenrolled owner | :285-333, :414-427, run by `ci.yml` | 6.2 |
| **5.** `admin_set_subscription` avoids the step-up under another action name | its body: `action` is only a log word | the condition looks at the plan and status; tests 14, 15; G4 |
| **6.** A session ended elsewhere looked like "failed" for ever | auth-js `AuthSessionMissingError` | `session` in 2.6, M7, M9 |
| Smaller: every `mfaRequired` to the gate; the truthy word; the skip per account; taking Pro for life away; the only owner's words; `errors.off`; the 404 of the AI route | code read | 2.5–2.8, 5, D6 |
| **Errors 1.** `Referer` carries order ids and the query | `next.config.ts`: `strict-origin-when-cross-origin` | `referrerPolicy: "origin"`, unit and real test |
| **2.** `BookingsError` can hold Postgres' DETAIL | `real-client.ts` `error.details` | 3.4: message, scrub rule, table check, wider guard test |
| **3.** Hosts, IPs, `is not a valid URL` and the like passed | run: they did | new rules, 36 new vectors, 600,000 random strings |
| **4.** Browsers and devices came from the newest day only | the SQL | the whole range; test 8 with two days |
| **5.** Three lint errors in the draft | run | the files in `H/code` lint clean |
| Smaller: rows of one instant; new scripts on public pages; the stub's call list; skip without the flag; what the draft of the Datenschutz names; Arabic plural; no `details`; budget rows over the framework files | checked | 3.7–3.10, 6.3, 5 |
| **System 1.** The two specs disagreed on `client_errors`, and "today" clears at midnight | both read side by side | "since yesterday", D16 |
| **2.** A provider outage stayed green | run: after three failures `due` is 0 | `retrying`, `maxAttempts`, D17; test 8 |
| **3.** A scheduler that never ran was "fine" | the draft's rule | `schedulerDown`, never-run rule, `cronAll` |
| **4.** No parity row at all was silent | the draft's rule | `parityNever` |
| **5.** Arabic: "update" for four things | the words | "ملف قاعدة البيانات" for a migration, "الحالة عند الساعة" for the time, "صنّاع المحتوى" for creators |
| Smaller: `capture` on Vercel; `mfaRequired` in the route; a test job of its own; `{when}` after a colon; one bounce is no alarm; "email" in English; queued mail after a switch-off; tables open; unset variables in the test | checked | 4.2–4.8, 6.3 |
| O.7d's check cannot pass today | both job routes are a 404 while the flag is off | D19, 4.8, 6.5 |

## 11. Risks

| # | Risk | Answer |
|---|---|---|
| R1 | The founder is locked out | Off by default; the switch refuses until everyone has it; reset and off from the SQL editor; G6 runs the recovery; O5 before the switch |
| R2 | Someone with the member's **mailbox** sets it up first | They could sign in as the member today too; the log and the Team screen show it, the owner asks each member before switching on |
| R3 | A stolen `aal2` session | Reads what the member may read until it ends; none of the 12 actions without a fresh code; a factor it adds counts for nothing; if it removes the real one the member is `lost`. Within 10 minutes of a code it can do everything |
| R4 | A code signs the member out of the iPhone app | Said in the card and the document (O7) |
| R5 | The hosted project's `postgres` may not delete from `auth.mfa_factors` | The migration warns, go-live row 16 checks, the switch waits |
| R6 | PGlite is not Supabase: real `auth`, `cron`, `net` and Storage claims may differ | B1's first run on the local stack; G5 for Storage |
| R7 | Flooding of `/api/client-error` with forged reports | 20 a minute and address per instance, 200 kinds a day; the worst case hides new real kinds until midnight and the panel says so |
| R8 | A plain name in a message of our own | The guard test (3.4), 200 characters, 30 days, owners only |
| R9 | The byte estimates of 3.7 are wrong | The way out stands there, in order |
| R10 | A card that is always amber gets ignored, or a green one is wrong | Nothing is amber that nobody needs yet; one line per cause; heartbeat, queue, attempts and results each have their own rule. Thresholds in one constant |
| R11 | Right after the migration an hourly task has not run yet: up to an hour amber | True, and it clears by itself |
| R12 | A rehearsed heartbeat stays green after bookings are switched off again while e-mails wait | The tile then says how many wait |
| R13 | B7 changes a name this phase reads (`booking-calendars`, `connections`, `calendar_stale_minutes`) | Check again after B7's merge; the pgTAP cases 9 and 12 fail otherwise |
| R14 | Five builders in one tree | The table of 7; explicit paths in every commit |

---
## Appendix A. The three migrations, whole

The same text as the files in `H/sql/`.

### 20261224100000_team_mfa.sql

```sql
-- A second factor for the team area (programme H2.1; ADR <n>; ADR 0110 §15 and decision 30).
--
-- It changes nobody's access when it is applied: team_settings.mfa_required is false. While it is true, every team
-- permission also needs a session raised by the member's own registered authenticator app, and actions that move money,
-- delete an account or change rights need a code typed in the last 10 minutes.
--
-- New: tables team_settings (one row, the switch) and team_mail_proofs (who typed the code from their mailbox, when, in
-- which session); team_members.mfa_factor_id and mfa_since; team_mfa_required(), team_mfa_session(), team_mfa_ok(),
-- team_mfa_state(member), session_code_at(), team_mail_fresh(), require_step_up(always), team_mfa_clear(member)
-- (internal); team_mail_proof(member, signed_in_session) (the server, after a typed sign-in code);
-- team_mfa_register(factor) (a member, for themselves); admin_reset_member_mfa(member) (owners); team_mfa_require(on)
-- and team_mfa_reset(email) (the database owner in the SQL editor only).
--
-- Changed, each copied whole, same signature and grants: has_permission, require_permission, admin_me, admin_team,
-- admin_add_member, admin_set_role, admin_remove_member, admin_delete_customer, admin_set_subscription (from
-- 20261119100200_team.sql); admin_set_reward (20261121120000_referrals.sql); admin_refund_order,
-- admin_resolve_withdrawal, admin_resolve_cancellation (20261123100500_team_fixes.sql); admin_pro_refund_target,
-- admin_pro_subscription_target (20261124100100_admin_money.sql). The policy "team members see the team" asks for the
-- second factor too.
--
-- Tests: supabase/tests/team_mfa.test.sql. Recovery: docs/TEAM_MFA.md. Hosted: docs/SUPABASE_SETUP.md entry 27, go-live
-- row 16. Never apply it to the hosted project without the founder's go-ahead. The app works without it.
--
-- Rollback (in this order; first reset each member, or their factor stays and Supabase then refuses a change of their
-- e-mail without a code that no screen asks for):
--   select public.team_mfa_reset(u.email) from public.team_members m join auth.users u on u.id = m.user_id;
--   alter policy "team members see the team" on public.team_members using (public.my_team_role() is not null);
--   -- restore whole, as create or replace, the 15 functions named above from the files named above;
--   drop function public.admin_reset_member_mfa(uuid), public.team_mfa_register(uuid), public.team_mfa_reset(text),
--     public.team_mfa_require(boolean), public.team_mail_proof(uuid, uuid), public.team_mfa_clear(uuid),
--     public.require_step_up(boolean), public.team_mail_fresh(), public.session_code_at(), public.team_mfa_state(uuid),
--     public.team_mfa_ok(), public.team_mfa_session(), public.team_mfa_required();
--   drop table public.team_mail_proofs, public.team_settings;
--   alter table public.team_members drop column mfa_factor_id, drop column mfa_since;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.admin_set_reward(uuid,public.reward_kind,boolean,text)') is null then
    raise exception 'team_mfa needs 20261121120000_referrals.sql first';
  end if;
  if to_regprocedure('public.admin_pro_subscription_target(uuid,text)') is null then
    raise exception 'team_mfa needs 20261124100100_admin_money.sql first';
  end if;
  if to_regprocedure('public.admin_moderate(uuid,text,text,text,text,uuid)') is null then
    raise exception 'team_mfa needs 20261204100000_manual_publishing.sql first';
  end if;
  if to_regclass('auth.mfa_factors') is null or not exists (
       select 1 from pg_attribute where attrelid = 'auth.sessions'::regclass and attname = 'factor_id' and not attisdropped) then
    raise exception 'team_mfa needs Supabase Auth with its MFA tables';
  end if;
  -- Without this the reset cannot remove a factor. A warning, not an error: this file must never hold up later ones.
  if not has_table_privilege(current_user, 'auth.mfa_factors', 'delete') then
    raise warning 'team_mfa: % may not delete from auth.mfa_factors; do not switch mfa_required on', current_user;
  end if;
end;
$$;

-- ── The switch, the member's own factor, the proof from the mailbox ─────────────────────────
/** The team's own settings: one row. Only the database owner changes it (SQL editor), never the app. */
create table public.team_settings (
  id boolean primary key default true check (id),
  mfa_required boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.team_settings default values;
alter table public.team_settings enable row level security;
revoke all on public.team_settings from public, anon, authenticated, service_role;
-- scripts/check-bookings-live.mjs (B8) reads it.
grant select on public.team_settings to service_role;

-- The member's registered second factor (auth.mfa_factors.id). No foreign key: a factor that is gone must show as gone
-- ('lost'), not free the member for a new one.
alter table public.team_members
  add column mfa_factor_id uuid,
  add column mfa_since timestamptz,
  add constraint mfa_both check ((mfa_factor_id is null) = (mfa_since is null));

/**
 * The last time a member typed the 6-digit code from their mailbox, and in which session. Supabase's own `amr` cannot
 * say that: a link and the iPhone app's hand-off give the same 'otp' entry without anybody opening the mailbox.
 */
create table public.team_mail_proofs (
  user_id uuid primary key references public.team_members (user_id) on delete cascade,
  session_id uuid not null,
  proven_at timestamptz not null default now()
);
alter table public.team_mail_proofs enable row level security;
-- No policies and no rights: only the functions below touch it.
revoke all on public.team_mail_proofs from public, anon, authenticated, service_role;

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────
/** Whether the team must use the second factor. A missing row counts as off. */
create function public.team_mfa_required() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select mfa_required from public.team_settings where id), false);
$$;

/**
 * Whether this session was raised by the caller's registered factor: the token says aal2, its session still exists in
 * auth.sessions, that session's factor is the registered one, and the factor is still there and verified. So a reset or
 * a sign-out ends team access at once, not when the token runs out, and a factor added later by someone else counts
 * for nothing.
 */
create function public.team_mfa_session() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := auth.jwt();
  session_ref text := claims ->> 'session_id';
begin
  if claims ->> 'aal' is distinct from 'aal2' or session_ref is null
     or session_ref !~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    join auth.mfa_factors f on f.id = m.mfa_factor_id and f.user_id = m.user_id
      and f.factor_type = 'totp' and f.status = 'verified'
    join auth.sessions s on s.id = session_ref::uuid and s.user_id = m.user_id and s.factor_id = f.id
    where m.user_id = auth.uid()
  );
end;
$$;

/** May this session use the team area: the second factor is not required, or this session has it. */
create function public.team_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select case when public.team_mfa_required() then public.team_mfa_session() else true end;
$$;

/**
 * Where a member stands, for admin_me() and admin_team() alike: { state, factor, since }. 'none': no factor;
 * 'registered': their own, live; 'foreign': a verified factor nobody registered (a set-up cut off, or somebody else's);
 * 'lost': registered, but gone at Supabase. Null for anybody who is not on the team.
 */
create function public.team_mfa_state(member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'state', case when r.id is not null then 'registered' when m.mfa_factor_id is not null then 'lost'
                  when f.id is not null then 'foreign' else 'none' end,
    'factor', case when m.mfa_factor_id is null then f.id else r.id end,
    'since', case when r.id is not null then m.mfa_since end)
  from public.team_members m
  left join auth.mfa_factors r on r.id = m.mfa_factor_id and r.user_id = m.user_id
    and r.factor_type = 'totp' and r.status = 'verified'
  left join lateral (
    select x.id from auth.mfa_factors x
    where x.user_id = m.user_id and x.factor_type = 'totp' and x.status = 'verified'
    order by x.created_at desc limit 1) f on true
  where m.user_id = team_mfa_state.member;
$$;

/** When this session's last authenticator code was typed (the 'totp' entry of the token's amr), or null. A refresh keeps the time. */
create function public.session_code_at() returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  entries jsonb := auth.jwt() -> 'amr';
  latest numeric;
begin
  if entries is null or jsonb_typeof(entries) <> 'array' then
    return null;
  end if;
  select max(case when jsonb_typeof(e) = 'object' and jsonb_typeof(e -> 'timestamp') = 'number'
                  then (e ->> 'timestamp')::numeric end) into latest
  from jsonb_array_elements(entries) e
  where jsonb_typeof(e) = 'object' and e ->> 'method' = 'totp';
  return to_timestamp(latest::double precision);
end;
$$;

/** Whether the code from the mailbox was typed in this very session in the last 60 minutes. */
create function public.team_mail_fresh() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_mail_proofs p
    where p.user_id = auth.uid() and p.session_id::text = auth.jwt() ->> 'session_id'
      and p.proven_at > now() - interval '60 minutes');
$$;

/**
 * The step-up: a code from the registered factor, typed in this session in the last 10 minutes; otherwise
 * 'linkyo:stepUpRequired' (or 'linkyo:mfaRequired' when the session has no second step at all). Nothing while the
 * team need not use the factor, except with `always` (visitor data, ADR 0110 §15). Call it right after
 * require_permission(), before anything is read or locked.
 */
create function public.require_step_up(always boolean default false) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  typed_at timestamptz;
begin
  if not coalesce(always, true) and not public.team_mfa_required() then
    return;
  end if;
  if not public.team_mfa_session() then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  typed_at := public.session_code_at();
  if typed_at is null or typed_at <= now() - interval '10 minutes' or typed_at > now() + interval '1 minute' then
    raise exception 'linkyo:stepUpRequired' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.team_mfa_required(), public.team_mfa_session(), public.team_mfa_state(uuid),
  public.session_code_at(), public.team_mail_fresh(), public.require_step_up(boolean)
  from public, anon, authenticated, service_role;
-- The team_members policy runs as the reader, so signed-in accounts may ask. It says nothing about anyone else.
revoke execute on function public.team_mfa_ok() from public, anon, service_role;
grant execute on function public.team_mfa_ok() to authenticated;

/**
 * The server calls this right after a member typed the 6-digit code from their mailbox (/api/auth/verify), never for a
 * link, a password or the iPhone app's hand-off. True when it was kept: only for a team member's own live session.
 */
create function public.team_mail_proof(member uuid, signed_in_session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.team_mail_proofs as p (user_id, session_id, proven_at)
  select m.user_id, s.id, now()
  from public.team_members m
  join auth.sessions s on s.id = team_mail_proof.signed_in_session and s.user_id = m.user_id
  where m.user_id = team_mail_proof.member
  on conflict (user_id) do update set session_id = excluded.session_id, proven_at = excluded.proven_at;
  return found;
end;
$$;
revoke execute on function public.team_mail_proof(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_mail_proof(uuid, uuid) to service_role;

-- ── The two checks everything stands on ─────────────────────────────────────────────────────
-- `case`, not `and`: customers, for whom policies call this per row, stop at the first lookup.
create or replace function public.has_permission(wanted text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when exists (
    select 1 from public.team_members m
    join public.role_permissions r on r.role = m.role
    where m.user_id = auth.uid() and r.permission = wanted
  ) then public.team_mfa_ok() else false end;
$$;

create or replace function public.require_permission(wanted text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.has_permission(wanted) then
    return;
  end if;
  -- The role allows it, so what is missing is the second factor: the console then asks for the code.
  if exists (
    select 1 from public.team_members m
    join public.role_permissions r on r.role = m.role
    where m.user_id = auth.uid() and r.permission = wanted
  ) then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  raise exception 'linkyo:forbidden' using errcode = '42501';
end;
$$;

-- The one policy that asked for the role without has_permission().
alter policy "team members see the team" on public.team_members
  using (public.my_team_role() is not null and public.team_mfa_ok());

-- ── Reading the team ────────────────────────────────────────────────────────────────────────
/**
 * The caller's role, permissions and second factor; null when the caller is not on the team. The one team function that
 * answers without the second factor: the console's gate reads here what to ask for. Without it `permissions` is empty.
 */
create or replace function public.admin_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  my_role public.team_role := public.my_team_role();
  passed boolean;
  step jsonb;
begin
  if my_role is null then
    return null;
  end if;
  passed := public.team_mfa_ok();
  step := public.team_mfa_state(auth.uid());
  return jsonb_build_object(
    'role', my_role,
    'email', (select email from auth.users where id = auth.uid()),
    'permissions', case when passed then
      (select coalesce(jsonb_agg(permission order by permission), '[]'::jsonb)
       from public.role_permissions where role = my_role) else '[]'::jsonb end,
    'mfa', jsonb_build_object(
      'required', public.team_mfa_required(),
      'ok', passed,
      'here', public.team_mfa_session(),
      'state', step -> 'state',
      'factor', step -> 'factor',
      'mailFresh', public.team_mail_fresh())
  );
end;
$$;

create or replace function public.admin_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.my_team_role() is null then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  if not public.team_mfa_ok() then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.user_id, 'email', u.email, 'role', m.role, 'addedAt', m.added_at,
      'name', coalesce(nullif(s.page #>> '{profile,displayName}', ''), split_part(u.email, '@', 1)),
      'mfa', public.team_mfa_state(m.user_id) ->> 'state', 'mfaSince', public.team_mfa_state(m.user_id) ->> 'since'
    ) order by m.added_at)
    from public.team_members m
    join auth.users u on u.id = m.user_id
    left join public.sites s on s.profile_id = m.user_id
  ), '[]'::jsonb);
end;
$$;

-- ── Actions that need a fresh code ──────────────────────────────────────────────────────────
-- In each, require_step_up() stands directly after require_permission(): before anything is read, locked or refused.
/** Adds someone who already has an account to the team (they sign up first). */
create or replace function public.admin_add_member(member_email text, member_role public.team_role) returns void
language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  select id into member from auth.users where lower(email) = lower(trim(member_email));
  if member is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The same guard as admin_set_role: adding the only owner again with another role would leave the team without one.
  if member_role <> 'owner'
     and (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  insert into public.team_members (user_id, role, added_by) values (member, member_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  perform public.audit('member.add', member, lower(trim(member_email)), jsonb_build_object('role', member_role));
end;
$$;

create or replace function public.admin_set_role(member uuid, member_role public.team_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  if member_role <> 'owner'
     and (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  update public.team_members set role = member_role where user_id = member;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.role', member, coalesce((select email from auth.users where id = member), ''),
    jsonb_build_object('role', member_role));
end;
$$;

create or replace function public.admin_remove_member(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  if (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  delete from public.team_members where user_id = member;
  if found then
    -- They keep a customer account: with a factor left, Supabase would ask for a code no customer screen can take.
    delete from auth.mfa_factors where user_id = member;
  end if;
  perform public.audit('member.remove', member, coalesce((select email from auth.users where id = member), ''));
end;
$$;

/** Deletes a customer and everything they own. Owners only; never yourself or a team member. */
create or replace function public.admin_delete_customer(customer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  label text := public.customer_label(customer);
begin
  perform public.require_permission('customers.delete');
  perform public.require_step_up();
  if customer = auth.uid() or exists (select 1 from public.team_members where user_id = customer) then
    raise exception 'linkyo:notYourself' using errcode = 'P0001';
  end if;
  delete from auth.users where id = customer;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('customer.delete', customer, coalesce(label, ''));
end;
$$;

/**
 * Changes a subscription by hand (support cases; Stripe will write the same table). `action` is
 * what the console did, for the activity log: plan, trial, cancel or resume.
 */
create or replace function public.admin_set_subscription(
  customer uuid,
  action text,
  plan public.plan,
  status public.subscription_status default null,
  started_at timestamptz default null,
  trial_ends_at timestamptz default null,
  canceled_at timestamptz default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('billing.manage');
  -- Taking Pro away asks for a fresh code. has_pro() counts 'active' and 'trialing' only, so any other status ends it.
  if action = 'cancel' or not coalesce(admin_set_subscription.plan = 'pro'
       and admin_set_subscription.status in ('active', 'trialing'), false) then
    perform public.require_step_up();
  end if;
  if action not in ('plan', 'trial', 'cancel', 'resume') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = customer) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  insert into public.subscriptions as s (profile_id, plan, status, started_at, trial_ends_at, canceled_at)
  values (
    customer, admin_set_subscription.plan,
    case when admin_set_subscription.plan = 'free' then null else admin_set_subscription.status end,
    admin_set_subscription.started_at, admin_set_subscription.trial_ends_at, admin_set_subscription.canceled_at
  )
  on conflict (profile_id) do update set
    plan = excluded.plan, status = excluded.status, started_at = excluded.started_at,
    trial_ends_at = excluded.trial_ends_at, canceled_at = excluded.canceled_at;
  perform public.audit('customer.' || action, customer, public.customer_label(customer),
    jsonb_build_object('plan', admin_set_subscription.plan, 'status', admin_set_subscription.status));
end;
$$;

/** Give or remove a reward by hand. Pro for life needs billing.manage. */
create or replace function public.admin_set_reward(customer uuid, kind public.reward_kind, granted boolean, why text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission(case when kind = 'pro_for_life' then 'billing.manage' else 'customers.manage' end);
  -- Taking Pro for life away is ending a paid right by hand, like admin_set_subscription.
  if kind = 'pro_for_life' and granted is not true then
    perform public.require_step_up();
  end if;
  if not exists (select 1 from public.profiles where id = customer) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if granted then
    -- The conflict target names the key, not its columns: `kind` is also this function's argument.
    insert into public.rewards (profile_id, kind, source) values (customer, admin_set_reward.kind, 'team')
    on conflict on constraint rewards_pkey do update set revoked_at = null, revoked_by = null, revoke_reason = null;
  else
    update public.rewards w set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(coalesce(why, ''), 200)
    where w.profile_id = customer and w.kind = admin_set_reward.kind and w.revoked_at is null;
    if not found then
      raise exception 'linkyo:notFound' using errcode = 'P0001';
    end if;
    if kind = 'verification_review' then
      update public.verification_requests set state = 'declined', decline_reason = 'other', decided_at = now(),
        reviewer_id = auth.uid()
      where profile_id = customer and state = 'requested';
    end if;
  end if;
  perform public.audit(case when granted then 'reward.restore' else 'reward.revoke' end, customer,
    public.customer_label(customer), jsonb_build_object('kind', kind, 'why', left(coalesce(why, ''), 200)));
end;
$$;

/** approve (sets the blue check, as admin_set_verified does) or decline (with a reason). */
create or replace function public.admin_review_verification(request uuid, decision text, reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  found_request public.verification_requests;
begin
  perform public.require_permission('creators.verify');
  if decision is null or decision not in ('approve', 'decline') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  select * into found_request from public.verification_requests where id = request for update;
  if found_request.id is null or found_request.state <> 'requested' then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_request.profile_id = auth.uid() then
    raise exception 'linkyo:notYourself' using errcode = 'P0001';
  end if;
  if decision = 'approve' then
    update public.profiles set verified = true where id = found_request.profile_id;
    -- sites_guard copies the badge into the page, as admin_set_verified does.
    update public.sites set updated_at = now() where profile_id = found_request.profile_id;
    update public.verification_requests set state = 'approved', reviewer_id = auth.uid(), decided_at = now()
    where id = request;
  else
    if reason is null or reason not in ('profileNotLinked', 'identityUnclear', 'impersonation', 'other') then
      raise exception 'linkyo:invalidAction' using errcode = 'P0001';
    end if;
    update public.verification_requests set state = 'declined', decline_reason = reason, reviewer_id = auth.uid(),
      decided_at = now()
    where id = request;
  end if;
  perform public.audit('verification.' || decision, found_request.profile_id,
    public.customer_label(found_request.profile_id), jsonb_build_object('request', request, 'reason', reason));
end;
$$;

/**
 * The team decides to refund an order (the voluntary money-back or any full refund). Called as the
 * team member before the route asks Stripe: checks `billing.manage`, writes who decided it into the
 * activity log and the order's timeline, and answers what to refund. Refused (linkyo:locked)
 * - while a withdrawal waits: that refund is decided under "withdrawals and cancellations", or it
 *   would be booked as the once-per-account money-back;
 * - once the order is withdrawn, or refunded under a kind the team chose. An order Stripe's report
 *   marked 'goodwill' stays open, so a refund whose record failed can be sent again.
 */
create or replace function public.admin_refund_order(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_order public.orders;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  select * into found_order from public.orders o where o.id = target for update;
  if found_order.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_order.withdrawal_pending or found_order.status = 'withdrawn'
     or (found_order.status = 'refunded' and found_order.refund_kind is distinct from 'goodwill') then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  if found_order.stripe_payment_intent is not null then
    -- One timeline entry per member, however often the request is sent again.
    if not exists (
      select 1 from public.order_events e
      where e.order_id = found_order.id and e.kind = 'refund_requested' and e.actor = auth.uid()
    ) then
      perform public.order_event(found_order.id, 'refund_requested', jsonb_build_object('amount', found_order.amount_cents));
    end if;
    perform public.audit('order.refund', found_order.profile_id, found_order.number,
      jsonb_build_object('order', found_order.id, 'amountCents', found_order.amount_cents));
  end if;
  return jsonb_build_object(
    'paymentIntent', found_order.stripe_payment_intent,
    'amountCents', found_order.amount_cents,
    'voluntaryUsed', found_order.profile_id is not null and exists (
      select 1 from public.orders x
      where x.profile_id = found_order.profile_id and x.id <> found_order.id and x.refund_kind = 'voluntary'
    )
  );
end;
$$;

/**
 * The team decides a withdrawal. 'rejected' needs a note; 'accepted' waits for the refund, or ends
 * the order at once when nothing is refunded. Returns what the route needs for Stripe and the e-mail.
 *
 * The request is finished (`handled_at`) only when nothing is left to do: at once for a rejection
 * and for an acceptance without a refund; for an acceptance with a refund when the refund is on
 * record (record_refund, settle_withdrawal). Until then it stays in the open list with its deadline,
 * and the route can finish the same decision again.
 *
 * One contract is withdrawn once: accepting is refused (linkyo:locked) when the order is already
 * withdrawn or refunded, the Pro contract already reversed, or another declaration for the same
 * contract was accepted. A second declaration is then only marked as handled.
 *
 * Locks: the contract first (order or entitlement), then the declaration, as record_refund does.
 */
create or replace function public.admin_resolve_withdrawal(
  target uuid, decision text, note text default null, refund_cents integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_withdrawal public.withdrawals;
  found_order public.orders;
  found_entitlement public.entitlements;
  finished boolean;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if decision is null or decision not in ('accepted', 'rejected')
     or (decision = 'rejected' and nullif(trim(note), '') is null)
     or refund_cents < 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into found_withdrawal from public.withdrawals w where w.id = target;
  if found_withdrawal.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into found_order from public.orders o where o.id = found_withdrawal.order_id for update;
  select * into found_entitlement from public.entitlements e where e.id = found_withdrawal.entitlement_id for update;
  select * into found_withdrawal from public.withdrawals w where w.id = target for update;
  if found_withdrawal.decision is not null or found_withdrawal.handled_at is not null then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  if decision = 'accepted' then
    if found_order.id is not null and (
         found_order.status in ('refunded', 'withdrawn')
         or exists (select 1 from public.withdrawals x
                    where x.order_id = found_order.id and x.id <> target and x.decision = 'accepted')
       ) then
      raise exception 'linkyo:locked' using errcode = 'P0001';
    end if;
    if found_order.id is null and found_entitlement.id is not null and (
         found_entitlement.status = 'refunded'
         or exists (select 1 from public.withdrawals x
                    where x.entitlement_id = found_entitlement.id and x.id <> target and x.decision = 'accepted')
       ) then
      raise exception 'linkyo:locked' using errcode = 'P0001';
    end if;
    if found_order.id is not null and refund_cents > found_order.amount_cents then
      raise exception 'linkyo:invalid' using errcode = 'P0001';
    end if;
  end if;
  finished := decision = 'rejected'
    or (found_order.id is not null and refund_cents = 0)
    or (found_order.id is null and found_entitlement.id is null);
  update public.withdrawals w set
    decision = admin_resolve_withdrawal.decision,
    refund_cents = admin_resolve_withdrawal.refund_cents,
    note = coalesce(nullif(trim(admin_resolve_withdrawal.note), ''), w.note),
    handled_at = case when finished then now() end,
    handled_by = auth.uid()
  where w.id = target;
  if found_order.id is not null then
    if decision = 'rejected' then
      -- Work resumes, unless another declaration for this order still waits.
      update public.orders o set withdrawal_pending = o.status not in ('refunded', 'withdrawn') and exists (
        select 1 from public.withdrawals x
        where x.order_id = o.id and x.id <> target and x.handled_at is null
      )
      where o.id = found_order.id;
      perform public.order_event(found_order.id, 'withdrawal_rejected', jsonb_build_object('withdrawal', target));
    else
      perform public.order_event(found_order.id, 'withdrawal_accepted',
        jsonb_build_object('withdrawal', target, 'refundCents', refund_cents));
      if refund_cents = 0 then
        update public.orders o set status = 'withdrawn', withdrawn_at = now(), withdrawal_pending = false
        where o.id = found_order.id;
      end if;
    end if;
  end if;
  perform public.audit('withdrawal.' || decision, found_withdrawal.profile_id,
    coalesce(found_order.number, found_withdrawal.contract), jsonb_build_object('withdrawal', target, 'refundCents', refund_cents));
  return jsonb_build_object(
    'paymentIntent', coalesce(found_order.stripe_payment_intent, (
      select i.payment_intent from public.invoices i
      where found_entitlement.stripe_subscription_id is not null
        and i.subscription = found_entitlement.stripe_subscription_id and i.status = 'paid'
      order by i.at desc limit 1)),
    'subscription', found_entitlement.stripe_subscription_id,
    'accountEmail', (select u.email from auth.users u where u.id = found_withdrawal.profile_id),
    'locale', coalesce(found_order.locale, (select p.locale from public.profiles p where p.id = found_withdrawal.profile_id))
  );
end;
$$;

/**
 * The team decides a cancellation: scheduled (an ordinary one that was held or that Stripe did not
 * take when it arrived), ended, rejected or resumed. All but 'scheduled' need a note (for resumed:
 * the account holder's request from the account's e-mail). The route then calls Stripe and
 * confirm_cancellation. A decided cancellation stays decided (linkyo:locked): a second member's
 * stale list cannot end what the first one rejected, and nothing is done or mailed twice.
 */
create or replace function public.admin_resolve_cancellation(target uuid, decision text, note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_cancellation public.cancellations;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if decision is null or decision not in ('scheduled', 'ended', 'rejected', 'resumed')
     or (decision <> 'scheduled' and nullif(trim(note), '') is null) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into found_cancellation from public.cancellations c where c.id = target for update;
  if found_cancellation.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.cancellation_step_allowed(found_cancellation.decision, decision)
     or (found_cancellation.decision is null and found_cancellation.handled_at is not null)
     or (decision = 'scheduled' and (found_cancellation.kind <> 'ordinary' or found_cancellation.decision is not null)) then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  update public.cancellations c set
    note = coalesce(nullif(trim(admin_resolve_cancellation.note), ''), c.note), handled_by = auth.uid()
  where c.id = target;
  perform public.audit('cancellation.' || decision, found_cancellation.profile_id, found_cancellation.contract,
    jsonb_build_object('cancellation', target, 'note', nullif(trim(note), '')));
  return jsonb_build_object(
    'subscription', (select e.stripe_subscription_id from public.entitlements e where e.id = found_cancellation.entitlement_id),
    'accountEmail', (select u.email from auth.users u where u.id = found_cancellation.profile_id)
  );
end;
$$;

/**
 * The team refunds a paid Pro invoice. Called as the member before the route asks Stripe: checks
 * `billing.manage` and answers what to refund (the log follows once Stripe refunded and it is on
 * record: admin_pro_money_done). Refused
 * with linkyo:notFound (not this customer's invoice) or linkyo:locked (not paid: failed or already
 * refunded; or a withdrawal of this subscription waits: that refund is decided under withdrawals
 * and cancellations). The route records it as Stripe's webhook does ('goodwill'): Pro goes on,
 * only an accepted withdrawal reverses the contract (record_refund).
 */
create or replace function public.admin_pro_refund_target(customer uuid, invoice text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_invoice public.invoices;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  select * into found_invoice from public.invoices i
  where i.id = admin_pro_refund_target.invoice and i.profile_id = admin_pro_refund_target.customer
  for update;
  if found_invoice.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_invoice.status <> 'paid' or (found_invoice.subscription is not null and exists (
       select 1 from public.withdrawals w
       join public.entitlements e on e.id = w.entitlement_id
       where e.stripe_subscription_id = found_invoice.subscription
         and w.handled_at is null and w.decision is distinct from 'rejected'
     )) then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'paymentIntent', found_invoice.payment_intent,
    'amountCents', found_invoice.amount_cents,
    'locale', (select p.locale from public.profiles p where p.id = admin_pro_refund_target.customer)
  );
end;
$$;

/**
 * The team ends a customer's Stripe Pro at the end of the paid period ('cancel') or takes that back
 * ('resume'). Called as the member before the route asks Stripe: checks `billing.manage` and answers
 * the subscription (the log follows once Stripe did it: admin_pro_money_done). linkyo:notFound
 * without a running Stripe subscription (Pro the team gave by hand is changed with
 * admin_set_subscription; no money is involved there). linkyo:customerCancelled for 'resume' while
 * the customer's own cancellation (/kuendigen, § 312k BGB) is open or scheduled: taking that back
 * needs the customer's request and is done under withdrawals and cancellations, where the
 * cancellation is marked 'resumed'.
 */
create or replace function public.admin_pro_subscription_target(customer uuid, action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_entitlement public.entitlements;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if action is null or action not in ('cancel', 'resume') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  select * into found_entitlement from public.entitlements e
  where e.profile_id = admin_pro_subscription_target.customer and e.source = 'stripe'
    and e.status in ('active', 'past_due') and e.stripe_subscription_id is not null
  order by e.created_at desc
  limit 1
  for update;
  if found_entitlement.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if action = 'resume' and exists (
       select 1 from public.cancellations c
       where c.entitlement_id = found_entitlement.id
         and (c.decision = 'scheduled' or (c.decision is null and c.handled_at is null))
     ) then
    raise exception 'linkyo:customerCancelled' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'subscription', found_entitlement.stripe_subscription_id,
    'stripeCustomer', found_entitlement.stripe_customer_id,
    'periodEnd', found_entitlement.current_period_end,
    'cancelAtPeriodEnd', found_entitlement.cancel_at_period_end,
    'locale', (select p.locale from public.profiles p where p.id = admin_pro_subscription_target.customer)
  );
end;
$$;

-- ── Setting it up and resetting it ──────────────────────────────────────────────────────────
/** Clears a member's second factor and signs them out everywhere (internal). */
create function public.team_mfa_clear(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.team_members set mfa_factor_id = null, mfa_since = null where user_id = member;
  delete from public.team_mail_proofs where user_id = member;
  delete from auth.mfa_factors where user_id = member;
  delete from auth.sessions where user_id = member;
end;
$$;
revoke execute on function public.team_mfa_clear(uuid) from public, anon, authenticated, service_role;

/**
 * An owner resets a member's second factor (lost or new phone; also their own). The member is signed out everywhere,
 * signs in with the e-mail code and sets it up again.
 */
create function public.admin_reset_member_mfa(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  label text;
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  select u.email into label from public.team_members m join auth.users u on u.id = m.user_id where m.user_id = member;
  if label is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.mfa_reset', member, label);
  perform public.team_mfa_clear(member);
end;
$$;
revoke execute on function public.admin_reset_member_mfa(uuid) from public, anon, service_role;
grant execute on function public.admin_reset_member_mfa(uuid) to authenticated;

/**
 * Makes a factor the caller's second factor for the team area. Needs: a team member; a session raised by exactly this
 * factor; the code from the mailbox typed in this session in the last 60 minutes ('linkyo:mailCodeRequired'), so neither
 * a stolen password nor a stolen session is enough to register first. A member who already has one gets
 * 'linkyo:resetRequired': only a reset releases it. The same factor twice is fine.
 */
create function public.team_mfa_register(factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  member public.team_members;
  session_ref text := auth.jwt() ->> 'session_id';
begin
  select * into member from public.team_members where user_id = me for update;
  if member.user_id is null then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  if member.mfa_factor_id is not null then
    if member.mfa_factor_id = factor
       and exists (select 1 from auth.mfa_factors f where f.id = factor and f.user_id = me and f.status = 'verified') then
      return;
    end if;
    raise exception 'linkyo:resetRequired' using errcode = 'P0001';
  end if;
  if auth.jwt() ->> 'aal' is distinct from 'aal2' or not exists (
       select 1 from auth.mfa_factors f
       join auth.sessions s on s.user_id = f.user_id and s.factor_id = f.id and s.id::text = session_ref
       where f.id = factor and f.user_id = me and f.factor_type = 'totp' and f.status = 'verified') then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  if not public.team_mail_fresh() then
    raise exception 'linkyo:mailCodeRequired' using errcode = 'P0001';
  end if;
  update public.team_members set mfa_factor_id = factor, mfa_since = now() where user_id = me;
  perform public.audit('member.mfa', me, (select email from auth.users where id = me));
end;
$$;
revoke execute on function public.team_mfa_register(uuid) from public, anon, service_role;
grant execute on function public.team_mfa_register(uuid) to authenticated;

-- ── For the database owner, in the SQL editor (docs/TEAM_MFA.md) ────────────────────────────
/**
 * Switches the second factor for the team on or off (SQL editor only):  select public.team_mfa_require(true);
 * On: refuses and names the members who have not set it up, so nobody is locked out. Off always works.
 */
create function public.team_mfa_require(required boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  missing text;
  owners integer;
begin
  if required is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select count(*) into owners from public.team_members where role = 'owner';
  if required then
    if owners = 0 then
      raise exception 'linkyo:notFound: no owner; run make_owner() first' using errcode = 'P0001';
    end if;
    select string_agg(u.email, ', ' order by u.email) into missing
    from public.team_members m
    join auth.users u on u.id = m.user_id
    where public.team_mfa_state(m.user_id) ->> 'state' <> 'registered';
    if missing is not null then
      raise exception 'linkyo:notEnrolled: %', missing using errcode = 'P0001';
    end if;
  end if;
  update public.team_settings set mfa_required = required, updated_at = now() where id;
  if not found then
    insert into public.team_settings (mfa_required) values (required);
  end if;
  perform public.audit(case when required then 'team.mfa_on' else 'team.mfa_off' end, null, '');
  return jsonb_build_object('mfaRequired', required, 'owners', owners,
    'note', case when owners = 1 then 'Only one owner: a lost phone is then reset here, not in the console.' end);
end;
$$;
revoke execute on function public.team_mfa_require(boolean) from public, anon, authenticated, service_role;

/** Resets one account's second factor (SQL editor only):  select public.team_mfa_reset('you@example.com'); */
create function public.team_mfa_reset(member_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  select id into member from auth.users where lower(email) = lower(trim(member_email));
  if member is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.mfa_reset', member, lower(trim(member_email)));
  perform public.team_mfa_clear(member);
end;
$$;
revoke execute on function public.team_mfa_reset(text) from public, anon, authenticated, service_role;
```

### 20261224110000_client_errors.sql

```sql
-- Failure reports of the creator dashboard and the team console (ADR <n>, programme H3.1). The browser sends a short
-- report when a screen under /app or /admin fails; the server scrubs it and calls client_error_record().
--
-- What is kept: per Berlin day and kind of failure one row: what kind, the route's pattern, the error's name, its
-- message without addresses, numbers, quotes and handles, at most five places in our own script files, the release, the
-- language, the browser families and device classes seen, and how often. Never an account, an IP address, a browser
-- string, a full address or a cookie.
--
-- New: the table client_errors (row level security, no policy, functions only); client_error_record(report) and
-- client_errors_purge() for the server; admin_client_errors(days) for the owner (team.manage); the cron job
-- 'linkyo-purge-client-errors' (daily 04:07 UTC, rows of 30 days ago and older). Changes nothing that exists.
--
-- Tests: supabase/tests/client_errors.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md entry 28, go-live row 17. Never apply
-- it to the hosted project without the founder's go-ahead. The app behaves without it (missingInDatabase).
--
-- Rollback:
--   select cron.unschedule('linkyo-purge-client-errors');
--   drop function public.client_error_record(jsonb), public.client_errors_purge(), public.admin_client_errors(integer);
--   drop table public.client_errors;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null then
    raise exception 'client_errors needs 20261119100200_team.sql first (public.require_permission)';
  end if;
  if to_regprocedure('public.berlin_today()') is null then
    raise exception 'client_errors needs 20261123100300_ai.sql first (public.berlin_today)';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'client_errors needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.client_errors') is not null then
    raise exception 'client_errors: public.client_errors exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.client_errors (
  day date not null,
  signature text not null constraint client_errors_signature check (signature ~ '^[0-9a-f]{64}$'),
  kind text not null constraint client_errors_kind check (kind in ('screen', 'page', 'root', 'error', 'promise', 'chunk')),
  route text not null constraint client_errors_route check (
    char_length(route) <= 80 and route ~ '^/(app|admin)(/([a-z][a-z-]{0,24}|:id|[*]))*$'),
  name text not null constraint client_errors_name check (name ~ '^[A-Z][A-Za-z]{0,39}$'),
  -- The browser and the server scrub; these refuse what must never arrive, whoever calls.
  message text not null constraint client_errors_message check (
    char_length(message) <= 200 and octet_length(message) = char_length(message) and message !~ '[[:cntrl:]]'
    and message !~ '[@?]' and message !~ '[0-9]{5,}' and position('://' in message) = 0
    and message !~ '[0-9]{1,3}([.][0-9]{1,3}){3}' and message !~* '(failing row contains|key) [(]'),
  stack text not null default '' constraint client_errors_stack check (stack ~
    '^([A-Za-z0-9_.~-]{1,80}\.js:[0-9]{1,6}:[0-9]{1,7}(\n[A-Za-z0-9_.~-]{1,80}\.js:[0-9]{1,6}:[0-9]{1,7}){0,4})?$'),
  digest text constraint client_errors_digest check (digest ~ '^[A-Za-z0-9_-]{1,40}$'),
  release text constraint client_errors_release check (release ~ '^[0-9a-f]{7}$'),
  locale text not null constraint client_errors_locale check (locale in ('de', 'en', 'ar')),
  browsers text[] not null constraint client_errors_browsers check (
    browsers <@ array['Samsung Internet', 'Edge', 'Opera', 'Firefox', 'Chrome', 'Safari', 'Other']),
  devices text[] not null constraint client_errors_devices check (devices <@ array['mobile', 'tablet', 'desktop']),
  hits integer not null default 1 constraint client_errors_hits check (hits between 1 and 10000),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (day, signature)
);
comment on table public.client_errors is 'Failures of the dashboard and the team console, one row per kind and Berlin day, 30 days. No account, address or browser string.';

alter table public.client_errors enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.client_errors from anon, authenticated;

/**
 * One failure as the app server scrubbed it (service only). Answers what happened: 'counted' (known today, one more),
 * 'stored' (the first of its kind today), 'capped' (10,000 of this kind, or 200 kinds today: nothing written) or
 * 'invalid' (a check refused it: nothing written).
 */
create function public.client_error_record(report jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  sig text := report ->> 'signature';
  seen_browser text := coalesce(report ->> 'browser', 'Other');
  seen_device text := coalesce(report ->> 'device', 'desktop');
begin
  if jsonb_typeof(report) is distinct from 'object' or sig is null then
    return 'invalid';
  end if;
  update public.client_errors e
    set hits = e.hits + 1,
        last_at = now(),
        release = coalesce(report ->> 'release', e.release),
        browsers = case when seen_browser = any (e.browsers) then e.browsers else array_append(e.browsers, seen_browser) end,
        devices = case when seen_device = any (e.devices) then e.devices else array_append(e.devices, seen_device) end
    where e.day = today and e.signature = sig and e.hits < 10000;
  if found then
    return 'counted';
  end if;
  -- A new kind today, or one that is full. One at a time, so the day's cap holds under parallel calls.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:client_errors', 0));
  if exists (select 1 from public.client_errors e where e.day = today and e.signature = sig and e.hits >= 10000)
     or ((select count(*) from public.client_errors e where e.day = today) >= 200
         and not exists (select 1 from public.client_errors e where e.day = today and e.signature = sig)) then
    return 'capped';
  end if;
  insert into public.client_errors as e
    (day, signature, kind, route, name, message, stack, digest, release, locale, browsers, devices)
  values (today, sig, report ->> 'kind', report ->> 'route', report ->> 'name', report ->> 'message',
    coalesce(report ->> 'stack', ''), report ->> 'digest', report ->> 'release', report ->> 'locale',
    array[seen_browser], array[seen_device])
  on conflict (day, signature) do update set hits = least(e.hits + 1, 10000), last_at = now();
  return 'stored';
exception
  when check_violation or not_null_violation then
    return 'invalid';
end;
$$;
revoke execute on function public.client_error_record(jsonb) from public, anon, authenticated;
grant execute on function public.client_error_record(jsonb) to service_role;

/** Deletes the failures of 30 days ago and older (Berlin days). */
create function public.client_errors_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.client_errors where day <= public.berlin_today() - 30;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.client_errors_purge() from public, anon, authenticated;
grant execute on function public.client_errors_purge() to service_role;

select cron.schedule('linkyo-purge-client-errors', '7 4 * * *', 'select public.client_errors_purge()');

/**
 * The failures of the last days (Berlin, today included), for the owner: { from, to, today: { kinds, hits, capped },
 * total: { kinds, hits }, rows: [{ kind, route, name, message, stack, digest, release, locale, browsers, devices,
 * hits, firstAt, lastAt }] }: the 50 kinds seen last, newest first; browsers and devices of the whole range, the rest of a
 * row as last seen.
 */
create function public.admin_client_errors(days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  from_day date;
begin
  perform public.require_permission('team.manage');
  if days is null or days < 1 or days > 30 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  from_day := today - days + 1;
  return jsonb_build_object(
    'from', from_day,
    'to', today,
    'today', (select jsonb_build_object('kinds', count(*), 'hits', coalesce(sum(e.hits), 0), 'capped', count(*) >= 200)
              from public.client_errors e where e.day = today),
    'total', (select jsonb_build_object('kinds', count(distinct e.signature), 'hits', coalesce(sum(e.hits), 0))
              from public.client_errors e where e.day between from_day and today),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', l.kind, 'route', l.route, 'name', l.name, 'message', l.message, 'stack', l.stack, 'digest', l.digest,
          'release', l.release, 'locale', l.locale, 'browsers', to_jsonb(s.browsers), 'devices', to_jsonb(s.devices),
          'hits', g.hits, 'firstAt', g.first_at, 'lastAt', g.last_at) order by g.last_at desc, g.signature)
      from (
        select e.signature, sum(e.hits) as hits, min(e.first_at) as first_at, max(e.last_at) as last_at
        from public.client_errors e
        where e.day between from_day and today
        group by e.signature
        order by max(e.last_at) desc, e.signature
        limit 50
      ) g
      cross join lateral (
        select e.* from public.client_errors e
        where e.signature = g.signature and e.day between from_day and today
        order by e.day desc
        limit 1
      ) l
      -- Every browser and device of the whole range, not only of its newest day.
      cross join lateral (
        select array_agg(distinct b.name order by b.name) filter (where b.what = 'browser') as browsers,
          array_agg(distinct b.name order by b.name) filter (where b.what = 'device') as devices
        from public.client_errors e
        cross join lateral (
          select 'browser' as what, unnest(e.browsers) as name union all select 'device', unnest(e.devices)
        ) b
        where e.signature = g.signature and e.day between from_day and today
      ) s), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_client_errors(integer) from public, anon;
grant execute on function public.admin_client_errors(integer) to authenticated;
```

### 20261224120000_system_state.sql

```sql
-- The System card of the team console (programme H3.3; ADR 0110 §15, §26 step 10; docs/PROGRAMME.md).
--
-- New: admin_system_state(): for owners only, read only. Whether the background work runs: the jobs' heartbeats, the
-- booking e-mails by result (24 hours, 7 days), the oldest one that is due, the calendars that went stale or broke, the
-- browser errors, the last run of every linkyo-% cron job, and which of the optional migrations this database has.
-- Counts, times and the names of our own jobs only: never an id, a name, an address, a URL or an error text.
--
-- Every part is null (or false in `has`) while its tables are missing, so it can be applied before, between or after
-- the bookings, calendars, client-error and pg_cron migrations.
--
-- Tests: supabase/tests/system_state.test.sql. It adds no cron job (ai.test.sql's list stays as it is).
-- Hosted: docs/SUPABASE_SETUP.md entry 29, go-live row 18. Never apply it to the hosted project without the founder's go-ahead.
--
-- Rollback (the console then shows the card's environment part and "the migration is missing"):
--   drop function public.admin_system_state();

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null or to_regprocedure('public.my_team_role()') is null then
    raise exception 'system_state needs 20261119100200_team.sql first';
  end if;
end;
$$;

-- ── For owners: is everything running? ──────────────────────────────────────────────────────
/**
 * The state of the background work for the owner's System card. Refuses everybody but an owner ('linkyo:forbidden',
 * 42501); require_permission() also brings the second factor once team MFA is enforced. `at` is this database's clock:
 * the card measures every age against it, never against the reader's device.
 */
create function public.admin_system_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  beats jsonb;
  outbox jsonb;
  calendars jsonb;
  errors jsonb;
  jobs jsonb;
begin
  perform public.require_permission('team.manage');
  if public.my_team_role() is distinct from 'owner' then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;

  if to_regclass('public.booking_heartbeat') is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'job', h.job, 'lastRunAt', h.last_run_at, 'lastOkAt', h.last_ok_at) order by h.job), '[]'::jsonb)
      into beats
      from public.booking_heartbeat h;
  end if;

  if to_regclass('public.booking_notifications') is not null then
    select jsonb_build_object(
        'queued', count(*) filter (where n.state = 'queued'),
        'due', count(*) filter (where n.state = 'queued' and n.due_at <= now() and n.expires_at > now()),
        'oldestDueAt', min(n.due_at) filter (where n.state = 'queued' and n.due_at <= now() and n.expires_at > now()),
        -- A provider that fails moves due_at into the future each time (1, 5, 15, 60, 60 minutes), so "due" alone never
        -- shows an outage: these two do.
        'retrying', count(*) filter (where n.state = 'queued' and (n.attempts > 0 or n.unsettled_at is not null)),
        'maxAttempts', coalesce(max(n.attempts) filter (where n.state = 'queued'), 0),
        'day', jsonb_build_object(
          'sent', count(*) filter (where n.state = 'sent' and n.finished_at > now() - interval '24 hours'),
          'delivered', count(*) filter (where n.state = 'sent' and n.delivery = 'delivered'
            and n.finished_at > now() - interval '24 hours'),
          'undeliverable', count(*) filter (where n.state = 'sent' and n.delivery = 'undeliverable'
            and n.finished_at > now() - interval '24 hours'),
          'failed', count(*) filter (where n.state = 'failed' and n.finished_at > now() - interval '24 hours'),
          'expired', count(*) filter (where n.state = 'expired' and n.finished_at > now() - interval '24 hours'),
          'unknown', count(*) filter (where n.state = 'unknown' and n.finished_at > now() - interval '24 hours')),
        'week', jsonb_build_object(
          'sent', count(*) filter (where n.state = 'sent'),
          'delivered', count(*) filter (where n.state = 'sent' and n.delivery = 'delivered'),
          'undeliverable', count(*) filter (where n.state = 'sent' and n.delivery = 'undeliverable'),
          'failed', count(*) filter (where n.state = 'failed'),
          'expired', count(*) filter (where n.state = 'expired'),
          'unknown', count(*) filter (where n.state = 'unknown')))
      into outbox
      from public.booking_notifications n
      where n.state = 'queued' or n.finished_at > now() - interval '7 days';
  end if;

  -- Only accounts whose bookings are on: the job reads no other calendar.
  if to_regclass('public.connections') is not null and to_regclass('public.booking_settings') is not null then
    select jsonb_build_object(
        'connected', count(*),
        'stale', count(*) filter (where c.state <> 'broken' and coalesce(c.last_ok_at, c.created_at)
          <= now() - make_interval(mins => public.booking_limit('calendar_stale_minutes'))),
        'broken', count(*) filter (where c.state = 'broken'))
      into calendars
      from public.connections c
      join public.booking_settings s on s.profile_id = c.profile_id and s.enabled;
  end if;

  if to_regclass('public.client_errors') is not null then
    -- One row is one kind of failure on one Berlin day; `hits` counts it. "Since yesterday", not "today": a number that
    -- falls to 0 at midnight would call an incident over while it goes on.
    select jsonb_build_object(
        'sinceYesterday', coalesce(sum(e.hits) filter (where e.day >= public.berlin_today() - 1), 0),
        'week', coalesce(sum(e.hits), 0))
      into errors
      from public.client_errors e
      where e.day > public.berlin_today() - 7;
  end if;

  begin
    -- Inside the block: where the schema itself is closed to this role, to_regclass() raises instead of answering null.
    if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
          'job', j.jobname, 'schedule', j.schedule, 'active', j.active, 'lastRunAt', d.last_run,
          'lastOkAt', d.last_ok, 'lastStatus', d.last_status) order by j.jobname), '[]'::jsonb)
        into jobs
        from cron.job j
        left join (
          select r.jobid, max(r.start_time) as last_run,
            max(r.end_time) filter (where r.status = 'succeeded') as last_ok,
            (array_agg(r.status order by r.runid desc) filter (where r.status in ('succeeded', 'failed')))[1] as last_status
          from cron.job_run_details r
          group by r.jobid
        ) d on d.jobid = j.jobid
        where j.jobname like 'linkyo-%';
    end if;
  exception when insufficient_privilege then
    -- A project whose postgres role may not read the scheduler's tables: "unknown", never an empty list.
    jobs := null;
  end;

  return jsonb_build_object(
    'v', 1,
    'at', now(),
    'has', jsonb_build_object(
      'reports', to_regprocedure('public.reports_accepting()') is not null,
      'statistics', to_regclass('public.page_stats') is not null,
      'publishing', to_regclass('public.site_releases') is not null,
      'tourDates', to_regclass('public.event_feeds') is not null,
      'bookings', to_regclass('public.bookings') is not null,
      'calendars', to_regclass('public.connections') is not null,
      'clientErrors', to_regclass('public.client_errors') is not null),
    'heartbeats', beats,
    'outbox', outbox,
    'calendars', calendars,
    'clientErrors', errors,
    'cron', jobs);
end;
$$;

revoke execute on function public.admin_system_state() from public, anon, authenticated, service_role;
grant execute on function public.admin_system_state() to authenticated;
```

## Appendix B. TypeScript, whole

The same text as the files in `H/code/`.

### client-error/scrub.ts

```ts
/** What a report's text may hold: at most this much is read, and at most this much is kept. */
const READ = 500;
const KEEP = 200;
const STACK_READ = 8_000;
const FRAMES = 5;

/** JavaScript's own names: the only quoted words a message keeps ("reading 'map'"); every other quote is content. */
const OWN_NAMES = new Set(
  "length map filter find findIndex forEach some every slice splice includes indexOf join split replace trim match test push pop shift sort concat flat keys values entries get set has add delete then catch call apply bind current toString toFixed toLowerCase toUpperCase startsWith endsWith charAt at reduce".split(" "),
);

/** Endings of the addresses people type most. A dotted name that ends otherwise ("Intl.ListFormat") is code. */
const HOST =
  /\bwww\.\S+|\b(?:[a-z0-9-]+\.)+(?:de|com|net|org|eu|io|app|at|ch|li|lu|fr|it|es|nl|be|pl|cz|dk|se|tr|gr|uk|us|ae|sa|eg|ma|me|co|tv|fm|cc|to|info|biz|shop|store|studio|art|music|photo|photography|gallery|design|agency|media|club|live|events|link|page|site|online|blog|website|dev|xyz|berlin|hamburg|koeln|bayern|wien|swiss)\b(?! is not (?:a function|a constructor|iterable|defined)\b)(?::\d+\b)?/gi;

/** A text without anything we can tell is a person's: safe to send, to store and to show to the team. Idempotent. */
export function scrubText(raw: string): string {
  // Cut at a space, so the end never holds half an address that the rules below would not know.
  return (raw.length > READ ? raw.slice(0, READ).replace(/\S+$/, "") : raw)
    .replace(/[\s\p{Cc}]+/gu, " ")
    // Postgres' DETAIL repeats a row's values without quotes: nothing after its first words stays.
    .replace(/(?:Failing row contains|Key) \(.*$/i, "<text>")
    // What a browser repeats without quotes: the address, the pattern or the number a person typed.
    .replace(/\S.* is not a valid (\w+)/, "<text> is not a valid $1")
    .replace(/Invalid regular expression: .*$/, "Invalid regular expression: <text>")
    .replace(/Cannot convert .* to a BigInt/, "Cannot convert <text> to a BigInt")
    .replace(/\((reading|setting) '(\w+)'\)/g, (whole: string, verb: string, key: string) => (OWN_NAMES.has(key) ? `(${verb} ${key})` : whole))
    .replace(/"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|`[^`]*`|'[^']*'/g, "<text>")
    .replace(/["“„«`].*$/, "<text>")
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S*|\b(?:data|blob|mailto|tel|javascript):\S+/gi, "<url>")
    .replace(/\S*%[0-9a-f]{2}\S*/gi, "<text>")
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu, "<email>")
    .replace(/\S*@\S*/g, "<name>")
    .replace(/\b[\w-]+(?:\.[\w-]+)+\/\S*/g, "<url>")
    .replace(HOST, "<url>")
    .replace(/\d{1,3}(?:\.\d{1,3}){3}[\w.:]*/g, "<ip>")
    .replace(/(^|[^\w.:>])(?:[0-9a-f]{0,4}:){2,}[\w.:]*/gi, "$1<ip>")
    .replace(/(^|[\s(:,])\.{0,2}\/[^\s)]+/g, "$1<path>")
    .replace(/\?\S+|[\w.[\]-]+=\S*/g, "<query>")
    .replace(/\beyJ[\w-]{5,}(?:\.[\w-]+)*|[\w+/=-]{24,}/g, "<token>")
    .replace(/\b(?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[\w-]{10,}\b/g, "<id>")
    .replace(/(?:\+|\b00)?\(?\p{Nd}(?:[ ./()\-\u2010-\u2015]{0,3}\p{Nd}){6,}|\p{Nd}{5,}/gu, "<number>")
    .replace(/\S*[^\p{ASCII}]\S*/gu, "<text>")
    .replace(/[?@]/g, "")
    .replace(/ {2,}/g, " ")
    .replace(/<text>(?: <text>)+/g, "<text>")
    .slice(0, KEEP)
    .trim();
}

/** Our own files in a stack, as `file.js:line:column`, at most five, one per line. Nothing else of a stack is read. */
export function framesOf(stack: string): string {
  return [...stack.slice(0, STACK_READ).matchAll(/\/_next\/static\/chunks\/([\w.~-]{1,80}\.js)(?:\?[^\s:)]*)?:(\d{1,6}):(\d{1,7})/g)]
    .slice(0, FRAMES)
    .map(([, file, line, column]) => `${file}:${line}:${column}`)
    .join("\n");
}
```

### client-error/shape.ts

```ts
/**
 * What a client error report holds (ADR <n>, H3.1), shared by the browser that sends it and the route that takes it.
 * Never an account, an address, a query, a cookie or a browser string.
 */
export const KINDS = ["screen", "page", "root", "error", "promise", "chunk"] as const;
export type ErrorKind = (typeof KINDS)[number];

/**
 * k kind · n the error's name · m its message (scrubbed) · s at most five frames of our own files · p the route's
 * pattern · l the language · d Next's digest, when it has one.
 */
export interface ClientErrorReport {
  k: ErrorKind;
  n: string;
  m: string;
  s: string;
  p: string;
  l: "de" | "en" | "ar";
  d?: string;
}

export const NAME = /^[A-Z][A-Za-z]{0,39}$/;
export const DIGEST = /^[\w-]{1,40}$/;
export const FRAMES = /^(?:[\w.~-]{1,80}\.js:\d{1,6}:\d{1,7}(?:\n[\w.~-]{1,80}\.js:\d{1,6}:\d{1,7}){0,4})?$/;

/** Every page under /app and /admin as its pattern (`:id` for a dynamic part); shape.test.ts compares it with the folders. */
export const ROUTES: readonly string[] = [
  "/app", "/app/analytics", "/app/bookings", "/app/bookings/hours", "/app/bookings/options", "/app/bookings/services",
  "/app/build", "/app/design", "/app/editor", "/app/invite", "/app/media-kit", "/app/orders/:id", "/app/preview",
  "/app/preview/media-kit", "/app/proposals/:id", "/app/settings", "/app/settings/account", "/app/settings/address",
  "/app/settings/legal", "/app/settings/plan", "/app/settings/visibility", "/app/welcome", "/app/work",
  "/admin", "/admin/activity", "/admin/analytics", "/admin/creators", "/admin/creators/:id", "/admin/customers",
  "/admin/customers/:id", "/admin/orders", "/admin/orders/:id", "/admin/orders/:id/proposal", "/admin/preview/:id",
  "/admin/referrals", "/admin/reports", "/admin/security", "/admin/subscriptions", "/admin/team", "/admin/templates",
];

const LOCALE = /^\/(de|en|ar)(?=\/|$)/;

export const localeOf = (pathname: string): ClientErrorReport["l"] => (LOCALE.exec(pathname)?.[1] as ClientErrorReport["l"] | undefined) ?? "de";

/** The pattern of a dashboard or team address ("/de/app/orders/3f2a…" → "/app/orders/:id"); null anywhere else. */
export function routeOf(pathname: string): string | null {
  const parts = pathname.replace(LOCALE, "").split("/").filter(Boolean);
  const area = parts[0];
  if (area !== "app" && area !== "admin") return null;
  const found = ROUTES.find((route) => {
    const want = route.split("/").slice(1);
    return want.length === parts.length && want.every((word, at) => word === ":id" || word === parts[at]);
  });
  return found ?? `/${area}/*`;
}
```

### client-error/report.ts

```ts
import { errorReportsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import { framesOf, scrubText } from "./scrub";
import { DIGEST, localeOf, NAME, routeOf, type ClientErrorReport, type ErrorKind } from "./shape";

const MAX_PER_PAGE = 5;
/** A file of ours that did not load: Turbopack's ChunkLoadError and each browser's own words for a failed `import()`. */
const CHUNK = /loading (?:css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed/i;
/** Not failures: a request the app cancelled, the browser's note about ResizeObserver, a script of another origin. */
const IGNORED = /^(?:AbortError|ResizeObserver loop|Script error\.?$)/;

const field = (value: unknown, key: string): string => {
  const found = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return typeof found === "string" ? found : "";
};

/** The report for an error at an address, or null when there is nothing to say (outside /app and /admin, or no failure of ours). */
export function buildReport(kind: ErrorKind, error: unknown, pathname: string): ClientErrorReport | null {
  const route = routeOf(pathname);
  if (route === null) return null;
  const message = typeof error === "string" ? error : field(error, "message");
  const name = field(error, "name");
  const digest = field(error, "digest");
  const stack = field(error, "stack");
  const frames = framesOf(stack);
  if (name === "AbortError" || IGNORED.test(message) || digest.startsWith("NEXT_")) return null;
  if (message === "" && frames === "" && digest === "") return null;
  // A stack that names an extension and no file of ours is the extension's failure.
  if (frames === "" && stack.includes("-extension://")) return null;
  return {
    k: name === "ChunkLoadError" || CHUNK.test(message) ? "chunk" : kind,
    n: NAME.test(name) ? name : "Error",
    m: scrubText(message),
    s: frames,
    p: route,
    l: localeOf(pathname),
    ...(DIGEST.test(digest) ? { d: digest } : {}),
  };
}

/** What this page load has sent, as sent: the same failure goes out once. */
const sent = new Set<string>();

/** Sends one report, at most five a page load. Off without the switch or real accounts, offline, or for GPC / DNT. */
export function report(kind: ErrorKind, error: unknown): void {
  if (!errorReportsEnabled || !supabaseEnabled || sent.size >= MAX_PER_PAGE) return;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (!nav.onLine || nav.globalPrivacyControl === true || nav.doNotTrack === "1") return;
  const body = buildReport(kind, error, location.pathname);
  if (!body) return;
  const text = JSON.stringify(body);
  if (sent.has(text)) return;
  sent.add(text);
  // `keepalive`: it still goes out when the person reloads at once. No credentials: never sendBeacon, which sends the
  // site's cookies (features/analytics/beacon-script.ts). `origin`: the site's own policy would send the whole address,
  // an order's id and the query with it, in `Referer`.
  void fetch("/api/client-error", { method: "POST", body: text, keepalive: true, credentials: "omit", referrerPolicy: "origin" }).catch(() => undefined);
}

/** What the island's listeners hand over: a crash screen, an uncaught error or a rejection nobody took. */
export function reportEvent(event: Event): void {
  const { error, message, reason } = event as { error?: unknown; message?: string; reason?: unknown };
  if (event.type === "unhandledrejection") report("promise", reason);
  else report(event.type === "error" ? "error" : "screen", error ?? message);
}
```

### client-error/island.tsx

```tsx
"use client";

import { useEffect } from "react";

const TYPES = ["error", "unhandledrejection", "linkyo:crash"];

/** A failed screen, an uncaught error or a rejection: the code that reports it loads only now. Should it not load, nothing happens. */
const hand = (event: Event) => {
  import("./report").then((module) => { module.reportEvent(event); }).catch(() => undefined);
};

/**
 * Listens for failures of the dashboard and the team area (ADR <n>). Rendered by their two layouts only, before the
 * gate, so its listeners stand before anything behind the gate renders: creator pages and the website never have it.
 */
export function ClientErrorIsland() {
  useEffect(() => {
    const listening = new AbortController();
    for (const type of TYPES) addEventListener(type, hand, listening);
    return () => { listening.abort(); };
  }, []);
  return null;
}
```

### client-error/server/receive.ts

```ts
import "server-only";

import { createHash } from "node:crypto";

import { parseUserAgent } from "@/features/account/device";
import { fromOwnPage, isBot, isPrefetch } from "@/features/analytics/filter";
import { errorReportsEnabled } from "@/lib/flags";
import { addressKey, MINUTE, rateLimit, retryHeaders } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

import { scrubText } from "../scrub";
import { DIGEST, FRAMES, KINDS, NAME, ROUTES, type ClientErrorReport } from "../shape";

/** A full report is under 900 bytes; anything past this is not one of ours. */
export const MAX_BODY = 2048;
/** A page load sends at most five; 20 a minute leaves room for several tabs and a shared address. */
export const REPORT_LIMIT = rateLimit({ name: "client-error", max: 20, windowMs: MINUTE });
/** The database gets three seconds: a report is never worth a waiting function. */
const DATABASE_MS = 3000;

const NO_STORE = { "Cache-Control": "no-store" };
const nothing = () => new Response(null, { status: 204, headers: NO_STORE });

const KNOWN: ReadonlySet<string> = new Set([...ROUTES, "/app/*", "/admin/*"]);

/** The body as a report, scrubbed once more here: the browser's own scrubbing is a courtesy, never a guarantee. */
export function parseReport(text: string): ClientErrorReport | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { k, n, m, s, p, l, d } = body as Record<string, unknown>;
  const kind = KINDS.find((one) => one === k);
  if (!kind || typeof m !== "string" || typeof p !== "string" || !KNOWN.has(p)) return null;
  return {
    k: kind,
    n: typeof n === "string" && NAME.test(n) ? n : "Error",
    m: scrubText(m),
    s: typeof s === "string" && FRAMES.test(s) ? s : "",
    p,
    l: l === "en" || l === "ar" ? l : "de",
    ...(typeof d === "string" && DIGEST.test(d) ? { d } : {}),
  };
}

/** What the database gets. The browser string is read for its family and the device class, then dropped. */
export function recordOf(report: ClientErrorReport, userAgent: string, commit: string | undefined) {
  const { type, browser } = parseUserAgent(userAgent);
  const release = /^[0-9a-f]{7}/.exec(commit ?? "")?.[0];
  return {
    signature: createHash("sha256").update([report.k, report.p, report.n, report.m, report.s.split("\n")[0]].join("\n")).digest("hex"),
    kind: report.k,
    route: report.p,
    name: report.n,
    message: report.m,
    stack: report.s,
    locale: report.l,
    browser,
    device: type,
    ...(report.d ? { digest: report.d } : {}),
    ...(release ? { release } : {}),
  };
}

/** The host the page was served from (the platform's forwarded host first), as in analytics' collect.ts. */
const hostOf = (request: Request) => request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;

/**
 * POST /api/client-error. 404 without the switch; 429 past the limit; else always 204 with nothing: stored, counted,
 * refused, a database without the table and a database that does not answer look the same. Reads and sets no cookie.
 */
export async function receive(request: Request): Promise<Response> {
  if (!errorReportsEnabled) return new Response(null, { status: 404, headers: NO_STORE });
  const { headers } = request;
  const verdict = REPORT_LIMIT.take(addressKey(requestPlace(headers).ip));
  if (!verdict.ok) return new Response(null, { status: 429, headers: retryHeaders(verdict) });
  if (!supabaseEnabled) return nothing();
  const userAgent = headers.get("user-agent") ?? "";
  if (!fromOwnPage(headers, hostOf(request)) || isPrefetch(headers) || isBot(userAgent)) return nothing();
  if (headers.get("sec-gpc")?.trim() === "1" || headers.get("dnt")?.trim() === "1") return nothing();
  try {
    const report = parseReport((await readBody(request, MAX_BODY)) ?? "");
    if (!report) return nothing();
    const { error } = await serviceSupabase()
      .rpc("client_error_record", { report: recordOf(report, userAgent, process.env.VERCEL_GIT_COMMIT_SHA) })
      .abortSignal(AbortSignal.timeout(DATABASE_MS));
    // A database without the table (the hosted one before its migration) stores nothing.
    if (error && !missingInDatabase(error)) console.error("client-error: not stored", error.code);
  } catch {
    // Never the error itself: it could quote what was sent.
    console.error("client-error: not stored");
  }
  return nothing();
}
```

### system/route.ts

```ts
import { mfaRefusal } from "@/features/admin/mfa/answers";
import { systemSite } from "@/features/admin/system/server";
import { requireUser } from "@/lib/server/user";
import { missingInDatabase } from "@/lib/supabase/missing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const refuse = (status: 403 | 502, error: string) => Response.json({ ok: false, error }, { status, headers: noStore });
const answer = (database: unknown) => Response.json({ ok: true, database, site: systemSite() }, { headers: noStore });

/**
 * The owner's System card (programme H3.3): what the database says about the background work (`admin_system_state()`,
 * asked as the signed-in member, so the database decides who is an owner) and what only this server knows, as yes, no
 * or a word (`systemSite`): never a variable's value. 401 without a session (503 while the sign-in service is out),
 * 403 for everybody but an owner (`mfaRequired` for an owner without the second step), 502 when the database refuses
 * for another reason. While the function is missing (the code runs ahead of the owner's migration), an owner gets
 * `database: "missing"` and the server's part.
 */
export async function GET(request: Request): Promise<Response> {
  const signedIn = await requireUser(request, { outage: "unavailable" });
  if (signedIn instanceof Response) return signedIn;
  const { data, error } = await signedIn.db.rpc("admin_system_state");
  if (error === null) return typeof data === "object" && data !== null && !Array.isArray(data) ? answer(data) : refuse(502, "database");
  const second = mfaRefusal(error);
  if (second) return refuse(403, second);
  if (error.code === "42501") return refuse(403, "forbidden");
  if (!missingInDatabase(error)) return refuse(502, "database");
  // `team.manage` is the owner's alone; has_permission() is on every database that has a team.
  const owner = await signedIn.db.rpc("has_permission", { wanted: "team.manage" });
  if (owner.error !== null) return refuse(502, "database");
  return owner.data ? answer("missing") : refuse(403, "forbidden");
}
```

### system/server.ts

```ts
import "server-only";

import { bookingTransport } from "@/features/bookings/server/mail-transport";
import { remindersSwitchOn } from "@/features/bookings/server/reminders";
import { getEmailSender, readEmailTransport } from "@/features/email/send";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { analyticsEnabled, bookingsEnabled, errorReportsEnabled, manualPublishingEnabled, paymentsMode } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import type { SystemSite } from "./state";

type Env = Record<string, string | undefined>;

/** What e-mail does here: "broken" when a transport is named that cannot work (an unknown name, a setting missing). */
function emailState(env: Env): SystemSite["email"] {
  try {
    const transport = readEmailTransport(env.EMAIL_TRANSPORT);
    getEmailSender(env); // throws where a setting is missing or live payments would not really send
    // On Vercel the capture sender refuses every e-mail when it is asked to send one (features/email/send.ts).
    if (transport === "capture" && env.VERCEL) return "broken";
    return transport === "tem" ? "sending" : transport === "capture" ? "test" : "off";
  } catch {
    return "broken";
  }
}

/** What only this server knows, as yes, no or a word. Never a value, a length or a name of a customer. */
export function systemSite(env: Env = process.env): SystemSite {
  return {
    serverKey: (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "") !== "",
    email: emailState(env),
    bookingEmail: bookingTransport(env) !== null,
    payments: paymentsMode,
    statistics: analyticsEnabled(),
    bookings: bookingsEnabled,
    reminders: remindersSwitchOn(env),
    publishing: manualPublishingEnabled,
    tourDates: eventFeedsEnabled(env),
    errorReports: errorReportsEnabled && supabaseEnabled,
  };
}
```

## Appendix C. pgTAP

`H/sql/tests/team_mfa.test.sql`, `client_errors.test.sql`, `system_state.test.sql`: copy them to `supabase/tests/`. Their cases carry the numbers this contract uses.
