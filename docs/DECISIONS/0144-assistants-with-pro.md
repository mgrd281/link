# 0144 — An account from an AI assistant, the whole page in one suggestion, and assistants as part of Pro

**Status.** Accepted (2026-12-26) for the build. Nobody meets it yet: `LINKYO_MCP` is unset, the migration
`20270105100000_mcp_pro.sql` is local only (go-live step 8m in `docs/SUPABASE_SETUP.md`), Pro is not on sale, and no real
assistant has connected. Builds on [0126](0126-mcp-server.md) (the MCP server, its OAuth and the review),
[0066](0066-selling-in-germany.md) (Pro), [0125](0125-custom-domains.md) (how a Pro part is shown before it is
there), [0087](0087-app-mode.md) (nothing to buy in the iPhone app) and [0065](0065-ai-page-builder.md) (the AI never
publishes).

## Context

The founder asked for this: a customer connects their AI assistant, says "create an account for me", gives it their
information, and gets a page. The feature comes with a subscription, and each connection belongs to one person's account.

ADR 0126 built the connection for creators who already have a page. Three things stood in the way of someone new:

- A signed-out person coming from the assistant was sent to the login, which makes no accounts; its link to the sign-up
  forgot where they came from.
- A new account was always sent to the welcome flow first, so the assistant's request was lost.
- The tools change one thing per call. A whole page took a dozen calls and a dozen ways to fail half-way.

And nothing asked for Pro.

## Decisions

1. **D1. The person makes the account, not the assistant.** There is no `create_account` tool and no way in without a
   sign-in. Adding Linkyo's address in the assistant opens the browser; there the person types their e-mail address,
   confirms it with the code and accepts the terms themselves. An assistant that could open accounts would do so for
   addresses that are not its user's, would accept a contract for somebody, and would need a route anybody could call.
   For the person it is the same thing: they say it to the assistant, and one screen later the account is there.
2. **D2. One form for new and known people.** From `/app/connect/<id>` a signed-out visitor goes to the **sign-up**, whose
   code also signs in whoever has an account. Its title and lead say what comes next. `next` is handed on between sign-up
   and login, through `safeNext` as before.
3. **D3. Connecting and reviewing come before the welcome flow.** `features/app/assistants/before-welcome.ts` names the
   two addresses (`/app/connect/<32 characters>`, `/app/suggestions/<id>`); the gate lets an account that is not set up
   open them, and nothing else. The page itself is not public until the account is set up (`public_page()` asks for
   `onboarded`), so nothing gets online on the way.
4. **D4. After the review: the welcome's last step.** Applying a suggestion on such an account goes to
   `/app/welcome?from=ai`, as an AI draft does (0065): name and address, then the page is online. The review says so
   instead of "goes live".
5. **D5. `propose_page`: a whole page in one call.** Profile texts, look and up to 40 blocks in their order. Each part
   goes through the same checks as a change of its own, against the page as the earlier parts would make it. **All or
   nothing:** if anything does not fit, nothing is saved and the answer names every problem with its place
   (`blocks[2]: …`). It becomes the connection's one waiting suggestion, change by change, so the creator can still untick
   single blocks. `get_page` answers `setUp: false` for a new account and tells the assistant what to ask for; the server's
   instructions say to use only what the person told it, never to invent facts and never to ask for passwords, sign-in
   codes or payment details.
6. **D6. Part of Pro, asked in the database.** `mcp_decide()` refuses an "allow" without Pro (`{error: 'notPro'}`) and
   leaves the request open; `mcp_access()` says for every call whether the account has Pro **now**, and without it no tool
   runs: nothing is read, nothing is saved. Whether an account has Pro is `has_pro()`, as for custom domains: bought, given
   by the team or earned. A missing answer counts as no Pro, so a web app ahead of its database stays closed.
7. **D7. When Pro ends, connections rest.** They are not cut: tokens stay valid, every tool call answers that Pro is
   missing and where the plan is, and Settings says the connections are paused. With Pro again they go on. Cutting them
   would make a late payment cost the creator every connection. Suggestions already waiting can still be reviewed and
   applied: that is the creator's own work on their own page.
8. **D8. The way through the checkout and back.** Without Pro the consent screen offers "Pro holen" instead of "Erlauben".
   The request's id travels as `?connect=` through the checkout (32 characters of a fixed alphabet or nothing, never an
   address), and the last page leads back to the consent. Stripe's confirmation reaches us by webhook and may be a moment
   behind the browser, so with `?paid=1` the screen looks again every 3 seconds, ten times. `paid` changes only what is
   shown; the database decides. Where Pro cannot be bought the screen says so and has no button.
9. **D9. A request waits an hour instead of ten minutes.** Signing up, reading an e-mail and paying do not fit into ten.
   It is still answered once, bound to the first account and session that opens it, guarded by a nonce; the code that comes
   out of it still lives ten minutes.
10. **D10. In the iPhone app** neither "Pro" nor a way to buy it: the screens say that assistants are not available for this
    account. The help article, which names Pro, is not listed there.
11. **D11. Shown before it is there as "planned".** The pricing lists AI assistants under Pro as planned until the switch is
    on, then with Pro's own state; the plan pane and the checkout name them only where they work. The AGB's Pro section says
    what it means "if Linkyo Pro offers it", in every build, as for custom domains.

## What this changes for security

| Point | Before | Now |
|---|---|---|
| A prepared request sent to a victim | works for ten minutes, for people with an account | works for an hour, and a person without an account can sign up on the way. The screen still names the app as "not checked", names the address the browser returns to and says to allow only what one has just started oneself; and allowing needs Pro |
| Accounts made by programs | the sign-up's limits | unchanged: no new route makes accounts |
| A stolen token | reads the page and suggests | the same, and only while the account has Pro |

## Costs

- `next` in the sign-up and the two address checks add code to the first load of `/signup`, `/login` and the dashboard; the
  budgets of [0137](0137-what-a-page-loads-first.md) hold unchanged.
- The assistant sees nothing of a creator whose Pro ended, not even what it had suggested.

## Tests

- pgTAP `supabase/tests/mcp.test.sql`: no Pro, no allow, and the request stays open; Pro ending and coming back; each account
  hears only about its own plan; an hour.
- Unit: `features/mcp/server/tools.test.ts` (no tool runs without Pro; `propose_page`: one suggestion, order, all or nothing,
  limits), `app/api/mcp/route.test.ts` (403 `notPro`, cancelling stays possible), `features/app/assistants/
  before-welcome.test.ts` and `pro-notes.test.tsx` (also in the iPhone app), pricing, plan pane, help, legal.
- `e2e/mcp-real.spec.ts` (`@real`): the whole way of someone without an account, from the assistant's address through sign-up,
  Pro, consent, `propose_page` and review to the public page, then Pro ending.

## Rollback

Unset `LINKYO_MCP` (0126). To take only Pro back: run the three functions of `20261212140000_mcp.sql` again as `create or
replace` and return `pro: true` from the store; the migration's head says how.

## Open points

- **Real assistants** (0126) still have to be tried on a staging deployment; now also whether they keep their sign-in window
  open while somebody signs up and pays. If one gives up earlier, the person starts connecting again: the account and Pro are
  there by then, and it takes one press.
- **The lawyer:** the AGB item in § 4 and the changed sentence in the Datenschutz (`REVIEW.check`).
- **The owner:** whether assistants stay a part of Pro only, or Free gets a taste (one suggestion, say). Today: Pro only.
- The checkout speaks German only (0066); people who came in English or Arabic see its notice and come back in German.
