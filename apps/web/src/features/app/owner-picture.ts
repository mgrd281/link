"use client";

import type { StaticImageData } from "next/image";
import { useEffect, useSyncExternalStore } from "react";

import type * as media from "@/features/directions/shared/media";
import { canvasImageSrc, ownImageSrc } from "@/features/directions/shared/own-image";

type Table = Pick<typeof media, "resolveMedia">;

let table: Table | null = null;
let asked = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function ask() {
  if (asked) return;
  asked = true;
  import("@/features/directions/shared/media").then(
    (module) => {
      table = module;
      for (const listener of listeners) listener();
    },
    // Offline: the empty tile stays, and the list is asked for again as soon as the network is back.
    () => {
      asked = false;
      window.addEventListener("online", ask, { once: true });
    },
  );
}

/**
 * A picture on an owner's screen (dashboard, team area). An address is used at once. A picture of Linkyo's own
 * (`sample:…`) is looked up in a list that loads only when a page has one (ADR 0137); until it is here the answer is undefined
 * and the screen shows its empty tile or the initials.
 */
export function useOwnerPicture(src: string | undefined): StaticImageData | string | undefined {
  const sample = src?.startsWith("sample:") === true;
  const known = useSyncExternalStore(subscribe, () => table, () => null);
  useEffect(() => {
    if (sample) ask();
  }, [sample]);
  if (!sample) return src === "" ? undefined : src;
  const found = known?.resolveMedia(src);
  return typeof found === "string" ? undefined : found;
}

/** The same for a plain `<img>` (the avatar): a picture from another server comes through our own address (own-image.ts). */
export function useOwnerPictureSrc(src: string | undefined): string | undefined {
  const found = useOwnerPicture(src);
  if (found === undefined) return undefined;
  return typeof found === "object" ? found.src : ownImageSrc(found);
}

/** The same for a canvas: the file behind a picture. Undefined when it is one of ours and the list cannot be loaded (offline). */
export async function ownerPictureFile(src: string): Promise<string | undefined> {
  if (!src.startsWith("sample:")) return canvasImageSrc(src);
  const list = await import("@/features/directions/shared/media").catch(() => null);
  return list?.plainImageSrc(src);
}
