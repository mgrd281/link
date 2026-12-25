import { NextIntlClientProvider } from "next-intl";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { STEP_UP_CANCELLED } from "../mfa/step-up";
import type { Loaded } from "../orders/load";
import type * as Actions from "./actions";
import { afterStop, CANCEL_FUTURE_DEFAULT, cancelField, creatorWord, finishStop, switchOn, useCancelFuture, type CancelField, type Stop } from "./cancel-future";
import type { AccountBookings } from "./types";

// What the hook reads, set by each test; and what it does.
interface Now {
  here: boolean;
  rights: string[];
  step: "demo" | "here" | "missing";
  read: Loaded<AccountBookings>;
  asked: Mock;
  cancelFuture: Mock;
  toast: Mock;
}
const now = vi.hoisted<Now>(() => ({
  here: true,
  rights: ["bookings.manage"],
  step: "here",
  read: { status: "loading" },
  asked: vi.fn(),
  cancelFuture: vi.fn(),
  toast: vi.fn(),
}));
const config = vi.hoisted(() => ({ real: false }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return config.real;
  },
}));
vi.mock("./here", () => ({ useBookingsHere: () => now.here }));
vi.mock("./ui", () => ({ WRAPS: { sm: "", md: "" }, useSecondStep: () => now.step }));
vi.mock("./read", () => ({
  useAccountBookings: (customer: string | null) => {
    now.asked(customer);
    return { state: customer === null ? { status: "off" } : now.read, reload: () => undefined };
  },
}));
vi.mock("./actions", async (original) => ({ ...(await original<typeof Actions>()), bookingsTeam: { cancelFuture: now.cancelFuture } }));
vi.mock("../session", () => ({ useAdmin: () => ({ can: (right: string) => now.rights.includes(right) }) }));
vi.mock("@linkyo/ui", async (original) => ({ ...(await original<Record<string, unknown>>()), toast: now.toast }));

const account = (change: Partial<AccountBookings> = {}): AccountBookings => ({
  configured: true,
  enabled: true,
  hidden: false,
  stopped: false,
  timeZone: "Europe/Berlin",
  services: [],
  calendars: [],
  upcoming: 3,
  requests: 1,
  created30: 5,
  ...change,
});
type Seen = Parameters<typeof cancelField>[0];
const seen = (change: Partial<Seen> = {}): Seen => ({ asked: true, step: "here", read: { status: "ready", data: account() }, waited: false, ...change });

describe("whether a stop cancels the future bookings (switchOn)", () => {
  it("never does before the member decides, not even after a suspension", () => {
    expect(CANCEL_FUTURE_DEFAULT).toEqual({ suspend: false, hide_block: false, unpublish: false });
    for (const stop of ["suspend", "hide_block", "unpublish"] satisfies Stop[]) expect(switchOn(stop, null), stop).toBe(false);
  });

  it("keeps the member's choice when the decision changes", () => {
    for (const stop of ["suspend", "hide_block", "unpublish"] satisfies Stop[]) {
      expect(switchOn(stop, true), stop).toBe(true);
      expect(switchOn(stop, false), stop).toBe(false);
    }
  });
});

describe("what stands in the dialog (cancelField)", () => {
  it("is the switch once the bookings are counted, in the demo too", () => {
    expect(cancelField(seen())).toBe("switch");
    expect(cancelField(seen({ step: "demo" }))).toBe("switch");
    expect(cancelField(seen({ read: { status: "ready", data: account({ upcoming: 1 }) } }))).toBe("switch");
  });

  it("is nothing without a future booking, without bookings at all and where they do not exist", () => {
    expect(cancelField(seen({ read: { status: "ready", data: account({ upcoming: 0 }) } }))).toBe("none");
    expect(cancelField(seen({ read: { status: "ready", data: account({ configured: false }) } }))).toBe("none");
    expect(cancelField(seen({ read: { status: "off" } }))).toBe("none");
    // Known in the end that there is nothing: the count that came too late takes its warning away.
    expect(cancelField(seen({ waited: true, read: { status: "ready", data: account({ upcoming: 0 }) } }))).toBe("none");
    expect(cancelField(seen({ waited: true, read: { status: "off" } }))).toBe("none");
  });

  it("is nothing where nothing is asked: without the right, and for another block", () => {
    for (const read of [{ status: "loading" }, { status: "failed" }, { status: "ready", data: account() }] satisfies Seen["read"][]) {
      expect(cancelField(seen({ asked: false, read })), read.status).toBe("none");
      expect(cancelField(seen({ asked: false, read, waited: true, step: "missing" })), read.status).toBe("none");
    }
  });

  it("counts for five seconds, then says that nobody knows", () => {
    expect(cancelField(seen({ read: { status: "loading" } }))).toBe("counting");
    expect(cancelField(seen({ read: { status: "loading" }, waited: true }))).toBe("unknown");
    expect(cancelField(seen({ read: { status: "failed" } }))).toBe("unknown");
    expect(cancelField(seen({ read: { status: "failed" }, waited: true }))).toBe("unknown");
  });

  it("never slips a switch under \"they stay\": a count that comes too late waits for \"count again\"", () => {
    expect(cancelField(seen({ waited: true }))).toBe("unknown");
  });

  it("says what is missing where the second step is", () => {
    expect(cancelField(seen({ step: "missing" }))).toBe("needsStep");
    expect(cancelField(seen({ step: "missing", waited: true }))).toBe("needsStep");
    expect(cancelField(seen({ step: "missing", read: { status: "ready", data: account({ upcoming: 0 }) } }))).toBe("none");
  });
});

describe("what follows a stop that succeeded (afterStop)", () => {
  const fields: CancelField[] = ["none", "counting", "unknown", "needsStep", "switch"];
  const stops = ["suspend", "hide_block", "unpublish"] satisfies Stop[];

  it("cancels only with the switch on the screen, and on", () => {
    for (const stop of stops) {
      expect(fields.filter((field) => afterStop(stop, field, true) === "cancel"), stop).toEqual(["switch"]);
      expect(fields.filter((field) => afterStop(stop, field, false) === "cancel"), stop).toEqual([]);
    }
  });

  it("says that the bookings stand after a suspension that had no switch to offer", () => {
    // Without a count and without the second step nobody could decide: the suspension must not look finished.
    for (const on of [true, false]) expect(fields.filter((field) => afterStop("suspend", field, on) === "say")).toEqual(["counting", "unknown", "needsStep"]);
    // A switch left off is a choice: nothing to say. Nor is there where no booking stands.
    expect(afterStop("suspend", "switch", false)).toBe("nothing");
    expect(afterStop("suspend", "none", true)).toBe("nothing");
  });

  it("says it after hiding and unpublishing only to a member who had asked for the cancellation", () => {
    for (const stop of ["hide_block", "unpublish"] as const) {
      expect(fields.map((field) => afterStop(stop, field, false)), stop).toEqual(fields.map(() => "nothing"));
      expect(fields.filter((field) => afterStop(stop, field, true) === "say"), stop).toEqual(["counting", "unknown", "needsStep"]);
    }
  });
});

describe("after the stop (finishStop)", () => {
  async function told(on: boolean, answer: () => ReturnType<Parameters<typeof finishStop>[1]>) {
    const said: unknown[][] = [];
    const cancel = vi.fn(answer);
    await finishStop(on, cancel, (...args) => void said.push(args));
    return { said, calls: cancel.mock.calls.length };
  }

  it("asks for nothing and says nothing with the switch off", async () => {
    expect(await told(false, () => Promise.resolve({ ok: true, cancelled: 3 }))).toEqual({ said: [], calls: 0 });
  });

  it("says how many are cancelled, none included", async () => {
    expect(await told(true, () => Promise.resolve({ ok: true, cancelled: 3 }))).toEqual({ said: [["future.done", { count: 3 }]], calls: 1 });
    expect(await told(true, () => Promise.resolve({ ok: true, cancelled: 0 }))).toEqual({ said: [["future.done", { count: 0 }]], calls: 1 });
  });

  it("says with it whether the creator heard of it, and nothing more where the answer says nothing", async () => {
    for (const [creatorMailed, why] of [[true, "future.creatorMailed"], [false, "future.creatorNotMailed"], [null, "future.creatorUnclear"]] as const) {
      expect(creatorWord(creatorMailed)).toBe(why);
      expect(await told(true, () => Promise.resolve({ ok: true, cancelled: 3, creatorMailed }))).toEqual({ said: [["future.done", { count: 3, why }]], calls: 1 });
    }
    expect(creatorWord(undefined)).toBeUndefined();
  });

  it("says that they still stand when the code dialog was closed, and never \"Nichts geändert.\"", async () => {
    expect(await told(true, () => Promise.resolve(STEP_UP_CANCELLED))).toEqual({ said: [["future.notDone"]], calls: 1 });
  });

  it("names the refusal and that they still stand", async () => {
    for (const error of ["notStopped", "busy", "failed", "forbidden", "limit", "unavailable", "notYourself"] as const) {
      expect(await told(true, () => Promise.resolve({ ok: false, error })), error).toEqual({ said: [["future.notDone", { why: `errors.${error}` }]], calls: 1 });
    }
    // The code was typed and still refused: an error, never another question.
    expect((await told(true, () => Promise.resolve({ ok: false, error: "stepUpRequired" }))).said).toEqual([["future.notDone", { why: "errors.failed" }]]);
  });

  it("says that it is unclear when the answer is lost and nothing could be read, and asks only once", async () => {
    expect(await told(true, () => Promise.resolve({ ok: false, error: "unread" }))).toEqual({ said: [["future.unclear"]], calls: 1 });
    expect(await told(true, () => Promise.reject(new Error("lost")))).toEqual({ said: [["future.unclear"]], calls: 1 });
  });

  it("has every word it says in German, English and Arabic", () => {
    for (const { admin } of [de, en, ar]) {
      const { future, errors } = admin.bookings;
      for (const key of ["label", "hint", "counting", "unknown", "retry", "needsStep", "running", "done", "notDone", "unclear", "creatorMailed", "creatorNotMailed", "creatorUnclear"] as const) expect(future[key], key).toBeTruthy();
      for (const word of ["forbidden", "notStopped", "notYourself", "limit", "busy", "unavailable", "failed"] as const) expect(errors[word], word).toBeTruthy();
    }
  });
});

describe("in the dialog (useCancelFuture)", () => {
  const MILA = { id: "7b9c3f3e-0000-4000-8000-000000000001", username: "mila" };
  type Hook = ReturnType<typeof useCancelFuture>;
  /** The switch's own handler in what the hook drew. */
  function turnOf(node: ReactNode): ((on: boolean) => void) | null {
    if (Array.isArray(node)) return node.map(turnOf).find((found) => found !== null) ?? null;
    if (!isValidElement<{ onChecked?: (on: boolean) => void; children?: ReactNode }>(node)) return null;
    return node.props.onChecked ?? turnOf(node.props.children);
  }
  /**
   * The hook as a dialog holds it: its field as text, and what it gave back. `turn`: the member turned the switch before
   * confirming (while it is drawn, the one moment a static drawing takes a change).
   */
  function open(stop: Stop | null, { customer = MILA, busy = false, turn }: { customer?: typeof MILA | null; busy?: boolean; turn?: boolean } = {}): { html: string; hook: Hook } {
    const held: Hook[] = [];
    let turned = turn === undefined;
    function Dialog() {
      const hook = useCancelFuture(customer, stop, busy);
      held.push(hook);
      if (!turned && turn !== undefined) {
        turned = true;
        turnOf(hook.field)?.(turn);
      }
      return hook.field;
    }
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, { locale: "de", messages: { admin: { bookings: de.admin.bookings } }, timeZone: "Europe/Berlin", children: createElement(Dialog) }),
    );
    const hook = held.at(-1);
    if (!hook) throw new Error("not rendered");
    return { html, hook };
  }
  const { future, errors } = de.admin.bookings;

  beforeEach(() => {
    Object.assign(now, { here: true, rights: ["bookings.manage"], step: "here", read: { status: "ready", data: account() } });
    vi.clearAllMocks();
    now.cancelFuture.mockResolvedValue({ ok: true, cancelled: 3 });
  });

  it("shows the switch off whatever the stop is, with how many there are and that it is final", () => {
    const suspend = open("suspend").html;
    expect(suspend).toContain('aria-checked="false"');
    expect(open("suspend", { turn: true }).html).toContain('aria-checked="true"');
    expect(suspend).toContain("Es sind 3 Buchungen.");
    expect(suspend).toContain("Das lässt sich nicht zurücknehmen.");
    expect(open("unpublish").html).toContain('aria-checked="false"');
    expect(open("hide_block").html).toContain('aria-checked="false"');
    // On its way: what was confirmed no longer changes on the screen.
    expect(open("suspend", { busy: true }).html).toContain('disabled=""');
    expect(suspend).not.toContain('disabled=""');
  });

  it("cancels after a suspension when the member turned it on, once, and says how many", async () => {
    await open("suspend", { turn: true }).hook.after();
    expect(now.cancelFuture.mock.calls).toEqual([[MILA, 3]]);
    expect(now.toast.mock.calls).toEqual([[{ title: "3 künftige Buchungen abgesagt", tone: "success" }]]);
  });

  it("puts whether the creator got the e-mail under how many are cancelled, in the same toast, which stays where the member has to write", async () => {
    for (const [creatorMailed, description, look] of [
      [true, future.creatorMailed, { tone: "success" }],
      [false, future.creatorNotMailed, { tone: "danger", lasting: true }],
      [null, future.creatorUnclear, { tone: "danger", lasting: true }],
    ] as const) {
      now.toast.mockClear();
      now.cancelFuture.mockResolvedValue({ ok: true, cancelled: 3, creatorMailed });
      await open("suspend", { turn: true }).hook.after();
      expect(now.toast.mock.calls).toEqual([[{ title: "3 künftige Buchungen abgesagt", description, ...look }]]);
    }
  });

  it("says that it is on its way from the stop until the answer, and takes that back for the result", async () => {
    config.real = true;
    try {
      const events: string[] = [];
      now.toast.mockImplementation(({ title, lasting }: { title: string; lasting?: boolean }) => {
        events.push(lasting ? `${title} (stays)` : title);
        return () => events.push(`gone: ${title}`);
      });
      let answer: (value: unknown) => void = () => undefined;
      now.cancelFuture.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const after = open("suspend", { turn: true }).hook.after();
      expect(events).toEqual(["Künftige Buchungen werden abgesagt … (stays)"]);
      answer({ ok: false, error: "busy" });
      await after;
      expect(events.slice(1)).toEqual(["gone: Künftige Buchungen werden abgesagt …", future.notDone]);
    } finally {
      config.real = false;
      now.toast.mockReset();
    }
  });

  it("does nothing with the switch untouched or turned off again, whatever the stop is", async () => {
    await open("suspend").hook.after();
    await open("suspend", { turn: false }).hook.after();
    await open("unpublish").hook.after();
    await open("hide_block").hook.after();
    expect(now.cancelFuture).not.toHaveBeenCalled();
    expect(now.toast).not.toHaveBeenCalled();
  });

  it("asks nothing, shows nothing and does nothing without the right, without the bookings, or with nothing to stop", async () => {
    const closed = async (dialog: ReturnType<typeof open>) => {
      expect(dialog.html).toBe("");
      expect(dialog.hook.counting).toBe(false);
      await dialog.hook.after();
      dialog.hook.stand();
    };
    now.rights = ["bookings.view"];
    await closed(open("suspend"));
    now.rights = ["bookings.manage"];
    now.here = false;
    await closed(open("suspend"));
    now.here = true;
    await closed(open("suspend", { customer: null }));
    await closed(open(null));
    expect(now.asked.mock.calls.every(([customer]) => customer === null)).toBe(true);
    expect(now.cancelFuture).not.toHaveBeenCalled();
    expect(now.toast).not.toHaveBeenCalled();
  });

  it("holds the button only while it counts, and never cancels what it could not count: it says that they stand", async () => {
    now.read = { status: "loading" };
    const counting = open("suspend");
    expect(counting.hook.counting).toBe(true);
    expect(counting.html).toContain(future.counting);
    now.read = { status: "failed" };
    const unknown = open("suspend");
    expect(unknown.hook.counting).toBe(false);
    expect(unknown.html).toContain(future.unknown);
    expect(unknown.html).toContain(future.retry);
    expect(unknown.html).not.toContain('role="switch"');
    await unknown.hook.after();
    expect(now.cancelFuture).not.toHaveBeenCalled();
    expect(now.toast.mock.calls).toEqual([[{ title: future.notDone, tone: "danger" }]]);
  });

  it("says that they stand after a suspension without the second step", async () => {
    now.step = "missing";
    const { html, hook } = open("suspend");
    expect(html).toContain(future.needsStep);
    expect(html).not.toContain('role="switch"');
    await hook.after();
    expect(now.cancelFuture).not.toHaveBeenCalled();
    expect(now.toast.mock.calls).toEqual([[{ title: future.notDone, tone: "danger" }]]);
  });

  it("puts what kept it from happening under what stands: one toast, so the stop's own stays on the screen", async () => {
    now.cancelFuture.mockResolvedValue({ ok: false, error: "busy" });
    await open("suspend", { turn: true }).hook.after();
    expect(now.toast.mock.calls).toEqual([[{ title: future.notDone, description: errors.busy, tone: "danger" }]]);
  });

  it("says that they stand when somebody else's stop was in force already, only to a member who wanted them cancelled", () => {
    open("suspend", { turn: true }).hook.stand();
    open("suspend").hook.stand();
    open("unpublish").hook.stand();
    expect(now.cancelFuture).not.toHaveBeenCalled();
    expect(now.toast.mock.calls).toEqual([[{ title: future.notDone, tone: "danger" }]]);
  });
});
