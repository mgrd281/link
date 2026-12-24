# Backups: what we have, and how we get it back

For the owner, and for whoever helps on a bad day. No programming needed, except where it says **build team**.

**Is something gone right now?** Go to [If it is real](#4-if-it-is-real).

## Today

- **There is no backup of the live database.** Our Supabase project is on the Free plan
  ([SUPABASE_SETUP.md](SUPABASE_SETUP.md), 2026-12-23), and that plan has none ([S1], [S2]).
- **There is no copy of the files either**: creators' pictures, the photos customers send with an order, the pictures we
  deliver. A bigger plan does not change that ([S1]).
- What we have is the proof that a copy of our database can be brought back whole. We try it on our own computers, with
  test data (section 2).

**What to do about it:** book Supabase Pro (step O.4 in [PROGRAMME.md](PROGRAMME.md), 25 US dollars a month) before real
customers come. From then on Supabase saves the database every day and keeps the last 7 days ([S1], [S2]). The files stay
without a copy until we build one.

*Check:* Supabase dashboard → our project → Database → Backups. On the Free plan the page says that the plan includes no
backups. After the change to Pro, look again the next day: there must be a backup with a date.

## 1. What a database backup holds, and what it does not

| What | In the backup? | Where it comes from after a loss |
|---|---|---|
| Accounts, pages, orders, bookings, statistics, the team's log | yes | the backup |
| Who can sign in, and the second steps of the team | yes | the backup |
| Prepared pages of the team | yes, once step 26 of the [go-live table](SUPABASE_SETUP.md#go-live-order) has run and the page was saved for the team. Their pictures are files: see below | the backup. Before that, and for drafts that stayed on one device: the browser of the member who made them. The pages that are part of our program: GitHub |
| The scheduled jobs (what cleans up at night) | yes | the backup. They start again by themselves |
| **The files: all pictures and photos** | **no**, only the list of them ([S1]) | **nowhere. There is no copy** |
| The sign-in settings and the texts of the sign-in e-mails | no ([S3]) | `supabase/config.toml`, `supabase/templates/` and [section 4 of SUPABASE_SETUP.md](SUPABASE_SETUP.md#4-auth-settings--waits-for-the-domain) |
| Entries in the Vault: the password of our jobs, creators' private calendar addresses | yes, locked. The key comes along when Supabase restores ([S3]), not with a copy made by hand ([S4]) | the owner's password manager; creators add their calendar again |
| Every setting and key in Vercel | no | the owner's password manager. **Look today whether all of them are in it** |
| The program itself | no | GitHub |
| The list of database changes ("migrations") | not a complete one | see below |

**About that list.** The live database got its changes one by one, by hand, and does not remember all of them. So after a
restore the build team runs the checks of the [go-live table](SUPABASE_SETUP.md#go-live-order). They show what is really
there. Never run `supabase db push` because of that list: it could run old changes again.

### Until Pro is booked: one copy by hand (build team)

Supabase itself advises projects on the Free plan to do this regularly ([S1]). It takes a computer with Node and Docker,
and an encrypted folder that is not part of this repository. In the dashboard press **Connect**, copy the connection
string (without IPv6: the one called "Session pooler") and put the database password in its place. Special characters in
the password must be percent-encoded.

```bash
cd <the encrypted folder>
read -rs DB_URL        # paste the connection string and press Enter; nothing is shown
npx supabase@2.122.1 db dump --db-url "$DB_URL" -f roles.sql --role-only
npx supabase@2.122.1 db dump --db-url "$DB_URL" -f schema.sql
npx supabase@2.122.1 db dump --db-url "$DB_URL" -f data.sql --use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes
npx supabase@2.122.1 db dump --db-url "$DB_URL" -f managed.sql --schema auth,storage
unset DB_URL
```

- `data.sql` holds everything about every person. Never put the four files into this repository, a chat or an e-mail, and
  delete them when a newer copy is there.
- Save `original.csv` on the same day (section 3, step 1) and keep it with them. It shows later what is missing.
- **What only `managed.sql` holds:** the access rules of the files, and `on_auth_user_created`, the trigger that gives each
  new account its profile. Without that trigger every new sign-up ends up without a profile, and nobody sees an error.
- **What no file holds:** the scheduled jobs, the Vault, the list of migrations and the files themselves.

**Bringing it back (build team).** Tried on 2026-12-23 with an emptied local database and never with a new project at
Supabase: it is better than nothing and does not replace Pro. It takes `psql`, a new empty project in the same region, and
its connection string in `NEW_DB_URL`.

```bash
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql \
  --command 'SET session_replication_role = replica' --file data.sql --dbname "$NEW_DB_URL"
# Only what is ours: the rest of managed.sql is Supabase's own and is there already.
awk '/^CREATE OR REPLACE TRIGGER "on_auth_user_created"/,/;$/; /^CREATE POLICY .* ON "storage"/,/;$/' managed.sql > ours.sql
psql --single-transaction --variable ON_ERROR_STOP=1 --file ours.sql --dbname "$NEW_DB_URL"
```

1. If the first command stops at `GRANT SET ON PARAMETER`, take that line out of `roles.sql` and run it again. Nothing was
   changed: it does everything or nothing.
2. Make the jobs again: every `cron.schedule(…)` in `supabase/migrations/`, the newest one of each name. Then the entries of
   the Vault ([SUPABASE_SETUP.md](SUPABASE_SETUP.md)); creators add their private calendars again.
3. Before the site uses the new project, this must answer `1`, and a sign-up you try must have a profile:

   ```sql
   select count(*) from pg_trigger where tgname = 'on_auth_user_created';
   ```

4. Run the query of section 3, step 1 there too and compare it with `original.csv` (step 4). The list of migrations and the
   Vault may be missing. Everything else the command names must be put right first.

## 2. The proof on our own computers (build team)

```bash
pnpm db:start     # the local database, if it is not running
pnpm db:drill
```

On a machine several people work on: `flock /tmp/linkyo-db.lock -c 'pnpm db:drill'`. Nothing else may use the local
database meanwhile.

What it does, by itself:

1. saves the local database into a file and restores it into a fresh, empty database in a container of its own, without a
   network;
2. compares both with [`restore-check.sql`](../apps/web/scripts/restore-check.sql), line by line: every table with its
   columns, rules, rights and number of rows, every counter, role, function, trigger, access rule, job, bucket and migration;
3. saves the copy too and compares the two files, entry by entry. That is where a changed word inside a row shows;
4. tries the comparison itself: it damages the copy in about thirty ways, one after the other (a lost row, a rule that
   allows everything, a job that does something else, a lost sign-up trigger). Each must be noticed, or the drill fails;
5. stops the jobs of the copy with the two statements the owner uses in section 3;
6. runs our checks of who may read what in the copy;
7. deletes the copy and the file, also after an error, after Ctrl+C and when its output cannot be written any more. The
   local database is only read.

It says "The copy is complete", or what differs and ends with an error. It never touches the live database. It cannot see
what no backup holds: the files, the sign-in settings, the keys.

**If the drill itself was killed** (`kill -9`, the computer went off), its copy can still be there, and it holds everything
the local database held. The next run names it with the command that removes it. To look yourself:
`docker ps -a --filter name=linkyo-restore-`.

| Date | Time it took | Result |
|---|---|---|
| 2026-12-23 | 0.4 minutes (21.3 seconds) | 762 lines and 2251 entries equal, 77 checks green |
| 2026-12-24 | 0.2 minutes (10.8 seconds) | 791 lines and 2313 entries equal, 77 checks green. The first run with loading times and prepared pages in the database |

Of the first run's 21 seconds, 7 went into starting an empty database, 2 into saving, 4 into bringing back, 8 into the
comparison and the checks. The local database is tiny. The live one will take longer; how long, only the drill below can tell.

Run it again after a change to the database that adds an extension or a role, and add a line to the table.

## 3. The drill on a real backup (the owner, needs Pro)

**Nobody has done this yet.** The steps are written from Supabase's documentation (2026-12-23). If the screen looks
different, trust the screen and correct this page. How long it takes, nobody knows yet: start in the morning, because
step 6 belongs to the same day. Do it once now and then **every half year**.

A backup is only worth something once it has been brought back. We bring it back into a **new project beside the live one**.
The live site keeps running and is not changed.

**Before you start**

- [ ] Database → Backups lists a backup.
- [ ] You know the name of the live project. You will delete a project at the end, and it must not be that one.
- [ ] The build team is within reach.

**Step 1. Write down what is there.** Live project → SQL Editor → new query. Paste the whole content of
[`restore-check.sql`](../apps/web/scripts/restore-check.sql). Below the editor, set the number of rows to **No limit** (it
starts at 100, [S6]). Run it, download the result as CSV and name the file `original.csv`. It holds names, numbers and
checksums, nothing about a person. Then note how big the database is:
`select pg_size_pretty(pg_database_size(current_database()));`

**Step 2. Restore into a new project.** Two buttons in the dashboard are called "Restore". One is harmless, the other
**overwrites the live database**. The window that opens tells you which one you pressed ([S3], [S10]):

1. Live project → Database → Backups → the tab **Restore to new project**. Not the tab "Scheduled backups".
2. In the list "Available Backups", press **Restore** beside the newest backup.
3. Read the title of the window:
   - "**Restore to a new project from a backup**": this is the right one. Press **Continue**.
   - "**Restore from backup**", with the words "This action cannot be undone": **stop. Press Cancel.** You are in the wrong
     tab, and this one would overwrite the live database.
4. The next window is called "Create new project". Name it `DRILL-delete-me`, so nobody can mistake it, and choose a strong
   password. It shows what the new project costs; the smallest size is about 0.32 US dollars a day ([S5]).
5. Note the time and press **Restore to new project**. The new project stays in the same region, so in the EU ([S3]).

**Step 3. Stop the jobs in the new project, at once.** As soon as it answers, note the time again. Then **new project** (look
at the name at the top) → SQL Editor. Run the first line, then the second:

```sql
select cron.alter_job(jobid, active := false) from cron.job;
```

```sql
select count(*) = 0 from cron.job where active;
```

The second must answer `true` (or `t`). If it does not, delete the new project now (step 6) and tell the build team what it
said.

*Why:* the copy has our scheduled jobs too, and they begin to run the moment the restore is done; Supabase offers no way to
hold them back ([S3]). So a few may have run before you were there. As far as our program shows, that does no harm: the
clean-up jobs only tidy the copy, and two jobs knock at the live site, the same knock the live database gives it every few
minutes.

**Step 4. Compare.** Run the query of step 1 in the new project, in the same way ("No limit"), and save it as `copy.csv`.
Send both files to the build team, or run this yourself in this repository:

```bash
node apps/web/scripts/restore-drill.mjs --compare original.csv copy.csv
```

- **May differ:** the numbers of rows and the counters, by what happened since the backup and by what the clean-up jobs
  removed. A table that is suddenly **EMPTY** is a question for the build team.
- **Must not differ:** everything else. The command lists it and ends with an error. A line with `auth.` or `storage.` in it,
  or one that begins with `role|`, `setting|`, `extension|` or `event trigger|`, can come from Supabase, which looks after
  those parts itself; the build team decides.
- **"Jobs run in the copy"** means: step 3 did not work, or `copy.csv` was saved in the live project by mistake.
- **What it does not see:** what stands in the rows. Two different names in the same place are equal to it. So:

**Step 5. Look with your own eyes.** In both projects open the Table Editor and compare one account (`profiles`), one page
(`sites`), one order (`orders`) and one prepared page (`prepared_pages`), if there is one.

**Step 6. Delete the new project the same day.** It holds real people's data. New project → Settings → General → Delete
project. You have to type its name: it must be **`DRILL-delete-me`**. If you delete the live project, its backups and all
files are gone too, and Supabase cannot bring them back ([S7]).

**Step 7. Write it down here.**

| Date | Backup from | Size of the database | Minutes until the new project answered | What differed | New project deleted |
|---|---|---|---|---|---|
| *(open: needs O.4)* | | | | | |

## 4. If it is real

Take a breath, and write down the time and what you see. Then find your case:

| What happened | What helps |
|---|---|
| The site or Supabase does not answer | Probably nothing is lost. Look at https://status.supabase.com and https://www.vercel-status.com, and wait. Restore nothing. On the Free plan Supabase can also pause a project that hardly anybody used for a week: the dashboard then shows it as paused, and "Resume project" brings it back with its data ([S9]) |
| Some entries were deleted or changed by mistake | Restore **into a new project** (section 3, steps 2 and 3), but take the newest backup **from before the mistake**: the newest of all may have been made after it, and then the entries are missing there too. The build team copies the missing entries into the live project. The site stays up, nobody else loses anything ([S3] recommends it). Then **delete the new project the same day** (section 3, step 6): it holds everybody's data |
| The whole database is damaged | Restore **over the live project**, below. **Everything since the backup is lost**, and the site is down meanwhile ([S1]) |
| Files are gone | There is no copy. Ask the people for their pictures again |
| The Supabase project was deleted | Its backups are gone with it ([S7]). Only a copy made by hand helps (section 1) |

**While you are on the Free plan, only the first line and the last two apply**, and a copy made by hand, if there is one
(section 1).

1. **Change nothing more.** No new version of the site, no change to the database. The version of the site that is online
   stays online.
2. **Stop the jobs in the live project**, so none of them cleans up what you still need: the two statements of step 3
   above, this time in the live project.
3. **Only if the damage goes on, or nobody should order now:** Vercel → our project → Settings → General → **Pause
   Project**. Everybody then sees an error page, on creators' pages too ([S8]). "Resume Project" is in the same place.
4. **Save what is there now**, also when it is damaged: the build team makes a copy by hand (section 1). After a restore the
   present state is gone.
5. **Restore.** For the live project: Database → Backups → the tab "Scheduled backups" → the newest backup **from before the
   damage** → Restore. Here the window "Restore from backup" is the right one. Note both times.
6. **Check** (build team): the query of section 3 against the last `original.csv` (that the jobs run in the copy is right
   this time), then the checks of the [go-live table](SUPABASE_SETUP.md#go-live-order). Changes to the database made after
   the backup are missing now; run them again, one by one.
7. **Start the jobs again** if you stopped them and did not restore over the live project:

   ```sql
   select cron.alter_job(jobid, active := true) from cron.job;
   ```

8. **Put right what a restore turns back.** The database now believes it is the day of the backup:
   - people who **deleted their account** since then are back. Delete them again, today; the copy of point 4 shows who is
     missing there;
   - **payments** since then are at Stripe, but not with us. Compare the orders with Stripe;
   - **pictures** deleted since then stay deleted, and their places are empty; pictures added since then are no longer
     connected to a page;
   - a team member who set up the **second step** since then may have to do it again ([TEAM_MFA.md](TEAM_MFA.md)).
9. **Write down** what was lost: from which hour to which, which kind of data, how many people.
10. **The same day, call the lawyer.** Lost personal data can have to be reported to the authority, as a rule within 72
    hours after you noticed ([Art. 33 GDPR](https://gdpr-info.eu/art-33-gdpr/)), and to the people concerned
    ([Art. 34 GDPR](https://gdpr-info.eu/art-34-gdpr/)). Whether it does here is the lawyer's answer, not this page's.

**If the live project itself is lost** and a new one takes its place, it has another address and other keys. The build team
then enters them in Vercel (section 2 of [SUPABASE_SETUP.md](SUPABASE_SETUP.md)), sets the sign-in up again (section 4
there) and puts the files back, if anybody has them.

## Where this comes from

Read on 2026-12-23. Plans and screens change; look again before you rely on a line.

| Mark | What it says | Source |
|---|---|---|
| S1 | Daily backups on Pro, Team and Enterprise only; Pro keeps 7 days; projects on the Free plan should save their data themselves; files are not in a backup, and a restore does not bring back deleted ones; the project cannot be reached during a restore | https://supabase.com/docs/guides/platform/backups |
| S2 | Pro costs 25 US dollars a month; "Automatic backups: Not included in Free" | https://supabase.com/pricing |
| S3 | "Restore to a new project": paid plans only; what comes along (data, sign-ins, roles, the Vault's key) and what does not (files, sign-in settings, keys); same region; costs shown before the start; the jobs run as soon as it is done and cannot be held back; the new project cannot be restored into another new project itself | https://supabase.com/docs/guides/platform/clone-project |
| S4 | A copy by hand with the command line, and how to bring it back; it never contains the Vault's key; triggers and access rules in `auth` and `storage` have to be saved separately | https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore |
| S5 | The smallest size costs 0.01344 US dollars an hour; the spending limit does not cover it | https://supabase.com/docs/guides/platform/manage-your-usage/compute |
| S6 | The SQL editor starts with "100 rows"; the other choices are 500, 1,000 and "No limit" | the dashboard's public code: https://github.com/supabase/supabase, `apps/studio/state/sql-editor/sql-editor-session-state.ts` |
| S7 | Deleting a project deletes its database, files and backups for good; you confirm by typing its name | https://supabase.com/docs/guides/platform/delete-project |
| S8 | Pausing a project in Vercel; visitors get the error 503 | https://vercel.com/docs/projects/managing-projects#pausing-a-project |
| S9 | Projects on the Free plan are paused after a week of low use, with a warning by e-mail before; for up to one year they come back as they were | https://supabase.com/docs/guides/platform/free-project-pausing |
| S10 | The tabs, buttons and window titles of both ways to restore | the dashboard's public code: https://github.com/supabase/supabase, `apps/studio/components/interfaces/Database/Backups/` (`BackupsList.tsx`, `DatabaseBackupsNav.tsx`, `RestoreToNewProject/`) |

**Could not be checked** without the paid plan and the live project (the build team never opens it):

- how long a restore takes, for a new project and over the live one;
- how soon after the change to Pro the first backup is there, and at what time of day it is made;
- whether the live project makes the kind of backup ("physical") that "Restore to a New Project" needs. Supabase says so of
  every project on Postgres 15.8.1.079 or newer ([S1]); ours should be. Look at the tab "Scheduled backups": each backup
  there carries the word "Physical" or "Logical" ([S10]);
- whether a restore over the live project leaves the sign-in settings and the keys as they are. The documentation does not
  say it, so check a sign-in right afterwards;
- that the statement which stops the jobs works in the live SQL editor. Supabase documents `cron.alter_job`
  ([Cron](https://supabase.com/docs/guides/cron/quickstart)), and the local drill runs it with the editor's role each time.

[S1]: https://supabase.com/docs/guides/platform/backups
[S2]: https://supabase.com/pricing
[S3]: https://supabase.com/docs/guides/platform/clone-project
[S4]: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
[S5]: https://supabase.com/docs/guides/platform/manage-your-usage/compute
[S6]: https://github.com/supabase/supabase/blob/master/apps/studio/state/sql-editor/sql-editor-session-state.ts
[S7]: https://supabase.com/docs/guides/platform/delete-project
[S8]: https://vercel.com/docs/projects/managing-projects#pausing-a-project
[S9]: https://supabase.com/docs/guides/platform/free-project-pausing
[S10]: https://github.com/supabase/supabase/tree/master/apps/studio/components/interfaces/Database/Backups
