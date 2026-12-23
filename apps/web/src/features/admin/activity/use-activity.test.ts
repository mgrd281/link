import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { can, type ActivityEvent, type Permission, type Role } from "../types";
import type { ActivityPage, ActivityRequest } from "./read";
import { activityLog, actorsNamed, ordered, shownEvents, useActivity, withOwn, type Activity, type ActivityState, type ActivityWish } from "./use-activity";

/** The log as a screen reads it, without a screen: activityLog() holds the logic, the hook only draws it. */
const world = vi.hoisted(() => ({ role: "owner", activity: [] as unknown[], members: [] as unknown[] }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({}) }));
vi.mock("../session", () => ({
  useAdmin: () => ({ db: { activity: world.activity, members: world.members }, can: (permission: Permission) => can(world.role as Role, permission) }),
}));

const event = (id: string, minute: number, patch: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id,
  at: new Date(Date.UTC(2026, 11, 1) + minute * 60_000).toISOString(),
  actor: "elke@example.com",
  action: "customer.note",
  target: "mila",
  ...patch,
});
const page = (events: ActivityEvent[], next: string | null = null, partial: number | null = null): ActivityPage => ({ events, next, partial });
const ids = (state: { events: readonly ActivityEvent[] }) => state.events.map((entry) => entry.id);

/** A read answered by hand, one call after the other. */
function byHand() {
  const asked: ActivityRequest[] = [];
  const open: { resolve: (answer: ActivityPage) => void; reject: (reason: Error) => void }[] = [];
  const read = (request: ActivityRequest) => {
    asked.push(request);
    return new Promise<ActivityPage>((resolve, reject) => open.push({ resolve, reject }));
  };
  /** Settles the nth call and lets the log take it in. */
  const settle = async (nth: number, answer: ActivityPage | Error) => {
    const call = open[nth];
    if (!call) throw new Error(`call ${String(nth)} was never made`);
    if (answer instanceof Error) call.reject(answer);
    else call.resolve(answer);
    await new Promise((done) => setTimeout(done, 0));
  };
  return { asked, read, settle };
}

describe("activityLog()", () => {
  it("asks nothing until somebody looks, then once for everybody", async () => {
    const { asked, read, settle } = byHand();
    const log = activityLog(read, { kinds: ["order.%"], rows: 2 });
    expect(asked).toEqual([]);
    const seen: ActivityState["status"][] = [];
    const leave = log.subscribe(() => seen.push(log.get().status));
    log.subscribe(() => undefined);
    leave();
    log.subscribe(() => seen.push(log.get().status));
    expect(asked).toEqual([{ kinds: ["order.%"], rows: 2 }]);
    expect(log.get()).toEqual({ status: "loading", events: [], more: "none", partial: null });
    await settle(0, page([event("2", 2)]));
    expect(log.get()).toEqual({ status: "ready", events: [event("2", 2)], more: "none", partial: null });
    expect(seen).toEqual(["ready"]);
  });

  it("joins the pages", async () => {
    const { asked, read, settle } = byHand();
    const log = activityLog(read, { rows: 2 });
    log.subscribe(() => undefined);
    await settle(0, page([event("4", 4), event("3", 3)], "3"));
    expect(log.get().more).toBe("yes");
    log.loadMore();
    // Pressed twice: one page.
    log.loadMore();
    expect(log.get()).toMatchObject({ status: "ready", more: "loading" });
    expect(ids(log.get())).toEqual(["4", "3"]);
    await settle(1, page([event("2", 2)]));
    expect(ids(log.get())).toEqual(["4", "3", "2"]);
    expect(log.get().more).toBe("none");
    log.loadMore();
    expect(asked).toEqual([{ rows: 2 }, { rows: 2, before: "3" }]);
  });

  it("keeps what is there when the next page fails, and asks for the same one again", async () => {
    const { asked, read, settle } = byHand();
    const log = activityLog(read, {});
    log.subscribe(() => undefined);
    await settle(0, page([event("4", 4)], "4"));
    log.loadMore();
    await settle(1, new Error("offline"));
    expect(log.get()).toMatchObject({ status: "ready", more: "failed" });
    expect(ids(log.get())).toEqual(["4"]);
    log.loadMore();
    expect(log.get().more).toBe("loading");
    await settle(2, page([event("1", 1)]));
    expect(ids(log.get())).toEqual(["4", "1"]);
    expect(asked.map((request) => request.before)).toEqual([undefined, "4", "4"]);
  });

  it("says that it failed, and shows that it is trying again at once", async () => {
    const { read, settle } = byHand();
    const log = activityLog(read, {});
    log.subscribe(() => undefined);
    await settle(0, new Error("offline"));
    expect(log.get()).toEqual({ status: "failed", events: [], more: "none", partial: null });
    log.reload();
    expect(log.get().status).toBe("loading");
    await settle(1, page([event("1", 1)], null, 300));
    expect(log.get()).toEqual({ status: "ready", events: [event("1", 1)], more: "none", partial: 300 });
  });

  it("never covers a newer answer with an older one", async () => {
    const { read, settle } = byHand();
    const log = activityLog(read, {});
    log.subscribe(() => undefined);
    log.reload();
    await settle(1, page([event("new", 2)], "new"));
    await settle(0, page([event("old", 1)]));
    expect(ids(log.get())).toEqual(["new"]);
    // A next page that was on its way does not land under a list that was read again.
    log.loadMore();
    log.refresh();
    await settle(2, page([event("late", 0)]));
    expect(ids(log.get())).toEqual(["new"]);
    await settle(3, page([event("newer", 3)]));
    expect(ids(log.get())).toEqual(["newer"]);
    expect(log.get().more).toBe("none");
  });

  it("reads again in place after a change: what is shown stays until the answer is in", async () => {
    const { read, settle } = byHand();
    const log = activityLog(read, {});
    log.subscribe(() => undefined);
    await settle(0, page([event("1", 1)]));
    log.refresh();
    expect(log.get().status).toBe("ready");
    expect(ids(log.get())).toEqual(["1"]);
    await settle(1, page([event("2", 2), event("1", 1)]));
    expect(ids(log.get())).toEqual(["2", "1"]);
    log.refresh();
    await settle(2, new Error("offline"));
    // They stay, and it is said that they are from before: without a word the change would seem not to be made.
    expect(log.get()).toMatchObject({ status: "ready", old: true, more: "none" });
    expect(ids(log.get())).toEqual(["2", "1"]);
    log.refresh();
    await settle(3, page([event("3", 3)]));
    expect(log.get().old).toBeUndefined();
    expect(ids(log.get())).toEqual(["3"]);
  });

  it("still has its next page after reading again failed, whatever was on its way", async () => {
    const { asked, read, settle } = byHand();
    const log = activityLog(read, {});
    log.subscribe(() => undefined);
    await settle(0, page([event("4", 4)], "4"));
    log.loadMore();
    log.refresh();
    await settle(2, new Error("offline"));
    expect(log.get()).toMatchObject({ old: true, more: "yes" });
    log.loadMore();
    await settle(3, page([event("1", 1)]));
    expect(ids(log.get())).toEqual(["4", "1"]);
    expect(asked.map((request) => request.before)).toEqual([undefined, "4", undefined, "4"]);
  });
});

describe("who is meant by a name", () => {
  const members = [
    { name: "Omar Haddad", email: "omar@example.com" },
    { name: "Elke", email: "elke@example.com" },
  ];
  it("becomes the addresses of the members with it", () => {
    expect(actorsNamed(members, " omar ")).toEqual(["omar@example.com"]);
    expect(actorsNamed(members, "E")).toEqual(["elke@example.com"]);
    expect(actorsNamed(members, "nobody")).toEqual([]);
    expect(actorsNamed(members, "  ")).toEqual([]);
  });
});

describe("this browser's own entries", () => {
  const own = [event("a", 30, { action: "page.edit" }), event("b", 15, { action: "invite.add" }), event("c", 5, { action: "page.create" }), event("d", 20, { action: "customer.note" })];
  const read = [event("12", 25), event("11", 10)];

  it("stand between the database's by time, and only those of the prepared pages", () => {
    expect(ids({ events: withOwn(read, own, {}, false) })).toEqual(["a", "12", "b", "11", "c"]);
  });

  it("reach no further back than what was loaded, while there is more", () => {
    expect(ids({ events: withOwn(read, own, {}, true) })).toEqual(["a", "12", "b", "11"]);
  });

  it("nor where the database gives only its newest entries: what others did before that is missing", () => {
    const owner = (permission: Permission) => can("owner", permission);
    const answer: ActivityState = { status: "ready", events: read, more: "none", partial: null };
    expect(ids({ events: shownEvents(answer, own, {}, owner) })).toEqual(["a", "12", "b", "11", "c"]);
    expect(ids({ events: shownEvents({ ...answer, more: "yes" }, own, {}, owner) })).toEqual(["a", "12", "b", "11"]);
    expect(ids({ events: shownEvents({ ...answer, partial: 300 }, own, {}, owner) })).toEqual(["a", "12", "b", "11"]);
    for (const status of ["loading", "failed"] as const) expect(shownEvents({ ...answer, status }, own, {}, owner)).toEqual([]);
  });

  it("with the bookings only for a role that may see them, also while an owner looks as an editor", () => {
    const answer: ActivityState = { status: "ready", events: [event("9", 9, { action: "booking.cancel" }), event("8", 8)], more: "none", partial: null };
    expect(ids({ events: shownEvents(answer, [], {}, (permission) => can("owner", permission)) })).toEqual(["9", "8"]);
    expect(ids({ events: shownEvents(answer, [], {}, (permission) => can("editor", permission)) })).toEqual(["8"]);
  });

  it("follow the same filter and search", () => {
    expect(ids({ events: withOwn([], own, { kinds: ["page.%", "invite.%"] }, false) })).toEqual(["a", "b", "c"]);
    expect(ids({ events: withOwn(read, own, { kinds: ["customer.%"] }, false) })).toEqual(["12", "11"]);
    expect(ids({ events: withOwn([], own, { search: "nobody" }, false) })).toEqual([]);
  });
});

describe("the order", () => {
  it("is time, then the number of the entry, whatever its length", () => {
    expect(ids({ events: ordered([event("9", 1), event("8", 2), event("10", 1), event("11", 0)]) })).toEqual(["8", "10", "9", "11"]);
    // The database writes microseconds and an offset, the browser milliseconds and a Z.
    expect(ids({ events: ordered([event("1", 0, { at: "2026-12-01T10:00:00.5Z" }), event("2", 0, { at: "2026-12-01T10:00:00.612345+00:00" })]) })).toEqual(["2", "1"]);
  });
});

describe("the demo's log", () => {
  /** What a screen gets on its first draw. */
  const seen = (wish: ActivityWish): Activity => {
    const drawn: Activity[] = [];
    const Screen = () => {
      drawn.push(useActivity(wish));
      return null;
    };
    renderToStaticMarkup(createElement(Screen));
    const [first] = drawn;
    if (!first) throw new Error("not drawn");
    return first;
  };
  const day = (count: number, action: ActivityEvent["action"]) => Array.from({ length: count }, (_, n) => event(`${action}-${String(n)}`, count - n, { action }));

  it("is there at once, 50 entries at a time", () => {
    world.activity = day(60, "page.edit");
    const all = seen({});
    expect(all).toMatchObject({ status: "ready", more: "yes", partial: null });
    expect(all.events).toHaveLength(50);
    expect(seen({ rows: 4 }).events.map((entry) => entry.id)).toEqual(["page.edit-0", "page.edit-1", "page.edit-2", "page.edit-3"]);
    expect(seen({ rows: 60 }).more).toBe("none");
  });

  it("is filtered and searched, a member by name too, and keeps bookings from a role that sees none", () => {
    world.activity = [...day(2, "customer.note"), event("sara", 0, { action: "order.refund", target: "LY-1", actor: "s@example.com" }), ...day(3, "booking.cancel")];
    world.members = [{ name: "Sara", email: "s@example.com" }];
    expect(seen({ kinds: ["customer.%"] }).events).toHaveLength(2);
    expect(seen({ search: "SARA" }).events.map((entry) => entry.id)).toEqual(["sara"]);
    expect(seen({ about: { id: "cus_1", username: "mila" }, kinds: ["customer.%"] }).events).toHaveLength(2);
    expect(seen({}).events).toHaveLength(6);
    world.role = "editor";
    expect(seen({}).events).toHaveLength(3);
    world.role = "owner";
  });
});
