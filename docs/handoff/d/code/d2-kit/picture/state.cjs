// The one signed-in demo browser for the pictures: node state.cjs http://localhost:3000 state.json
// Signs up in the demo, opens the team area, prepares one page (/admin/creators/bildprobe). Demo builds only: everything
// stays in this browser's storage. Use the same file, and the same address with its port, for before and after.
const { chromium } = (() => {
  for (const name of ["playwright", `${process.env.REPO ?? "/home/user/link-prod"}/node_modules/.pnpm/node_modules/playwright-core`]) try { return require(name); } catch {}
  throw new Error("playwright not found: set REPO to a checkout with its dependencies installed");
})();
const [base, out] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(base ?? "")) throw new Error("only a demo build on this machine");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(`${base}/de/signup?name=bild-probe`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill("bild-probe@example.com");
  await page.locator("form button[type=submit]").click();
  const code = page.locator("[id$='-demo'] strong");
  await code.waitFor();
  await page.locator('input[autocomplete="one-time-code"]').fill(await code.textContent());
  await page.waitForURL("**/de/app/welcome");
  await page.goto(`${base}/de/admin`);
  await page.locator("#team-code").fill("linkyo-team-4827");
  await page.locator("form button[type=submit]").click();
  await page.locator("main [data-kpis]").waitFor();
  const words = require(`${process.env.REPO ?? "/home/user/link-prod"}/apps/web/src/messages/de.json`).admin.creators;
  await page.goto(`${base}/de/admin/creators`);
  await page.getByRole("button", { name: words.new }).first().click();
  await page.locator("#new-name").fill("Bild Probe");
  await page.locator("#new-username").fill("bildprobe");
  await page.getByRole("button", { name: words.create.submit }).click();
  await page.waitForURL("**/admin/creators/bildprobe");
  await context.storageState({ path: out });
  console.log("wrote", out);
  await browser.close();
})();
