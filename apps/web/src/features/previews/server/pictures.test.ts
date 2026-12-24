import type { Page } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** H3.4: the server's copy, down to what goes over the line. Storage's own API only; one refused picture stops the whole step. */
const state = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcd.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  return { answer: vi.fn<(path: string, signal: AbortSignal | null | undefined) => Promise<Response>>() };
});

const { copyInMedia, COPY_MS, movePicturesOnServer } = await import("./pictures");

const stored = (path: string) => `https://abcd.supabase.co/storage/v1/object/public/media/${path}`;
const pages = (...images: string[]) => ({
  de: {
    profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: "", alt: "" }, verified: false, locale: "de" },
    blocks: [{ id: "g", type: "gallery", visible: true, highlight: false, images: images.map((src) => ({ src, alt: "" })) }],
  } as Page,
});
const mine = (path: string) => path.startsWith("member/");

const copied = () => Promise.resolve(Response.json({ Key: "media/a.jpg" }));
/** Storage answers HTTP 400 with the real code in the body, or a status of its own. */
const refusal = (status: number, statusCode = String(status)) => Promise.resolve(Response.json({ statusCode, error: "refused", message: "refused" }, { status }));
/** A line that went dead: nothing comes until whoever asked gives up. */
const silence = (_path: string, signal: AbortSignal | null | undefined) =>
  new Promise<Response>((_resolve, reject) => {
    const end = () => {
      reject(signal?.reason as Error);
    };
    if (signal?.aborted) end();
    signal?.addEventListener("abort", end);
  });

const asked: unknown[] = [];
beforeEach(() => {
  asked.length = 0;
  state.answer.mockReset().mockImplementation(copied);
  vi.stubGlobal("fetch", (input: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { sourceKey: string };
    asked.push([input, body]);
    return state.answer(body.sourceKey, init.signal);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the server's picture copy", () => {
  it("copies in the media bucket and rewrites the address", async () => {
    expect(await copyInMedia("member/a.jpg", "prepared/mira/a.jpg")).toBe("done");
    expect(asked).toEqual([["https://abcd.supabase.co/storage/v1/object/copy", { bucketId: "media", sourceKey: "member/a.jpg", destinationKey: "prepared/mira/a.jpg" }]]);
    const moved = await movePicturesOnServer(pages(stored("member/b.jpg")), "prepared/mira/", mine);
    expect(JSON.stringify(moved)).toContain("media/prepared/mira/b.jpg");
  });

  it.each([403, 429, 500])("answers null when one copy is refused (%i)", async (status) => {
    state.answer.mockImplementation((path) => (path.endsWith("b.jpg") ? refusal(status) : copied()));
    expect(await movePicturesOnServer(pages(stored("member/a.jpg"), stored("member/b.jpg")), "prepared/mira/", mine)).toBeNull();
  });

  it("goes on past a picture that is not there any more", async () => {
    state.answer.mockImplementation(() => refusal(400, "404"));
    expect(JSON.stringify(await movePicturesOnServer(pages(stored("member/a.jpg")), "prepared/mira/", mine))).toContain("media/member/a.jpg");
  });
});

describe("a Storage that never answers", () => {
  /** The one limit of a step, turned off by hand. */
  const limit = () => {
    const over = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(over.signal);
    return { timeout, end: () => { over.abort(new DOMException("The operation timed out.", "TimeoutError")); } };
  };

  it("ends one copy as a failed one", async () => {
    const { timeout, end } = limit();
    state.answer.mockImplementation(silence);
    const copy = copyInMedia("member/a.jpg", "prepared/mira/a.jpg");
    expect(timeout).toHaveBeenCalledWith(COPY_MS);
    // Before the console gives up on the step (60 seconds): the server answers first.
    expect(COPY_MS).toBe(30_000);
    end();
    expect(await copy).toBe("failed");
  });

  it("ends the whole step after one limit, however many pictures wait", async () => {
    const { timeout, end } = limit();
    state.answer.mockImplementation(silence);
    const images = Array.from({ length: 20 }, (_, index) => stored(`member/${String(index)}.jpg`));
    const moving = movePicturesOnServer(pages(...images), "prepared/mira/", mine);
    await vi.waitFor(() => {
      expect(asked).toHaveLength(6);
    });
    end();
    expect(await moving).toBeNull();
    expect(timeout).toHaveBeenCalledTimes(1);
  });

  it("does it on the second try, with what was copied before", async () => {
    const { end } = limit();
    state.answer.mockImplementation((path, signal) => (path.endsWith("b.jpg") ? silence(path, signal) : copied()));
    const wanted = pages(stored("member/a.jpg"), stored("member/b.jpg"));
    const first = movePicturesOnServer(wanted, "prepared/mira/", mine);
    await vi.waitFor(() => {
      expect(asked).toHaveLength(2);
    });
    end();
    expect(await first).toBeNull();
    vi.restoreAllMocks();
    // The first is there already: Storage says so, and that is as good as copied.
    state.answer.mockImplementation((path) => (path.endsWith("a.jpg") ? refusal(400, "409") : copied()));
    const second = JSON.stringify(await movePicturesOnServer(wanted, "prepared/mira/", mine));
    expect(second).toContain("media/prepared/mira/a.jpg");
    expect(second).toContain("media/prepared/mira/b.jpg");
  });
});
