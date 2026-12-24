// The list and the sheet for a new page as they are while prepared pages live in this browser (H3.4, contract 6.2): the
// snapshot was drawn before the server-backed pages were built. With no migration they must stay exactly this.
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { browserDraft, codeCopy, codePage } from "./prepared-today.fixtures";
import { ROLE_PERMISSIONS, type Permission } from "./types";

vi.mock("@linkyo/ui", async (original) => ({
  ...(await original<object>()),
  // Closed, a sheet draws nothing on the server: its fields are part of what must not change.
  Sheet: ({ title, description, footer, children }: { title: string; description?: string; footer?: ReactNode; children: ReactNode }) => (
    <div data-sheet={title}>
      <p>{description}</p>
      {children}
      {footer}
    </div>
  ),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => "/admin/creators",
  useRouter: () => ({}),
}));
vi.mock("@/features/directions/poster/live-island", () => ({ useNow: () => Date.parse("2026-12-24T12:00:00Z") }));
vi.mock("./url-state", () => ({ oneOf: () => ({}), useUrlState: () => [{ status: "all" }, () => undefined], useSearchText: () => ["", () => undefined] }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [], drafts: { "mira-k7": browserDraft, nizar: codeCopy }, activity: [] },
    me: { name: "Mara Team", email: "mara@example.com", role: "owner", addedAt: "" },
    role: "owner",
    can: (permission: Permission) => ROLE_PERMISSIONS.owner.includes(permission),
  }),
}));
vi.mock("./data", async (original) => ({ ...(await original<object>()), usePublished: () => ({ status: "ready", pages: [codePage], reload: () => undefined }) }));

const { CreatorsScreen } = await import("./creators-screen");

describe("the list of prepared pages, today", () => {
  it("shows a draft of this browser, a copy of a page of the code and the sheet's fields", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
        <CreatorsScreen />
      </NextIntlClientProvider>,
    );
    expect(html).toContain("linkyo.app/mira");
    expect(html).toContain('id="new-email"');
    expect(html).toMatchSnapshot();
  });
});
