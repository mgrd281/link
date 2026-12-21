import { describe, expect, it } from "vitest";

import { PAGE_PLAN_JSON_SCHEMA } from "../src/ai-plan";
import { profileSchema } from "../src/schema";

const profile = { username: "chilimassage", displayName: "Chili Massage", bio: "", avatar: { src: "/a.jpg", alt: "" }, locale: "de" as const };
const hero = { src: "sample:pv-chili-portrait", alt: "Vitalii", w: 960, h: 1200 };

/** A hero photo whose lower part matters (crossed arms, hands) may ask for a short fade into the page. */
describe("a picture's fade", () => {
  it("is optional: every picture saved before stays valid and has none", () => {
    const parsed = profileSchema.safeParse({ ...profile, hero });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.hero && "fade" in parsed.data.hero).toBe(false);
  });

  it("is short or nothing", () => {
    expect(profileSchema.safeParse({ ...profile, hero: { ...hero, fade: "short" } }).data?.hero).toEqual({ ...hero, fade: "short" });
    for (const fade of ["long", "none", "", 1]) expect(profileSchema.safeParse({ ...profile, hero: { ...hero, fade } }).success, String(fade)).toBe(false);
  });

  it("is not part of the plan the AI answers", () => {
    expect(JSON.stringify(PAGE_PLAN_JSON_SCHEMA)).not.toMatch(/"fade"/u);
  });
});
