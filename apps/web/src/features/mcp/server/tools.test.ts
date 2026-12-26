import type { Block } from "@linkyo/blocks";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readOps, type McpOp } from "../ops";
import { handleMessage, type ToolResult } from "./rpc";
import type { McpAccess, McpStore, SaveResult, SiteState, StatsRow } from "./store";
import { callGate, MAX_OPS, TOOLS, type ToolContext } from "./tools";

/**
 * The tools an assistant gets (ADR 0126), on a fake store: what get_page shows (no e-mail addresses, phone numbers,
 * photos' addresses or legal notice), and that every proposal only extends the connection's one suggestion, checked
 * with the editor's rules and the content rules, never touching the page.
 */

const ORIGIN = "https://linkyo.test";
const AVATAR = "https://cdn.linkyo.test/u/mira/avatar.jpg";
const VASE = "https://cdn.linkyo.test/u/mira/vase.jpg";

const blocks: Block[] = [
  { id: "shop", type: "link", title: "Onlineshop", url: "https://mira.example/shop", visible: true, highlight: false },
  { id: "vase", type: "image", image: { src: VASE, alt: "Blaue Vase", w: 1200, h: 900 }, visible: true, highlight: false },
  {
    id: "contact",
    type: "contact",
    title: "Schreib mir",
    text: "Am schnellsten unter mira@example.com",
    primary: { label: "E-Mail", url: "mailto:mira@example.com" },
    links: [{ kind: "whatsapp", url: "https://wa.me/491712345678" }],
    visible: true,
    highlight: false,
  },
];

const site = (): SiteState => ({
  page: {
    profile: { username: "mira-hahn", displayName: "Mira Hahn", bio: "Keramik aus Leipzig. Ruf an: 0171 2345678", avatar: { src: AVATAR, alt: "Mira" }, verified: false, locale: "de" },
    blocks: structuredClone(blocks),
  },
  theme: { template: "atelier", accent: "#2A9D8F" },
  updatedAt: "2026-12-12T10:00:00+00:00",
  release: null,
  onboarded: true,
});

interface Fake extends McpStore {
  saved: { ops: unknown[]; expected: number }[];
  stored: { id: string; ops: unknown; revision: number } | null;
  allow: boolean;
  conflicts: number;
  revoked: boolean;
  page: SiteState | null;
  rows: StatsRow[];
}

function fakeStore(): Fake {
  const store: Fake = {
    saved: [],
    stored: null,
    allow: true,
    conflicts: 0,
    revoked: false,
    page: site(),
    rows: [],
    site: () => Promise.resolve(store.page),
    suggestion: () => Promise.resolve(store.stored),
    saveSuggestion(_grant, expected, ops): Promise<SaveResult> {
      if (store.revoked) return Promise.resolve({ revoked: true });
      if (store.conflicts > 0) {
        store.conflicts -= 1;
        // Another call saved in between.
        store.stored = { id: store.stored?.id ?? "s-1", ops: store.stored?.ops ?? [], revision: (store.stored?.revision ?? 0) + 1 };
        return Promise.resolve({ conflict: true });
      }
      if (expected !== (store.stored?.revision ?? 0)) return Promise.resolve({ conflict: true });
      store.saved.push({ ops, expected });
      if (ops.length === 0) {
        store.stored = null;
        return Promise.resolve({ id: null, revision: 0 });
      }
      store.stored = { id: "4f9c1b2e-0d3a-4c5b-8e6f-7a8b9c0d1e2f", ops, revision: expected + 1 };
      return Promise.resolve({ id: store.stored.id, revision: store.stored.revision });
    },
    take: () => Promise.resolve(store.allow),
    stats: () => Promise.resolve(store.rows),
  };
  return store;
}

const ACCESS: McpAccess = { grantId: "grant-1", profileId: "profile-1", scopes: ["page:read", "page:suggest"], clientName: "Claude", pro: true };

function setup(access: McpAccess = ACCESS) {
  const store = fakeStore();
  const context: ToolContext = { access, origin: ORIGIN, store, now: new Date("2026-12-12T10:00:00Z") };
  const run = async (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => {
    const answer = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, TOOLS, context, () => callGate(context));
    return (answer as { result: ToolResult }).result;
  };
  return { store, run, context };
}

const text = (result: ToolResult) => result.content.map((part) => part.text).join("\n");
const data = (result: ToolResult) => result.structuredContent!;
const SAVED = `Saved as a suggestion. Open ${ORIGIN}/app/suggestions/4f9c1b2e-0d3a-4c5b-8e6f-7a8b9c0d1e2f to review and apply it; nothing is live yet.`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("get_page", () => {
  it("shows the page without e-mail addresses, phone numbers, picture addresses or legal notice", async () => {
    const { run } = setup();
    const result = await run("get_page");
    expect(result.isError).toBeUndefined();
    const all = JSON.stringify(result);
    for (const secret of ["mira@example.com", "0171 2345678", "491712345678", AVATAR, VASE, "legal", "origin"]) expect(all, secret).not.toContain(secret);
    const view = data(result);
    expect(view).toMatchObject({ address: `${ORIGIN}/mira-hahn`, language: "de", publishing: "automatic", theme: { template: "atelier", accent: "teal" }, suggestion: null });
    expect(view.profile).toMatchObject({ displayName: "Mira Hahn", bio: "Keramik aus Leipzig. Ruf an: [Telefon]" });
    const [, image, contact] = view.blocks as Record<string, unknown>[];
    expect(image).toMatchObject({ image: { src: expect.stringMatching(/^img:[0-9a-f]{12}$/) as unknown, alt: "Blaue Vase" } });
    expect(contact).toMatchObject({ text: "Am schnellsten unter [E-Mail]", primary: { url: "mailto:[E-Mail]" }, links: [{ url: "https://wa.me/[Telefon]" }] });
    expect((view.images as { ref: string }[]).map((entry) => entry.ref)).toHaveLength(2);
  });

  it("names a waiting suggestion and manual publishing", async () => {
    const { run, store } = setup();
    store.stored = { id: "s-9", ops: [{ op: "remove", id: "shop" }], revision: 1 };
    store.page = { ...site(), release: { page: site().page, theme: {} } };
    const view = data(await run("get_page"));
    expect(view).toMatchObject({ publishing: "manual", suggestion: { changes: 1, reviewUrl: `${ORIGIN}/app/suggestions/s-9` } });
  });

  it("says so when the account has no page yet", async () => {
    const { run, store } = setup();
    store.page = null;
    expect(await run("get_page")).toMatchObject({ isError: true });
  });
});

describe("proposals", () => {
  it("save one suggestion, answer with the review address, and say nothing is live", async () => {
    const { run, store } = setup();
    const result = await run("propose_add_block", { block: { type: "link", title: "Kurse", url: "https://mira.example/kurse" }, position: "after:shop" });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.text.split("\n")[0]).toBe(SAVED);
    expect(data(result)).toMatchObject({ status: "suggested", live: false, suggestion: { changes: 1 }, blockId: expect.stringMatching(/^link-ai-[a-z0-9]+$/) as unknown });
    const [op] = readOps(store.saved[0]?.ops);
    expect(op).toMatchObject({ op: "add", position: "after:shop", block: { type: "link", title: "Kurse", origin: "ai" } });
    // The page itself was never written: the fake store has no way to, and its page is unchanged.
    expect(store.page).toEqual(site());
  });

  it("extend the same suggestion with each call, folding changes to one block", async () => {
    const { run, store } = setup();
    const added = data(await run("propose_add_block", { block: { type: "text", text: "Neue Kurse ab Januar." } }));
    await run("propose_update_block", { id: added.blockId, changes: { text: "Neue Kurse ab Februar." } });
    await run("propose_profile", { tagline: "Keramik mit Händen" });
    expect(store.saved.map((save) => save.expected)).toEqual([0, 1, 2]);
    const ops = readOps(store.stored?.ops);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ op: "add", block: { text: "Neue Kurse ab Februar." } });
    expect(ops[1]).toEqual({ op: "profile", changes: { tagline: "Keramik mit Händen" } });
  });

  it("reuse only pictures already on the page, by reference; a web address is never fetched", async () => {
    const { run, store } = setup();
    const view = data(await run("get_page"));
    const ref = (view.images as { ref: string; where: string }[]).find((entry) => entry.where.includes("image"))?.ref;
    const fromWeb = await run("propose_add_block", { block: { type: "image", image: { src: "https://evil.example/x.jpg", alt: "x" } } });
    expect(fromWeb.isError).toBe(true);
    expect(text(fromWeb)).toContain("never fetches pictures");
    expect(await run("propose_add_block", { block: { type: "image", image: { src: "img:000000000000", alt: "x" } } })).toMatchObject({ isError: true });
    await run("propose_add_block", { block: { type: "card", title: "Vasen", url: "https://mira.example/vasen", image: { src: ref, alt: "Vase in Blau" } } });
    expect(readOps(store.stored?.ops)[0]).toMatchObject({ block: { image: { src: VASE, alt: "Vase in Blau", w: 1200, h: 900 } } });
    // No picture given where one is needed: left for the creator.
    expect((await run("propose_add_block", { block: { type: "product", title: "Tasse", url: "https://mira.example/tasse", price: 24, currency: "EUR" } })).isError).toBeUndefined();
    const product = readOps(store.stored?.ops).at(-1);
    expect(product?.op === "add" ? (product.block as { image?: { src: string } }).image?.src : undefined).toBe("none:");
  });

  it("keep contact details out of free texts and refuse hidden values written back", async () => {
    const { run, store } = setup();
    const cleaned = await run("propose_add_block", { block: { type: "text", text: "Schreib an anna@example.org oder ruf 0171 9999999 an. Mehr auf https://mira.example/kurse" } });
    expect(data(cleaned).notes).toEqual([expect.stringContaining("E-mail addresses, phone numbers")]);
    const op = readOps(store.stored?.ops)[0];
    const written = op?.op === "add" ? (op.block as { text: string }).text : "";
    expect(written).not.toMatch(/anna@example\.org|9999999/);
    expect(written).toContain("https://mira.example/kurse");
    const hidden = await run("propose_update_block", { id: "contact", changes: { primary: { label: "E-Mail", url: "mailto:[E-Mail]" } } });
    expect(hidden.isError).toBe(true);
    expect(text(hidden)).toContain("hidden value");
  });

  it("hold every change to the editor's rules, in words the assistant can act on", async () => {
    const { run, store } = setup();
    const cases: [string, Record<string, unknown>, string][] = [
      ["propose_add_block", { block: { type: "newsletter" } }, "type must be one of"],
      ["propose_add_block", { block: { type: "link", title: "x" } }, "does not fit Linkyo's rules"],
      ["propose_add_block", { block: { type: "contact", title: "Noch einer", primary: { label: "Mail", url: "https://mira.example/mail" } } }, "one contact block"],
      ["propose_add_block", { block: { type: "text", text: "Hallo" }, position: "after:nope" }, 'No block with id "nope"'],
      ["propose_update_block", { id: "nope", changes: { title: "x" } }, "No block with id"],
      ["propose_update_block", { id: "shop", changes: { type: "text" } }, "cannot be changed"],
      ["propose_update_block", { id: "shop", changes: { title: "x".repeat(121) } }, "does not fit Linkyo's rules"],
      ["propose_remove_block", { id: "nope" }, "No block with id"],
      ["propose_reorder_blocks", { ids: ["shop", "vase"] }, "Missing: contact"],
      ["propose_profile", {}, "Give at least one of"],
      ["propose_profile", { bio: "x".repeat(161) }, "bio must be 0 to 160 characters"],
      ["propose_theme", { template: "nope" }, "template must be one of"],
      ["propose_theme", { accent: "#FF0000" }, "accent must be"],
    ];
    for (const [tool, args, words] of cases) {
      const result = await run(tool, args);
      expect(result.isError, `${tool} ${JSON.stringify(args)}`).toBe(true);
      expect(text(result), tool).toContain(words);
    }
    expect(store.saved).toEqual([]);
  });

  it("order, remove, profile and look become changes too", async () => {
    const { run, store } = setup();
    await run("propose_reorder_blocks", { ids: ["contact", "shop", "vase"] });
    await run("propose_remove_block", { id: "vase" });
    await run("propose_theme", { template: "mono", accent: "ink" });
    expect(readOps(store.stored?.ops)).toEqual([
      { op: "order", ids: ["contact", "shop", "vase"] },
      { op: "remove", id: "vase" },
      { op: "theme", template: "mono", accent: "#111111" },
    ]);
  });

  it("are refused on a read-only connection, past the hour's limit, after the creator ended the connection, and past 50 changes", async () => {
    const readOnly = setup({ ...ACCESS, scopes: ["page:read"] });
    expect(text(await readOnly.run("propose_remove_block", { id: "shop" }))).toContain("may only read");
    expect(data(await readOnly.run("get_page")).address).toBe(`${ORIGIN}/mira-hahn`);

    const limited = setup();
    limited.store.allow = false;
    expect(await limited.run("propose_remove_block", { id: "shop" })).toMatchObject({ isError: true });

    const ended = setup();
    ended.store.revoked = true;
    expect(text(await ended.run("propose_remove_block", { id: "shop" }))).toContain("ended this connection");

    const full = setup();
    const ops: McpOp[] = Array.from({ length: MAX_OPS }, (_, index) => ({ op: "add", block: { id: `t${String(index)}`, type: "text", text: "Hallo", visible: true, highlight: false }, position: "end" }));
    full.store.stored = { id: "s-1", ops, revision: 7 };
    const over = await full.run("propose_add_block", { block: { type: "divider" } });
    expect(text(over)).toContain(`at most ${String(MAX_OPS)} changes`);
  });

  it("read again and retry when another call saved in between", async () => {
    const { run, store } = setup();
    store.conflicts = 1;
    const result = await run("propose_remove_block", { id: "shop" });
    expect(result.isError).toBeUndefined();
    expect(store.saved).toEqual([{ ops: [{ op: "remove", id: "shop" }], expected: 1 }]);
  });

  it("can be withdrawn by the assistant; the page does not change", async () => {
    const { run, store } = setup();
    await run("propose_remove_block", { id: "shop" });
    const withdrawn = await run("discard_suggestion");
    expect(text(withdrawn)).toContain("Nothing changed on the page");
    expect(store.stored).toBeNull();
    expect(text(await run("discard_suggestion"))).toContain("no waiting suggestion");
  });
});

describe("list_block_types and get_stats_summary", () => {
  it("lists the types an assistant may add, and one type's JSON Schema without the fields Linkyo sets", async () => {
    const { run } = setup();
    const all = data(await run("list_block_types"));
    const types = (all.types as { type: string }[]).map((entry) => entry.type);
    expect(types).toContain("link");
    expect(types).not.toContain("newsletter");
    expect(types).not.toContain("live");
    expect(all.limits).toMatchObject({ contactBlocks: 1 });
    const link = data(await run("list_block_types", { type: "link" }));
    const schema = link.schema as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["type", "title", "url"]));
    expect(Object.keys(schema.properties)).not.toContain("origin");
    expect(schema.required).not.toContain("id");
    expect(await run("list_block_types", { type: "live" })).toMatchObject({ isError: true });
  });

  it("gives the last 30 days' totals only where Linkyo counts", async () => {
    const off = setup();
    vi.stubEnv("LINKYO_ANALYTICS", "");
    expect(data(await off.run("get_stats_summary"))).toEqual({ counted: false });
    const on = setup();
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    on.store.rows = [
      { dimension: "page", key: "", views: 40, visitors: 30, clicks: 12 },
      { dimension: "page", key: "", views: 10, visitors: 8, clicks: 3 },
      { dimension: "block", key: "shop", views: 0, visitors: 0, clicks: 9 },
    ];
    expect(data(await on.run("get_stats_summary"))).toMatchObject({ counted: true, from: "2026-11-13", to: "2026-12-12", views: 50, taps: 15, topBlocks: [{ id: "shop", title: "Onlineshop", taps: 9 }] });
  });

  it("are limited per connection and minute", async () => {
    const { run, store } = setup();
    store.allow = false;
    expect(text(await run("get_page"))).toContain("Too many calls");
  });
});

describe("an account without Pro (ADR 0144)", () => {
  it("gets nothing read and nothing saved by any tool, and hears where the plan is", async () => {
    const { run, store } = setup({ ...ACCESS, pro: false });
    const read = vi.spyOn(store, "site");
    for (const tool of TOOLS) {
      const result = await run(tool.name, {});
      expect(result.isError, tool.name).toBe(true);
      expect(text(result), tool.name).toContain("part of Linkyo Pro");
      expect(text(result), tool.name).toContain(`${ORIGIN}/app/settings/plan`);
      expect(result.structuredContent, tool.name).toBeUndefined();
    }
    expect(read).not.toHaveBeenCalled();
    expect(store.saved).toEqual([]);
  });
});

describe("a new account's page (ADR 0144)", () => {
  const fresh = () => {
    const made = setup();
    made.store.page = {
      page: { profile: { username: "neu-hier", displayName: "neu-hier", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] },
      theme: { template: "atelier", accent: "#2A9D8F" },
      updatedAt: "2026-12-26T10:00:00+00:00",
      release: null,
      onboarded: false,
    };
    return made;
  };
  const PAGE = {
    profile: { displayName: "Mira Hahn", tagline: "Keramik aus Leipzig", bio: "Ich drehe Vasen und Schalen." },
    theme: { template: "mono", accent: "ink" },
    blocks: [
      { type: "link", title: "Onlineshop", url: "https://mira.example/shop" },
      { type: "text", text: "Neue Stücke gibt es jeden Monat." },
      { type: "contact", title: "Schreib mir", primary: { label: "E-Mail", url: "mailto:mira@example.com" } },
    ],
  };

  it("is said to be new, with what to ask for; one that is set up is not", async () => {
    const { run } = fresh();
    const read = await run("get_page");
    expect(data(read).setUp).toBe(false);
    expect(text(read)).toContain("This account is new");
    expect(text(read)).toContain("never invent facts");
    expect(text(read)).toContain("propose_page");
    const known = await setup().run("get_page");
    expect(data(known).setUp).toBe(true);
    expect(text(known)).not.toContain("This account is new");
  });

  it("comes as one suggestion from one call: texts, look and blocks in their order", async () => {
    const { run, store } = fresh();
    const result = await run("propose_page", PAGE);
    expect(result.isError, text(result)).toBeUndefined();
    expect(text(result)).toContain(SAVED);
    expect(text(result)).toContain("picks the page's address");
    expect(store.saved).toHaveLength(1);
    const ops = readOps(store.stored?.ops);
    expect(ops.map((op) => op.op)).toEqual(["profile", "theme", "add", "add", "add"]);
    expect(ops.flatMap((op) => (op.op === "add" ? [op.block.type] : []))).toEqual(["link", "text", "contact"]);
    expect(data(result).blockIds).toEqual(ops.flatMap((op) => (op.op === "add" ? [op.block.id] : [])));
    expect(data(result).suggestion).toMatchObject({ changes: 5 });
  });

  it("is all or nothing: every problem is named with its place, and nothing is saved", async () => {
    const { run, store } = fresh();
    const result = await run("propose_page", {
      profile: { bio: "x".repeat(161) },
      theme: { template: "nope" },
      blocks: [PAGE.blocks[0], { type: "link", title: "Ohne Adresse" }, { type: "live" }, PAGE.blocks[2], PAGE.blocks[2]],
    });
    expect(result.isError).toBe(true);
    for (const place of ["blocks[1]:", "blocks[2]:", "blocks[4]:", "theme:", "profile:"]) expect(text(result)).toContain(place);
    expect(text(result)).not.toContain("blocks[0]:");
    expect(text(result)).not.toContain("blocks[3]:");
    expect(text(result)).toContain("Nothing was saved");
    expect(store.saved).toEqual([]);
  });

  it("refuses an empty call, something that is no list, and more blocks than one call may hold", async () => {
    const { run, store } = fresh();
    expect(text(await run("propose_page", {}))).toContain("Give at least one of");
    expect(text(await run("propose_page", { blocks: "shop" }))).toContain("must be a list");
    expect(text(await run("propose_page", { blocks: Array.from({ length: 41 }, () => ({ type: "divider" })) }))).toContain("at most 40 blocks");
    expect(store.saved).toEqual([]);
  });

  it("adds to what is waiting already", async () => {
    const { run, store } = fresh();
    await run("propose_page", { profile: { displayName: "Mira" }, blocks: [PAGE.blocks[0]] });
    await run("propose_page", { profile: { tagline: "Keramik" }, blocks: [PAGE.blocks[1]] });
    const ops = readOps(store.stored?.ops);
    expect(ops.filter((op) => op.op === "profile")).toHaveLength(1);
    expect(ops.filter((op) => op.op === "add")).toHaveLength(2);
  });
});
