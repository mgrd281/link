# What a stranger found in the two new migrations, and what was decided (24 December, 06:50 UTC)

All thirteen are in ground-findings.json with evidence. The migrations have run nowhere but on local stacks: they are changed in place.
Who writes which file: **`20261231100000_web_vitals.sql` with its pgTAP file belongs to the builder of "vitals" (another machine)**: G4, G13 and the vitals half
of G3. **`20261231110000_prepared_pages.sql` with its pgTAP file belongs to the closer of "prepared-console"** (work/h3-console): all others. Nobody else
edits either file.

| Nr | Decision |
|---|---|
| G1 | yes: `admin_prepared_verify(page_slug, expected, is_verified)`, `linkyo:conflict` when the version is another one, also when the badge stands as wanted |
| G2 | yes: `admin_prepared_status(page_slug, expected, next_status)`, the same; the panel says so as publish does |
| G3 | yes: both headers' rollbacks must run as written, in one transaction, and leave the catalog as it was; a test or the drill's comparison proves it once |
| G4 | yes: no flood on one kind of page may close the others, and 90 days stay under about 65 MB in the worst case; say in the panel's note or the skill that the figures come from browsers and prove nothing |
| G5 | yes, the pattern for the second folder. An import that stops half way queues its folder. A sweep of folders below `prepared/` that have had no page for a day belongs to the server's upkeep: asked of "prepared-server" |
| G6 | yes: a name that any account has is taken, the caller's own too |
| G7 | nothing in SQL; one sentence in the skill (package "close") |
| G8 | yes: `created_at, slug` after the link |
| G9 | yes, in SQL: the same change again by the same person, one version later, answers the version instead of a conflict; the saver treats it as saved |
| G10 | yes: versions start at a number that does not come back (seconds since 1970); no test may count on 1 |
| G11 | yes: count the text of the columns |
| G12 | yes: 500 pages, `linkyo:limit`, with a sentence on the screen (an existing word if there is one that fits, else new words in all three languages) |
| G13 | yes, the third part of the pattern; the comment and section 4.1 say that the closed list in `features/vitals/routes.ts` keeps names out |

With G1 and G2 two functions get another signature: revoke, grants, rollback, `database.types.ts`, the stand-in, `actions.ts` and the pgTAP files go with them.
Nothing the package "prepared-server" calls changes (`prepared_page`, `prepared_claim`, `admin_prepared_page`, `_publish`, `_unpublish`, `_delete`), but
versions no longer start at 1, and publish can now also answer `usernameTaken` for the member's own name.

## Changed (written by whoever changed it)
