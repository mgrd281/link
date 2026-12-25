import "server-only";

import * as z from "zod";

import { isProxiedImage } from "@/features/directions/shared/remote-images";

import { DAY_MS, keepFound, remember } from "./cache";
import { callJson, type Fetch } from "./http";

/**
 * Spotify's keyless oEmbed (ADR 0123): the title and cover of a pasted Spotify link while this server has
 * no Spotify key. It names no artist and no codes, so the release is then identified by its name only
 * (with the artist from the sheet) and everything found is marked "please check". Only the clean address
 * identify.ts built from the link's id is sent, never the pasted text.
 */
const oembedSchema = z.object({ title: z.string().min(1), thumbnail_url: z.string().optional() });

export interface OembedRelease {
  title: string;
  cover?: string;
}

export type OembedReader = (url: string, signal: AbortSignal) => Promise<OembedRelease | null>;

export function createSpotifyOembed({ base, fetch }: { base: string; fetch: Fetch }): OembedReader {
  return (address, signal) =>
    remember(`spotify:oembed:${address}`, keepFound, async () => {
      const url = new URL(`${base}/oembed`);
      url.searchParams.set("url", address);
      const parsed = oembedSchema.safeParse(await callJson(url, { store: "spotify", fetch, signal, revalidate: DAY_MS / 1000 }));
      if (!parsed.success) return null;
      const cover = parsed.data.thumbnail_url;
      return { title: parsed.data.title, ...(cover && isProxiedImage(cover) ? { cover } : {}) };
    });
}
