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
  const agreed = { withdrawal: "standard", contract_at: "2027-03-01T10:00:00Z", withdraw_until: "2027-03-15T23:00:00Z", withdrawn_at: null };

  it("holds until the moment after the last day, whatever became of the appointment, once and only with the right", () => {
    for (const status of ["confirmed", "cancelled_visitor", "cancelled_owner", "completed", "no_show"]) expect(revocable({ status, agreement: agreed }, now), status).toBe(true);
    expect(revocable({ status: "confirmed", agreement: agreed }, new Date("2027-03-15T22:59:59Z"))).toBe(true);
    expect(revocable({ status: "confirmed", agreement: agreed }, new Date("2027-03-15T23:00:00Z"))).toBe(false);
    expect(revocable({ status: "confirmed", agreement: { ...agreed, withdrawn_at: "2027-03-02T10:00:00Z" } }, now)).toBe(false);
    for (const withdrawal of ["leisure", "urgent"]) expect(revocable({ status: "confirmed", agreement: { ...agreed, withdrawal } }, now)).toBe(false);
    for (const agreement of [null, undefined]) expect(revocable({ status: "confirmed", agreement }, now)).toBe(false);
  });

  it("holds for a request without a contract yet, and ends with it", () => {
    const open = { ...agreed, contract_at: null, withdraw_until: null };
    expect(revocable({ status: "requested", agreement: open }, now)).toBe(true);
    for (const status of ["declined", "expired", "cancelled_visitor"]) expect(revocable({ status, agreement: open }, now), status).toBe(false);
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
  const revoke: ManageScreen = {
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
    statement: "",
    submit: { op: "revokeYes", label: "Widerruf bestätigen", variant: "primary" },
    sending: "",
    failed: "Das hat nicht geklappt, dein Widerruf ist noch nicht angekommen. Schreibe an mila@example.org.",
    free: "",
    linkyo: null,
    key: "0b9a1c1e-0000-4000-8000-000000000001",
    messages: [],
  };

  it("comes back with everything typed, the same key, and whom to write to instead", () => {
    const back = unsent(revoke, typed({ op: "revokeYes", name: "Vera", contract: "Beratung", email: "vera@" }), "Das hat nicht geklappt.");
    if (back.kind !== "revoke") throw new Error("not the form");
    expect(back.fields.map((field) => [field.value, field.error])).toEqual([["Vera", null], ["Beratung", null], ["vera@", null]]);
    expect(back.key).toBe(revoke.key);
    expect(back.messages).toEqual([{ key: "failed", done: false, tone: "warning", text: revoke.failed }]);
  });

  it("leaves what the form held when only the link's token was on its way", () => {
    const back = unsent({ ...revoke, fields: [{ name: "creator", label: "Bei wem?", value: "mila", error: null }] }, typed({ op: "revoke", token: "a.b" }), "");
    expect(back.kind === "revoke" ? back.fields[0]?.value : null).toBe("mila");
  });

  it("says on every other screen that nothing was changed, above what stood there", () => {
    const code: ManageScreen = {
      kind: "code",
      title: "",
      intro: "",
      reference: { label: "", hint: "", value: "" },
      code: { label: "", hint: "" },
      open: { op: "open", label: "", variant: "primary" },
      lost: "",
      messages: [{ key: "notFound", done: false, tone: "warning", text: "Nicht gefunden." }],
    };
    const back = unsent(code, typed({ op: "open", reference: "LY-4K7Q2M" }), "Das hat nicht geklappt.");
    if (back.kind !== "code") throw new Error("not the code form");
    expect(back.reference.value).toBe("LY-4K7Q2M");
    expect(back.messages).toEqual([{ key: "failed", done: false, tone: "warning", text: "Das hat nicht geklappt." }]);
  });
});
