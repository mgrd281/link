import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { MOTION_LIBRARY, motionSrc } from "@/features/creator/motion-library";

import { PHONE_CLIPS, phoneMotion, resolveMotion } from "./motion-source";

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

/** A clip over 250,000 B has a smaller file for phones beside it, made by scripts/clips-phone.sh (programme H1). */
describe("phoneMotion", () => {
  const LIMIT = 250_000;
  const FOLDER = path.resolve(import.meta.dirname, "../../../../public/media/motion");
  const files = readdirSync(FOLDER).filter((file) => file.endsWith(".mp4"));
  const small = files.filter((file) => file.endsWith("-phone.mp4"));
  const size = (file: string) => statSync(path.join(FOLDER, file)).size;

  it("names the small file of a clip that has one, and nothing for any other address", () => {
    expect(phoneMotion("sample:motion-lina")).toBe("/media/motion/lina-phone.mp4");
    for (const src of ["sample:motion-chili-clip-oil", "sample:motion-2026-film", "sample:motion-lina-phone", "sample:motion-../lina", "sample:lina", "lina", "https://cdn.example.com/lina.mp4", "/media/motion/lina.mp4"]) {
      expect(phoneMotion(src), src).toBeUndefined();
    }
  });

  it("knows the small files that are there, all of them and no other", () => {
    expect(small.map((file) => file.replace(/-phone\.mp4$/, "")).sort()).toEqual([...PHONE_CLIPS].sort());
    for (const key of PHONE_CLIPS) expect(files, key).toContain(`${key}.mp4`);
  });

  it("every clip over the limit has one, and every small file keeps to it (Chili Massage's clips are small themselves)", () => {
    const large = files.filter((file) => !file.startsWith("chili-") && !file.endsWith("-phone.mp4") && size(file) > LIMIT);
    expect(large.map((file) => file.replace(/\.mp4$/, "")).sort()).toEqual([...PHONE_CLIPS].sort());
    for (const file of small) expect(size(file), file).toBeLessThanOrEqual(LIMIT);
  });

  it("the credits say whose work the small files are: each stands on the row of its own clip", () => {
    const credits = readFileSync(path.resolve(FOLDER, "../../../src/assets/examples/CREDITS.md"), "utf8");
    const [introduction = ""] = credits.split("\n| ");
    expect(introduction).toContain("-phone.mp4");
    expect(introduction).toContain("scripts/clips-phone.sh");
    for (const key of PHONE_CLIPS) expect(credits, key).toContain(`public/media/motion/${key}.mp4`);
  });
});
