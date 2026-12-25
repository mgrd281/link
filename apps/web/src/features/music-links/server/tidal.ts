import "server-only";

import * as z from "zod";

import type { ReleaseRef } from "../identify";
import { keepFound, remember } from "./cache";
import { callJson, type Fetch, StoreFailed, tokenKeeper } from "./http";
import { isoDay, isrcOf, kindOf, upcOf, upcVariants } from "./match";
import type { LookupContext, StoreProvider } from "./store";

/**
 * TIDAL's Open API v2 (JSON:API; ADR 0123), off until TIDAL_CLIENT_ID and TIDAL_CLIENT_SECRET are set on the
 * server (client credentials). TIDAL is only searched by code (`filter[isrc]`, `filter[barcodeId]`): no name
 * search, so a release identified by name alone is found there only through the codes another store gave.
 */
const STORE = "tidal";

const resource = z.object({ id: z.string(), type: z.string(), attributes: z.record(z.string(), z.unknown()).optional() }).loose();
const single = z.object({ data: resource, included: z.array(resource).optional() });
const list = z.object({ data: z.array(resource) });
const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

export interface TidalOptions {
  api: string;
  auth: string;
  clientId: string;
  clientSecret: string;
  fetch: Fetch;
}

export function createTidal(options: TidalOptions): StoreProvider {
  const { api, auth, fetch } = options;
  const basic = Buffer.from(`${options.clientId}:${options.clientSecret}`).toString("base64");

  const token = tokenKeeper(async (signal) => {
    const body = await callJson(new URL(`${auth}/oauth2/token`), {
      store: STORE,
      fetch,
      signal,
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) throw new StoreFailed(STORE, "unauthorized");
    return { token: parsed.data.access_token, seconds: parsed.data.expires_in };
  });

  async function get(path: string, params: Readonly<Record<string, string>>, context: LookupContext): Promise<unknown> {
    const url = new URL(`${api}/${path}`);
    url.searchParams.set("countryCode", context.country.toUpperCase());
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    const bearer = await token.get(context.signal);
    try {
      return await callJson(url, { store: STORE, fetch, signal: context.signal, headers: { Authorization: `Bearer ${bearer}`, Accept: "application/vnd.api+json" } });
    } catch (error) {
      if (error instanceof StoreFailed && error.code === "unauthorized") token.forget();
      throw error;
    }
  }

  const address = (type: "track" | "album", id: string) => `https://tidal.com/browse/${type}/${id}`;

  return {
    store: "tidal",

    async read(ref: ReleaseRef, context) {
      const kind = ref.type === "track" ? "tracks" : "albums";
      const parsed = await remember(`tidal:${kind}:${ref.id}`, keepFound, async () => {
        const answer = single.safeParse(await get(`${kind}/${encodeURIComponent(ref.id)}`, { include: "artists" }, context));
        return answer.success ? answer.data : null;
      });
      if (!parsed) return null;
      const attributes = parsed.data.attributes ?? {};
      const title = text(attributes.title);
      if (!title) return null;
      const artist = text(parsed.included?.find((entry) => entry.type === "artists")?.attributes?.name) ?? "";
      const releaseDate = isoDay(text(attributes.releaseDate));
      if (ref.type === "track") {
        const isrc = isrcOf(text(attributes.isrc));
        return { title, artist, type: "track", kind: "single", url: address("track", ref.id), ...(isrc ? { isrc } : {}), ...(releaseDate ? { releaseDate } : {}) };
      }
      const upc = upcOf(text(attributes.barcodeId));
      const kindName = text(attributes.type);
      const count = typeof attributes.numberOfItems === "number" ? attributes.numberOfItems : undefined;
      return { title, artist, type: "album", kind: kindOf(kindName, count), url: address("album", ref.id), ...(upc ? { upc } : {}), ...(releaseDate ? { releaseDate } : {}) };
    },

    async find(wanted, context) {
      if (wanted.type === "track" && wanted.isrc) {
        const isrc = wanted.isrc;
        const id = await remember(`tidal:isrc:${isrc}`, keepFound, async () => {
          const answer = list.safeParse(await get("tracks", { "filter[isrc]": isrc }, context));
          return answer.success ? (answer.data.data[0]?.id ?? null) : null;
        });
        if (id) return { url: address("track", id), how: "isrc" };
      }
      if (wanted.type === "album" && wanted.upc) {
        for (const upc of upcVariants(wanted.upc)) {
          const id = await remember(`tidal:upc:${upc}`, keepFound, async () => {
            const answer = list.safeParse(await get("albums", { "filter[barcodeId]": upc }, context));
            return answer.success ? (answer.data.data[0]?.id ?? null) : null;
          });
          if (id) return { url: address("album", id), how: "upc" };
        }
      }
      return null;
    },
  };
}
