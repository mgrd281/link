import { afterEach, describe, expect, it, vi } from "vitest";

import { onAnotherServer } from "./foreign-address";
import { canvasImageSrc, ownImageSrc } from "./own-image";
import { isForeignImage, remoteImageProps } from "./remote-images";

const HOSTED = "https://abcd.supabase.co";
/** Addresses a browser asks another server for, each in a spelling that does not look like one. */
const ODD = [
  "http:host.example/a.svg",
  "http:/host.example/a.svg",
  "https:host.example/a.jpg",
  "HTTPS:\\\\host.example/a.jpg",
  "ht\ttps://host.example/a.jpg",
  "http:/\n/host.example/a.svg",
  "/\t/host.example/a.svg",
  "\u0001https://host.example/a.jpg",
  "\u0000//host.example/a.jpg",
  "  \\\\host.example/a.jpg",
  "///host.example/a.jpg",
];
const OWN = ["", "/samples/a.jpg", "/a b.jpg?x=//host.example", "/_next/static/media/a.svg", "a/b.jpg", "sample:mix-01", "ex:ronja-feldkamp-01", "data:image/png;base64,iVBORw0KGgo=", "blob:https://linkyo.app/1"];

describe("whether a picture's address is another server's", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is what a page's browser makes of it, on our own address", () => {
    for (const address of ODD) expect(onAnotherServer(address), JSON.stringify(address)).toBe(true);
    for (const address of ["https://host.example/a.jpg", "//host.example/a.jpg", "/\\host.example/a.jpg", "https://", "//"]) expect(onAnotherServer(address), address).toBe(true);
    for (const address of OWN) {
      expect(onAnotherServer(address), address).toBe(false);
      // Asked once more, of a page of ours: such an address stays with us, or is asked of nobody.
      expect(["linkyo.app", ""], address).toContain(new URL(address, "https://linkyo.app/de/app").hostname);
    }
  });

  it("is asked the same way of every picture: creator pages, the dashboard, a plain <img> and a canvas", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    const through = (address: string, width: number) => `/_next/image?url=${encodeURIComponent(address.trim())}&w=${String(width)}&q=75`;
    for (const address of ODD) {
      const name = JSON.stringify(address);
      expect(isForeignImage(address), name).toBe(true);
      // The owner's own form shows such a picture without a referrer, never as if it were a file of ours.
      expect(remoteImageProps(address), name).toEqual({ unoptimized: true, referrerPolicy: "no-referrer" });
      expect(ownImageSrc(address), name).toBe(through(address, 256));
      expect(canvasImageSrc(address), name).toBe(through(address, 1920));
    }
    for (const address of OWN) {
      expect(isForeignImage(address), address).toBe(false);
      expect(remoteImageProps(address), address).toEqual({});
      expect([ownImageSrc(address), canvasImageSrc(address)], address).toEqual([address, address]);
    }
  });
});
