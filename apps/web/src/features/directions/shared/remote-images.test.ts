import { getImageProps } from "next/image";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isForeignImage, isProxiedImage, isStorageImage, remoteImageProps } from "./remote-images";

const HOSTED = "https://abcd.supabase.co";
const LOCAL = "http://127.0.0.1:54321";

describe("pictures in our own Storage", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts the public media bucket over https", () => {
    expect(isStorageImage(`${HOSTED}/storage/v1/object/public/media/u/2026/a.jpg`, { supabaseUrl: HOSTED })).toBe(true);
  });

  it("accepts the local stack over http only outside Vercel", () => {
    const src = `${LOCAL}/storage/v1/object/public/media/u/2026/a.jpg`;
    expect(isStorageImage(src, { supabaseUrl: LOCAL, vercel: undefined })).toBe(true);
    expect(isStorageImage(src, { supabaseUrl: LOCAL, vercel: "1" })).toBe(false);
    expect(isStorageImage(`http://localhost:54321/storage/v1/object/public/media/a.jpg`, { supabaseUrl: "http://localhost:54321", vercel: undefined })).toBe(true);
  });

  it("refuses other buckets, other hosts and http elsewhere", () => {
    expect(isStorageImage(`${HOSTED}/storage/v1/object/public/briefing/u/a.jpg`, { supabaseUrl: HOSTED })).toBe(false);
    expect(isStorageImage(`${HOSTED}/storage/v1/object/sign/media/u/a.jpg`, { supabaseUrl: HOSTED })).toBe(false);
    expect(isStorageImage("https://evil.example/storage/v1/object/public/media/u/a.jpg", { supabaseUrl: HOSTED })).toBe(false);
    expect(isStorageImage(`${HOSTED}.evil.example/storage/v1/object/public/media/a.jpg`, { supabaseUrl: HOSTED })).toBe(false);
    expect(isStorageImage("http://db.example.com/storage/v1/object/public/media/a.jpg", { supabaseUrl: "http://db.example.com", vercel: undefined })).toBe(false);
    expect(isStorageImage(`${HOSTED}/storage/v1/object/public/media/a.jpg`, { supabaseUrl: "" })).toBe(false);
  });

  it("sends Storage pictures through our optimizer with the build's Supabase address", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    expect(isProxiedImage(`${HOSTED}/storage/v1/object/public/media/u/2026/a.jpg`)).toBe(true);
    expect(isProxiedImage("https://i.ytimg.com/vi/x/hqdefault.jpg")).toBe(true);
    expect(isProxiedImage("https://example.com/a.jpg")).toBe(false);
  });
});

describe("pictures from someone else's server", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("re-serves YouTube channel avatars instead of letting the browser fetch them", () => {
    const avatar = "https://yt3.googleusercontent.com/abc=s1080-c-k-c0x00ffffff-no-rj";
    expect(isProxiedImage(avatar)).toBe(true);
    expect(isForeignImage(avatar)).toBe(false);
    // Exact hosts only: a look-alike is someone else's server.
    expect(isForeignImage("https://yt3.googleusercontent.com.evil.example/a.jpg")).toBe(true);
    expect(isForeignImage("https://lh3.googleusercontent.com/a.jpg")).toBe(true);
  });

  it("never re-serves an SVG: next/image would hand its address to the browser as it is", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    for (const src of ["https://i.ytimg.com/a.svg", "https://i.ytimg.com/a.svg?x", "https://i.ytimg.com/vi/abc/A.SVG#frag", `${HOSTED}/storage/v1/object/public/media/u/2026/logo.svg`]) {
      expect(isProxiedImage(src), src).toBe(false);
      expect(isForeignImage(src), src).toBe(true);
    }
    // The browser's part of an address, after "#", counts as well: next/image reads the address up to the first "?".
    for (const src of ["https://i.ytimg.com/vi/abc/hq.jpg#x.svg", `${HOSTED}/storage/v1/object/public/media/u/2026/a.jpg#x.svg`]) {
      expect(isProxiedImage(src), src).toBe(false);
      expect(isForeignImage(src), src).toBe(true);
    }
    // An SVG of our own (a path on this site) is not someone else's; a query that names svg is no SVG.
    expect(isForeignImage("/brands/linkyo.svg")).toBe(false);
    expect(isProxiedImage("https://i.ytimg.com/vi/abc/maxres.jpg?svg=1")).toBe(true);
  });

  it("lets a picture through only where next/image really asks our optimizer for it", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    const hosts = ["https://i.ytimg.com/vi/abc/", `${HOSTED}/storage/v1/object/public/media/u/`, "https://cdn.shopify.com/s/files/1/0625/3235/4307/files/"];
    const names = ["a.jpg", "a.svg", "A.SVG", "a.svg?x", "a.jpg?x.svg", "a.jpg#x.svg", "a.jpg#x.SVG", "a.jpg#.svg?x", "a.jpg?x#y.svg", "a.svg#", "a.svg#?x", "a.%73vg", "a.jpg#x.svg ", " ", "a.svg/", "a.svg;x"];
    let through = 0;
    for (const src of hosts.flatMap((host) => names.map((name) => host + name))) {
      if (isForeignImage(src)) continue;
      through += 1;
      expect(getImageProps({ src, alt: "", fill: true }).props.src, src).toMatch(/^\/_next\/image\?url=/);
    }
    expect(through).toBeGreaterThanOrEqual(hosts.length * 5);
  });

  it("names every address on another host that the optimizer does not serve", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    for (const src of ["https://tracker.example/p.gif", "http://tracker.example/p.gif", "HTTPS://tracker.example/p.gif", "//tracker.example/p.gif", "/\\tracker.example/p.gif", " https://tracker.example/p.gif", "http://i.ytimg.com/vi/x/hqdefault.jpg"]) {
      expect(isForeignImage(src), src).toBe(true);
    }
  });

  it("leaves our own files, sample assets, Storage and in-browser pictures alone", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    for (const src of ["/samples/a.jpg", "sample:mix-01", "ex:ronja-feldkamp-01", "data:image/png;base64,iVBORw0KGgo=", "blob:http://localhost/1", `${HOSTED}/storage/v1/object/public/media/u/a.jpg`, "https://i.scdn.co/image/ab67"]) {
      expect(isForeignImage(src), src).toBe(false);
    }
  });
});

describe("pictures in a named shop's folder", () => {
  const folder = "https://cdn.shopify.com/s/files/1/0625/3235/4307/files/";

  it("accepts the named shop's files, with their query", () => {
    expect(isProxiedImage(`${folder}withcheetahcopy.jpg?v=1781611701&width=1200`)).toBe(true);
    expect(isProxiedImage(`${folder}preview_images/poster.thumbnail.jpg`)).toBe(true);
  });

  it("refuses other shops on the same host, the host's root, a way out of the folder and SVG", () => {
    expect(isProxiedImage("https://cdn.shopify.com/s/files/1/9999/9999/9999/files/a.jpg")).toBe(false);
    expect(isProxiedImage("https://cdn.shopify.com/a.jpg")).toBe(false);
    expect(isProxiedImage(`${folder}../../../../../9999/files/a.jpg`)).toBe(false);
    expect(isProxiedImage(`${folder}logo.svg?v=1`)).toBe(false);
    expect(isProxiedImage(`http://cdn.shopify.com/s/files/1/0625/3235/4307/files/a.jpg`)).toBe(false);
    expect(isForeignImage("https://cdn.shopify.com/s/files/1/9999/files/a.jpg")).toBe(true);
  });
});

describe("next/image props for a picture in the dashboard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends a platform's picture through our optimizer, and everything else as it is without a referrer", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    const asItIs = { unoptimized: true, referrerPolicy: "no-referrer" };
    expect(remoteImageProps("https://yt3.googleusercontent.com/a")).toEqual({});
    expect(remoteImageProps(`${HOSTED}/storage/v1/object/public/media/u/a.jpg`)).toEqual(asItIs);
    expect(remoteImageProps("https://example.com/a.jpg")).toEqual(asItIs);
    expect(remoteImageProps("/media/stage.webp")).toEqual({});
  });
});
