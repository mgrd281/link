import { describe, expect, it } from "vitest";

import { blockSchema, pageSchema } from "../src/schema";

const music = {
  id: "single",
  type: "music" as const,
  title: "Mitternachtsblau",
  artist: "Nela Voss",
  kind: "single" as const,
  cover: { src: "/covers/mitternachtsblau.jpg", alt: "" },
  links: [{ platform: "spotify" as const, url: "https://open.spotify.com/album/abc" }],
};
const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "nelavoss", displayName: "Nela Voss", bio: "", avatar, locale: "de" as const };

const parse = (extra: Record<string, unknown>) => {
  const parsed = blockSchema.safeParse({ ...music, ...extra });
  return parsed.success && parsed.data.type === "music"
    ? { ok: true as const, presave: parsed.data.presave, releaseDate: parsed.data.releaseDate }
    : { ok: false as const };
};

/** ADR 0099: a release's links can lead to pre-save pages until its date. */
describe("a music block's pre-save switch", () => {
  it("is optional: a release saved before, with neither a date nor the switch, parses as it did", () => {
    const parsed = blockSchema.parse(music);
    expect(parsed).toEqual({ ...music, visible: true, highlight: false });
    expect(parse({})).toEqual({ ok: true, presave: undefined, releaseDate: undefined });
  });

  it("takes true and false, with or without a release date", () => {
    expect(parse({ presave: true })).toEqual({ ok: true, presave: true, releaseDate: undefined });
    expect(parse({ presave: false })).toEqual({ ok: true, presave: false, releaseDate: undefined });
    expect(parse({ releaseDate: "2027-02-05", presave: true })).toEqual({ ok: true, presave: true, releaseDate: "2027-02-05" });
    expect(parse({ releaseDate: "2027-02-05" })).toEqual({ ok: true, presave: undefined, releaseDate: "2027-02-05" });
  });

  it("refuses anything that is not a boolean", () => {
    for (const value of ["yes", "true", 1, 0, null, {}]) expect(parse({ presave: value }).ok, JSON.stringify(value)).toBe(false);
  });

  it("is checked on every page write, like the rest of the block", () => {
    expect(pageSchema.safeParse({ profile, blocks: [{ ...music, releaseDate: "2027-02-05", presave: true }] }).success).toBe(true);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...music, presave: "yes" }] }).success).toBe(false);
  });
});
