import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * A page the team has put online (H3.4), read from the database: it shows under /de/p/<slug> like a page of the code,
 * never indexed, in its own languages only; a sign-up asks about it; and a page of the code asks the database nothing.
 * The stand-in answers for the database (stub-app.spec.ts says how to run it): until a test seeds a page, its functions
 * are missing, as on a database without the migration. Every run takes slugs of its own, since "not found" is cached.
 * Other specs may run beside it, so it never resets the stand-in: their accounts would be gone.
 */
const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;

test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");
// One after another (they share the stand-in), and a failing one does not skip the rest.
test.describe.configure({ mode: "default" });

const seed = async (data: unknown) => expect((await fetch(`${STUB}/__stub/seed`, { method: "POST", body: JSON.stringify(data) })).ok).toBe(true);
/** As on a database without the migration. */
const unprepared = () => seed({ prepared: null });
const calls = async () => (await (await fetch(`${STUB}/__stub/calls`)).json()) as string[];

const online = (slug: string) => ({
  slug,
  invited: true,
  username: slug,
  name: { de: "Juna Stub" },
  theme: {},
  verified: false,
  pages: {
    de: {
      profile: { username: "not-this-one", displayName: "Juna Stub", bio: "Eine vorbereitete Seite.", avatar: { src: "none:", alt: "" }, verified: true, locale: "de" },
      blocks: [
        { id: "a", type: "link", visible: true, highlight: false, title: "Mein Studio", url: "https://example.com" },
        { id: "b", type: "link", visible: false, highlight: false, title: "Noch geheim", url: "https://example.com" },
      ],
    },
  },
});

/** A sign-up as the form sends it. The stand-in has no Auth, so an accepted one ends at the e-mail step. */
const signUp = (request: APIRequestContext, baseURL: string, username: string) =>
  request.post("/api/auth/code", {
    headers: { origin: baseURL, "sec-fetch-site": "same-origin" },
    data: { email: `${username}@example.com`, locale: "de", deviceId: "dev_0123456789ab", signUp: { username } },
  });

test.beforeAll(async () => {
  if (stubEnabled) await unprepared();
});
test.afterAll(async () => {
  if (stubEnabled) await unprepared();
});

test("without the migration an unknown address is not found, and a sign-up goes on", async ({ page, request, baseURL }, info) => {
  const name = `frei-${info.project.name}`;
  const before = (await calls()).length;
  expect((await page.goto(`/de/p/${name}`))?.status()).toBe(404);
  await signUp(request, baseURL ?? "", name);
  // Past the question about prepared pages (missing, so "none") and on to the question about the name.
  const asked = (await calls()).slice(before);
  expect(asked).toContain("prepared_claim");
  expect(asked.lastIndexOf("username_status")).toBeGreaterThan(asked.lastIndexOf("prepared_claim"));
});

test("a page of the code never asks the database", async ({ page, request }) => {
  await unprepared();
  await seed({ prepared: { "stub-other": online("stub-other") } });
  const before = (await calls()).length;
  expect((await request.get("/de/p/jonas-brandt/cv")).status()).toBe(200);
  // An example asked for in another language is rendered on request: it leads to its own.
  await page.goto("/en/p/ronja-feldkamp");
  await expect(page).toHaveURL(/\/de\/p\/ronja-feldkamp$/);
  expect((await calls()).slice(before)).not.toContain("prepared_page");
});

test("a page the team has put online shows in its language, never indexed, with its card", async ({ page, request }, info) => {
  const slug = `stub-juna-${info.project.name}`;
  await seed({ prepared: { [slug]: online(slug) } });
  const before = (await calls()).length;
  expect((await page.goto(`/de/p/${slug}`))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Juna Stub");
  await expect(page.getByRole("link", { name: "Mein Studio" })).toBeVisible();
  await expect(page.getByText("Noch geheim")).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect((await calls()).slice(before)).toContain("prepared_page");
  const card = await request.get(`/de/p/${slug}/opengraph-image`);
  expect([card.status(), card.headers()["content-type"]]).toEqual([200, "image/jpeg"]);
  expect((await request.get(`/en/p/${slug}`)).status()).toBe(404);
  expect((await request.get(`/en/p/${slug}/opengraph-image`)).status()).toBe(404);
  // No kit on this page, so none at its address either.
  expect((await request.get(`/de/p/${slug}/media-kit`)).status()).toBe(404);
  expect((await request.get(`/de/p/${slug}/media-kit/opengraph-image`)).status()).toBe(404);
});

test("a prepared page's name reads as taken, and another address cannot use its invite", async ({ request, baseURL }, info) => {
  await seed({ prepared: {}, claim: { kind: "reserved" } });
  const name = `stub-kept-${info.project.name}`;
  expect(await (await request.get(`/api/username?name=${name}`)).json()).toEqual({ status: "usernameTaken" });
  expect(await (await signUp(request, baseURL ?? "", name)).json()).toEqual({ ok: false, error: "reservedForCreator" });
  await seed({ claim: { kind: "mismatch" } });
  expect(await (await signUp(request, baseURL ?? "", `${name}-x`)).json()).toEqual({ ok: false, error: "inviteMismatch" });
});
