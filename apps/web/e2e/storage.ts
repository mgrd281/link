import type { Page } from "@playwright/test";

/** The public URL answers "not found" (local Storage says HTTP 400 with statusCode "404" in the body). */
export async function storageGone(page: Page, url: string): Promise<boolean> {
  const response = await page.request.get(url);
  if (response.status() === 404) return true;
  if (response.ok()) return false;
  const body = (await response.json().catch(() => ({}))) as { statusCode?: string };
  return body.statusCode === "404";
}
