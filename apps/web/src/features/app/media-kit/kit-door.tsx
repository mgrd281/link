"use client";

import type { MediaKit } from "@linkyo/blocks";
import { isKitOn, kitStale } from "@linkyo/blocks/rules";
import { mediaKitIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { accountStore } from "@/features/account/store";
import { kitDate } from "@/features/media-kit/dates";
import type { Locale } from "@/i18n/routing";
import { kitAddress } from "@/lib/page-url";

import { ListRow } from "../list";
import { MEDIA_KIT_HREF } from "../routes";
import { useSite } from "../site-context";

/** The kit has been started: anything in it at all (a handed-over kit, numbers, a switch). */
export const kitStarted = (kit: MediaKit | undefined): boolean => kit !== undefined && Object.keys(kit).length > 0;

/**
 * The door to the media kit's editor (ADR 0095) from Home and from Settings › Your page, the ways in on phones
 * (where there is no rail). Its value says whether brands can open the kit ("Public": switched on and the page not
 * paused, `isKitOn`; "On" in the demo, which has no public page, and on a paused page; or "Off"). On Home it also says
 * what to do or where the kit is: numbers older than 90 days ask to be updated, a public kit names its address. A kit
 * the team hid is known only to the editor (`my_moderation()`, asked there, not on every Home visit). Settings gives
 * the row a `className` that hides it on laptops, where the rail leads to the editor.
 */
export function KitDoor({ place, className = "" }: { place: "home" | "settings"; className?: string }) {
  const t = useTranslations("app");
  const locale = useLocale() as Locale;
  const { doc, account } = useSite();
  const kit = doc.profile.mediaKit;
  const on = kit?.on === true;
  const real = !accountStore.demo;
  const open = real && isKitOn(doc.profile);
  const state = on ? t(open ? "mediaKit.status.public" : "mediaKit.status.on") : t("mediaKit.status.off");
  if (place === "settings") return <ListRow icon={mediaKitIcon} title={t("nav.mediaKit")} value={state} href={MEDIA_KIT_HREF} className={className} />;
  const staleDate = kitStale(kit) && kit?.reachAsOf ? kitDate(kit.reachAsOf, locale, "long") : null;
  const address = open && !staleDate;
  return (
    <ListRow
      className={className}
      icon={mediaKitIcon}
      title={t("nav.mediaKit")}
      value={state}
      subtitle={staleDate ? t("mediaKit.status.stale", { date: staleDate }) : address ? kitAddress(account.username) : undefined}
      {...(address ? { subtitleDir: "ltr" as const } : {})}
      subtitleWrap={Boolean(staleDate) || address}
      href={MEDIA_KIT_HREF}
    />
  );
}
