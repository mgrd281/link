import type { BlockOf } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { lastOf, locate, moveItem, onLatest, removeItem, replaceItem } from "./latest-draft";

// ADR 0096: photos of a batch land on the latest draft one by one while the creator keeps editing. An edit made on an
// older render (a photo arrived after it, or a replaced picture uploaded for seconds) is put on the latest draft, so
// neither the edit nor the photos that arrived meanwhile are dropped.

interface Photo {
  src: string;
  alt: string;
}
const photo = (src: string, alt = ""): Photo => ({ src, alt });
const srcs = (list: readonly Photo[]) => list.map((item) => item.src);

describe("an item of an older render, in the list as it is now", () => {
  const shown = ["a", "b", "c"].map((src) => photo(src));
  const [a, b, c] = shown as [Photo, Photo, Photo];
  const arrived = [photo("new-1"), photo("new-2")];

  it("is found where it was, or where it moved", () => {
    expect(locate([...shown, ...arrived], b, 1)).toBe(1);
    expect(locate([b, a, c, ...arrived], b, 1)).toBe(0);
    expect(locate([a, c], b, 1)).toBe(-1);
  });

  it("is found by what it became since (a description typed while its replacement uploads)", () => {
    const typed = { ...c, alt: "Bühne" };
    const typedMore = { ...typed, alt: "Bühne von oben" };
    const successors = new Map<Photo, Photo>([
      [c, typed],
      [typed, typedMore],
    ]);
    expect(locate([a, b, typedMore, ...arrived], c, 2, (item) => successors.get(item))).toBe(2);
    // A loop in what became of what (it cannot happen, but it must not hang) ends as not found.
    const looped = new Map<Photo, Photo>([
      [c, typed],
      [typed, c],
    ]);
    expect(locate([a, b], c, 2, (item) => looped.get(item))).toBe(-1);
  });

  it("leads on to what it became last, so a second change from the same render follows the first", () => {
    const typed = { ...c, alt: "Bühne" };
    const typedMore = { ...typed, alt: "Bühne von oben" };
    const successors = new Map<Photo, Photo>([
      [c, typed],
      [typed, typedMore],
    ]);
    expect(lastOf(c, (item) => successors.get(item))).toBe(typedMore);
    expect(lastOf(a, (item) => successors.get(item))).toBe(a);
    // A loop ends at the last object before it repeats.
    expect(lastOf(c, (item) => (item === c ? typed : item === typed ? c : undefined))).toBe(typed);
  });

  it("keeps two equal objects apart by their place", () => {
    const empty = photo("");
    expect(locate([a, empty, empty], empty, 2)).toBe(2);
    expect(locate([empty, a, empty], empty, 1)).toBe(0);
  });

  it("is replaced, removed or moved in the latest list, and the photos that arrived since stay", () => {
    const latest = [...shown, ...arrived];
    expect(srcs(replaceItem(latest, b, 1, photo("b2")))).toEqual(["a", "b2", "c", "new-1", "new-2"]);
    expect(srcs(removeItem(latest, b, 1))).toEqual(["a", "c", "new-1", "new-2"]);
    expect(srcs(moveItem(latest, b, 1, 1))).toEqual(["a", "c", "b", "new-1", "new-2"]);
    expect(srcs(moveItem(latest, a, 0, -1))).toEqual(srcs(latest));
  });

  it("leaves the list as it is when the item is gone (removed while its replacement uploaded)", () => {
    const latest = [a, c, ...arrived];
    expect(srcs(replaceItem(latest, b, 1, photo("b2")))).toEqual(srcs(latest));
    expect(srcs(removeItem(latest, b, 1))).toEqual(srcs(latest));
    expect(srcs(moveItem(latest, b, 1, 1))).toEqual(srcs(latest));
  });
});

type Project = BlockOf<"project">;
const picture = (name: string): NonNullable<Project["pictures"]>[number] => ({ image: { src: `https://media.example.com/m/${name}.jpg`, alt: "" } });
const project = (patch: Partial<Project> = {}): Project => ({ id: "p", type: "project", visible: true, highlight: false, slug: "studio", title: "Studio", summary: "", ...patch });
const pictureNames = (block: Project) => (block.pictures ?? []).map((item) => item.image.src.replace(/^.*\/m\/|\.jpg$/g, ""));

describe("an edit of a whole draft, put on the latest one (the project form while pictures arrive)", () => {
  const one = picture("one");
  const two = picture("two");
  const three = picture("three");
  const before = project({ pictures: [one] });
  const latest = project({ pictures: [one, two, three] });

  it("is the edit itself when nothing arrived since the render", () => {
    const next = { ...before, title: "Studio Nord" };
    expect(onLatest(before, next, before, "pictures")).toBe(next);
    expect(onLatest(before, before, latest, "pictures")).toBe(latest);
  });

  it("keeps the pictures that arrived since the render under a new title", () => {
    const merged = onLatest(before, { ...before, title: "Studio Nord" }, latest, "pictures");
    expect(merged.title).toBe("Studio Nord");
    expect(pictureNames(merged)).toEqual(["one", "two", "three"]);
  });

  it("keeps them under a cover that uploaded for seconds, and keeps what was typed meanwhile", () => {
    const typed = { ...latest, summary: "Ein Satz." };
    const cover = { src: "https://media.example.com/m/cover.jpg", alt: "" };
    const merged = onLatest(before, { ...before, cover }, typed, "pictures");
    expect(merged.cover).toEqual(cover);
    expect(merged.summary).toBe("Ein Satz.");
    expect(pictureNames(merged)).toEqual(["one", "two", "three"]);
  });

  it("drops a field the edit dropped", () => {
    const withClient = project({ pictures: [one], client: "Nordlicht" });
    const { client: _client, ...without } = withClient;
    const merged = onLatest(withClient, without, { ...withClient, pictures: [one, two] }, "pictures");
    expect("client" in merged).toBe(false);
    expect(pictureNames(merged)).toEqual(["one", "two"]);
  });

  it("puts a change in the list first and the pictures that arrived after it", () => {
    const described = { ...one, image: { ...one.image, alt: "Die Halle" } };
    const merged = onLatest(before, { ...before, pictures: [described] }, latest, "pictures");
    expect(merged.pictures?.[0]?.image.alt).toBe("Die Halle");
    expect(pictureNames(merged)).toEqual(["one", "two", "three"]);
  });

  it("keeps the arrived pictures when the last one shown is removed (the list's key goes)", () => {
    const { pictures: _pictures, ...rest } = before;
    const empty: Project = rest;
    expect(pictureNames(onLatest(before, empty, latest, "pictures"))).toEqual(["two", "three"]);
    expect("pictures" in onLatest(before, empty, { ...before, title: "Neu" }, "pictures")).toBe(false);
  });
});
