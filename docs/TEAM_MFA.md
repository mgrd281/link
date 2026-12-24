# The team's second step

For everyone who works in Linkyo's team area (`/admin`), and for the owner who switches it on. Why it is built this
way: [ADR 0128](DECISIONS/0128-before-the-bookings-flag.md).

**Locked out right now?** Go to [Nothing works](#nothing-works).

## What it is

The team area shows customers' names, addresses and orders. So besides the code from your e-mail it asks for a second
one: six digits from an **authenticator app** on your phone. Any authenticator app works. The app needs no network and
no phone number.

Once it is a must, there are two moments when you are asked:

- **When you sign in** and open the team area: once per sign-in.
- **Before some actions**, if you typed your last code more than ten minutes ago. They move money, delete something for good
  or change who may do what:
  - refund an order, or a Pro invoice;
  - end a customer's paid Pro, or take that back;
  - decide a withdrawal, or a cancellation;
  - delete a customer;
  - delete a prepared page;
  - take away or cancel Pro that the team gave;
  - take Pro for life away from someone who earned it with invites;
  - add a member, change a role, remove a member, reset a member's second step.

  If you close that question, nothing happens: "Nichts geändert."

  Four actions of the bookings ask for that code even before the owner switches it on: show a visitor's contact, find
  bookings by an e-mail address, cancel one, cancel all future ones of a customer.

Suspending an account, moderation, blocking an address, notes and giving Pro never ask for a fresh code. They can be
undone and are often urgent.

**Until the owner switches it on, nothing is a must.** Members see the cards, can set the step up, and can go past
them with "Später" or "Ohne Code weiter"; the next time they load the page, it asks again. No action asks for a fresh
code yet.

**Typing a code signs you out elsewhere.** Supabase ends your sessions that never had a code: on other computers, and
in the Linkyo app on your iPhone. So use **an account of its own for the team**, not the one your own creator page and
your app run on.

## Set it up (each member, one minute)

1. Sign out, then sign in to the team area with your e-mail. **Type the 6-digit code from the e-mail.** Don't tap the
   link in it: only the typed code proves that you can open your mailbox, and it counts for one hour.
2. The team area shows "Zweiten Schritt einrichten". Choose "Jetzt einrichten".
3. Open your authenticator app and scan the QR code. On the phone itself, copy the key into the app instead. You have
   five minutes; after that "Neuen Code zeigen" gives you a new one.
4. Type the six digits the app shows.

What you may see instead:

| Card | What it means | What to do |
|---|---|---|
| "Bitte melde dich neu an" | You signed in with the link, or more than an hour ago | Sign out and in again with the typed code |
| "Bestätige deinen zweiten Schritt" | Your account has a second step nobody has confirmed yet: the set-up broke off, **or somebody else began it** | If it was you, type the code from the app. If not, type nothing and ask an owner to reset it |
| "Dein zweiter Schritt fehlt" | It is gone at Supabase | Ask an owner to reset it |

A code that "doesn't match" although it is the newest one: the clock on the phone is wrong. Turn on automatic time.

## Switch it on (the owner, once)

Do these first. They are the ways back in:

- [ ] A **second owner** exists (Team & Rechte), and has set up their second step too.
- [ ] You can open the Supabase dashboard **from two devices**, and that account has a second factor of its own. The
      SQL editor there is the last way back in.
- [ ] Go-live row 16 in [SUPABASE_SETUP.md](SUPABASE_SETUP.md#go-live-order) is all `true`, its last check included.
      If the database may not remove a second step, a reset cannot work: then leave the switch off.
- [ ] Every member has set it up. **Ask each one in person or by phone** whether the entry "… hat den zweiten Schritt
      eingerichtet" under Verlauf was theirs. Whoever sets it up first owns it, so this is the moment to notice a
      stranger.

Then, in the Supabase dashboard → SQL editor:

```sql
-- Who has set it up (read-only). state: registered | none | foreign (not confirmed) | lost (needs a reset)
select u.email, m.role, public.team_mfa_state(m.user_id) ->> 'state' as second_step, m.mfa_since
from public.team_members m join auth.users u on u.id = m.user_id
order by second_step, u.email;

-- Switch it on. It refuses, and names who is missing, until everyone has it:
select public.team_mfa_require(true);
```

The second line answers `mfaRequired: true` and how many owners there are. If it says `linkyo:notEnrolled`, the
addresses after it are the members who still have to set it up; nothing has changed then.

*Check:* open the team area in a private window. After the code from the e-mail it asks for the code from the app, and
there is no way past it.

From then on a new member meets the set-up card first and gets in only once it is done.

## A member lost the phone, or has a new one

1. **Make sure it is really them**: see them, or call the number you know. Not by e-mail: whoever holds the mailbox
   could be the one asking.
2. An owner opens **Team & Rechte** and presses the key button beside the member, then "Zurücksetzen".
3. The member is signed out everywhere at once. They sign in with the typed code and set the step up again.

While the second step is no must, a browser that is already open can go on in the team area for up to an hour. If a device
was stolen, reset the member and then remove them: the removal ends the access to the team area at once, the reset ends
the sign-ins. Add them again after an hour.

An owner with a new phone who still has the old one can reset themselves in the same place.

## The only owner lost the phone

In the Supabase dashboard → SQL editor, with your own address:

```sql
select public.team_mfa_reset('you@example.com');
```

It removes your second step and signs you out everywhere (while it is no must, an open browser within an hour). Then sign in with the **typed** code from the e-mail and set
it up again. The switch stays on for everyone else. Verlauf shows the reset with "system" as the person.

## Nothing works

Switch the must off. It always works, and nobody loses what they have set up:

```sql
select public.team_mfa_require(false);
```

The code from the e-mail is then enough for the team area again, and no action asks for a fresh code. Switch it on
again as soon as the reason is found.

## Good to know

- **Removing a member** removes their second step with the role. They keep their Linkyo account and sign in as any
  creator.
- **Never use Supabase's own "remove factors"** (Authentication → Users). It takes the factor away but not our record
  of it, so the member stands before "Dein zweiter Schritt fehlt". `team_mfa_reset` does both.
- **One app per member, and no recovery codes.** The reset is the recovery.
- **A second step someone else adds later is worth nothing.** Only the one registered here opens the team area.
- Everything about it is in Verlauf: set up, reset, switched on, switched off.
- **Changing the sign-in address** of an account that has a second step needs a session with the code. Open the team
  area and type it first, then change the address under Einstellungen. Do both in the same browser, not in the iPhone
  app: the app never has a session with the code.
