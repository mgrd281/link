import { describe, expect, it } from "vitest";

import { MOTION_LIBRARY, type MotionClip } from "@/features/creator/motion-library";

import { clipsFor } from "./clips-for";

/*
 * Which of Linkyo's clips the moving header offers (D5 contract, 4.9): all of them while nobody knows what the page is
 * for, else the ones made for its kind, plus the clip the page already plays.
 */

const keys = (clips: readonly MotionClip[]) => clips.map((clip) => clip.key);
/** The clips made for `kind` (every clip of today is a warehouse's: the type alone would make this always true). */
const madeFor = (kind: string) => MOTION_LIBRARY.filter((clip) => clip.topic === kind);
const own = madeFor("warehouse");
const [first, second] = MOTION_LIBRARY;

describe("clipsFor", () => {
  it("offers every clip while the page's kind is not known", () => {
    expect(clipsFor(undefined)).toEqual(MOTION_LIBRARY);
    expect(clipsFor("")).toEqual(MOTION_LIBRARY);
  });

  it("offers a kind its own clips and nobody else's", () => {
    expect(own.length).toBeGreaterThan(0);
    expect(clipsFor("warehouse")).toEqual(own);
    expect(clipsFor("music")).toEqual([]);
    expect(clipsFor("other")).toEqual([]);
  });

  it("keeps the clip the page already plays, whatever its topic, once and in the library's order", () => {
    expect(keys(clipsFor("music", second))).toEqual([second?.key]);
    // The one chosen now and the one there was when the picker opened: both stay, in the library's order.
    expect(keys(clipsFor("music", second, first))).toEqual([first?.key, second?.key]);
    expect(clipsFor("music", undefined, undefined)).toEqual([]);
    expect(clipsFor("warehouse", first)).toEqual(own);
  });
});
