import { readFileSync } from "node:fs";
import path from "node:path";

import { detectLink, detectMany } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { createTranslator } from "next-intl";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

import { showsFromTickets } from "@/features/directions/editor/state";

import { photosBlock, photosKind, photosOutcome, photosTaken, sameProfile, socialProfile, ticketDoor, ticketLine } from "./add-sheet";
import { feedHint } from "./event-feeds/feed-hint";
import { ImageError, prepareAll, type PreparedImage } from "./images";

/** D-16: a pasted profile address can go to the Social icons row instead of becoming a plain link. */

const profile = (address: string) => socialProfile(detectLink(address));

describe("a pasted social profile", () => {
  it("is offered for the Social icons row with its platform", () => {
    expect(profile("instagram.com/mila")).toEqual({ platform: "instagram", url: "https://instagram.com/mila" });
    expect(profile("https://www.tiktok.com/@mila.berg")?.platform).toBe("tiktok");
    expect(profile("x.com/milaberg")?.platform).toBe("x");
    expect(profile("https://www.linkedin.com/in/mila-berg")?.platform).toBe("linkedin");
    expect(profile("github.com/mila-berg")?.platform).toBe("github");
    expect(profile("https://www.youtube.com/@milaberg")?.platform).toBe("youtube");
    expect(profile("twitch.tv/milaberg")?.platform).toBe("twitch");
    expect(profile("bsky.app/profile/mila.bsky.social")?.platform).toBe("bluesky");
  });

  it("is the same profile with or without www., a trailing slash or capitals, and not another one", () => {
    expect(sameProfile("https://www.instagram.com/Mila/", "https://instagram.com/mila")).toBe(true);
    expect(sameProfile("https://m.tiktok.com/@mila", "https://www.tiktok.com/@mila")).toBe(true);
    expect(sameProfile("https://instagram.com/mila", "https://instagram.com/mila.berg")).toBe(false);
    expect(sameProfile("https://x.com/mila", "https://instagram.com/mila")).toBe(false);
  });

  it("drops tracking parameters, as every pasted link does", () => {
    expect(profile("https://www.instagram.com/mila?igsh=abc123&utm_source=qr")?.url).toBe("https://www.instagram.com/mila");
  });

  it("is not offered for a post, a song, a repository, a shop, an e-mail address or a front page", () => {
    for (const address of [
      "https://www.instagram.com/p/C0abc123/",
      "https://www.tiktok.com/@mila/video/7300000000000000000",
      "https://x.com/milaberg/status/1800000000000000000",
      "https://www.linkedin.com/posts/mila-berg_activity-1",
      "https://open.spotify.com/artist/4aawyAB9vmqN3uQ7FjRGTy",
      "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
      "github.com/mila-berg/portfolio",
      "https://mila-berg.de/booking",
      "mila@example.com",
      "instagram.com",
    ]) {
      expect(profile(address), address).toBeNull();
    }
    expect(socialProfile(null)).toBeNull();
  });
});

// ADR 0096: uploaded photos go through prepareAll (three at a time); a gallery stays a gallery; what did not fit or
// failed is said, never dropped in silence; pasted ticket links beyond 100 say so.

const prepared = (n: number): PreparedImage[] => Array.from({ length: n }, (_, i) => ({ src: `data:image/jpeg;base64,${String(i)}`, tone: "dark", width: 1080, height: 720 }));
const files = (n: number, bad: ReadonlySet<number> = new Set()) =>
  Array.from({ length: n }, (_, i) => new File([bad.has(i) ? "x" : "jpeg"], `p${String(i)}.jpg`, { type: bad.has(i) ? "text/plain" : "image/jpeg" }));
/** prepareAll with a fake picture step: a file that is not a picture fails as `prepareImage` says ("type"). */
const prepareMany = (picked: readonly File[], kind = "thumb" as const) =>
  prepareAll(picked, kind, null, {
    prepare: (file) => (file.type.startsWith("image/") ? Promise.resolve({ src: `data:${file.name}`, tone: "light" as const, width: 480, height: 320 }) : Promise.reject(new ImageError("type"))),
  });
const ids = (type: "image" | "gallery") => `${type}-new`;

describe("uploaded photos", () => {
  it("take one for an image, the gallery's 50 or a project's cover and pictures, and nothing beyond", () => {
    expect(photosTaken("image", true)).toBe(1);
    expect(photosTaken("gallery", true)).toBe(MAX_GALLERY_IMAGES);
    expect(photosTaken("gallery", false)).toBe(MAX_GALLERY_IMAGES);
    expect(photosTaken("project", true)).toBe(21);
    expect(photosTaken("project", false)).toBe(7);
  });

  it("are prepared at a gallery's size (smaller in the demo), a project's work size or an image's photo size", () => {
    expect(photosKind("gallery", true)).toBe("photo");
    expect(photosKind("gallery", false)).toBe("thumb");
    expect(photosKind("project", true)).toBe("work");
    expect(photosKind("project", false)).toBe("photo");
    expect(photosKind("image", false)).toBe("photo");
  });

  it("stay a gallery when the creator chose one, even when a single photo made it", () => {
    const one = photosBlock(prepared(1), "gallery", ids);
    expect(one).toMatchObject({ id: "gallery-new", type: "gallery", visible: true, highlight: false });
    expect(one?.type === "gallery" ? one.images : []).toEqual([{ src: "data:image/jpeg;base64,0", alt: "", tone: "dark", w: 1080, h: 720 }]);
    expect(photosBlock(prepared(1), "image", ids)).toMatchObject({ id: "image-new", type: "image", image: { src: "data:image/jpeg;base64,0", alt: "" } });
    expect(photosBlock([], "gallery", ids)).toBeNull();
    expect(photosBlock([], "image", ids)).toBeNull();
    const full = photosBlock(prepared(MAX_GALLERY_IMAGES), "gallery", ids);
    expect(full?.type === "gallery" ? full.images.map((image) => image.src) : []).toEqual(prepared(MAX_GALLERY_IMAGES).map((image) => image.src));
  });

  it("make a gallery of the first 50 of 63 and say so; the 13 beyond are never prepared", async () => {
    const picked = files(63);
    const seen: string[] = [];
    const result = await prepareAll(picked.slice(0, photosTaken("gallery", false)), "thumb", null, {
      prepare: (file) => {
        seen.push(file.name);
        return Promise.resolve({ src: `data:${file.name}`, tone: "light", width: 480, height: 320 });
      },
    });
    expect(seen).toHaveLength(MAX_GALLERY_IMAGES);
    expect(seen).not.toContain("p50.jpg");
    const outcome = photosOutcome("gallery", picked.length, result);
    expect(outcome).toMatchObject({ capped: { kept: 50, picked: 63, max: 50 }, failed: 0, error: null });
    const block = photosBlock(outcome.images, "gallery", ids);
    expect(block?.type === "gallery" ? block.images.map((image) => image.src) : []).toEqual(picked.slice(0, 50).map((file) => `data:${file.name}`));
  });

  it("keep the photos that made it when others fail, and count the failures", async () => {
    // Two picked, one of them not a picture: a gallery of one, and a danger toast for the other.
    const outcome = photosOutcome("gallery", 2, await prepareMany(files(2, new Set([1]))));
    expect(outcome).toMatchObject({ capped: null, failed: 1, error: null });
    expect(photosBlock(outcome.images, "gallery", ids)?.type).toBe("gallery");
    // Over the cap with failures: the toast counts the photos really in the gallery.
    const many = photosOutcome("gallery", 52, await prepareMany(files(50, new Set([3, 9]))));
    expect(many).toMatchObject({ capped: { kept: 48, picked: 52, max: 50 }, failed: 2, error: null });
  });

  it("add nothing when none could be prepared, and say why the first one failed", async () => {
    expect(photosOutcome("gallery", 3, await prepareMany(files(3, new Set([0, 1, 2]))))).toEqual({ images: [], capped: null, failed: 0, error: "type" });
    expect(photosOutcome("image", 1, await prepareMany(files(1, new Set([0]))))).toMatchObject({ error: "type" });
    expect(photosOutcome("project", 2, { images: [], failed: 2, aborted: false, reason: "upload" })).toMatchObject({ error: "upload" });
  });

  it("are never capped as a project or an image (a project says its own limit)", () => {
    expect(photosOutcome("project", 30, { images: prepared(7), failed: 0, aborted: false, reason: null }).capped).toBeNull();
    expect(photosOutcome("image", 1, { images: prepared(1), failed: 0, aborted: false, reason: null }).capped).toBeNull();
  });

  it("upload a single picked photo as an image, and several only after the choice", () => {
    const file = path.resolve(import.meta.dirname, "add-sheet.tsx");
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const calls: string[] = [];
    const visit = (node: ts.Node, inUpload: boolean) => {
      const upload = inUpload || (ts.isVariableDeclaration(node) && node.name.getText(source) === "upload");
      if (upload && ts.isCallExpression(node) && node.expression.getText(source) === "store") calls.push(node.arguments.map((argument) => argument.getText(source)).join(", "));
      node.forEachChild((child) => visit(child, upload));
    };
    visit(source, false);
    expect(calls).toEqual(['files, "image"']);
  });
});

describe("pasted ticket links", () => {
  const t = (messages: typeof de) => {
    const translate = createTranslator({ locale: "de", messages, namespace: "app.add" });
    return (key: "ticketNotice" | "ticketsCapped", values: Record<string, number>) => translate(key, values);
  };
  const links = (n: number) => Array.from({ length: n }, (_, i) => `https://www.eventim.de/event/x-${String(i + 1)}/`).join("\n");

  it("open the Events form with the first 100 shows of 101, in the order pasted, and the line says so", () => {
    const tickets = detectMany(links(101)).filter((detection) => detection.type === "events");
    expect(tickets).toHaveLength(101);
    const block = showsFromTickets(tickets);
    expect(block.items).toHaveLength(MAX_EVENT_DATES);
    expect(block.items[99]?.url).toBe("https://www.eventim.de/event/x-100/");
    const line = ticketLine(tickets.length, t(de));
    expect(line).toContain("Ticket-Links sagen nicht, wann und wo.");
    expect(line).toContain("Die ersten 100 Ticket-Links sind übernommen; für weitere leg einen zweiten Events-Block an.");
  });

  it("say nothing about a cap up to 100", () => {
    expect(ticketLine(100, t(de))).not.toContain("Die ersten");
    expect(ticketLine(1, t(de))).toBe("Ein Ticket-Link sagt nicht, wann und wo. Trag Datum und Stadt ein, dann erscheint der Termin auf deiner Seite.");
  });

  it("say it in English and Arabic too, with the Arabic count noun", () => {
    expect(ticketLine(101, t(en))).toContain("The first 100 ticket links are in; for more, add a second events block.");
    expect(ticketLine(101, t(ar))).toContain("تمت إضافة أول 100 رابط تذاكر؛ وللمزيد أضف كتلة فعاليات ثانية.");
  });
});

describe("ticketDoor: a pasted Ticketmaster artist link (ADR 0104)", () => {
  const artist = "https://www.ticketmaster.de/artist/nachtfalter-tickets/123456";
  const other = "https://www.ticketmaster.de/artist/mira-sonnfeld-tickets/654321";
  const event1 = "https://www.ticketmaster.de/event/nachtfalter-kassel-tickets/1A2B3C";
  const event2 = "https://www.eventim.de/event/nachtfalter-leipzig/987/";
  const door = (...urls: string[]) => {
    const tickets = detectMany(urls.join("\n")).filter((detection) => detection.type === "events");
    return { tickets, ...ticketDoor(tickets) };
  };
  /** The rows, exactly as the paste made them before (one undated row per link). */
  const rows = (urls: readonly string[]) => showsFromTickets(detectMany(urls.join("\n"))).items;

  it("gives one artist link its row and a hint naming the artist", () => {
    const { block, hint } = door(artist);
    expect(block.items).toEqual(rows([artist]));
    expect(hint).toEqual({ query: "nachtfalter", artistId: "123456", url: artist });
    // The hint goes with this very block, never inside it.
    expect(feedHint(block)).toEqual(hint);
    expect(Object.keys(block).sort()).toEqual(["highlight", "id", "items", "type", "visible"]);
  });

  it("gives an artist link and two event links three rows and the artist's hint", () => {
    const { block, hint } = door(event1, artist, event2);
    expect(block.items).toEqual(rows([event1, artist, event2]));
    expect(block.items).toHaveLength(3);
    expect(hint).toMatchObject({ artistId: "123456", url: artist });
    expect(feedHint(block)).toEqual(hint);
  });

  it("gives no hint for two artist links (no one artist) or none at all", () => {
    for (const urls of [[artist, other], [event1, event2], [event1]]) {
      const { block, hint } = door(...urls);
      expect(hint).toBeNull();
      expect(feedHint(block)).toBeUndefined();
      expect(block.items).toEqual(rows(urls));
    }
  });

  it("leaves the block exactly as showsFromTickets makes it", () => {
    for (const urls of [[artist], [event1, artist, event2], [artist, other], [event2]]) {
      const { tickets, block } = door(...urls);
      expect({ ...block, id: "x" }).toEqual({ ...showsFromTickets(tickets), id: "x" });
    }
  });
});

describe("the Add sheet's words for photos", () => {
  const fail = (error: unknown) => {
    throw error instanceof Error ? error : new Error(String(error));
  };
  const add = (messages: typeof de, locale: "de" | "en" | "ar") => createTranslator({ locale, messages, namespace: "app.add", onError: fail });

  it("count the photos ready and say how many of the picked ones are in the gallery", () => {
    expect(add(de, "de")("photosProgress", { done: 3, total: 50 })).toBe("3 von 50 Fotos bereit");
    expect(add(de, "de")("photosProgress", { done: 0, total: 1 })).toBe("0 von 1 Foto bereit");
    expect(add(de, "de")("photosCapped", { kept: 50, picked: 63, max: 50 })).toBe("50 von 63 Fotos sind in der Galerie. Eine Galerie fasst 50.");
    expect(add(de, "de")("photosCapped", { kept: 1, picked: 51, max: 50 })).toBe("1 von 51 Fotos ist in der Galerie. Eine Galerie fasst 50.");
    expect(add(en, "en")("photosCapped", { kept: 50, picked: 51, max: 50 })).toBe("50 of 51 photos are in the gallery. A gallery holds 50.");
    const arabic = add(ar, "ar");
    expect(arabic("photosCapped", { kept: 50, picked: 63, max: 50 })).toBe("أُضيفت إلى المعرض 50 من أصل 63 صورة. يتسع المعرض لـ 50 صورة على الأكثر.");
    expect(arabic("photosCapped", { kept: 50, picked: 103, max: 50 })).toContain("من أصل 103 صور.");
    expect(arabic("photosProgress", { done: 1, total: 2 })).toBe("جُهّزت 1 من أصل صورتين");
  });

  it("have the same new keys in every language", () => {
    for (const messages of [de, en, ar]) {
      for (const key of ["photosProgress", "photosCapped", "ticketsCapped"]) expect(Object.keys(messages.app.add)).toContain(key);
    }
  });
});
