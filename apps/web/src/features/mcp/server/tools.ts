import "server-only";

import { blockSchema, type Block, type Profile } from "@linkyo/blocks";
import { SWATCH_NAMES, TEMPLATE_IDS } from "@linkyo/blocks/ai-plan";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES, MAX_PROJECTS } from "@linkyo/blocks/rules";
import * as z from "zod";

import { analyticsEnabled } from "@/lib/flags";

import { CALLS_PER_MINUTE, suggestionPath, WRITES_PER_HOUR, type McpScope } from "../config";
import { applyOp, applyOps, foldOp, readOps, type McpOp, type PageParts } from "../ops";
import { imageLibrary, pageView } from "./page-view";
import { ADD_TYPES, buildAdd, buildOrder, buildPage, buildProfile, buildRemove, buildTheme, buildUpdate, MAX_PAGE_BLOCKS, pageProblems, ToolInputError, type Notes, type ProposeContext } from "./propose";
import { toolError, toolResult, type ToolDefinition, type ToolResult } from "./rpc";
import type { McpAccess, McpStore } from "./store";

/**
 * The tools an assistant gets (ADR 0126): three that read, and proposals that each add one change to the connection's
 * one waiting suggestion, or a whole page at once (`propose_page`, for an account that has just been made, ADR 0144). None
 * of them changes the page: the creator reviews and applies a suggestion in the dashboard, and with manual publishing
 * still publishes it there. No tool runs for an account without Pro.
 */

export interface ToolContext {
  access: McpAccess;
  origin: string;
  store: McpStore;
  now: Date;
}

/** At most this many changes wait in one suggestion. */
export const MAX_OPS = 50;

const SAVED = (url: string) => `Saved as a suggestion. Open ${url} to review and apply it; nothing is live yet.`;

/** What comes after the review for an account that has just been made. */
const FRESH_NEXT = "This account is new: after applying it, the creator picks the page's address and the page goes online.";

const can = (access: McpAccess, scope: McpScope) => access.scopes.includes(scope);

interface Loaded {
  current: PageParts;
  manual: boolean;
  library: ReturnType<typeof imageLibrary>;
  suggestion: { id: string; ops: McpOp[]; revision: number } | null;
  draft: PageParts;
  /** The account is new: its page is not set up and not public yet. */
  fresh: boolean;
}

/** The page as stored, the suggestion waiting for it, and the page the suggestion would make. */
async function load(context: ToolContext): Promise<Loaded | null> {
  const [site, stored] = await Promise.all([context.store.site(context.access.profileId), context.store.suggestion(context.access.grantId)]);
  if (!site) return null;
  const page = (site.page ?? {}) as { profile: Profile; blocks?: Block[] };
  const current: PageParts = { profile: page.profile, blocks: Array.isArray(page.blocks) ? page.blocks : [], theme: (site.theme ?? {}) };
  const ops = readOps(stored?.ops);
  return {
    current,
    manual: site.release !== null,
    library: imageLibrary([site.page, site.release?.page]),
    suggestion: stored ? { id: stored.id, ops, revision: stored.revision } : null,
    draft: applyOps(current, ops).parts,
    fresh: !site.onboarded,
  };
}

const NO_PAGE = "This Linkyo account has no page yet. The creator sets one up in the Linkyo app first.";

const reviewUrl = (context: ToolContext, id: string) => `${context.origin}${suggestionPath(id)}`;

/** Adds one change (or a whole page's) to the suggestion, with a fresh read when another call saved in between. */
async function propose(context: ToolContext, build: (input: ProposeContext, notes: Notes) => McpOp | McpOp[]): Promise<ToolResult> {
  if (!can(context.access, "page:suggest")) return toolError("This connection may only read the page. The creator can connect again and allow suggestions.");
  if (!(await context.store.take(`write:${context.access.grantId}`, 3600, WRITES_PER_HOUR))) {
    return toolError("Too many suggestions in the last hour. Ask the creator to review the waiting one first.");
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const loaded = await load(context);
    if (!loaded) return toolError(NO_PAGE);
    const notes: Notes = new Set();
    let made: McpOp[];
    try {
      made = [build({ draft: loaded.draft, library: loaded.library }, notes)].flat();
    } catch (error) {
      if (error instanceof ToolInputError) return toolError(error.message);
      throw error;
    }
    const next = made.reduce<PageParts | null>((parts, op) => (parts ? applyOp(parts, op) : null), loaded.draft);
    const problems = next ? pageProblems(next) : ["The change does not fit the page."];
    if (problems.length > 0) return toolError(problems.join(" "));
    const ops = made.reduce<McpOp[]>((list, op) => foldOp(list, op), loaded.suggestion?.ops ?? []);
    if (ops.length > MAX_OPS) return toolError(`A suggestion holds at most ${String(MAX_OPS)} changes. Ask the creator to review the waiting one first.`);
    const saved = await context.store.saveSuggestion(context.access.grantId, loaded.suggestion?.revision ?? 0, ops);
    if ("conflict" in saved) continue;
    if ("revoked" in saved) return toolError("The creator ended this connection.");
    if (saved.id === null) return toolResult("The suggestion is now empty and was removed. Nothing changed on the page.", { suggestion: null });
    const url = reviewUrl(context, saved.id);
    const left = applyOps(loaded.current, ops).applied.filter((done) => !done).length;
    const added = made.flatMap((op) => (op.op === "add" ? [op.block.id] : []));
    const data: Record<string, unknown> = {
      status: "suggested",
      live: false,
      suggestion: { id: saved.id, changes: ops.length, reviewUrl: url },
      ...(made.length === 1 && added[0] ? { blockId: added[0] } : added.length > 0 ? { blockIds: added } : {}),
      ...(notes.size > 0 || left > 0 ? { notes: [...notes, ...(left > 0 ? [`${String(left)} change(s) in the suggestion no longer fit the page as it is now and would be left out.`] : [])] } : {}),
    };
    return toolResult(loaded.fresh ? `${SAVED(url)} ${FRESH_NEXT}` : SAVED(url), data);
  }
  return toolError("The suggestion changed at the same time. Please try again.");
}

// ── Block types ────────────────────────────────────────────────────────────────────────────

const PURPOSE: Record<(typeof ADD_TYPES)[number], string> = {
  link: "A button to any web address (title, url, optional subtitle, icon, badge, discount code).",
  header: "A section title, optionally with one action link.",
  text: "A paragraph of text (up to 2000 characters).",
  socials: "Icons for social profiles (platform and address each).",
  music: "A release (song, album) with its cover and streaming links.",
  video: "A video (YouTube, Vimeo …) with its poster picture.",
  shorts: "Several short vertical videos.",
  events: `Dates of shows or events (up to ${String(MAX_EVENT_DATES)}).`,
  product: "Something for sale: title, price, currency, picture, shop address.",
  app: "An app with its store links.",
  repo: "A code repository on GitHub.",
  project: `A portfolio project with its own page (at most ${String(MAX_PROJECTS)} per page; slug is made from the title when left out).`,
  about: "A longer introduction with optional portrait and facts.",
  tools: "Tools, skills or gear as a list.",
  timeline: "Career steps or milestones with years.",
  quotes: "Testimonials or press quotes.",
  contact: "How to reach the creator; one per page, with one main action.",
  image: "One picture, optionally linked.",
  gallery: `Several pictures (up to ${String(MAX_GALLERY_IMAGES)}).`,
  card: "A large linked card with a picture and a short description.",
  brands: "Logos or names of partners and clients.",
  divider: "A line between sections.",
};

/** Fields an assistant never sends (Linkyo sets them), left out of the schemas it is shown. */
const OMITTED = new Set(["id", "origin", "feed", "was", "isLive", "viewers"]);

interface Variant {
  properties?: Record<string, unknown>;
  required?: string[];
}

/** The block schema per type, as JSON Schema (what the assistant sends), without the fields Linkyo sets. */
const variants: Map<string, Record<string, unknown>> = (() => {
  const schema = z.toJSONSchema(blockSchema, { io: "input", unrepresentable: "any" }) as { oneOf?: Variant[]; anyOf?: Variant[] };
  const map = new Map<string, Record<string, unknown>>();
  for (const variant of schema.oneOf ?? schema.anyOf ?? []) {
    const type = (variant.properties?.type as { const?: string } | undefined)?.const;
    if (!type) continue;
    const properties = Object.fromEntries(Object.entries(variant.properties ?? {}).filter(([key]) => !OMITTED.has(key)));
    map.set(type, { ...variant, properties, required: (variant.required ?? []).filter((key) => !OMITTED.has(key)) });
  }
  return map;
})();

const IMAGE_NOTE = 'Pictures are objects {"src": "img:…", "alt": "…"} with a reference from get_page\'s "images", or {"src": "none:", "alt": ""} to leave the picture for the creator.';

function blockTypes(type: unknown): ToolResult {
  if (type !== undefined) {
    if (typeof type !== "string" || !(ADD_TYPES as readonly string[]).includes(type)) return toolError(`type must be one of: ${ADD_TYPES.join(", ")}.`);
    const schema = variants.get(type) ?? {};
    return toolResult(`The "${type}" block's fields as JSON Schema. ${IMAGE_NOTE}`, { type, purpose: PURPOSE[type as (typeof ADD_TYPES)[number]], schema, pictures: IMAGE_NOTE });
  }
  const types = ADD_TYPES.map((name) => {
    const variant = (variants.get(name) ?? {}) as Variant;
    const required = new Set(variant.required ?? []);
    const fields = Object.keys(variant.properties ?? {})
      .filter((key) => key !== "type")
      .map((key) => (required.has(key) ? `${key} (required)` : key));
    return { type: name, purpose: PURPOSE[name], fields };
  });
  return toolResult(`${String(types.length)} block types. Call list_block_types with a type for its full schema. ${IMAGE_NOTE}`, {
    types,
    limits: { blocksPerPage: 200, contactBlocks: 1, projects: MAX_PROJECTS, galleryPictures: MAX_GALLERY_IMAGES, eventDates: MAX_EVENT_DATES },
    templates: TEMPLATE_IDS,
    accents: ["template", ...SWATCH_NAMES],
    pictures: IMAGE_NOTE,
  });
}

// ── Statistics ─────────────────────────────────────────────────────────────────────────────

const berlinDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

async function statsSummary(context: ToolContext): Promise<ToolResult> {
  if (!analyticsEnabled()) {
    return toolResult("Linkyo does not count page visits in this installation, so there are no numbers.", { counted: false });
  }
  const to = berlinDay(context.now);
  const from = berlinDay(new Date(context.now.getTime() - 29 * 24 * 60 * 60 * 1000));
  const [rows, loaded] = await Promise.all([context.store.stats(context.access.profileId, from, to), load(context)]);
  const page = rows.filter((row) => row.dimension === "page");
  const titles = new Map((loaded?.current.blocks ?? []).map((block) => [block.id, "title" in block && typeof block.title === "string" ? block.title : block.type]));
  const blocks = new Map<string, number>();
  for (const row of rows) if (row.dimension === "block") blocks.set(row.key, (blocks.get(row.key) ?? 0) + row.clicks);
  const data = {
    counted: true,
    from,
    to,
    views: page.reduce((sum, row) => sum + row.views, 0),
    dailyVisitorsAddedUp: page.reduce((sum, row) => sum + row.visitors, 0),
    taps: page.reduce((sum, row) => sum + row.clicks, 0),
    topBlocks: [...blocks.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, taps]) => ({ id, title: titles.get(id) ?? null, taps })),
  };
  return toolResult(
    `Last 30 days (${from} to ${to}, Berlin time), counted without cookies: ${String(data.views)} views, ${String(data.taps)} taps. Visitors are counted per day; added up over the days they are ${String(data.dailyVisitorsAddedUp)} (the same person on two days counts twice).`,
    data,
  );
}

// ── The tools ──────────────────────────────────────────────────────────────────────────────

const read = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
/** What an assistant does for an account that has just been made (ADR 0144): ask first, invent nothing, one call. */
const FRESH_ASK =
  "Ask the creator, in their language, for what is still missing: the name to show, what they do in one or two sentences, their links and social profiles, how people can reach them, and the look they like. " +
  "Use only what they tell you and never invent facts, links or numbers. Then call propose_page once with everything.";

/** A proposal changes nothing live: it adds to a suggestion the creator reviews. */
const suggest = (title: string) => ({ title, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });

const noArgs = { type: "object", properties: {}, additionalProperties: false } as const;
const SUGGESTION_NOTE = "This only saves a suggestion: the creator reviews and applies it in the Linkyo dashboard; nothing changes on the live page.";

const PROFILE_PROPERTIES = {
  displayName: { type: "string", minLength: 1, maxLength: 60, description: "The name on the page." },
  tagline: { type: "string", maxLength: 80, description: "One line under the name." },
  bio: { type: "string", maxLength: 160, description: "A short introduction." },
  location: { type: "string", maxLength: 60, description: "Where the creator is based." },
  avatarAlt: { type: "string", maxLength: 300, description: "What the profile photo shows, for screen readers." },
};
const THEME_PROPERTIES = {
  template: { type: "string", enum: [...TEMPLATE_IDS], description: "The template." },
  accent: { type: "string", enum: ["template", ...SWATCH_NAMES], description: 'An accent colour, or "template" for the template\'s own.' },
};

export const TOOLS: readonly ToolDefinition<ToolContext>[] = [
  {
    name: "get_page",
    title: "Read the Linkyo page",
    description:
      "Read the creator's Linkyo page as it is being edited: profile texts, the blocks in order (with their ids), the look (template and accent) and the pictures as references (img:…). " +
      "E-mail addresses and phone numbers are hidden as [E-Mail] and [Telefon]; the legal notice is never included. Also tells whether a suggestion is waiting for the creator's review.",
    inputSchema: noArgs,
    annotations: read("Read the Linkyo page"),
    async run(_args, context) {
      const loaded = await load(context);
      if (!loaded) return toolError(NO_PAGE);
      const view = pageView(loaded.current, loaded.current.theme, context.origin, loaded.library, loaded.manual);
      const waiting = loaded.suggestion ? { changes: loaded.suggestion.ops.length, reviewUrl: reviewUrl(context, loaded.suggestion.id) } : null;
      const name = typeof view.profile.displayName === "string" ? view.profile.displayName : "the creator";
      const page = loaded.fresh ? `This account is new and its page is not public yet. ${FRESH_ASK}` : `The page of ${name}.`;
      const lead = waiting ? `${page} A suggestion with ${String(waiting.changes)} change(s) is waiting for review at ${waiting.reviewUrl}.` : page;
      return toolResult(lead, { ...view, setUp: !loaded.fresh, suggestion: waiting });
    },
  },
  {
    name: "list_block_types",
    title: "List Linkyo block types",
    description: "List the kinds of blocks a Linkyo page can hold, with their fields and the page's limits, the templates and accent colours. Pass type to get that block type's full JSON Schema before suggesting such a block.",
    inputSchema: { type: "object", properties: { type: { type: "string", enum: [...ADD_TYPES], description: "One block type, for its full schema." } }, additionalProperties: false },
    annotations: read("List Linkyo block types"),
    run(args) {
      return Promise.resolve(blockTypes(args.type));
    },
  },
  {
    name: "get_stats_summary",
    title: "Page statistics, last 30 days",
    description: "Views and taps of the creator's page over the last 30 days from Linkyo's cookie-free counter, and the most tapped blocks. Says so when Linkyo does not count.",
    inputSchema: noArgs,
    annotations: read("Page statistics, last 30 days"),
    run(_args, context) {
      return statsSummary(context);
    },
  },
  {
    name: "propose_page",
    title: "Suggest a whole page",
    description:
      `Suggest a whole page in one call: profile texts, a look and the blocks in their order. Meant for a new account (get_page answers setUp: false) or a page that is nearly empty; for single changes use the other tools. ${SUGGESTION_NOTE} ` +
      `blocks (at most ${String(MAX_PAGE_BLOCKS)}) go after the blocks that are already there; each holds a block's type and fields (see list_block_types; leave out id). ` +
      'Social profiles go into one socials block, ways to reach the creator into one contact block (mailto:, tel: or https:). Pictures: {"src":"none:","alt":""}, the creator adds them. ' +
      "If anything does not fit, nothing is saved and the answer names every problem.",
    inputSchema: {
      type: "object",
      properties: {
        profile: { type: "object", properties: PROFILE_PROPERTIES, additionalProperties: false },
        theme: { type: "object", properties: THEME_PROPERTIES, additionalProperties: false },
        blocks: {
          type: "array",
          maxItems: MAX_PAGE_BLOCKS,
          description: "The blocks, in their order on the page.",
          items: { type: "object", properties: { type: { type: "string", enum: [...ADD_TYPES] } }, required: ["type"], additionalProperties: true },
        },
      },
      additionalProperties: false,
    },
    annotations: suggest("Suggest a whole page"),
    run(args, context) {
      return propose(context, (input, notes) => buildPage(args, input, notes));
    },
  },
  {
    name: "propose_add_block",
    title: "Suggest a new block",
    description:
      `Suggest a new block for the page. ${SUGGESTION_NOTE} block holds the block's type and fields (see list_block_types; leave out id). ` +
      'Pictures: only {"src":"img:…","alt":"…"} from get_page, or {"src":"none:","alt":""} for the creator to add one. ' +
      "Free texts lose e-mail addresses, phone numbers and web addresses that are not on the page. The answer gives the new block's id for later changes.",
    inputSchema: {
      type: "object",
      properties: {
        block: {
          type: "object",
          description: "The block: its type and fields.",
          properties: { type: { type: "string", enum: [...ADD_TYPES] } },
          required: ["type"],
          additionalProperties: true,
        },
        position: { type: "string", description: 'Where it goes: "start", "end" (default), "after:<block id>" or "before:<block id>".' },
      },
      required: ["block"],
      additionalProperties: false,
    },
    annotations: suggest("Suggest a new block"),
    run(args, context) {
      return propose(context, (input, notes) => buildAdd(args, input, notes));
    },
  },
  {
    name: "propose_update_block",
    title: "Suggest changes to a block",
    description:
      `Suggest changes to one block. ${SUGGESTION_NOTE} changes holds only the fields to change; each replaces the whole field, null removes an optional field. ` +
      "Do not send back fields you do not change, and never [E-Mail] or [Telefon].",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "The block's id from get_page (or from a block you suggested)." },
        changes: { type: "object", description: "The fields to change.", additionalProperties: true },
      },
      required: ["id", "changes"],
      additionalProperties: false,
    },
    annotations: suggest("Suggest changes to a block"),
    run(args, context) {
      return propose(context, (input, notes) => buildUpdate(args, input, notes));
    },
  },
  {
    name: "propose_remove_block",
    title: "Suggest removing a block",
    description: `Suggest removing one block. ${SUGGESTION_NOTE}`,
    inputSchema: { type: "object", properties: { id: { type: "string", description: "The block's id from get_page." } }, required: ["id"], additionalProperties: false },
    annotations: suggest("Suggest removing a block"),
    run(args, context) {
      return propose(context, (input) => buildRemove(args, input));
    },
  },
  {
    name: "propose_reorder_blocks",
    title: "Suggest a new order",
    description: `Suggest a new order of the blocks. ${SUGGESTION_NOTE} ids lists every block id of the page once, in the new order (blocks you suggested to add included).`,
    inputSchema: {
      type: "object",
      properties: { ids: { type: "array", items: { type: "string" }, description: "Every block id, in the new order." } },
      required: ["ids"],
      additionalProperties: false,
    },
    annotations: suggest("Suggest a new order"),
    run(args, context) {
      return propose(context, (input) => buildOrder(args, input));
    },
  },
  {
    name: "propose_profile",
    title: "Suggest profile texts",
    description: `Suggest new profile texts: the name, the line under it, the short bio, the place, or the profile photo's description for screen readers. ${SUGGESTION_NOTE} The photo itself stays the creator's.`,
    inputSchema: { type: "object", properties: PROFILE_PROPERTIES, additionalProperties: false },
    annotations: suggest("Suggest profile texts"),
    run(args, context) {
      return propose(context, (input, notes) => buildProfile(args, input, notes));
    },
  },
  {
    name: "propose_theme",
    title: "Suggest a look",
    description: `Suggest a template (a new template starts with its own colours) and/or an accent colour. ${SUGGESTION_NOTE}`,
    inputSchema: { type: "object", properties: THEME_PROPERTIES, additionalProperties: false },
    annotations: suggest("Suggest a look"),
    run(args, context) {
      return propose(context, () => buildTheme(args));
    },
  },
  {
    name: "discard_suggestion",
    title: "Withdraw the suggestion",
    description: "Withdraw everything this assistant suggested and has not been applied yet. The page does not change.",
    inputSchema: noArgs,
    annotations: { title: "Withdraw the suggestion", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async run(_args, context) {
      if (!can(context.access, "page:suggest")) return toolError("This connection may only read the page.");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const stored = await context.store.suggestion(context.access.grantId);
        if (!stored) return toolResult("There is no waiting suggestion.", { suggestion: null });
        const saved = await context.store.saveSuggestion(context.access.grantId, stored.revision, []);
        if ("conflict" in saved) continue;
        if ("revoked" in saved) return toolError("The creator ended this connection.");
        return toolResult("The suggestion was withdrawn. Nothing changed on the page.", { suggestion: null });
      }
      return toolError("The suggestion changed at the same time. Please try again.");
    },
  },
];

/**
 * Whether a tool call may run at all: the account has Pro (ADR 0144; without it the connection waits, and nothing is read
 * or saved), and the connection's rate limit. A refusal is a tool result, so the assistant can say it.
 */
export async function callGate(context: ToolContext): Promise<ToolResult | null> {
  if (!context.access.pro) {
    return toolError(
      `AI assistants are part of Linkyo Pro, and this account does not have Pro now. Nothing was read or changed. The creator can see their plan at ${context.origin}/app/settings/plan; the connection works again as soon as the account has Pro.`,
    );
  }
  return (await context.store.take(`call:${context.access.grantId}`, 60, CALLS_PER_MINUTE)) ? null : toolError("Too many calls in the last minute. Please wait a moment.");
}
