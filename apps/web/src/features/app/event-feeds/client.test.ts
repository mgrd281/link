import { describe, expect, it } from "vitest";

import { asFeedState } from "./client";

/** The live client's reading of a route's feed (ADR 0104): the new shows it carries ("Follow-up: new shows"). */

const SHOW = { id: "Z7Tf00001", date: "2027-05-14", time: "20:00", city: "Leipzig", venue: "Werk 2", country: "DE", url: "https://www.ticketmaster.de/event/Z7Tf00001", status: "onsale" };
const LATER = { ...SHOW, id: "Z7Tf00002", date: "2027-06-01" };
const FEED = { provider: "ticketmaster", id: "K8vZ9Tf0001", name: "Nachtfalter", url: null, items: [SHOW, LATER], total: 2, status: "ok", lastError: null, syncedAt: null };

describe("asFeedState: the new shows", () => {
  it("keeps the ids of the feed's own shows, in the order of its shows, each once", () => {
    expect(asFeedState({ ...FEED, fresh: [LATER.id, "Z7Tf00099", 7, SHOW.id, LATER.id] })?.fresh).toEqual([SHOW.id, LATER.id]);
  });

  it("reads an answer without them (an older server) or with something else as none", () => {
    for (const fresh of [undefined, null, "Z7Tf00002", { id: LATER.id }]) expect(asFeedState({ ...FEED, fresh })?.fresh).toEqual([]);
    expect(asFeedState({ ...FEED, fresh: [LATER.id] })).toEqual({ ...FEED, fresh: [LATER.id] });
  });
});
