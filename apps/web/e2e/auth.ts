import { expect, type Page } from "@playwright/test";

/**
 * Demo mode sends no email: the code step shows the code on screen. This reads it and enters it,
 * as someone would from the email (the field submits by itself at six digits).
 */
export async function enterDemoCode(page: Page): Promise<string> {
  const shown = page.locator("[id$='-demo'] strong");
  await expect(shown).toHaveText(/^\d{6}$/);
  const code = (await shown.textContent()) ?? "";
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  return code;
}

/**
 * The login after a log-out from the dashboard loads itself anew (components/own-document.tsx), a moment after its address
 * is there; until then it draws no form. Whoever opens another address before that is held back by the reload.
 */
export async function loginStands(page: Page): Promise<void> {
  await expect(page.locator("#login-email")).toBeVisible();
}
