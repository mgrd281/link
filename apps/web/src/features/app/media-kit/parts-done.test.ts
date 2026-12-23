import type { Block, MediaKit, Profile } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { NAV_ANCHORS } from "../routes";
import { foldedAtOpen, KIT_PARTS, PART_ANCHORS, partsDone, type KitPart } from "./parts-done";

/*
 * Which parts of the media kit are done, and which of them a phone folds away when the editor opens (D5 contract,
 * 4.6). "Done" is what the kit itself reads, never a score.
 */

const NOW = new Date("2026-12-02T12:00:00Z");
const doc = (mediaKit?: MediaKit, blocks: Block[] = []) => ({ profile: { displayName: "Mila", bio: "", locale: "de", mediaKit } as unknown as Profile, blocks });
const video: Block = { id: "v-1", type: "video", visible: true, highlight: false, title: "Session", provider: "youtube", url: "https://www.youtube.com/watch?v=s1", poster: { src: "sample:mila-avatar", alt: "" } };
const mail: Block = { id: "l-1", type: "link", visible: true, highlight: false, title: "E-Mail", url: "mailto:hello@mila-aurel.example" };
const account = { id: "r1", platform: "instagram", handle: "@mila", url: "https://www.instagram.com/mila/", metric: "followers" } as const;

const done = (mediaKit?: MediaKit, blocks?: Block[]) => KIT_PARTS.filter((part) => partsDone(doc(mediaKit, blocks), NOW)[part]);

describe("partsDone", () => {
  it("says nothing is done on a page without a kit", () => {
    expect(done()).toEqual([]);
    expect(done({ on: true, footerLink: true, headline: true })).toEqual([]);
  });

  it.each<[string, KitPart, MediaKit, Block[]]>([
    ["a few lines", "intro", { intro: "Night drives." }, []],
    ["one topic", "intro", { topics: ["music"] }, []],
    ["one language", "intro", { languages: ["de"] }, []],
    ["an account with its number", "reach", { reach: [{ ...account, value: 1200 }] }, []],
    ["one audience fact", "audience", { audience: { engagement: 4.8 } }, []],
    ["a collaboration", "collabs", { collabs: [{ id: "c1", brand: "Dünenwerk" }] }, []],
    ["a piece of work that is on the page", "work", { work: [{ block: "v-1" }] }, [video]],
    ["a service", "offer", { offers: [{ id: "o1", title: "Live set" }] }, []],
    ["a business e-mail", "contact", { email: "hello@mila-aurel.example" }, []],
    ["the page's own e-mail link", "contact", {}, [mail]],
  ])("%s completes %s alone", (_, part, kit, blocks) => {
    expect(done(kit, blocks)).toEqual([part]);
  });

  it("leaves a part open that brands could not read", () => {
    // An account without its number, empty lists, work that left the page.
    expect(done({ intro: "", topics: [], languages: [], reach: [account], collabs: [], offers: [], work: [{ block: "gone" }], audience: {} })).toEqual([]);
  });
});

describe("foldedAtOpen", () => {
  const some = partsDone(doc({ intro: "Night drives.", reach: [{ ...account, value: 1200 }] }), NOW);

  it("folds the parts that are done, and only those", () => {
    expect([...foldedAtOpen(some, "")]).toEqual(["intro", "reach"]);
    expect([...foldedAtOpen(partsDone(doc(), NOW), "")]).toEqual([]);
  });

  it("opens the part the address names", () => {
    expect([...foldedAtOpen(some, "#kit-reach")]).toEqual(["intro"]);
    // Any other address, a part still open or a broken hash changes nothing.
    for (const hash of ["#", "#kit-status", "#kit-work", "#kit-reach-add", "#%E0"]) expect([...foldedAtOpen(some, hash)]).toEqual(["intro", "reach"]);
  });

  it("knows each part's heading, in the kit's own order", () => {
    expect(KIT_PARTS.map((part) => PART_ANCHORS[part])).toEqual([NAV_ANCHORS.kitIntro, NAV_ANCHORS.kitReach, NAV_ANCHORS.kitAudience, NAV_ANCHORS.kitCollabs, NAV_ANCHORS.kitWork, NAV_ANCHORS.kitOffer, NAV_ANCHORS.kitContact]);
  });
});
