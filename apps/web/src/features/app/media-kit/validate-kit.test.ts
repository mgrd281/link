import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { mediaKitAudienceSchema } from "@linkyo/blocks";
import { handleFromUrl } from "@linkyo/blocks/media-kit";

import { contactEmailError } from "./kit-errors";
import {
  audienceDraft,
  audienceFromDraft,
  collabDraft,
  collabFromDraft,
  draftHandle,
  emptyCollabDraft,
  emptyOfferDraft,
  emptyReachDraft,
  handleMax,
  offerDraft,
  offerFromDraft,
  reachDraft,
  reachFromDraft,
  typedNumbers,
  updatedCount,
  updatedReach,
  validateAudience,
  validateCollab,
  validateOffer,
  validateReach,
  withAt,
  type AudienceDraft,
  type CollabDraft,
  type OfferDraft,
  type ReachDraft,
} from "./validate-kit";

const draft = (patch: Partial<ReachDraft>): ReachDraft => ({ ...emptyReachDraft("acct-1"), handle: "@mila", url: "https://www.instagram.com/mila/", ...patch });

describe("the reach sheet's checks (ADR 0095)", () => {
  it("starts empty with the platform's own metric, and fills nothing in", () => {
    expect(emptyReachDraft("a", "youtube")).toMatchObject({ platform: "youtube", metric: "subscribers", value: "", extra: "", handle: "", url: "" });
    expect(emptyReachDraft("a", "spotify").metric).toBe("listeners");
  });

  it("stores a count typed as 83.1K as 83100, and a handle with its @", () => {
    const { account, errors } = reachFromDraft(draft({ handle: "mila", value: "83.1K" }));
    expect(errors).toBeNull();
    expect(account).toEqual({ id: "acct-1", platform: "instagram", handle: "@mila", url: "https://www.instagram.com/mila/", metric: "followers", value: 83_100 });
  });

  it("refuses a number it would have to guess, in its own words", () => {
    expect(validateReach(draft({ value: "83.1" }))).toEqual({ value: "mediaKit.count" });
    expect(validateReach(draft({ value: "lots" }))).toEqual({ value: "mediaKit.count" });
    expect(validateReach(draft({ value: "1K", extra: "2,5" }))).toEqual({ "extra.value": "mediaKit.count" });
  });

  it("asks for the profile address once a number is given: every number links to where it can be checked", () => {
    expect(validateReach(draft({ url: "", value: "83117" }))).toEqual({ url: "mediaKit.urlForNumber" });
    // Without a number the account is the creator's to fill (shown only to them): no address needed yet.
    expect(validateReach(draft({ url: "", value: "" }))).toBeNull();
    expect(validateReach(draft({ url: "mailto:mila@example.com", value: "1" }))).toEqual({ url: "url" });
    expect(validateReach(draft({ url: "javascript:alert(1)" }))).toEqual({ url: "url" });
  });

  it("reads the schema's own problems in the dashboard's words", () => {
    expect(validateReach(draft({ handle: "" }))).toEqual({ handle: "required" });
    expect(validateReach(draft({ handle: `@${"a".repeat(40)}` }))).toEqual({ handle: "tooLong" });
    expect(validateReach(draft({ group: "B".repeat(33) }))).toEqual({ group: "tooLong" });
    expect(validateReach(draft({ note: "n".repeat(33) }))).toEqual({ note: "tooLong" });
    expect(validateReach(draft({ value: "10000000001" }))).toEqual({ value: "mediaKit.count" });
  });

  it("keeps a second number and its kind, a group and a note, trimmed", () => {
    const { account } = reachFromDraft(draft({ platform: "tiktok", metric: "followers", value: "83117", extraMetric: "likes", extra: "2.5M", group: "  BUCHAN ", note: " Main account " }));
    expect(account).toMatchObject({ handle: "@mila", value: 83_117, extra: { metric: "likes", value: 2_500_000 }, group: "BUCHAN", note: "Main account" });
  });

  it("edits a saved account as digits, never as a rounded figure", () => {
    const saved = { id: "tt", platform: "tiktok" as const, handle: "@elijah_buchan", url: "https://www.tiktok.com/@elijah_buchan", metric: "followers" as const, value: 83_117, extra: { metric: "likes" as const, value: 2_500_000 } };
    expect(reachDraft(saved)).toMatchObject({ value: "83117", extra: "2500000", extraMetric: "likes", group: "", note: "" });
    expect(reachFromDraft(reachDraft(saved)).account).toEqual(saved);
  });

  it("adds an @ only where the platform writes one", () => {
    expect(withAt("instagram", "mila")).toBe("@mila");
    expect(withAt("threads", "@mila")).toBe("@mila");
    expect(withAt("twitch", "mila")).toBe("mila");
    expect(withAt("youtube", "  ")).toBe("");
  });

  it("never puts an @ before a platform's id: that handle does not exist", () => {
    expect(withAt("youtube", "UCnaoQIlhW3dd4JwL8ktNH_g")).toBe("UCnaoQIlhW3dd4JwL8ktNH_g");
    expect(withAt("bluesky", "did:plc:z72i7hdynmk6r22z27h6tvur")).toBe("did:plc:z72i7hdynmk6r22z27h6tvur");
    // Not an id: a name that happens to start with "UC" is a typed name.
    expect(withAt("youtube", "UCmila")).toBe("@UCmila");
    expect(withAt("bluesky", "mila.bsky.social")).toBe("@mila.bsky.social");
  });

  it("keeps the handle an account came with: only a name the creator types gets its @", () => {
    const taken = (handle: string, url: string) => ({ id: "yt", platform: "youtube" as const, handle, url, metric: "subscribers" as const });
    // "Take accounts from my page" gives an old-style YouTube address its bare name; saving it with a number keeps it.
    for (const [handle, url] of [
      ["UCnaoQIlhW3dd4JwL8ktNH_g", "https://www.youtube.com/channel/UCnaoQIlhW3dd4JwL8ktNH_g"],
      ["MilaHart", "https://www.youtube.com/c/MilaHart"],
      ["milahart", "https://www.youtube.com/user/milahart"],
    ] as const) {
      const { account, errors } = reachFromDraft({ ...reachDraft(taken(handle, url)), value: "12.4K" });
      expect(errors).toBeNull();
      expect(account).toMatchObject({ handle, value: 12_400 });
    }
    // Typed over, it is the creator's name: it gets its @, on Save as on leaving the field.
    expect(reachFromDraft({ ...reachDraft(taken("MilaHart", "https://www.youtube.com/c/MilaHart")), handle: "milahart" }).account?.handle).toBe("@milahart");
    // On another platform, the name is read again: Instagram writes it with an @.
    expect(draftHandle({ ...reachDraft(taken("MilaHart", "https://www.youtube.com/c/MilaHart")), platform: "instagram" })).toBe("@MilaHart");
    // A new account has nothing to keep.
    expect(draftHandle({ ...emptyReachDraft("n", "youtube"), handle: "MilaHart" })).toBe("@MilaHart");
  });

  it("reads a Bluesky account taken from the page the same way as one typed in its sheet", () => {
    const url = "https://bsky.app/profile/mila.bsky.social";
    // "Take accounts from my page" names it with `handleFromUrl` (`suggestReach`).
    expect(handleFromUrl("bluesky", url)).toBe("@mila.bsky.social");
    expect(reachFromDraft(draft({ platform: "bluesky", handle: "mila.bsky.social", url })).account?.handle).toBe(handleFromUrl("bluesky", url));
  });

  it("counts the @ the sheet adds against the handle's 40 characters: a bare name stops at 39", () => {
    const max = (platform: ReachDraft["platform"], handle: string) => handleMax({ platform, handle, origin: null });
    expect(max("instagram", "")).toBe(40);
    expect(max("instagram", "a")).toBe(39);
    expect(max("bluesky", "@a")).toBe(40);
    expect(max("twitch", "a")).toBe(40);
    expect(max("youtube", "UCnaoQIlhW3dd4JwL8ktNH_g")).toBe(40);
    expect(handleMax({ platform: "youtube", handle: "MilaHart", origin: { platform: "youtube", handle: "MilaHart" } })).toBe(40);
    expect(validateReach(draft({ platform: "instagram", handle: "a".repeat(39) }))).toBeNull();
    expect(reachFromDraft(draft({ handle: "a".repeat(39) })).account?.handle).toBe(`@${"a".repeat(39)}`);
  });
});

describe("Update numbers (ADR 0095)", () => {
  const withUrl = { url: "https://www.instagram.com/mila/" };
  it("reads each number, leaves an empty field empty, and asks for the address first", () => {
    expect(updatedCount("83,1 Tsd.", withUrl)).toEqual({ value: 83_100 });
    expect(updatedCount(" ", withUrl)).toEqual({ value: undefined });
    expect(updatedCount("83.1", withUrl)).toEqual({ error: "mediaKit.count" });
    expect(updatedCount("83117", {})).toEqual({ error: "mediaKit.urlForNumber" });
  });

  const bare = { id: "a", platform: "tiktok" as const, handle: "@m", metric: "followers" as const };
  const fields = (patch: Partial<{ value: string; extra: string; url: string }>) => ({ a: { value: "", extra: "", url: "", ...patch } });

  it("opens with each saved number as digits and no address typed", () => {
    expect(typedNumbers([{ ...bare, value: 83_117, extra: { metric: "likes", value: 2_500_000 } }])).toEqual({ a: { value: "83117", extra: "2500000", url: "" } });
  });

  it("takes the profile address of an account saved without one, with its number, in one save", () => {
    const { reach, errors } = updatedReach([bare], fields({ value: "83117", url: "https://www.tiktok.com/@m" }));
    expect(errors).toEqual({});
    expect(reach).toEqual([{ ...bare, url: "https://www.tiktok.com/@m", value: 83_117 }]);
  });

  it("asks for the address at its own field when a number comes without it", () => {
    const { reach, errors } = updatedReach([bare], fields({ value: "83117" }));
    expect(reach).toBeNull();
    expect(errors).toEqual({ "a.url": "mediaKit.urlForNumber" });
  });

  it("reads the address as the schema does: a mailto: or javascript: one is to be checked", () => {
    expect(updatedReach([bare], fields({ value: "83117", url: "mailto:x@y.z" })).errors).toEqual({ "a.url": "url" });
    expect(updatedReach([bare], fields({ url: "javascript:x" })).errors).toEqual({ "a.url": "url" });
  });

  it("saves an imported account that has a number but no address once the address is typed, its number kept", () => {
    const imported = { ...bare, value: 83_117 };
    expect(updatedReach([imported], typedNumbers([imported])).errors).toEqual({ "a.url": "mediaKit.urlForNumber" });
    const { reach, errors } = updatedReach([imported], fields({ value: "83117", url: "https://www.tiktok.com/@m" }));
    expect(errors).toEqual({});
    expect(reach).toEqual([{ ...imported, url: "https://www.tiktok.com/@m" }]);
  });

  it("keeps a saved address as it is, whatever was typed for one", () => {
    const saved = { ...bare, url: "https://www.tiktok.com/@m", value: 1 };
    expect(updatedReach([saved], fields({ value: "2", url: "javascript:x" }))).toEqual({ reach: [{ ...saved, value: 2 }], errors: {} });
  });
});

describe("the business e-mail", () => {
  it("is fine empty (the page's own is used) or well formed", () => {
    expect(contactEmailError("")).toBeNull();
    expect(contactEmailError(" mila@example.com ")).toBeNull();
    expect(contactEmailError("mila@")).toBe("invalidEmail");
    expect(contactEmailError("mila@example.com?bcc=x@y.z")).toBe("invalidEmail");
  });
});

describe("a collaboration's checks (P7)", () => {
  const collab = (patch: Partial<CollabDraft>): CollabDraft => ({ ...emptyCollabDraft("c-1"), brand: "America Today", ...patch });

  it("keeps a brand, what it was, a year and the proof, trimmed", () => {
    const { collab: saved, errors } = collabFromDraft(collab({ brand: " America Today ", work: " Capsule collection ", year: "2025", url: "https://example.com/capsule" }));
    expect(errors).toBeNull();
    expect(saved).toEqual({ id: "c-1", brand: "America Today", work: "Capsule collection", year: 2025, url: "https://example.com/capsule" });
    if (!saved) throw new Error("no collaboration");
    expect(collabFromDraft(collabDraft(saved)).collab).toEqual(saved);
  });

  it("needs only a brand; the year, when given, is four digits from 1950 to 2100", () => {
    expect(collabFromDraft(collab({})).collab).toEqual({ id: "c-1", brand: "America Today" });
    expect(validateCollab(collab({ brand: "  " }))).toEqual({ brand: "required" });
    expect(validateCollab(collab({ year: "25" }))).toEqual({ year: "mediaKit.year" });
    expect(validateCollab(collab({ year: "2101" }))).toEqual({ year: "mediaKit.year" });
    expect(collabFromDraft(collab({ year: "٢٠٢٦" })).collab?.year).toBe(2026);
    expect(validateCollab(collab({ brand: "B".repeat(81) }))).toEqual({ brand: "tooLong" });
    expect(validateCollab(collab({ url: "javascript:alert(1)" }))).toEqual({ url: "url" });
  });
});

describe("a service's checks (P7)", () => {
  const offer = (patch: Partial<OfferDraft>): OfferDraft => ({ ...emptyOfferDraft("o-1"), title: "Sponsored video", ...patch });

  it("stores no amount for a rate on request, even one typed before switching", () => {
    expect(offerFromDraft(offer({ rate: "onRequest", amount: "1200" })).offer).toEqual({ id: "o-1", title: "Sponsored video" });
  });

  it("reads “from” as a whole amount, and asks for one", () => {
    expect(offerFromDraft(offer({ rate: "from", amount: "€1.200", detail: " One video, 60 s " })).offer).toEqual({ id: "o-1", title: "Sponsored video", detail: "One video, 60 s", from: 1200 });
    expect(validateOffer(offer({ rate: "from", amount: "" }))).toEqual({ from: "required" });
    expect(validateOffer(offer({ rate: "from", amount: "12.5" }))).toEqual({ from: "mediaKit.amount" });
    expect(validateOffer(offer({ rate: "from", amount: "2000000" }))).toEqual({ from: "mediaKit.amount" });
    expect(validateOffer(offer({ title: "" }))).toEqual({ title: "required" });
    expect(validateOffer(offer({ detail: "d".repeat(141) }))).toEqual({ detail: "tooLong" });
  });

  it("edits a saved price as digits", () => {
    expect(offerDraft({ id: "o-2", title: "Talk", from: 800 })).toEqual({ id: "o-2", title: "Talk", detail: "", rate: "from", amount: "800" });
    expect(offerDraft({ id: "o-3", title: "Talk" }).rate).toBe("onRequest");
  });
});

describe("the audience's checks (P7)", () => {
  const today = "2026-12-02";
  const blank = audienceDraft(undefined, { platform: "instagram", today });
  const audience = (patch: Partial<AudienceDraft>): AudienceDraft => ({ ...blank, ...patch });

  it("starts with the kit's first platform and today, and one empty country row", () => {
    expect(blank).toMatchObject({ platform: "instagram", asOf: today, countries: [{ code: "", share: "" }], women: "", men: "", engagement: "" });
    expect(Object.values(blank.ages).every((share) => share === "")).toBe(true);
    // Nothing typed is no audience: the kit keeps none.
    expect(audienceFromDraft(blank)).toEqual({ audience: null, errors: null });
  });

  it("makes the kit's audience from what is typed, in tenths, empty rows left out", () => {
    const { audience: made, errors } = audienceFromDraft(
      audience({ countries: [{ code: "DE", share: "42,5" }, { code: "", share: "" }, { code: "AT", share: "18" }], ages: { ...blank.ages, "18-24": "31", "25-34": "40.04" }, women: "61", men: "38", engagement: "4,8 %" }),
    );
    expect(errors).toBeNull();
    expect(made).toEqual({
      platform: "instagram",
      asOf: today,
      countries: [{ code: "DE", share: 42.5 }, { code: "AT", share: 18 }],
      ages: [{ band: "18-24", share: 31 }, { band: "25-34", share: 40 }],
      women: 61,
      men: 38,
      engagement: 4.8,
    });
    // What the editor saves, the schema keeps whole.
    expect(mediaKitAudienceSchema.parse(made)).toEqual(made);
  });

  it("refuses shares that add up to more than 100 %, group by group, as the schema would drop them", () => {
    expect(validateAudience(audience({ countries: [{ code: "DE", share: "60" }, { code: "AT", share: "41" }] }))).toEqual({ countries: "mediaKit.sharesOver" });
    expect(validateAudience(audience({ ages: { ...blank.ages, "13-17": "50", "55+": "51" } }))).toEqual({ ages: "mediaKit.sharesOver" });
    expect(validateAudience(audience({ women: "70", men: "40" }))).toEqual({ gender: "mediaKit.sharesOver" });
    // Rounded figures may add up to a little over 100: the schema keeps up to 100.5.
    expect(validateAudience(audience({ countries: [{ code: "DE", share: "33.4" }, { code: "AT", share: "33.4" }, { code: "CH", share: "33.4" }] }))).toBeNull();
  });

  it("says which share does not read as one, which country is missing or listed twice, and asks for the date", () => {
    expect(validateAudience(audience({ engagement: "lots" }))).toEqual({ engagement: "mediaKit.share" });
    expect(validateAudience(audience({ women: "101" }))).toEqual({ women: "mediaKit.share" });
    expect(validateAudience(audience({ countries: [{ code: "", share: "20" }] }))).toEqual({ "countries.0.code": "required" });
    expect(validateAudience(audience({ countries: [{ code: "DE", share: "" }] }))).toEqual({ "countries.0.share": "required" });
    expect(validateAudience(audience({ countries: [{ code: "DE", share: "20" }, { code: "DE", share: "10" }] }))).toEqual({ "countries.1.code": "mediaKit.countryTwice" });
    expect(validateAudience(audience({ asOf: "", engagement: "4" }))).toEqual({ asOf: "required" });
  });

  it("edits a saved audience as it was typed, and names no platform when none was", () => {
    const saved = { asOf: "2026-11-01", countries: [{ code: "BE", share: 51.2 }], women: 48 };
    const draft = audienceDraft(saved, { platform: "tiktok", today });
    expect(draft).toMatchObject({ platform: "", asOf: "2026-11-01", countries: [{ code: "BE", share: "51.2" }], women: "48", men: "" });
    expect(audienceFromDraft(draft).audience).toEqual(saved);
  });
});

describe("the errors' words", () => {
  it("exist in every language for every key the checks give", () => {
    for (const messages of [de, en, ar]) {
      for (const key of ["count", "urlForNumber", "needsEmail", "needsReach", "share", "sharesOver", "year", "amount", "countryTwice"] as const) expect(messages.app.mediaKit.errors[key].length, key).toBeGreaterThan(0);
      for (const key of ["required", "tooLong", "url", "invalidEmail"] as const) expect(messages.app.errors[key].length, key).toBeGreaterThan(0);
    }
  });
});
