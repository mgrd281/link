import { describe, expect, it } from "vitest";

import { MOTION_LIBRARY, motionSrc } from "@/features/creator/motion-library";

import { resolveMotion } from "./motion-source";

/** ADR 0024: where a moving picture plays from, for the hero, a short's own clip and an image block alike. */
describe("resolveMotion", () => {
  it("plays our sample clips from /media/motion by their key", () => {
    expect(resolveMotion("sample:motion-lina")).toBe("/media/motion/lina.mp4");
    expect(resolveMotion("sample:motion-chili-clip-oil")).toBe("/media/motion/chili-clip-oil.mp4");
    expect(resolveMotion("sample:motion-2026-film")).toBe("/media/motion/2026-film.mp4");
  });

  it("refuses a key that is not a plain file name, so no address outside /media/motion is ever made", () => {
    for (const src of ["sample:motion-../../x", "sample:motion-a/b", "sample:motion-", "sample:motion-Lina", "sample:motion-lina.mp4", "sample:motion-lina?x=1", "sample:motion-%2e%2e", "sample:motion-lina ", "sample:motion-ü"]) {
      expect(resolveMotion(src), src).toBeNull();
    }
  });

  it("keeps the owner's own https link (the editor's preview shows it; public pages keep only our clips)", () => {
    expect(resolveMotion("https://cdn.example.com/own.mp4")).toBe("https://cdn.example.com/own.mp4");
    for (const src of ["http://cdn.example.com/own.mp4", "//cdn.example.com/own.mp4", "/media/motion/lina.mp4", "javascript:alert(1)", "data:video/mp4;base64,AAAA", "sample:lina"]) {
      expect(resolveMotion(src), src).toBeNull();
    }
  });

  it("plays every clip of the moving header's library (the dashboard's picker passes them here)", () => {
    for (const clip of MOTION_LIBRARY) expect(resolveMotion(motionSrc(clip)), clip.key).toBe(`/media/motion/${clip.key}.mp4`);
  });
});
