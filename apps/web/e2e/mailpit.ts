import { expect, type Page } from "@playwright/test";

/** The local stack's mailbox (Mailpit), and signing in as a person does: the e-mail, then the code from it. */
export const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

export interface MailSummary {
  ID: string;
}

/** Empties this address's inbox in Mailpit, so the next email is the one we wait for. */
export async function clearMail(page: Page, to: string): Promise<void> {
  await page.request.delete(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
}

/** The newest email to this address in Mailpit: its 6-digit code and its one-click link. */
export async function latestMail(page: Page, to: string): Promise<{ code: string; link: string } | null> {
  const search = await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  const { messages } = (await search.json()) as { messages: MailSummary[] };
  const newest = messages[0];
  if (!newest) return null;
  const detail = await page.request.get(`${MAILPIT}/api/v1/message/${newest.ID}`);
  const { HTML } = (await detail.json()) as { HTML: string };
  const code = />\s*(\d{6})\s*</.exec(HTML)?.[1] ?? "";
  const link = (/href="([^"]*token_hash=[^"]*)"/.exec(HTML)?.[1] ?? "").replaceAll("&amp;", "&");
  return code ? { code, link } : null;
}

export async function mail(page: Page, to: string): Promise<{ code: string; link: string }> {
  await expect.poll(async () => (await latestMail(page, to)) !== null, { timeout: 15_000 }).toBe(true);
  return (await latestMail(page, to)) ?? { code: "", link: "" };
}

/** Signing in: the email, then (when `enter`) the code from the email. */
export async function typedSignIn(page: Page, email: string, { enter = true }: { enter?: boolean } = {}): Promise<void> {
  await clearMail(page, email);
  await page.goto("/de/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByRole("button", { name: "Code senden", exact: true }).click();
  if (!enter) return;
  await expect(page.getByRole("heading", { name: "Gib deinen Code ein" })).toBeVisible();
  await page.getByLabel("Anmeldecode").fill((await mail(page, email)).code);
}
