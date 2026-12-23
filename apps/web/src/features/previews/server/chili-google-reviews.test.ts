import { afterEach, describe, expect, it, vi } from "vitest";

import { chiliGoogleReviews } from "./chili-google-reviews";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: vi.fn() }));

const place = { id: "ChIJOcyAQEqPsUcRuBueLc0rllc", rating: 4.7, userRatingCount: 63 };
const snapshot = { source: "snapshot", score: 4.9, count: 58, reviews: [], attributions: [] };
const review = {
  name: "test-review",
  authorAttribution: { displayName: "Example", uri: "https://www.google.com/maps/contrib/123" },
  originalText: { text: "Test", languageCode: "de" },
  rating: 4,
};

function setup() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("CHILI_GOOGLE_PLACES_API_KEY", "test-only");
  return request;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Chili Massage on Google Maps", () => {
  it("uses only the supplied aggregate without a server key and makes no request", async () => {
    const request = setup();
    vi.stubEnv("CHILI_GOOGLE_PLACES_API_KEY", "");
    expect(await chiliGoogleReviews("de")).toEqual(snapshot);
    expect(request).not.toHaveBeenCalled();
  });

  it("uses the current aggregate and up to five attributed reviews in Google's order", async () => {
    const request = setup();
    const entries = [1, 2, 3, 4, 5, 6].map((id) => ({ ...review, name: String(id) }));
    const reviews = [{ ...review, authorAttribution: {} }, { ...review, googleMapsUri: "https://unknown.example/" }, ...entries];
    request.mockResolvedValue(Response.json({ ...place, reviews }));
    expect(await chiliGoogleReviews("ar")).toEqual({
      source: "places", score: 4.7, count: 63, reviews: entries.slice(0, 5), attributions: [],
    });
    const [url, options] = request.mock.calls[0] ?? [];
    expect(url).toBe(`https://places.googleapis.com/v1/places/${place.id}?languageCode=ar`);
    expect(options?.cache).toBe("no-store");
    expect(options?.headers).toMatchObject({ "X-Goog-Api-Key": "test-only" });
  });

  it("keeps a valid new score even if no review contains text", async () => {
    setup().mockResolvedValue(Response.json({ ...place, reviews: [{ rating: 4 }, { ...review, originalText: { text: "  " } }] }));
    expect(await chiliGoogleReviews("en")).toMatchObject({ source: "places", score: 4.7, count: 63, reviews: [] });
  });

  it("never mixes the screenshot and live data when the rating is invalid or unavailable", async () => {
    setup()
      .mockResolvedValueOnce(Response.json({ ...place, id: "elsewhere", reviews: [review] }))
      .mockResolvedValueOnce(Response.json({ ...place, rating: 7 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockRejectedValueOnce(new Error("Timeout"));
    for (let attempt = 0; attempt < 4; attempt++) expect(await chiliGoogleReviews("de")).toEqual(snapshot);
  });
});
