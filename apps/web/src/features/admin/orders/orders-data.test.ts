import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stepUpAsk } from "../mfa/step-up";
import { ApiError, assignToMe, isCancelled, loadAiStatus, loadContracts, loadOrder, loadQueue, post, saveProposal, setAiEnabled } from "./orders-data";

/* Orders and the second step (H2.1): what the reads and the actions do when the database asks for it. */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)), fetch: vi.fn(), token: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: mocks.token }));
vi.mock("@/lib/supabase/signed", () => ({ signPaths: () => Promise.resolve(new Map()) }));
vi.mock("../live", async (original) => ({ ...(await original<object>()), refreshLive: mocks.refreshLive }));

const refused = (word: string) => ({ data: null, error: { message: `linkyo:${word}`, code: "42501" } });
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
const dialog = (passed: boolean) =>
  stepUpAsk.subscribe(() => {
    if (!stepUpAsk.get()) return;
    queueMicrotask(() => {
      stepUpAsk.answer(passed);
    });
  });
/** What a promise was refused with. */
const reason = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (error: unknown) => error,
  );

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.rpc.mockReset();
  mocks.fetch.mockReset();
  mocks.refreshLive.mockClear();
  mocks.token.mockReset().mockResolvedValueOnce("before").mockResolvedValue("after");
});

describe("a team action through our server", () => {
  it("sends the same request once more after a fresh code, with the session the code has raised", async () => {
    const stop = dialog(true);
    mocks.fetch.mockResolvedValueOnce(answer({ ok: false, error: "stepUpRequired" }, 403)).mockResolvedValue(answer({ ok: true, mailed: true }));
    expect(await post("/api/admin/orders/o/refund", { a: 1 })).toEqual({ ok: true, mailed: true });
    stop();
    const [first, second] = mocks.fetch.mock.calls as [string, RequestInit][];
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(second?.[0]).toBe(first?.[0]);
    expect(second?.[1].body).toBe(first?.[1].body);
    expect(first?.[1].headers).toMatchObject({ Authorization: "Bearer before" });
    expect(second?.[1].headers).toMatchObject({ Authorization: "Bearer after" });
  });

  it("stops without a word when the member closes the dialog", async () => {
    const stop = dialog(false);
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "stepUpRequired" }, 403));
    const error = await reason(post("/x"));
    stop();
    expect(error).toEqual(new ApiError("stepUpCancelled", 403));
    expect(isCancelled(error)).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("goes back to the gate when the second step is missing", async () => {
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "mfaRequired" }, 403));
    expect(isCancelled(await reason(post("/x")))).toBe(true);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("asks once only, and passes every other word on as before", async () => {
    const stop = dialog(true);
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "stepUpRequired" }, 403));
    expect(await reason(post("/x"))).toEqual(new ApiError("stepUpRequired", 403));
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    stop();
    mocks.fetch.mockResolvedValue(answer({ error: "locked" }, 409));
    const locked = await reason(post("/x"));
    expect(locked).toEqual(new ApiError("locked", 409));
    expect(isCancelled(locked)).toBe(false);
    mocks.fetch.mockResolvedValue({ ok: false, status: 502, json: () => Promise.reject(new SyntaxError("<")) });
    expect(await reason(post("/x"))).toEqual(new ApiError("server", 502));
  });
});

describe("a team function in the database", () => {
  const CALLS: [string, () => Promise<unknown>][] = [
    ["loadQueue", () => loadQueue("open")],
    ["loadOrder", () => loadOrder("o")],
    ["loadContracts", loadContracts],
    ["loadAiStatus", loadAiStatus],
    ["assignToMe", () => assignToMe("o")],
    ["setAiEnabled", () => setAiEnabled(false)],
    ["saveProposal", () => saveProposal({ orderId: "o", page: {} as never, theme: {} })],
  ];
  it.each(CALLS)("%s goes back to the gate when the second step is missing, and fails as before otherwise", async (_name, call) => {
    mocks.rpc.mockResolvedValue(refused("mfaRequired"));
    expect(isCancelled(await reason(call()))).toBe(true);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
    mocks.rpc.mockResolvedValue(refused("forbidden"));
    expect(await reason(call())).toEqual(new Error("linkyo:forbidden"));
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("still reads an order that is not there as none", async () => {
    mocks.rpc.mockResolvedValue(refused("notFound"));
    expect(await loadOrder("o")).toBeNull();
  });
});

describe("two screens asking in the same moment", () => {
  it("share one answer to one question, and never the answer to another", async () => {
    mocks.rpc.mockImplementation((_name: string, { scope }: { scope: string }) => Promise.resolve({ data: [{ id: scope }], error: null }));
    const [open, again, delivered] = await Promise.all([loadQueue("open"), loadQueue("open"), loadQueue("delivered")]);
    expect(open).toMatchObject([{ id: "open" }]);
    expect(again).toBe(open);
    expect(delivered).toMatchObject([{ id: "delivered" }]);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
});

describe("a line that went dead", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each([
    ["the queue", () => loadQueue("open")],
    ["one order", () => loadOrder("o")],
    ["the withdrawals and cancellations", () => loadContracts()],
    ["the AI drafts", () => loadAiStatus()],
  ] as const)("%s: a failure after 30 seconds, never nothing waiting", async (_what, read) => {
    mocks.rpc.mockReturnValue(new Promise(() => undefined));
    let over: unknown = "waiting";
    void reason(read()).then((error) => (over = error));
    await vi.advanceTimersByTimeAsync(29_000);
    expect(over).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(over).toBeInstanceOf(Error);
    expect(isCancelled(over)).toBe(false);
  });
});
