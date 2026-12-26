import { describe, expect, it } from "vitest";

import { forgettable, manageState, movesLeft, periodOf, readAuth, readOp, revocable, tokenIn, unsent, type ManageScreen } from "./model";

const now = new Date("2027-03-10T12:00:00Z");
const row = (status: string, startsIn: number, cutoffMinutes = 1440) => {
  const start = now.getTime() + startsIn * 3_600_000;
  return {
    status,
    ends_at: new Date(start + 3_600_000).toISOString(),
    cancel_until: new Date(start - cutoffMinutes * 60_000).toISOString(),
    visitor: { email: "vera@example.org" as string | null },
  };
};

describe("the manage page's buttons", () => {
  it("reads each op, a day of the move, and opens on anything else", () => {
    expect(readOp("cancelYes")).toEqual({ op: "cancelYes" });
    expect(readOp("revoke")).toEqual({ op: "revoke" });
    expect(readOp("revokeYes")).toEqual({ op: "revokeYes" });
    expect(readOp("move")).toEqual({ op: "move", day: null });
    expect(readOp("day:2027-03-15")).toEqual({ op: "move", day: "2027-03-15" });
    expect(readOp("day:15.03.2027")).toEqual({ op: "move", day: null });
    expect(readOp("")).toEqual({ op: "open" });
    expect(readOp("drop table")).toEqual({ op: "open" });
  });

  it("takes the token first, else the reference and code as typed", () => {
    expect(readAuth("abc.def", "LY-123456", "X")).toEqual({ token: "abc.def" });
    expect(readAuth("", " ly-4k7q2m ", " 0123456789 ")).toEqual({ reference: "ly-4k7q2m", code: "0123456789" });
    expect(readAuth("", "x".repeat(40), "")).toEqual({ reference: "x".repeat(20), code: "" });
  });
});

describe("the booking's state on the page (ADR 0110 §9)", () => {
  it("is changeable until the cut-off, then closed until the end, then past", () => {
    expect(manageState(row("confirmed", 48), now)).toBe("changeable");
    expect(manageState(row("requested", 48), now)).toBe("changeable");
    expect(manageState(row("confirmed", 12), now)).toBe("closed");
    expect(manageState(row("confirmed", 12, 0), now)).toBe("changeable");
    expect(manageState(row("confirmed", -0.5), now)).toBe("closed");
    expect(manageState(row("confirmed", -2), now)).toBe("past");
  });

  it("is ended once cancelled, declined or expired (and past after the end)", () => {
    expect(manageState(row("cancelled_visitor", 48), now)).toBe("ended");
    expect(manageState(row("cancelled_owner", 48), now)).toBe("ended");
    expect(manageState(row("declined", 48), now)).toBe("ended");
    expect(manageState(row("pending_code", 48), now)).toBe("ended");
    expect(manageState(row("cancelled_visitor", -48), now)).toBe("past");
  });

  it("offers forgetting for a closed or past booking whose details are still kept", () => {
    expect(forgettable(row("confirmed", 48), now)).toBe(false);
    expect(forgettable(row("pending_code", 48), now)).toBe(false);
    expect(forgettable(row("cancelled_visitor", 48), now)).toBe(true);
    expect(forgettable(row("confirmed", -2), now)).toBe(true);
    expect(forgettable({ ...row("cancelled_visitor", 48), visitor: { email: null } }, now)).toBe(false);
  });

  it("counts the visitor's moves left", () => {
    expect(movesLeft({ reschedules: 1, reschedule_max: 3 })).toBe(2);
    expect(movesLeft({ reschedules: 4, reschedule_max: 3 })).toBe(0);
    expect(movesLeft({ reschedules: 0, reschedule_max: null })).toBeNull();
  });

  it("puts times in step 2's parts of the day by the creator's clock", () => {
    expect(periodOf("Europe/Berlin", new Date("2027-03-10T10:59:00Z"))).toBe("morning");
    expect(periodOf("Europe/Berlin", new Date("2027-03-10T11:00:00Z"))).toBe("afternoon");
    expect(periodOf("Europe/Berlin", new Date("2027-03-10T16:00:00Z"))).toBe("evening");
    expect(periodOf("Asia/Dubai", new Date("2027-03-10T07:30:00Z"))).toBe("morning");
  });
});

describe("whether a contract may still be withdrawn from here", () => {
  const agreed = { withdrawal: "standard", contract_at: "2027-03-01T10:00:00Z", withdraw_until: "2027-03-15T23:00:00Z", withdrawn_at: null as string | null };
  const booked = (status: string, agreement: typeof agreed | null | undefined = agreed, starts_at = "2027-03-20T09:00:00Z") => ({ status, starts_at, agreement });

  it("holds until the moment after the last day, whatever became of the appointment, and only with the right", () => {
    for (const status of ["confirmed", "cancelled_visitor", "cancelled_owner", "completed", "no_show"]) expect(revocable(booked(status), now), status).toBe(true);
    expect(revocable(booked("confirmed"), new Date("2027-03-15T22:59:59Z"))).toBe(true);
    expect(revocable(booked("confirmed"), new Date("2027-03-15T23:00:00Z"))).toBe(false);
    for (const withdrawal of ["leisure", "urgent"]) expect(revocable(booked("confirmed", { ...agreed, withdrawal }), now)).toBe(false);
    for (const agreement of [null, undefined]) expect(revocable({ status: "confirmed", starts_at: "2027-03-20T09:00:00Z", agreement }, now)).toBe(false);
  });

  it("holds for a request without a contract yet, and ends with it", () => {
    const open = { ...agreed, contract_at: null, withdraw_until: null } as unknown as typeof agreed;
    expect(revocable(booked("requested", open), now)).toBe(true);
    for (const status of ["declined", "expired", "cancelled_visitor"]) expect(revocable(booked(status, open), now), status).toBe(false);
  });

  it("ends with a withdrawal, unless the appointment stands and lies ahead again: the creator moved it", () => {
    const used = { ...agreed, withdrawn_at: "2027-03-02T10:00:00Z" };
    expect(revocable(booked("cancelled_visitor", used), now)).toBe(false);
    expect(revocable(booked("confirmed", used, "2027-03-02T09:30:00Z"), now)).toBe(false);
    expect(revocable(booked("confirmed", used), now)).toBe(true);
    expect(revocable(booked("confirmed", used), new Date("2027-03-15T23:00:00Z"))).toBe(false);
  });
});

describe("the token in the address's fragment", () => {
  const token = `${"a".repeat(22)}.${"B".repeat(43)}`;

  it("is read as it was sent, also from a program that wrote its point another way", () => {
    expect(tokenIn(`#${token}`)).toBe(token);
    expect(tokenIn(`#${token.replace(".", "%2E")}`)).toBe(token);
  });

  it("is never a field's address in the error summary or the page's own beside it", () => {
    for (const hash of ["", "#", "#field-email", "#field-name", "#main", "#manage-title", "#%E0%A4%A"]) expect(tokenIn(hash), hash).toBe("");
  });

  it("is still one when the link broke on its way, so its visitor reads that it opens nothing", () => {
    expect(tokenIn(`#${token.slice(0, 40)}`)).toBe(token.slice(0, 40));
  });
});

describe("a form that never reached the server", () => {
  const typed = (values: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    return form;
  };
  const revoke = {
    kind: "revoke",
    auth: null,
    handle: "mila",
    title: "Vertrag widerrufen",
    intro: "",
    errorsTitle: "",
    fields: [
      { name: "name", label: "Dein Name", value: "", error: "Bitte gib deinen Namen ein." },
      { name: "contract", label: "Welcher Termin?", value: "", error: null },
      { name: "email", label: "E-Mail-Adresse", value: "", error: null },
    ],
    privacy: { text: "", href: "", label: "" },
    statement: "",
    submit: { op: "revokeYes", label: "Widerruf bestätigen", variant: "primary" },
    sending: "",
    unsure: "Wir wissen nicht, ob dein Widerruf angekommen ist. Schreibe an mila@example.org.",
    retry: { label: "Noch einmal versuchen", shown: false },
    free: "",
    linkyo: null,
    key: "0b9a1c1e-0000-4000-8000-000000000001",
    messages: [],
  } satisfies ManageScreen;

  const WORDS = { failed: "Das hat nicht geklappt.", unsure: "Wir wissen nicht, ob das geklappt hat." };
  const say = (key: "failed" | "unsure", text: string) => [{ key, done: false, tone: "warning", text }];
  const creator = { title: "", initials: "", avatar: null, accent: "" };
  const opened = { auth: { token: "a.b" }, creator, messages: [] };

  it("comes back with everything typed and the same key, and never says that a withdrawal did not arrive", () => {
    const back = unsent(revoke, typed({ op: "revokeYes", name: "Vera", contract: "Beratung", email: "vera@" }), WORDS);
    if (back.kind !== "revoke") throw new Error("not the form");
    expect(back.fields.map((field) => [field.value, field.error])).toEqual([["Vera", null], ["Beratung", null], ["vera@", null]]);
    expect(back).toMatchObject({ key: revoke.key, auth: null, retry: { shown: false } });
    expect(back.messages).toEqual(say("unsure", revoke.unsure));
  });

  it("offers a link that was not opened once more, and keeps it for the declaration; what the form held stays", () => {
    const back = unsent({ ...revoke, fields: [{ name: "creator", label: "Bei wem?", value: "mila", error: null }] }, typed({ op: "revoke", token: "a.b" }), WORDS);
    if (back.kind !== "revoke") throw new Error("not the form");
    expect(back.fields[0]?.value).toBe("mila");
    expect(back).toMatchObject({ auth: { token: "a.b" }, retry: { shown: true } });
    // Nothing was declared yet, so nothing is said about a declaration.
    expect(back.messages).toEqual(say("failed", WORDS.failed));
    const sent = unsent(back, typed({ op: "revokeYes", token: "a.b" }), WORDS);
    expect(sent).toMatchObject({ auth: { token: "a.b" }, retry: { shown: true }, messages: say("unsure", "Wir wissen nicht, ob dein Widerruf angekommen ist. Schreibe an mila@example.org.") });
  });

  it("does the same on the code form, with what was typed there", () => {
    const code: ManageScreen = {
      kind: "code",
      title: "",
      intro: "",
      reference: { label: "", hint: "", value: "" },
      code: { label: "", hint: "" },
      open: { op: "open", label: "", variant: "primary" },
      retry: { label: "Noch einmal versuchen", shown: false },
      lost: "",
      messages: [{ key: "notFound", done: false, tone: "warning", text: "Nicht gefunden." }],
    };
    expect(unsent(code, typed({ op: "open", token: "a.b" }), WORDS)).toMatchObject({ retry: { shown: true }, messages: say("failed", WORDS.failed) });
    expect(unsent(code, typed({ op: "open", reference: "LY-4K7Q2M" }), WORDS)).toMatchObject({ reference: { value: "LY-4K7Q2M" }, retry: { shown: false }, messages: say("failed", WORDS.failed) });
  });

  it("keeps the reason of a cancellation and the time of a move, and does not say they failed", () => {
    const cancel: ManageScreen = { ...opened, kind: "cancel", title: "", when: "", reason: { label: "", hint: "", value: "" }, revoke: null, key: "k", acts: [] };
    expect(unsent(cancel, typed({ op: "cancelYes", reason: "Bin krank" }), WORDS)).toMatchObject({ key: "k", reason: { value: "Bin krank" }, messages: say("unsure", WORDS.unsure) });
    expect(unsent(cancel, typed({ op: "view", reason: "Bin" }), WORDS)).toMatchObject({ reason: { value: "Bin" }, messages: say("failed", WORDS.failed) });
    const move: ManageScreen = { ...opened, kind: "move", title: "", pinned: "", nearest: null, heading: "", previous: null, next: null, days: [], times: null, empty: null, picked: "", key: "k", day: "2027-03-10", acts: [] };
    expect(unsent(move, typed({ op: "moveTo", startsAt: "2027-03-10T09:00:00Z" }), WORDS)).toMatchObject({ picked: "2027-03-10T09:00:00Z", messages: say("unsure", WORDS.unsure) });
    expect(unsent(move, typed({ op: "day:2027-03-11" }), WORDS)).toMatchObject({ picked: "", messages: say("failed", WORDS.failed) });
    const forget: ManageScreen = { ...opened, kind: "forget", title: "", body: "", proof: null, acts: [] };
    expect(unsent(forget, typed({ op: "forgetYes" }), WORDS)).toMatchObject({ messages: say("unsure", WORDS.unsure) });
  });

  it("leaves a receipt as it is", () => {
    const receipt = { kind: "revoked", auth: null, title: "Angekommen", received: "", lines: [], content: { title: "", facts: [], statement: "" }, contact: "", back: null } satisfies ManageScreen;
    expect(unsent(receipt, typed({ op: "view" }), WORDS)).toBe(receipt);
  });
});
