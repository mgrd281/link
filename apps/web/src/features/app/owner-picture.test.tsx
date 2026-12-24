import type { StaticImageData } from "next/image";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Pictures on an owner's screen (ADR 0137). There is no document here, so React's two hooks stand in for themselves: an effect runs
 * at once, and a store's listener is kept so a test can see that the screen would draw again.
 */
const drawn = vi.hoisted(() => ({ again: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useEffect: (effect: () => void) => effect(),
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => unknown) => {
    subscribe(() => {
      drawn.again += 1;
    });
    return read();
  },
}));

const LIST = "@/features/directions/shared/media";
const HERO: StaticImageData = { src: "/_next/static/media/mila-hero.jpg", width: 1200, height: 800 };
/** The list as the screens read it: what is not in it comes back as it went in. */
const list = {
  resolveMedia: (src: string) => (src === "sample:mila-hero" ? HERO : src),
  plainImageSrc: (src: string) => (src === "sample:mila-hero" ? HERO.src : src.startsWith("sample:") ? undefined : src),
};

/** How often the list was asked for, and how often it is refused first. */
const net = { asked: 0, refuse: 0 };
let page: EventTarget;

beforeEach(() => {
  vi.resetModules();
  net.asked = 0;
  net.refuse = 0;
  drawn.again = 0;
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.doMock(LIST, () => {
    net.asked += 1;
    if (net.asked <= net.refuse) throw new Error("offline");
    return list;
  });
});

const load = () => import("./owner-picture");
/** What the browser does between two drawings: the script comes (or is refused). */
const settled = async (asked: number) => {
  await vi.waitFor(() => expect(net.asked).toBe(asked));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("useOwnerPicture", () => {
  it("uses an address at once and never asks for the list", async () => {
    const { useOwnerPicture, useOwnerPictureSrc } = await load();
    expect(useOwnerPicture("https://media.example.com/a.webp")).toBe("https://media.example.com/a.webp");
    expect(useOwnerPicture("/media/stage.webp")).toBe("/media/stage.webp");
    expect(useOwnerPictureSrc("blob:https://linkyo.de/1")).toBe("blob:https://linkyo.de/1");
    expect(useOwnerPicture(undefined)).toBeUndefined();
    expect(useOwnerPicture("")).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(net.asked).toBe(0);
  });

  it("asks our own address for a platform's picture, so the browser never asks the platform (H2.2)", async () => {
    const { useOwnerPictureSrc } = await load();
    expect(useOwnerPictureSrc("https://yt3.googleusercontent.com/a")).toBe("/_next/image?url=https%3A%2F%2Fyt3.googleusercontent.com%2Fa&w=256&q=75");
    expect(net.asked).toBe(0);
  });

  it("looks a picture of ours up in a list that comes later, once for the whole screen", async () => {
    const { useOwnerPicture, useOwnerPictureSrc } = await load();
    expect(useOwnerPicture("sample:mila-hero")).toBeUndefined();
    expect(useOwnerPicture("sample:mila-hero")).toBeUndefined();
    await vi.waitFor(() => expect(drawn.again).toBeGreaterThan(0));
    expect(net.asked).toBe(1);
    expect(useOwnerPicture("sample:mila-hero")).toBe(HERO);
    expect(useOwnerPictureSrc("sample:mila-hero")).toBe(HERO.src);
    expect(net.asked).toBe(1);
  });

  it("gives nothing for a key that is not in the list, before and after it is here", async () => {
    const { useOwnerPicture, useOwnerPictureSrc } = await load();
    expect(useOwnerPicture("sample:gone")).toBeUndefined();
    await vi.waitFor(() => expect(drawn.again).toBeGreaterThan(0));
    expect(useOwnerPicture("sample:gone")).toBeUndefined();
    expect(useOwnerPictureSrc("sample:gone")).toBeUndefined();
  });

  it("asks again when the network is back after the list was refused", async () => {
    net.refuse = 1;
    const { useOwnerPicture } = await load();
    expect(useOwnerPicture("sample:mila-hero")).toBeUndefined();
    await settled(1);
    expect(drawn.again).toBe(0);
    page.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(drawn.again).toBeGreaterThan(0));
    expect(net.asked).toBe(2);
    expect(useOwnerPicture("sample:mila-hero")).toBe(HERO);
    // The network coming back once more asks for nothing: the list is here.
    page.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(net.asked).toBe(2);
  });
});

describe("ownerPictureFile (the share picture's canvas)", () => {
  it("answers an address without asking for the list: one on another server through our own, so the canvas can be saved", async () => {
    const { ownerPictureFile } = await load();
    await expect(ownerPictureFile("https://media.example.com/a.webp")).resolves.toBe("/_next/image?url=https%3A%2F%2Fmedia.example.com%2Fa.webp&w=1920&q=75");
    await expect(ownerPictureFile("/media/stage.webp")).resolves.toBe("/media/stage.webp");
    expect(net.asked).toBe(0);
  });

  it("answers the file of a picture of ours, and nothing for a key that is not in the list", async () => {
    const { ownerPictureFile } = await load();
    await expect(ownerPictureFile("sample:mila-hero")).resolves.toBe(HERO.src);
    await expect(ownerPictureFile("sample:gone")).resolves.toBeUndefined();
  });

  it("answers nothing, and never fails, when the list is refused: the card is drawn without the photo", async () => {
    net.refuse = 5;
    const { ownerPictureFile } = await load();
    await expect(ownerPictureFile("sample:mila-hero")).resolves.toBeUndefined();
  });
});
