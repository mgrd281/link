import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { focusAgain } from "./bookings-dashboard";
import { mail, typedSignIn } from "./mailpit";
import { recordScripts, report, scriptsWithin } from "./perf";
import { createRealAccount, realEnabled, test as realTest, uniqueName } from "./real";

/**
 * Sign-up and login load fast (ADR 0137): their code stays under 200,000 B, nobody without a session loads the account's
 * library to be told so, and everything the visitor does next still works: the code, a script that does not come, digits
 * of an Arabic keyboard, a sign-in in another tab, a look or a kind named in the address.
 *
 * The first part runs on every build. The cases with accounts need the build against the stand-in (e2e/stub-app.spec.ts says
 * how): our own routes are answered here, the account comes from the stand-in. The last part asks the local stack: two tabs
 * of one browser, with real codes and links.
 */

const WORDS = { de, en, ar } as const;
const stub = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
/** Gzip, everything fetched in the first five seconds, prefetches included. */
const AUTH_JS_5S = 200_000;
/** The name the account library gives itself in its own messages: whichever script holds it is that library. */
const LIBRARY = "GoTrueClient";
/** What only one kind of account store holds: the address real accounts ask for a code at, and where the demo keeps its own. */
const [OWN_STORE, OTHER_STORE] = stub || realEnabled ? ["/api/auth/code", "linkyo.demo.v1"] : ["linkyo.demo.v1", "/api/auth/code"];

const codeField = (page: Page) => page.locator('input[autocomplete="one-time-code"]');
const submit = (page: Page) => page.locator("form button[type=submit]");

/** Whether a script that holds these words has come, from now on. */
function watchScripts(page: Page, words: string): () => boolean {
  let here = false;
  page.on("response", (response) => {
    if (!new URL(response.url()).pathname.endsWith(".js")) return;
    void response.text().then(
      (code) => (here ||= code.includes(words)),
      () => undefined,
    );
  });
  return () => here;
}

const watchLibrary = (page: Page) => watchScripts(page, LIBRARY);

/** The scripts a page's own HTML names: its first load. Whatever else it asks for comes later. */
async function firstScripts(page: Page, path: string): Promise<Set<string>> {
  const html = await (await page.request.get(path)).text();
  const names = new Set([...html.matchAll(/static\/chunks\/[^"'\\\s]+?\.js/g)].map(([name]) => `/_next/${name}`));
  expect(names.size).toBeGreaterThan(5);
  return names;
}

/** Answers the scripts a page asks for after its first load; the others come as ever. */
async function answerLaterScripts(page: Page, path: string, answer: (route: Route, script: string) => Promise<void>): Promise<void> {
  const first = await firstScripts(page, path);
  await page.route("**/_next/static/**/*.js*", (route) => {
    const script = new URL(route.request().url()).pathname;
    return first.has(script) ? route.fallback() : answer(route, script);
  });
}

for (const path of ["/de/signup", "/de/login", "/ar/signup"]) {
  test(`${path}: the JavaScript of the first 5 s stays under 200 KB, and nobody loads the account library to be told "signed out"`, async ({ page }, info) => {
    const records = recordScripts(page);
    const library = watchLibrary(page);
    await page.goto(path);
    // The window is the measure itself (e2e/home-speed-app.spec.ts).
    await page.waitForTimeout(5_000);
    const within = scriptsWithin(records, 5_000);
    report(info, "auth-js-5s", `${String(within.count)} scripts, ${String(within.gzip)} B gzip`);
    expect(within.gzip, `${String(within.count)} scripts`).toBeLessThanOrEqual(AUTH_JS_5S);
    expect(library()).toBe(false);
  });
}

for (const path of ["/de/signup", "/de/login", "/de/app"]) {
  test(`${path}: only this build's kind of account store comes with it (features/account/other-store.ts)`, async ({ page }) => {
    const own = watchScripts(page, OWN_STORE);
    const other = watchScripts(page, OTHER_STORE);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect.poll(own).toBe(true);
    expect(other()).toBe(false);
  });
}

for (const locale of ["de", "ar"] as const) {
  test(`${locale}: the line under the title knows whether the look in the address is one of ours`, async ({ page }) => {
    const words = WORDS[locale].auth.signup;
    const lead = page.locator("#auth-lead");
    await page.goto(`/${locale}/signup?look=juno-kade`);
    await expect(lead).toHaveText(words.fromTemplate);
    // Nobody's look: the plain sentence, once the list is here. And one that is not even a word never looked like one.
    await page.goto(`/${locale}/signup?look=nobody-here`);
    await expect(lead).toHaveText(words.lead);
    await page.goto(`/${locale}/signup?look=${encodeURIComponent("Juno Kade!")}`);
    await expect(lead).toHaveText(words.lead);
    await page.goto(`/${locale}/signup`);
    await expect(lead).toHaveText(words.lead);
  });
}

test("the line under the title never says a template is chosen before that is known", async ({ page }) => {
  const words = de.auth.signup;
  // Every sentence it has shown, in order.
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { __said: said });
    new MutationObserver(() => {
      const text = document.getElementById("auth-lead")?.textContent ?? "";
      if (text && said.at(-1) !== text) said.push(text);
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  // The list of the looks takes a moment, as on a phone's line.
  await answerLaterScripts(page, "/de/signup", async (route) => {
    await new Promise((done) => setTimeout(done, 500));
    await route.continue();
  });
  await page.goto("/de/signup?look=juno-kade");
  await expect.poll(said).toEqual([words.lead, words.fromTemplate]);
  await page.goto("/de/signup?look=nobody-here", { waitUntil: "networkidle" });
  expect(await said()).toEqual([words.lead]);
  // And when it does not come at all, the sentence that is true for everybody stays.
  await page.unrouteAll();
  await answerLaterScripts(page, "/de/signup", (route) => route.abort());
  for (const look of ["nobody-here", "juno-kade"]) {
    await page.goto(`/de/signup?look=${look}`, { waitUntil: "networkidle" });
    expect(await said(), look).toEqual([words.lead]);
  }
});

test("the page from the playground is a picture beside the form: whichever of its files does not come, the form stays", async ({ page }) => {
  test.slow();
  const path = "/de/signup?template=pulse&accent=ff7a00&display=Juno%20Kade";
  await page.addInitScript(() => {
    sessionStorage.setItem("linkyo.try", JSON.stringify({ name: "Juno Kade", links: ["https://example.com"], theme: { template: "pulse", accent: "#ff7a00" } }));
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const later = new Set<string>();
  /** The file that does not come: a script's address, "all" of them, or none. */
  let missing = "";
  await answerLaterScripts(page, path, (route, script) => {
    later.add(script);
    return missing === "all" || missing === script ? route.abort() : route.continue();
  });
  await page.goto(path);
  await expect(page.getByRole("figure")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(later.size).toBeGreaterThan(3);

  for (const script of ["all", ...later]) {
    missing = script;
    errors.length = 0;
    await page.goto(path);
    const email = page.locator("#signup-email");
    await email.fill("mila@example.com");
    await page.waitForLoadState("networkidle");
    await expect(email, script).toHaveValue("mila@example.com");
    await expect(page.getByRole("heading", { level: 1 }), script).toHaveText(de.auth.signup.title);
    expect(errors, script).toEqual([]);
    if (script === "all") await expect(page.getByRole("figure")).toHaveCount(0);
  }
});

test("the code from an Arabic or a Persian keyboard counts", async ({ page }) => {
  for (const zero of [0x0660, 0x06f0]) {
    await page.goto("/ar/login");
    // The demo names no code for an address without an account, so the field alone is looked at here; that the digits reach
    // the server is checked with accounts, below.
    await page.waitForLoadState("networkidle");
    await page.locator("#login-email").fill("mila@example.com");
    if (stub) await page.route("**/api/auth/code", (route) => route.fulfill({ json: { ok: true, pending: "code" } }));
    await submit(page).click();
    await codeField(page).fill([4, 8, 2, 9, 1].map((digit) => String.fromCodePoint(zero + digit)).join(""));
    await expect(codeField(page)).toHaveValue("48291");
  }
});

// ── With accounts ───────────────────────────────────────────────────────────────────────────

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** A token the stand-in reads the account from (e2e/stub-app.spec.ts). */
const tokenFor = (id: string) => `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub`;

interface Person {
  id: string;
  email: string;
}

/** An account the stand-in knows: new (its page not set up yet) or not. */
async function person(onboarded: boolean): Promise<Person> {
  const id = randomUUID();
  const username = `speed-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const response = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      profiles: { [id]: { id, username, locale: "de", status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: {
        [id]: {
          profile_id: id,
          kind: null,
          onboarded,
          prepared: null,
          page: { profile: { username, displayName: "Mila Berg", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] },
          theme: { template: "nocturne" },
          legal: { name: "", address: "", email, phone: "" },
          updated_at: "2026-11-20T10:00:00Z",
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`stub seed failed: ${String(response.status)}`);
  return { id, email };
}

/**
 * Our two routes, as they answer: a code for everybody, and a session for the right one. Returns the codes that arrived.
 * With `held`, the answer to a code waits for it.
 */
async function answerCodes(page: Page, who: Person, held?: Promise<void>): Promise<string[]> {
  const codes: string[] = [];
  await page.route("**/api/auth/code", (route) => route.fulfill({ json: { ok: true, pending: "code" } }));
  await page.route("**/api/auth/verify", async (route) => {
    const { code } = route.request().postDataJSON() as { code: string };
    codes.push(code);
    await held;
    await route.fulfill({ json: code === "482913" ? { ok: true, session: { access_token: tokenFor(who.id), refresh_token: "stub-refresh" } } : { ok: false, error: "invalidCode" } });
  });
  return codes;
}

/** Something that waits, and the hand that lets it go. */
function gate(): { held: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    open = done;
  });
  return { held, open };
}

/** Fills in the address and asks for the code. */
async function askForCode(page: Page, field: "signup" | "login", email: string): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.locator(`#${field}-email`).fill(email);
  await submit(page).click();
  await expect(codeField(page)).toBeFocused();
}

test.describe("with accounts", () => {
  test.skip(!stub, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("sign-up: the library comes with the code step; a wrong code says so, the right one opens the welcome", async ({ page }) => {
    const who = await person(false);
    const codes = await answerCodes(page, who);
    const library = watchLibrary(page);
    await page.goto("/de/signup");
    await askForCode(page, "signup", who.email);
    // It comes while the visitor looks for the e-mail, not after the last digit.
    await expect.poll(library).toBe(true);
    await codeField(page).fill("111111");
    await expect(page.getByText(de.auth.errors.invalidCode)).toBeVisible();
    await expect(codeField(page)).toHaveValue("");
    await codeField(page).fill("482913");
    await page.waitForURL("**/de/app/welcome");
    expect(codes).toEqual(["111111", "482913"]);
  });

  // What the request said before this code was loaded on demand (recorded on 1bc32ddd), and the draft of the home page's
  // playground beside it, which counts only where the address says that the look was tried there.
  const PULSE = { template: "pulse", accent: "#ff7a00" };
  const DRAFT = { template: "pulse", accent: "#ff7a00", neutral: "#1b2a4a", tint: 1, pairing: "stage", buttonStyle: "filled", buttonShape: "pill" };
  for (const { query, draft = false, start } of [
    { query: "", start: undefined },
    {
      query: "?look=juno-kade&kind=lawyer",
      draft: true,
      start: { kind: "music", theme: { template: "nocturne", accent: "#FF4FA3", neutral: "#1F4E8C", tint: 1, pairing: "stage", buttonStyle: "filled", buttonShape: "pill" } },
    },
    { query: "?look=nobody-here", start: undefined },
    { query: "?kind=lawyer", draft: true, start: { kind: "lawyer", theme: { template: "atelier", pairing: "classic" } } },
    { query: "?template=pulse&accent=ff7a00&display=Juno%20Kade", start: { kind: "other", theme: PULSE, displayName: "Juno Kade" } },
    { query: "?template=pulse&accent=ff7a00&display=Juno%20Kade", draft: true, start: { kind: "other", theme: DRAFT, displayName: "Juno Kade" } },
  ]) {
    test(`the new page starts from what the address names: ${query || "nothing"}${draft ? ", with a draft waiting" : ""}`, async ({ page }) => {
      if (draft) await page.addInitScript((theme) => sessionStorage.setItem("linkyo.try", JSON.stringify({ name: "Juno Kade", links: [], theme })), DRAFT);
      await page.route("**/api/auth/code", (route) => route.fulfill({ json: { ok: true, pending: "code" } }));
      await page.goto(`/de/signup${query}`);
      // The page from the playground shows beside the form when there is one.
      if (draft) await expect(page.getByRole("figure")).toBeVisible();
      const asked = page.waitForRequest("**/api/auth/code");
      await askForCode(page, "signup", "mila@example.com");
      const sent = (await asked).postDataJSON() as { email: string; signUp: { username: string; start?: unknown } };
      expect(sent.email).toBe("mila@example.com");
      expect(sent.signUp.start).toEqual(start);
    });
  }

  test("an invite link names who invited, without the library", async ({ page }) => {
    const library = watchLibrary(page);
    let asked: unknown;
    await page.route("**/rest/v1/rpc/referral_inviter", (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({ json: { name: "Ana Lund" } });
    });
    await page.goto("/de/signup?ref=abcdefgh");
    await expect(page.getByText(de.auth.signup.invitedBy.replace("{name}", "Ana Lund"))).toBeVisible();
    expect(asked).toEqual({ code: "abcdefgh" });
    await page.waitForLoadState("networkidle");
    expect(library()).toBe(false);
  });

  test("a script that does not come at that moment: the form says so, keeps the code, and its button works again", async ({ page }) => {
    const who = await person(false);
    const codes = await answerCodes(page, who);
    await page.goto("/de/signup");
    await page.waitForLoadState("networkidle");
    await page.route("**/_next/static/**/*.js*", (route) => route.abort());
    await askForCode(page, "signup", who.email);
    await codeField(page).fill("482913");
    await expect(page.getByRole("alert").filter({ hasText: de.auth.errors.serverError })).toBeVisible({ timeout: 20_000 });
    expect(codes).toEqual([]);
    // Nothing was said about the code itself: it is still there.
    await expect(codeField(page)).toHaveValue("482913");
    await page.unroute("**/_next/static/**/*.js*");
    await submit(page).click();
    await page.waitForURL("**/de/app/welcome", { timeout: 20_000 });
    expect(codes).toEqual(["482913"]);
  });

  test("a code that was right and is used up: the form asks for a new one, and never sends the same digits again", async ({ page }) => {
    const who = await person(false);
    const codes: string[] = [];
    await page.route("**/api/auth/code", (route) => route.fulfill({ json: { ok: true, pending: "code" } }));
    await page.route("**/api/auth/verify", (route) => {
      codes.push((route.request().postDataJSON() as { code: string }).code);
      return route.fulfill({ status: 502, json: { ok: false, error: "codeSpent" } });
    });
    await page.goto("/de/signup");
    await askForCode(page, "signup", who.email);
    await codeField(page).fill("482913");
    await expect(page.getByRole("alert").filter({ hasText: de.auth.errors.codeSpent })).toBeVisible();
    await expect(codeField(page)).toHaveValue("");
    await expect(codeField(page)).toBeFocused();
    await submit(page).click();
    await expect(page.getByText(de.auth.errors.invalidCode)).toBeVisible();
    expect(codes).toEqual(["482913"]);
  });

  test("a slip put right while the account's code is still loading: the code in the field is the one that counts", async ({ page }) => {
    const who = await person(true);
    const codes = await answerCodes(page, who);
    await page.goto("/de/login");
    await page.waitForLoadState("networkidle");
    const { held, open } = gate();
    await page.route("**/_next/static/**/*.js*", async (route) => {
      await held;
      await route.continue();
    });
    await askForCode(page, "login", who.email);
    // Six digits send themselves; the last one was a slip.
    await codeField(page).pressSequentially("482914");
    await expect(submit(page)).toHaveAttribute("aria-busy", "true");
    await codeField(page).press("Backspace");
    await codeField(page).pressSequentially("3");
    open();
    await page.waitForURL("**/de/app", { timeout: 20_000 });
    expect(codes).toEqual(["482914", "482913"]);
  });

  test("an answer that comes while the digits are being put right leaves them alone", async ({ page }) => {
    const who = await person(true);
    const { held, open } = gate();
    const codes = await answerCodes(page, who, held);
    await page.goto("/de/login");
    await askForCode(page, "login", who.email);
    await codeField(page).pressSequentially("482914");
    await expect.poll(() => codes).toEqual(["482914"]);
    await codeField(page).press("Backspace");
    open();
    await expect(page.getByText(de.auth.errors.invalidCode)).toBeVisible();
    await expect(codeField(page)).toHaveValue("48291");
    await codeField(page).pressSequentially("3");
    await page.waitForURL("**/de/app");
    expect(codes).toEqual(["482914", "482913"]);
  });

  test("Enter while a code is being checked sends nothing more: every code sent counts as a try", async ({ page }) => {
    const who = await person(true);
    const { held, open } = gate();
    const codes = await answerCodes(page, who, held);
    await page.goto("/de/login");
    await askForCode(page, "login", who.email);
    await codeField(page).pressSequentially("482913");
    await expect.poll(() => codes).toEqual(["482913"]);
    for (let press = 0; press < 3; press += 1) await codeField(page).press("Enter");
    open();
    await page.waitForURL("**/de/app");
    expect(codes).toEqual(["482913"]);
  });

  test("no connection when the code is asked for: the form says so and works once it is back", async ({ page, context }) => {
    const who = await person(true);
    await page.goto("/de/login");
    await page.waitForLoadState("networkidle");
    await page.locator("#login-email").fill(who.email);
    await context.setOffline(true);
    await submit(page).click();
    await expect(page.getByRole("alert").filter({ hasText: de.auth.errors.serverError })).toBeVisible();
    await expect(page.locator("#login-email")).toHaveValue(who.email);
    await context.setOffline(false);
    await answerCodes(page, who);
    await submit(page).click();
    await codeField(page).fill("482913");
    await page.waitForURL("**/de/app");
  });

  test("digits of an Arabic keyboard reach the server as 0 to 9", async ({ page }) => {
    const who = await person(true);
    const codes = await answerCodes(page, who);
    await page.goto("/ar/login");
    await askForCode(page, "login", who.email);
    await codeField(page).pressSequentially("٤٨٢٩١٣");
    await page.waitForURL("**/ar/app");
    expect(codes).toEqual(["482913"]);
  });

  for (const [event, comeBack] of [
    ["the focus comes back to it", focusAgain],
    ["the browser shows it from its memory", (page: Page) => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))],
  ] as const) {
    test(`a sign-in in another tab moves this one on when ${event}`, async ({ page, context }) => {
      const who = await person(true);
      const library = watchLibrary(page);
      await page.goto("/de/login");
      await page.waitForLoadState("networkidle");
      await signInElsewhere(context, who);
      // Playwright keeps every page in focus, so nothing has told this one yet: it stands as it was, and has loaded nothing.
      await expect(page.locator("#login-email")).toBeVisible();
      expect(library()).toBe(false);
      await comeBack(page);
      await page.waitForURL("**/de/app");
    });
  }

  test("signed in already: sign-up and login lead on, as they did", async ({ page, context }) => {
    const who = await person(true);
    await signInElsewhere(context, who);
    for (const path of ["/de/login", "/de/signup"]) {
      await page.goto(path);
      await page.waitForURL("**/de/app");
    }
  });

  test("the way to the team area: the password's field loads what its button needs", async ({ page }) => {
    const who = await person(true);
    const library = watchLibrary(page);
    await page.route("**/api/auth/password", (route) => {
      const { password } = route.request().postDataJSON() as { password: string };
      return route.fulfill({ json: password === "right-one" ? { ok: true, session: { access_token: tokenFor(who.id), refresh_token: "stub-refresh" } } : { ok: false, error: "wrongPassword" } });
    });
    await page.goto("/de/login?next=/admin");
    await page.waitForLoadState("networkidle");
    expect(library()).toBe(false);
    await page.getByRole("button", { name: de.auth.login.withPassword }).click();
    await expect.poll(library).toBe(true);
    await page.locator("#login-email").fill(who.email);
    await page.locator("#login-password").fill("wrong-one");
    await submit(page).click();
    await expect(page.getByText(de.auth.errors.wrongPassword)).toBeVisible();
    await page.locator("#login-password").fill("right-one");
    await submit(page).click();
    await page.waitForURL(/\/de\/(?:admin|app)/);
  });
});

/** The same visitor signs in in a second tab, by code. */
async function signInElsewhere(context: BrowserContext, who: Person): Promise<void> {
  const other = await context.newPage();
  await answerCodes(other, who);
  await other.goto("/de/login");
  await askForCode(other, "login", who.email);
  await codeField(other).fill("482913");
  await other.waitForURL("**/de/app");
}

// ── With real accounts ──────────────────────────────────────────────────────────────────────

realTest.describe("two tabs of one browser, with real accounts", () => {
  realTest.skip(!realEnabled, "Needs the local stack (E2E_SUPABASE=1).");

  realTest("signing in in one leads the other on, signing out in one signs both out @real", async ({ page, context }) => {
    const who = await createRealAccount({ ...uniqueName("tabs"), locale: "de", onboarded: true });
    await page.goto("/de/login");
    await page.waitForLoadState("networkidle");
    const other = await context.newPage();
    await typedSignIn(other, who.email);
    await other.waitForURL("**/de/app");
    await expect(page.locator("#login-email")).toBeVisible();
    await focusAgain(page);
    await page.waitForURL("**/de/app");

    await other.goto("/de/app/settings");
    await other.getByRole("button", { name: de.app.settings.logout }).last().click();
    await other.waitForURL(/\/de\/login/);
    await page.waitForURL(/\/de\/login/);
    expect((await context.cookies()).filter((cookie) => /^sb-.*-auth-token(\.\d+)?$/.test(cookie.name) && cookie.value !== "")).toEqual([]);
    // A tab that opens now is signed out as well, and the dashboard asks for the sign-in at once.
    const third = await context.newPage();
    await third.goto("/de/app");
    await third.waitForURL(/\/de\/login\?next=/);
  });

  realTest("the link from the e-mail, opened beside the tab that waits for the code, leads that one on too @real", async ({ page, context }) => {
    const who = await createRealAccount({ ...uniqueName("link"), locale: "de", onboarded: true });
    await typedSignIn(page, who.email, { enter: false });
    await expect(codeField(page)).toBeVisible();
    const { link } = await mail(page, who.email);
    const other = await context.newPage();
    await other.goto(link);
    await other.waitForURL("**/de/app");
    // A page that is shown again looks at the session (the library does, once it is here).
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    await focusAgain(page);
    await page.waitForURL("**/de/app");
  });
});
