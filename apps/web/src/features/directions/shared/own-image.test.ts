import { getImageProps } from "next/image";
import { afterEach, describe, expect, it, vi } from "vitest";

import config from "../../../../next.config";
import { canvasImageSrc, ownImageSrc } from "./own-image";
import { STORAGE_MEDIA_PATH } from "./remote-images";

const HOSTED = "https://abcd.supabase.co";
const PLATFORM = "https://yt3.googleusercontent.com/abc=s800";

/** What next/image itself writes for a picture of that width. */
const nextAddress = (src: string, width: number) => getImageProps({ src, alt: "", width: width / 2, height: width / 2, quality: 75 }).props.src;
const through = (address: string, width: number) => `/_next/image?url=${encodeURIComponent(address)}&w=${String(width)}&q=75`;

describe("a picture for a plain <img> on the owner's and the team's screens", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is left as it is when it is ours: a file, data:, blob:, or in our Storage", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `${HOSTED}/`);
    for (const address of ["/_next/static/media/a.jpg", "data:image/png;base64,AAAA", "blob:https://linkyo.de/1", `${HOSTED}${STORAGE_MEDIA_PATH}u/a.jpg`]) {
      expect(ownImageSrc(address), address).toBe(address);
    }
  });

  it("asks our optimizer for a platform's picture, at the address next/image makes", () => {
    expect(ownImageSrc(PLATFORM)).toBe(through(PLATFORM, 256));
    expect(ownImageSrc(PLATFORM)).toBe(nextAddress(PLATFORM, 256));
  });

  it("never hands the browser another server's address, however it is written", () => {
    const foreign = [`${HOSTED}.evil.example${STORAGE_MEDIA_PATH}a.jpg`, `${HOSTED}/storage/v1/object/public/briefing/a.jpg`, "//host.example/a.jpg", "/\\host.example/a.jpg", "HTTP://host.example/a.jpg"];
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    for (const address of foreign) expect(ownImageSrc(address), address).toBe(through(address, 256));
    // With no project set, nothing on another server is ours.
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(ownImageSrc(`${HOSTED}${STORAGE_MEDIA_PATH}a.jpg`)).toBe(through(`${HOSTED}${STORAGE_MEDIA_PATH}a.jpg`, 256));
  });

  it("for a canvas, brings Storage through our address as well, at 1920", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    const stored = `${HOSTED}${STORAGE_MEDIA_PATH}u/a.jpg`;
    expect(canvasImageSrc(stored)).toBe(through(stored, 1920));
    expect(canvasImageSrc("/media/a.webp")).toBe("/media/a.webp");
  });

  it("asks only for widths and a quality the optimizer allows", () => {
    const images = config.images ?? {};
    for (const width of [256, 1920]) expect([...(images.imageSizes ?? [32, 48, 64, 96, 128, 256, 384]), ...(images.deviceSizes ?? [640, 750, 828, 1080, 1200, 1920, 2048, 3840])]).toContain(width);
    expect(images.qualities ?? [75]).toContain(75);
  });
});
