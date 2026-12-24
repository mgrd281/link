import { profileSchema } from "@linkyo/blocks";
import { describe, expect, it, vi } from "vitest";

/*
 * The profile sheet checks the name without the schema (ADR 0137), so the two have to say the same: a name the page has
 * already, from a file for one, must never keep a new bio from being saved.
 */
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/app/editor", useRouter: () => ({}) }));

const { validName } = await import("./profile-form");

const names: [string, string, boolean][] = [
  ["a name", "Mila Berg", true],
  ["nothing", "", false],
  ["blanks alone", " \n\t\u00a0", false],
  ["60 letters", "a".repeat(60), true],
  ["61 letters", "a".repeat(61), false],
  ["60 letters between blanks", `  ${"a".repeat(60)}  `, true],
  ["an Arabic name", "ليلى حداد", true],
  // Each of these signs is two units long: a name of 31 to 60 of them is as long as any other.
  ["31 emojis", "😀".repeat(31), true],
  ["60 emojis", "😀".repeat(60), true],
  ["61 emojis", "😀".repeat(61), false],
  ["40 bold script letters", "𝓜".repeat(40), true],
  ["one family of joined emojis", "👨‍👩‍👧‍👦", true],
  ["half a sign", "\ud83d", true],
];

describe("the profile's name", () => {
  it.each(names)("%s: as the schema has it, without the blanks around it", (_what, name, valid) => {
    expect(profileSchema.shape.displayName.safeParse(name.trim()).success).toBe(valid);
    expect(validName(name)).toBe(valid);
  });
});
