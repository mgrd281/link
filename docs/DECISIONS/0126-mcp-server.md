# 0126 — Editing a Linkyo page from AI assistants (MCP)

**Status.** Accepted (2026-12-12) for the build; **switched off until the founder sets `LINKYO_MCP=on`** after the
migration (go-live step 8j in `docs/SUPABASE_SETUP.md`) and the lawyer's look at the Datenschutz passage. Migration
`20261212140000_mcp.sql` is local only. Builds on [0065](0065-ai-page-builder.md) (the AI never publishes, contacts
removed from texts, no photos to an AI provider), [0088](0088-app-sync.md) (the store's revision check),
[0098](0098-manual-publishing.md) (the working copy and the published copy) and [0120](0120-version-history.md) (a
Settings pane of its own); flat ([0037](0037-no-shadows.md)), without underlines ([0041](0041-no-underlines.md)),
black and grey ([0062](0062-black-and-grey-dashboard.md)). **Changed by [0144](0144-assistants-with-pro.md):** connecting
is part of Pro, an authorization waits an hour (not ten minutes), new accounts connect before the welcome flow, and
`propose_page` suggests a whole page in one call.

## Context

- Creators already write their bios, link titles and event texts with general AI assistants and paste the result in.
  The assistants now connect to other services through the Model Context Protocol (MCP): a "custom connector" is an
  address plus a sign-in, and the assistant then calls the service's tools. Several site builders, design tools and
  link-in-bio products offer such a connector or have announced one; most of them let the assistant change the live
  product directly.
- Linkyo's rule since ADR 0065 is that **the AI never publishes**. An assistant the creator talks to elsewhere is an
  AI we do not control at all (its prompt, its model, its other tools), so the rule matters more here, not less.
- Constraints: no new dependencies (`@modelcontextprotocol/sdk` is not in the lockfile); the dashboard's first load
  (`/[locale]/app`) at 335,293 B of 335,368 B with custom domains (ADR 0125); secrets never in the client; the Datenschutz
  names everything we store about a person, and export and deletion cover it; every screen in de, en and ar, WCAG 2.2
  AA, phone first.

## Decision

1. **A remote MCP server at `/api/mcp`** (Streamable HTTP, stateless), written by us: one JSON-RPC message per POST,
   answered as JSON or, for a client that accepts only `text/event-stream`, as one server-sent event. Protocol versions
   2025-11-25, 2025-06-18, 2025-03-26 (assumed without the header) and 2024-11-05; another `MCP-Protocol-Version` is a
   400. GET and DELETE answer 405 (no server-initiated stream, no session). Methods: `initialize`, `ping`,
   `tools/list`, `tools/call`; notifications and responses get 202.
2. **Our own small OAuth 2.1 authorization server** (below) issues opaque bearer tokens for exactly two scopes,
   `page:read` and `page:suggest`. The endpoint reads only `Authorization: Bearer`, never a cookie.
3. **Assistants read and suggest; only the creator applies.** Every write tool adds one change to the connection's
   one waiting suggestion (`mcp_suggestions`). The creator reviews it in the dashboard, ticks what to take, and
   applies it as **one undo step** through the normal save; under manual publishing it then waits for
   "Veröffentlichen" like any edit. No tool publishes, applies or touches settings, the legal notice, the account or
   payments.
4. **Settings › KI-Assistenten** (`/[locale]/app/settings/assistants`, a pane and route of its own like Versionen):
   the address to add in an assistant (with a copy button), three generic steps, what an assistant may do and never
   does, the connected assistants (each ended with "Trennen" after a `ConfirmDialog`) and the waiting suggestions.
   Two full-screen tasks beside it: the consent screen `/[locale]/app/connect/[id]` and the review
   `/[locale]/app/suggestions/[id]`.
5. **A server switch, `LINKYO_MCP=on`** (exactly "on", read per request; never `NEXT_PUBLIC_`). Unset: every MCP and
   OAuth endpoint and the metadata answer 404, the pane says "Kommt bald", the help lists no article and the
   Datenschutz has no passage. In the demo (no Supabase) the endpoints answer 503 ("needs a real Linkyo account"), the
   pane shows a sample assistant marked as one, and the consent and review screens say the demo connects nothing.

### Why our own authorization server, not Supabase Auth's OAuth server

Supabase Auth can act as an OAuth 2.1 provider, but the tokens it hands an assistant are Supabase session JWTs for the
`authenticated` role. Whoever holds one can call PostgREST and Storage directly with the creator's full row-level
rights: the profile, the legal notice, orders, contracts, uploads, and every RPC the dashboard may call. "Read the page
and suggest" would need custom claims checked in every policy and function, now and in every later migration, and a
leaked token would still be a full account session. Our own server keeps the assistant's power in one place we own:
an opaque token that only `/api/mcp` accepts, whose two scopes the tools check, bound to our resource address, stored
as a hash and revocable per connection, while the creator's own session never leaves the dashboard. We also need our
own consent screen and our own registration policy (public clients, exact redirects) either way. The cost is about
400 lines of OAuth we maintain and test ourselves (below); there is no new dependency and no new provider.

## Protocol and authorization

- **Discovery.** A 401 from `/api/mcp` carries `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/
  oauth-protected-resource/api/mcp", scope="page:read page:suggest"`. Protected-resource metadata (RFC 9728) at that
  path and at the root; authorization-server metadata (RFC 8414) at `/.well-known/oauth-authorization-server` (issuer =
  our origin; code + S256 only; `none` client authentication; `authorization_response_iss_parameter_supported`;
  `client_id_metadata_document_supported: false`). The proxy skips `.well-known` (a path with a dot).
- **Origin.** `mcpOrigin()`: `NEXT_PUBLIC_SITE_URL`, else the Vercel production domain, else (local runs, tests) the
  request's own origin. It is the issuer, the `iss` on redirects and the base of the resource `<origin>/api/mcp`.
- **Registration (RFC 7591), public clients only**: 1–5 `redirect_uris`, each https or http on a loopback host (RFC
  8252), no fragment, no user info; `token_endpoint_auth_method` `none`; no secret issued or accepted; the name is
  cleaned (control and direction-override characters out, 80 characters) and stays untrusted. Client ids
  `lkc_` + 32 random characters. Limits: 10 per address an hour (memory), 500 a day in all (SQL).
- **Authorization** (`/api/mcp/oauth/authorize`): an unknown client or a redirect that is not **exactly** one it
  registered never redirects (an error page in the browser's language, `frame-ancestors 'none'`); every other error
  goes back with `state` and `iss`. PKCE is mandatory (`code_challenge_method=S256` only), `resource` (RFC 8707) must
  be ours (a trailing slash is tolerated), scopes default to both. The request is stored for ten minutes and the
  browser goes to the consent screen (`ui_locales`, else `Accept-Language`, else German).
- **Consent** inside the signed-in dashboard (the app's gate signs the creator in first and comes back). The screen's
  GET binds the request to the account and the Supabase session (`session_id` from the creator's JWT) and hands it a
  fresh nonce (stored as a hash; a reload binds again with a new one). The POST needs the creator's bearer token, the
  nonce, `Sec-Fetch-Site: same-origin` (or none) and an `Origin` equal to ours; it answers the address to go back to
  (`code`, `state`, `iss`, or `error=access_denied`), and the screen navigates there. The screen names the app in
  `<bdi>` as the app named itself (in its own direction), the @handle and the host it returns to in `<bdi dir="ltr">`
  (the `<ltr>` tag of its messages, so an address of figures and the "@" keep their place in Arabic), what it may do
  and never, and warns that Linkyo did not check the name. Never framed: `X-Frame-Options: DENY` and an enforced `frame-ancestors 'none'` on `/app/connect/*`.
- **Codes and tokens.** Code `lkac_…` (single use, ten minutes; a second use deletes the tokens made from it), access
  `lkat_…` (one hour), refresh `lkrt_…` (30 days, **rotated on every use**; a reused refresh token revokes the whole
  connection). Only SHA-256 hashes are stored. Token endpoint: form-encoded, each parameter once, no client
  authentication or secret, `resource` optional but ours if given; 60 requests a minute per address. Revocation (RFC
  7009) at `/api/mcp/oauth/revoke` removes the token's family. One connection per account and assistant; allowing an
  assistant again keeps one.
- **The endpoint** checks the token's hash, its resource, the connection (not revoked) and the account (active) in
  one function (`mcp_access`), and `page:read` for everything.

## Tools

| Tool | Scope | What it does |
|---|---|---|
| `get_page` | `page:read` | The working copy: profile texts, blocks in order with their ids, template and accent, pictures as references (`img:` + 12 hex of the address's hash), whether a suggestion waits (and its review address). E-mail addresses and phone numbers in texts and links become `[E-Mail]` and `[Telefon]` (the AI builder's `redactContacts`; `mailto:`, `tel:` and `wa.me` addresses too). Never the legal notice, the visibility settings, the media kit or provenance |
| `list_block_types` | `page:read` | The block types an assistant may add (22: links, text, music, events, product, contact, gallery and more), their fields, the page's limits, templates and accent swatches; with `type`, that type's JSON Schema from the editor's `blockSchema` |
| `get_stats_summary` | `page:read` | Views, visitors and taps of the last 30 days and the most tapped blocks, from the cookie-free counter; says so when Linkyo does not count (`LINKYO_ANALYTICS`) |
| `propose_add_block`, `propose_update_block`, `propose_remove_block`, `propose_reorder_blocks`, `propose_profile`, `propose_theme` | `page:suggest` | Add one change to the waiting suggestion (or start one) |
| `discard_suggestion` | `page:suggest` | Withdraw what this assistant suggested |

- **Answer of every proposal:** "Saved as a suggestion. Open `<origin>/app/suggestions/<id>` to review and apply it;
  nothing is live yet." plus `{status: "suggested", live: false, …}` as structured content.
- **Validation:** each change is checked against the page **as the suggestion would make it**, with the editor's own
  rules (`blockSchema`, `validateBlock`, `validatePage`: limits such as 50 gallery pictures, 100 dates, one contact
  block, sizes), so a suggestion the dashboard could not save is refused with the reason. Fields an assistant never
  sets: `id`, `type`, `origin`, `feed`, `isLive`, `viewers`, `was`. Free texts lose e-mail addresses, phone numbers and
  web addresses that are not on the page; `[E-Mail]`/`[Telefon]` sent back are refused. Pictures: only references
  from `get_page` (the working copy's and the published copy's pictures) or `none:` for the creator to add one; no
  address from outside is ever accepted, so nothing is fetched and no photo goes to or comes from an AI.
- **Provenance:** an added or changed block is marked `origin: "ai"` (ADR 0065); profile texts an assistant changes
  join `aiFields`.
- **One suggestion per connection, changes not pages.** Changes fold (an update of a block the suggestion adds goes
  into that addition, updates of one block and profile changes merge, removing an added block drops it, a later order
  replaces the earlier and theme changes merge), at most 50 per suggestion,
  `pg_column_size` at most 300 kB. The revision column makes concurrent calls safe (a conflict re-reads, three
  attempts). Because the creator keeps editing, the review applies the ticked changes to the page **as it is then**;
  a change that no longer fits (its block was removed, a second contact block) is shown, cannot be ticked and is
  left out.
- **Limits:** 30 tool calls a minute and 60 saved changes an hour per connection (SQL counters, `mcp_take`), 64 KiB per
  request body.

## The approval rule in the dashboard

- The review screen lists each change with a box (on by default), shows the page before and after in the editor's
  phone, and says what happens next: with manual publishing off "live, for visitors within the page's cache minute,
  undone like any change" (a save drops no cached page, ADR 0120), with it on "only after Publish". Apply replaces the
  editor's document once (`dispatch({type: "replace"})`, one undo step, the visibility settings and media kit kept by
  `withSettings`), closes the suggestion (`close_my_mcp_suggestion`) and goes to the editor, whose autosave stores it
  like any edit (revision check, ADR 0088). Discard asks first.
- Settings › KI-Assistenten lists connections (name in `<bdi>`, since when, last used) and waiting suggestions (from
  whom, how many changes, when). "Trennen" (`revoke_my_mcp_grant`) deletes the connection's tokens and codes at once; a
  waiting suggestion stays for review.

## Security review (self)

| Point | How |
|---|---|
| Redirect URI | exact string match against the registered list; unknown client or address: no redirect |
| CSRF on consent | POST only, bearer of the creator's session (no cookie is read), `Sec-Fetch-Site` same-origin, `Origin` ours, a nonce bound to the account and Supabase session |
| Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY` on the consent screen and the authorize error page |
| Tokens in logs and URLs | only the code travels in a URL (the redirect); tokens only in bodies and headers; nothing logs a body, header or token (a failing tool logs its name and the error's message); hashes only in the database; `Cache-Control: no-store` on every OAuth and MCP answer |
| Ambient authority | the endpoint reads `Authorization: Bearer` only; a session cookie gets 401 (tested) |
| CORS | metadata and OAuth endpoints: `*` without credentials; `/api/mcp`: only the assistants' origins (claude.ai, claude.com, chatgpt.com, chat.openai.com, plus `LINKYO_MCP_ORIGINS`), never credentials |
| DNS rebinding | a browser `Origin` that is neither ours nor allowed gets 403 before anything is read |
| PKCE | mandatory, S256 only, verifier format checked |
| Scopes | minimal, `page:read page:suggest`; suggesting always includes reading |
| Audience | the token is bound to `<origin>/api/mcp`; a token for another resource is refused at the token endpoint and the MCP endpoint |
| Refresh theft | rotation, and a reused refresh token revokes the connection |
| Untrusted names | the client's name is cleaned, shown in `<bdi>` with a warning, never as HTML |
| Prompt injection from the page | the assistant reads the creator's own page; whatever it then proposes is still only a suggestion the creator reviews |
| Rate limits and size | per address (memory) on the OAuth endpoints, per connection and global in SQL, body caps |

## Privacy

The Datenschutz has a passage "KI-Assistenten" (`#ki-assistenten`, after the AI functions; only in a build with the
feature, `legalOptions().assistants`) and a retention line, both marked `REVIEW.check` for the lawyer: what an assistant
receives (texts, links, blocks and look, the 30-day sums of the statistics, never photos, the legal notice, e-mail
addresses, phone numbers or visitor data), that the assistant's provider processes it under its own policy, what we
store (the app's self-given name and return addresses, the creator's permission, token hashes, suggestions) and for how
long. The data export lists connections and suggestions (`assistants.connections`, `assistants.suggestions`; never a
client id or token); deleting the account deletes everything (cascades). A daily job (`linkyo-purge-mcp`, 03:43 UTC)
removes answered or expired authorizations and codes after a day, tokens at expiry, revoked connections after 30 days,
suggestions untouched for 30 days, unused assistants after 90 days and counters after two days.

## Details

- **SQL** (`20261212140000_mcp.sql`): `mcp_clients`, `mcp_requests`, `mcp_grants`, `mcp_codes`, `mcp_tokens`,
  `mcp_suggestions`, `mcp_limits`, RLS on all; owners select their own `mcp_grants` and `mcp_suggestions`, nothing else
  is readable or writable by clients. Service functions (`service_role` only): `mcp_take`, `mcp_open_request`,
  `mcp_decide`, `mcp_exchange_code`, `mcp_refresh`, `mcp_revoke_token`, `mcp_access`, `mcp_save_suggestion`,
  `mcp_purge`. Owner functions (`authenticated`): `revoke_my_mcp_grant`, `close_my_mcp_suggestion`. pgTAP:
  `supabase/tests/mcp.test.sql`; `ai.test.sql`'s list of cron jobs names the new one.
- **Code:** `features/mcp/config.ts` (switch, scopes, limits, origins), `features/mcp/ops.ts` (the change model, shared
  by server and dashboard), `features/mcp/server/*` (OAuth helpers, HTTP, limits, store, page view, proposals, JSON-RPC,
  tools, metadata), routes under `app/api/mcp/**` and `app/.well-known/**`, the dashboard under
  `features/app/assistants/*`.
- **Words:** `app.assistants.*`, `app.settings.panes|rows.assistants`, `app.palette.words.assistants`,
  `app.meta.connect|suggestion`, the help article `ki-assistenten` (de, en, ar; Latin names in `<bdi>` in Arabic; listed
  only while `siteState().assistants`, i.e. real accounts and the switch at build time).
- **Not built:** Client ID Metadata Documents (`client_id_metadata_document_supported: false`); a grace period for a
  refresh token reused by a client's retry; resources and prompts (tools only); `tools/list_changed`; the team console
  does not show connections; the iOS app has no pane.

## Tests

- Unit (Vitest): `features/mcp/ops.test.ts` (apply, fold, merge), `server/oauth.test.ts` (registration, PKCE with the
  RFC 7636 vector, exact redirects, resource, scopes, `iss`), `server/rpc.test.ts` (JSON-RPC errors, notifications,
  versions), `server/tools.test.ts` (redaction, folding, validation, pictures, limits, revoked, conflicts),
  `app/api/mcp/route.test.ts` (switch 404 and 503, discovery, the 401 challenge, cookies ignored, origins and CORS,
  JSON and SSE, 202, batches, 415, 413, 405, registration, code exchange with hashes only, refusals, refresh rotation,
  authorize redirects and error page, consent same-site and nonce), plus the message, legal, help, export and
  site-state tests that cover the touched modules.
- pgTAP: `supabase/tests/mcp.test.sql` (RLS, no client writes, the functions' rules: binding, nonce, single-use codes,
  reuse revocation, rotation, resource, expiry, limits, owner functions, purge, cascades).
- Playwright: `e2e/assistants-app.spec.ts` (demo build, desktop and mobile, de and ar, axe light and dark, screenshots
  into `MCP_SHOTS`); `e2e/mcp-real.spec.ts` (`@real`, desktop): discovery, registration, consent with PKCE and the
  loopback callback, the exchange, `initialize`, `tools/list`, `get_page` without contacts, a proposal whose suggestion
  appears in the dashboard and not on the public page until applied, the same under manual publishing until
  published, refresh rotation and reuse, "Trennen", "Ablehnen", the Datenschutz passage.

## Budgets

Measured with `scripts/check-route-budgets.mjs` on demo production builds of this change on top of custom domains
(ADR 0125), against custom domains alone. On the landed custom-domain commit the gate measured 335,296 B → 335,325 B
(+29 B), creator page code unchanged (`/u` 32,561 B, `/p` 34,336 B).

| Where | Change |
|---|---|
| `/[locale]/app` first load (gzip) | 335,293 B → 335,321 B (+28 B: the route, the grown path and the pane in `features/app/routes.ts`, the help article's entry); budget 335,368 B |
| Settings screen and command palette (not first load): the row, the pane's icon | +18 B, +14 B (module sources, swc + gzip) |
| `/[locale]/app/connect/[id]` and `/[locale]/app/suggestions/[id]` (first load of each, gzip) | 511,222 B each: one client entry for both (below) |
| `/[locale]/app/settings/assistants` (first load, gzip) | 422,920 B |
| Dashboard HTML (the `app` message group carries every namespace): the new words and the help article | about +2.4 to +3.0 KB gzip per locale (de 2,780 B, en 2,393 B, ar 2,988 B, measured alone) |
| Creator pages, the website's words | 0 B |

The consent and the review import their screens from one client entry, `features/app/assistants/task-screens.tsx`.
With an entry of its own, the consent's mix of the dashboard's modules made Turbopack regroup the chunks every
dashboard route shares: `/[locale]/app` grew by 373 B gzip (335,666 B, over the budget) though only about 30 B of code
was added; with one entry for both screens the grouping stays as it was. The price is the consent page loading the
review's code too (about 247 KB gzip more than alone, most of it the dashboard's own chunks, cached for a creator who
has used the dashboard). Loading either screen with `next/dynamic`, or moving both into the shell, did not help (each
measured). The server code never reaches the client.

## Rollback

Unset `LINKYO_MCP` and redeploy: every endpoint answers 404 at once and the pane says "Kommt bald"; tokens already
issued stop working with the endpoint. To remove the data: `select cron.unschedule('linkyo-purge-mcp');`, drop the
functions listed above, then `drop table public.mcp_limits, public.mcp_suggestions, public.mcp_tokens,
public.mcp_codes, public.mcp_grants, public.mcp_requests, public.mcp_clients;`. The app: take the pane, the two
screens and the routes out (`routes.ts`, `settings-screen.tsx`, `command-palette.tsx`).

## Open points

- **Legal review** of the Datenschutz passage and retention line (`REVIEW.check`), including whether the assistant's
  provider is a recipient the creator chooses (our reading) or one we must name.
- **Real assistants** have not connected yet: this container reaches no third party. Before the switch goes on, connect
  Claude and ChatGPT against a staging deployment and check registration, the consent round trip and tool calls; keep
  `LINKYO_MCP_ORIGINS` for any web origin they use beyond the four built in.
- `NEXT_PUBLIC_SITE_URL` must be the address assistants reach, or the issuer and resource follow the Vercel domain.
- The review address in an answer has no locale (`/app/suggestions/<id>`); the site's proxy sends the creator to their
  language. (Solved by [0144](0144-assistants-with-pro.md): a creator who has not finished the welcome flow used to be sent
  there first and lost the request.)
- `mcp_decide` uses up an authorization even when the account turns out inactive; the assistant then starts again.
- The pane has no help link of its own yet (the help's switches are build-time and the browser cannot read
  `LINKYO_MCP`).
- The MCP specification moves quickly; a newer protocol version needs only its string in `MCP_PROTOCOL_VERSIONS` if its
  HTTP shape is unchanged.
