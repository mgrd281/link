import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { sampleKitPage } from "@/features/media-kit/sample";
import { clientMessages } from "@/i18n/client-messages";
import de from "@/messages/de.json";

/*
 * The previews beside a screen draw their page with a file of its own. While it is on its way the frame stands, with the
 * page's colour, and nothing around it waits: a static render has no boundary to fall back to but the preview's own, and
 * throws without one. What happens when the file comes, or does not, is in e2e/late-preview-app.spec.ts.
 */
const page = vi.hoisted((): { now: object } => ({ now: {} }));
// The App Router's own, as the build takes it: outside Next the name leads to the Pages Router's, which never suspends.
vi.mock("next/dynamic", async () => ({ default: (await import("next/dist/shared/lib/app-dynamic")).default }));
vi.mock("./preview-renderer", () => new Promise(() => undefined));
vi.mock("./media-kit/kit-preview-renderer", () => new Promise(() => undefined));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactElement }) => <a href={href}>{children}</a> }));
vi.mock("./site-context", () => ({
  useSite: () => ({ previewPage: page.now, doc: { ...page.now, theme: { template: "atelier" } }, site: { updatedAt: "2026-12-01T10:00:00Z" }, account: { id: "u1", username: "mila" }, editing: null }),
}));

const { PhonePreview } = await import("./preview");
const { KitPhone } = await import("./media-kit/kit-preview");

const draw = (preview: ReactElement) => {
  page.now = sampleKitPage("de");
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={clientMessages(de as unknown as AbstractIntlMessages, "app")} timeZone="Europe/Berlin">
      <main>{preview}</main>
    </NextIntlClientProvider>,
  );
};

describe("a preview whose file is on its way", () => {
  it.each([
    ["the page", <PhonePreview key="page" className="h-full" />],
    ["the media kit", <KitPhone key="kit" className="h-full" />],
  ])("%s: the frame stands, in its size and in the page's colour", (_name, preview) => {
    const html = draw(preview);
    expect(html).toMatch(/^<main><div class="[^"]*rounded-xl[^"]*h-full/);
    expect(html).toMatch(/role="region"/);
    expect(html).toContain("--creator-bg:");
    // No words of the page, and none that it failed.
    expect(html.replaceAll(/<[^>]*>/g, "")).toBe("");
  });
});
