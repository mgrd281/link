import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { ROLE_PERMISSIONS, type Permission, type Role } from "../types";
import type { Loaded } from "./load";
import type { QueueOrder } from "./orders-data";

/* The team's orders as they are drawn: 25 on a page, and the view and the page the address names. */
interface World {
  role: Role;
  search: string;
  queue: Loaded<QueueOrder[]>;
  asked: string[];
}
const world = vi.hoisted(() => ({}) as World);
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(world.search) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => "/admin/orders", useRouter: () => ({}) }));
vi.mock("../live", () => ({ refreshLive: () => Promise.resolve(true), withTeam: (store: object) => store }));
vi.mock("../session", () => ({ useAdmin: () => ({ can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission) }) }));
vi.mock("./ai-switch", () => ({ AiSwitch: () => null }));
vi.mock("./contracts-panel", () => ({ ContractsPanel: () => <i>contracts</i>, SlaBadge: () => null }));
vi.mock("./load", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLoad: (_read: unknown, key: string) => {
    world.asked.push(key);
    return { state: world.queue, reload: () => undefined, refresh: () => Promise.resolve() };
  },
}));

const { OrdersScreen } = await import("./orders-screen");

const orders = (count: number): Loaded<QueueOrder[]> => ({
  status: "ready",
  data: Array.from({ length: count }, (_, index) => ({
    id: `o${String(index + 1)}`,
    number: `LY-${String(index + 1)}`,
    package: "start",
    status: "in_progress",
    withdrawalPending: false,
    customer: { id: null, username: null, email: "a@example.com" },
    orderedAt: "2026-12-20T10:00:00Z",
    due: null,
    assignee: null,
    revisionsLeft: 1,
  })),
});
const draw = () =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
      <OrdersScreen />
    </NextIntlClientProvider>,
  );
/** The orders in the table: the same ones stand in the cards of a phone. */
const numbers = (html: string) => [...(/<tbody>.*<\/tbody>/.exec(html)?.[0] ?? "").matchAll(/data-order="LY-(\d+)"/g)].map(([, number]) => Number(number));

beforeEach(() => {
  Object.assign(world, { role: "owner", search: "", queue: orders(60), asked: [] } satisfies World);
});

describe("the orders", () => {
  it("stand 25 on a page, all of them within reach", () => {
    expect(numbers(draw())).toEqual(Array.from({ length: 25 }, (_, index) => index + 1));
    world.search = "page=3";
    expect(numbers(draw())).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
    expect(draw()).toContain("Seite 3 von 3");
    // An address from before the list got shorter: the last page there is.
    world.search = "page=40";
    expect(numbers(draw())).toHaveLength(10);
    world.queue = orders(25);
    world.search = "";
    expect(draw()).not.toContain(`aria-label="${de.admin.orders.pagination}"`);
  });

  it("are asked for the view in the address, and for the open ones otherwise", () => {
    for (const [search, scope] of [["scope=mine&page=2", "mine"], ["scope=nonsense", "open"], ["", "open"]] as const) {
      Object.assign(world, { search, asked: [] });
      draw();
      expect(world.asked, search).toEqual([scope]);
    }
  });

  it("show the contracts from a link only to a role that may see them", () => {
    world.search = "tab=contracts";
    expect(draw()).toContain("<i>contracts</i>");
    world.role = "editor";
    expect(draw()).not.toContain("<i>contracts</i>");
    expect(numbers(draw())).toHaveLength(25);
  });
});
