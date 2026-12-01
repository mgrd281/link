"use client";

import type { MediaKit } from "@linkyo/blocks";
import { useEffect, useRef } from "react";

import { accountStore } from "@/features/account/store";
import { refreshPublicPage } from "@/features/creator/refresh";

import { useSite } from "../site-context";

/*
 * The cached kit follows its switch at once (ADR 0095). `/u/<name>/media-kit` and its card are served from a
 * cache for up to a minute; a kit switched off (by the switch, ⌘Z after switching it on, an import) must not
 * stay readable for that minute, and a page's footer link must not keep leading to a kit that is gone. So once
 * a change of `on` or `footerLink` has been saved, whatever made it, the dashboard asks the server to drop the
 * cached page, its kit and their cards (`refreshPublicPage`: `creatorPaths` names all four). Other edits of the
 * kit keep the one-minute window. Demo accounts have no public page: nothing is sent.
 */

/** What the public side of the kit depends on beyond its content: shown or not, and linked from the footer or not. */
export const kitRefreshKey = (kit: MediaKit | undefined): string => `${kit?.on === true ? "on" : "off"} ${kit?.footerLink === false ? "unlinked" : "linked"}`;

/**
 * Remembers the switch the cache was last refreshed for, starting from the page as it loaded. Each saved state
 * is passed in: a new key while everything is saved sends one refresh (`send`); an unsaved one waits for its save,
 * and the same key again sends nothing. In the demo nothing is ever sent.
 */
export function kitRefresher(initial: string, { demo, send }: { demo: boolean; send: () => void }): (saved: boolean, key: string) => boolean {
  let last = initial;
  return (saved, key) => {
    if (!saved || key === last) return false;
    last = key;
    if (demo) return false;
    send();
    return true;
  };
}

/** Mounted once in the dashboard's shell: every screen's change of the switch counts (an import, an undo on Home). */
export function useKitRefresh(): void {
  const { save, doc } = useSite();
  const key = kitRefreshKey(doc.profile.mediaKit);
  const refresher = useRef<ReturnType<typeof kitRefresher> | null>(null);
  useEffect(() => {
    refresher.current ??= kitRefresher(key, { demo: accountStore.demo, send: () => void refreshPublicPage("") });
    refresher.current(save === "saved", key);
  }, [save, key]);
}
