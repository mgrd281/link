// The Settings tab of a draft of this browser and of a copy of a page of the code, as they are while prepared pages live in
// this browser (H3.4, contract 6.2): the snapshot was drawn before the server-backed editor was built.
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { browserDraft, codeCopy, codePage } from "./prepared-today.fixtures";
import { ROLE_PERMISSIONS, type Permission } from "./types";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => "/admin/creators/mira-k7",
  useRouter: () => ({}),
}));
vi.mock("@/features/app/site-context", async (original) => ({ ...(await original<object>()), useSite: () => ({ flush: () => undefined }) }));
vi.mock("./format", async (original) => ({ ...(await original<object>()), useOrigin: () => "https://linkyo.test" }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [], drafts: { "mira-k7": browserDraft, nizar: codeCopy }, activity: [] },
    me: { name: "Mara Team", email: "mara@example.com", role: "owner", addedAt: "" },
    role: "owner",
    prepared: "device",
    can: (permission: Permission) => ROLE_PERMISSIONS.owner.includes(permission),
  }),
}));

const { SettingsTab } = await import("./creator-screen");

const published = { status: "ready" as const, pages: [codePage], taken: ["nizar"], reload: () => undefined };
const draw = (draft: typeof browserDraft, server: typeof codePage | undefined) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
      <TooltipProvider>
        <SettingsTab draft={draft} locale="de" server={server} published={published} onLanguage={() => undefined} />
      </TooltipProvider>
    </NextIntlClientProvider>,
  );

describe("the Settings tab of a prepared page, today", () => {
  it("of a draft made in this browser", () => {
    const html = draw(browserDraft, undefined);
    expect(html).toContain("kontakt@example.com");
    expect(html).toMatchSnapshot();
  });

  it("of a copy of a page of the code", () => {
    expect(draw(codeCopy, codePage)).toMatchSnapshot();
  });
});
