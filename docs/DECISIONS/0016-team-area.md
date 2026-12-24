# 0016 — Team area (/admin): roles, permissions, prepared pages

**Note (2026-12-24).** The roles and what each may do are unchanged. With [0140](0140-console-asks-for-what-it-shows.md)
every screen of the console asks the database for what it shows; each of those functions checks the member's right
itself, and what a member may not see is not in the answer. Whether the viewer keeps `security.view` (the sign-in log
with its IP addresses) and `customers.view` waits for the owner ([the programme](../PROGRAMME.md), H2.3 and owner
decision 21).

**Note (2026-12-24): phase 1 is built** ([0141](0141-loading-times-prepared-pages-restore-drill.md), decisions 9 to 20)
and waits for its migration on the hosted project. Prepared pages are then kept for the whole team, a press on
"Veröffentlichen" puts one online, and the database checks the rights in the table below. Until the migration is there "Publishing (Phase 0)" and "Demo limits" hold as
written; in the demo they always do. The pages that are part of the code stay there and are still added by the script.

**Context.** The founder asked for an admin dashboard where the Linkyo team has every permission and full editing
for the prepared pages of top creators (0015), instead of building pages in a personal account and running a script
by hand.

**Decision.**

- **One place for the team: `/admin`** (noindex). It reuses the creator dashboard's look and gestures (same editor,
  same design screen, same sheets) so nobody learns a second tool. It's clearly marked "Team" so it's never confused
  with a creator's own dashboard.
- **Access.** A Linkyo account is required. The account's email must be on the team. The very first person
  enters the **team code**, which the server checks (`POST /api/admin/verify`, SHA-256 compared in constant time
  against `LINKYO_ADMIN_CODE_SHA256`, with a demo default). That person becomes the owner. The browser keeps only a
  team token, an HMAC derived from the configured hash, never the code. Changing the code signs every browser out.
  `GET /api/admin/prepared` (published pages, invites only as a count) requires that token.
- **Roles → permissions in one table** (`features/admin/types.ts`), checked by every screen and shown to the team as
  a matrix:

  | Permission | Owner | Admin | Editor | Viewer |
  | --- | :-: | :-: | :-: | :-: |
  | Create pages | ✓ | ✓ | ✓ | – |
  | Edit & design pages | ✓ | ✓ | ✓ | – |
  | Approve & publish | ✓ | ✓ | – | – |
  | Delete pages | ✓ | ✓ | – | – |
  | Verify creators | ✓ | ✓ | – | – |
  | Manage invites | ✓ | ✓ | – | – |
  | Manage team & roles | ✓ | – | – | – |
  | See activity | ✓ | ✓ | ✓ | ✓ |

  The last owner can't be removed or demoted, and nobody changes their own role. Owners can **view as** another role
  to check what a teammate sees.
- **Creator pages.** One list holds drafts, pages ready to publish, and published pages, with search and status
  filters. A page has three tabs:
  - **Page** and **Design**: the real editor via `EditorProvider` with a stand-in account.
  - **Invite & approval**: invites (emails stay in the team area and are exported only as SHA-256), the verified
    badge (it stays after the takeover), languages (one page per language), status Draft → Ready, copyable preview
    and invite links, and delete.

  A published page can be copied into a draft and published again. Invites already sent stay valid, because
  publishing merges invite hashes with the ones already there.
- **Publishing (Phase 0).** "Download file" (enabled once a page is Ready) →
  `node apps/web/scripts/prepare-page.mjs --add linkyo-<slug>.json` → commit & deploy. Pictures become files; the
  schema check runs at start. In Phase 1 this becomes one "Publish" click (a `prepared_pages` table with row-level
  security mirroring the permission table).
- **Activity log.** Who did what to which page, newest first, grouped by day, capped at 500 entries. Creator emails
  never appear in it.

**Demo limits.** Team data (members, drafts, activity) lives in the browser that created it, like demo accounts.
The team code and published pages are server-side. Phase 1 moves members, drafts and activity to Supabase. Members
then sign in with verified emails, and roles are enforced by the database as well as the UI.

**Status.** Accepted (confirmed in the Stage 1 audit, 2026-11-24), with changes: the team and its activity log live in
the database for real accounts (ADR 0028, 0030); the permission table gained `customers.export` (owners and admins)
and `orders.view` (every role), editors no longer see customers or their e-mail addresses, and money in the console
moves only through Stripe (draft "team money through Stripe", Stage 1 WP1.1). Phase 1 built ([0141](0141-loading-times-prepared-pages-restore-drill.md));
waits for its migration. The `linkyo-team-console` skill keeps the current rules.
