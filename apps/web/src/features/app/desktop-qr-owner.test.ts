import type { Block, BlockOf, Page } from "@linkyo/blocks";
import type { CreatorTemplateId } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canvasDesktop } from "@/features/directions/poster/desk";

/**
 * What the dashboard's QR codes of the owner's page hold (ADR 0101, spec §2.6). The creator domain is read once, when
 * desktop-qr-url.ts and page-url.ts load (Next inlines it at build), so each mode loads the modules afresh.
 */
const load = async (domain?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CREATOR_DOMAIN", domain ?? "");
  return { ...(await import("./desktop-qr-owner")), ...(await import("@/lib/desktop-qr-url")), ...(await import("@/lib/page-url")) };
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const SERVED = "https://link-web-one.vercel.app";

describe("the code in Settings › Sichtbarkeit's preview (previewQrValue)", () => {
  it("holds a real account's page at the address this deployment serves it, until the creator domain is configured", async () => {
    const { previewQrValue, desktopQrBase } = await load();
    const value = previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" });
    expect(value).toBe("https://link-web-one.vercel.app/mila");
    expect(value).toBe(desktopQrBase(SERVED, "mila"));
    // The dashboard's language never enters a real page's address.
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "ar" })).toBe(value);
    expect(previewQrValue({ demo: false, origin: "http://localhost:3102", username: "mila", dashboardLocale: "en" })).toBe("http://localhost:3102/mila");
  });

  it("holds the canonical address once the creator domain is configured", async () => {
    const { previewQrValue, pageUrl } = await load("linkyo.app");
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe("https://linkyo.app/mila");
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe(pageUrl("mila"));
  });

  it("leads a demo account to Linkyo's start page in the dashboard's language: it has no public page", async () => {
    for (const domain of [undefined, "linkyo.app"]) {
      const { previewQrValue } = await load(domain);
      expect(previewQrValue({ demo: true, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe("https://link-web-one.vercel.app/de");
      expect(previewQrValue({ demo: true, origin: "http://localhost:3102", username: "mila", dashboardLocale: "ar" })).toBe("http://localhost:3102/ar");
    }
  });

  it("never marks the code: the owner's own scans are not counted as QR visits", async () => {
    for (const domain of [undefined, "linkyo.app", "localhost:3100"]) {
      const { previewQrValue } = await load(domain);
      for (const demo of [false, true]) {
        for (const dashboardLocale of ["de", "en", "ar"] as const) {
          const value = previewQrValue({ demo, origin: SERVED, username: "mila", dashboardLocale });
          expect(value, `${String(domain)} ${String(demo)} ${dashboardLocale}`).not.toContain("src=");
          expect(value).not.toContain("?");
          expect(new URL(value).searchParams.size).toBe(0);
        }
      }
    }
  });
});

// ─── "View my page" (spec §3.3, §10.1 item 11) ────────────────────────────────────────────────────────────────────

type Profile = Page["profile"];
type Project = BlockOf<"project">;

const NOW = new Date("2026-12-03T12:00:00Z");
const PHOTO = { src: "https://images.example.com/mila.jpg", alt: "Mila" };
const NO_PHOTO = { src: "none:", alt: "" };

const project = (id: string, patch: Partial<Project> = {}): Project => ({ id, type: "project", visible: true, highlight: false, slug: id, title: id, summary: "", ...patch });
const link = (id: string): Block => ({ id, type: "link", visible: true, highlight: false, title: id, url: `https://example.com/${id}` });
const profileOf = (patch: Partial<Profile> = {}): Profile => ({ username: "mila", displayName: "Mila", bio: "", avatar: NO_PHOTO, verified: false, locale: "de", ...patch });
const pageOf = (blocks: Block[] = [link("shop"), project("p1", { slug: "hafenlicht" })], patch: Partial<Profile> = {}): Page => ({ profile: profileOf(patch), blocks });
const layoutOf = (template: CreatorTemplateId, desktop?: "column" | "canvas") => resolveCreatorTheme({ template, ...(desktop ? { desktop } : {}) }).layout;

/** The team's answer with these decisions in force (`my_moderation()`'s shape). */
const decided = (...decisions: [action: string, blockId: string | null][]) => ({
  known: true,
  answer: decisions.map(([action, blockId]) => ({ action, blockId, blockLabel: null, ground: "terms", reason: "…", decidedAt: "2026-12-01T10:00:00Z" })),
});

type OwnerArgs = Parameters<Awaited<ReturnType<typeof load>>["ownerDesktopQr"]>[0];

/** "View my page" of the account "mila": a live German Nocturne page, nothing decided by the team, nothing opened. */
const args = (patch: Partial<OwnerArgs> = {}): OwnerArgs => {
  const shown = patch.shown ?? pageOf();
  return {
    demo: false,
    origin: SERVED,
    username: "mila",
    profile: shown.profile,
    shown,
    published: null,
    layout: layoutOf("nocturne"),
    opened: null,
    moderation: { answer: [], known: true },
    now: NOW,
    ...patch,
  };
};

describe("the box of \"View my page\" (ownerDesktopQr)", () => {
  it("holds the page's own address, fitted as visitors see it, in the page's language", async () => {
    const { ownerDesktopQr } = await load();
    expect(ownerDesktopQr(args())).toEqual({ value: "https://link-web-one.vercel.app/mila", fit: "column", pageLocale: "de" });
    expect(ownerDesktopQr(args({ origin: "http://localhost:3102" }))?.value).toBe("http://localhost:3102/mila");
    // The page's language, not the dashboard's, from the page drawn.
    const arabic = pageOf(undefined, { locale: "ar" });
    expect(ownerDesktopQr(args({ shown: arabic, profile: arabic.profile }))?.pageLocale).toBe("ar");
  });

  it("holds the canonical address once the creator domain is configured", async () => {
    const { ownerDesktopQr } = await load("linkyo.app");
    expect(ownerDesktopQr(args())?.value).toBe("https://linkyo.app/mila");
    expect(ownerDesktopQr(args({ opened: "p1" }))?.value).toBe("https://linkyo.app/mila/hafenlicht");
  });

  it("fits the box to the drawn layout and the shown page's photo, as the public route does", async () => {
    const { ownerDesktopQr } = await load();
    const { desktopQrFit } = await import("@/features/creator/desktop-qr");
    expect(ownerDesktopQr(args({ layout: layoutOf("werkbogen") }))?.fit).toBe("work");
    expect(ownerDesktopQr(args({ layout: layoutOf("laufbahn") }))?.fit).toBe("full");
    expect(ownerDesktopQr(args({ layout: layoutOf("leuchttisch") }))?.fit).toBe("full");
    // The canvas desktop (ADR 0093) is drawn only with a photo: the hero's, else the avatar's.
    const canvas = TEMPLATE_IDS.find((id) => canvasDesktop(layoutOf(id, "canvas")));
    expect(canvas).toBeDefined();
    if (!canvas) return;
    const layout = layoutOf(canvas, "canvas");
    for (const photo of [{ hero: PHOTO }, { avatar: PHOTO }]) {
      const shown = pageOf(undefined, photo);
      expect(ownerDesktopQr(args({ shown, layout }))?.fit, JSON.stringify(photo)).toBe("work");
    }
    expect(ownerDesktopQr(args({ layout }))?.fit).toBe("column");
    for (const id of TEMPLATE_IDS) {
      for (const shown of [pageOf(), pageOf(undefined, { hero: PHOTO })]) {
        expect(ownerDesktopQr(args({ shown, layout: layoutOf(id) }))?.fit, id).toBe(desktopQrFit(layoutOf(id), { photo: shown.profile.hero !== undefined, project: false }));
      }
    }
  });

  it("draws none for a demo account, a paused page or a page whose box is switched off", async () => {
    const { ownerDesktopQr } = await load();
    expect(ownerDesktopQr(args({ demo: true }))).toBeNull();
    expect(ownerDesktopQr(args({ profile: profileOf({ visibility: { paused: true } }) }))).toBeNull();
    expect(ownerDesktopQr(args({ profile: profileOf({ visibility: { desktopQr: false } }) }))).toBeNull();
    // The working copy's live settings decide, whatever the page shown here carries.
    expect(ownerDesktopQr(args({ shown: pageOf(undefined, { visibility: { paused: true } }), profile: profileOf() }))).not.toBeNull();
    // Switched on (or never switched) and other visibility settings leave the box.
    for (const visibility of [{ desktopQr: true }, { search: false }, { paused: false }, {}]) expect(ownerDesktopQr(args({ profile: profileOf({ visibility }) })), JSON.stringify(visibility)).not.toBeNull();
  });

  it("asks the team's answer only while the box can show (ownerDesktopQrPossible): the same rule, before the answer", async () => {
    const { ownerDesktopQr, ownerDesktopQrPossible } = await load();
    expect(ownerDesktopQrPossible({ demo: false, profile: profileOf() })).toBe(true);
    expect(ownerDesktopQrPossible({ demo: true, profile: profileOf() })).toBe(false);
    expect(ownerDesktopQrPossible({ demo: false, profile: profileOf({ visibility: { paused: true } }) })).toBe(false);
    expect(ownerDesktopQrPossible({ demo: false, profile: profileOf({ visibility: { desktopQr: false } }) })).toBe(false);
    // Whenever it says no, no answer of the team's would draw a box; whenever it says yes, a known "nothing hidden" does.
    for (const demo of [false, true]) {
      for (const visibility of [{}, { paused: true }, { desktopQr: false }, { paused: true, desktopQr: false }, { search: false }]) {
        const profile = profileOf({ visibility });
        const drawn = ownerDesktopQr(args({ demo, profile, moderation: { answer: [], known: true } })) !== null;
        expect(drawn, `${String(demo)} ${JSON.stringify(visibility)}`).toBe(ownerDesktopQrPossible({ demo, profile }));
      }
    }
  });

  it("draws none until the team's answer is in, and none while the team has the page unpublished or the account suspended", async () => {
    const { ownerDesktopQr } = await load();
    expect(ownerDesktopQr(args({ moderation: { answer: null, known: false } }))).toBeNull();
    expect(ownerDesktopQr(args({ moderation: { answer: [], known: false } }))).toBeNull();
    expect(ownerDesktopQr(args({ moderation: decided(["unpublish", null]) }))).toBeNull();
    expect(ownerDesktopQr(args({ moderation: decided(["suspend", null]) }))).toBeNull();
    expect(ownerDesktopQr(args({ moderation: decided(["hide_block", "shop"], ["suspend", null]) }))).toBeNull();
    // A hidden block leaves the page's box; an answer it cannot read counts as nothing decided.
    expect(ownerDesktopQr(args({ moderation: decided(["hide_block", "shop"]) }))?.value).toBe("https://link-web-one.vercel.app/mila");
    expect(ownerDesktopQr(args({ moderation: decided(["hide_block", "p1"]) }))?.value).toBe("https://link-web-one.vercel.app/mila");
    for (const answer of [null, "suspend", { action: "unpublish" }, [null, 1]]) expect(ownerDesktopQr(args({ moderation: { answer, known: true } })), JSON.stringify(answer)).not.toBeNull();
  });

  it("holds an opened project's own address, beside the wide canvas like its public page", async () => {
    const { ownerDesktopQr } = await load();
    for (const id of TEMPLATE_IDS) {
      const qr = ownerDesktopQr(args({ opened: "p1", layout: layoutOf(id) }));
      expect(qr, id).toEqual({ value: "https://link-web-one.vercel.app/mila/hafenlicht", fit: "work", pageLocale: "de" });
      expect(qr?.value.endsWith("/mila/hafenlicht")).toBe(true);
    }
  });

  it("draws none for an opened id that names no active project of the page shown, or a project the team hides", async () => {
    const { ownerDesktopQr } = await load();
    // A link's id, an id the page does not hold, a project switched off or outside its schedule.
    expect(ownerDesktopQr(args({ opened: "shop" }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "gone" }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "p1", shown: pageOf([project("p1", { slug: "hafenlicht", visible: false })]) }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "p1", shown: pageOf([project("p1", { slug: "hafenlicht", schedule: { until: "2026-12-01T00:00:00Z" } })]) }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "p1", shown: pageOf([project("p1", { slug: "hafenlicht", schedule: { from: "2026-12-24T00:00:00Z" } })]) }))).toBeNull();
    // The project's slug is not its id: an opened slug finds nothing.
    expect(ownerDesktopQr(args({ opened: "hafenlicht" }))).toBeNull();
    // Hidden by the team: that block's id only.
    expect(ownerDesktopQr(args({ opened: "p1", moderation: decided(["hide_block", "p1"]) }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "p1", moderation: decided(["hide_block", "shop"]) }))?.value).toBe("https://link-web-one.vercel.app/mila/hafenlicht");
    // The page's own rules come first.
    expect(ownerDesktopQr(args({ opened: "p1", demo: true }))).toBeNull();
    expect(ownerDesktopQr(args({ opened: "p1", moderation: decided(["unpublish", null]) }))).toBeNull();
  });

  it("with manual publishing (ADR 0098), holds an opened project only once visitors can open it at that address", async () => {
    const { ownerDesktopQr } = await load();
    const working = pageOf([link("shop"), project("p1", { slug: "hafenlicht" }), project("p2", { slug: "neu" })]);
    const published = pageOf([link("shop"), project("p1", { slug: "hafenlicht" })]);
    expect(ownerDesktopQr(args({ shown: working, published, opened: "p1" }))?.value).toBe("https://link-web-one.vercel.app/mila/hafenlicht");
    // Only in the saved changes: not published yet.
    expect(ownerDesktopQr(args({ shown: working, published, opened: "p2" }))).toBeNull();
    // Published, but switched off or out of its schedule there.
    expect(ownerDesktopQr(args({ shown: working, published: pageOf([project("p1", { slug: "hafenlicht", visible: false })]), opened: "p1" }))).toBeNull();
    expect(ownerDesktopQr(args({ shown: working, published: pageOf([project("p1", { slug: "hafenlicht", schedule: { until: "2026-12-02T00:00:00Z" } })]), opened: "p1" }))).toBeNull();
    // A new address saved but not published: visitors still find the project only at its old one.
    const renamed = pageOf([project("p1", { slug: "hafen", was: ["hafenlicht"] })]);
    expect(ownerDesktopQr(args({ shown: renamed, published, opened: "p1" }))).toBeNull();
    // The published page's own copy of the project (Live view) holds its address.
    expect(ownerDesktopQr(args({ shown: published, published, opened: "p1" }))?.value).toBe("https://link-web-one.vercel.app/mila/hafenlicht");
    // The page itself is live either way.
    expect(ownerDesktopQr(args({ shown: working, published }))?.value).toBe("https://link-web-one.vercel.app/mila");
  });

  it("never marks the code: the owner's own scans are not counted as QR visits", async () => {
    for (const domain of [undefined, "linkyo.app", "localhost:3100"]) {
      const { ownerDesktopQr } = await load(domain);
      for (const patch of [{}, { opened: "p1" }, { layout: layoutOf("laufbahn") }, { origin: "http://localhost:3102" }] satisfies Partial<OwnerArgs>[]) {
        const value = ownerDesktopQr(args(patch))?.value;
        expect(value, `${String(domain)} ${JSON.stringify(patch)}`).toBeDefined();
        expect(value).not.toContain("src=");
        expect(value).not.toContain("?");
        expect(new URL(value ?? "").searchParams.size).toBe(0);
      }
    }
  });
});
