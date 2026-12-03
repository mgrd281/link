import "server-only";

import type { Page } from "@linkyo/blocks";
import { reachGroups } from "@linkyo/blocks/media-kit";
import type { MediaKitMetric, MediaKitPlatform } from "@linkyo/blocks/rules";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";
import {
  siBluesky,
  siFacebook,
  siGithub,
  siInstagram,
  siKick,
  siSoundcloud,
  siSpotify,
  siTelegram,
  siThreads,
  siTiktok,
  siTwitch,
  siX,
  siYoutube,
} from "simple-icons";

import { ogMediaKitCard, type KitCardFigure } from "@/features/share/og-card";

import { compactParts, figureRuns, kitDate } from "./format";

/** How many figures the card shows, at most. */
export const KIT_CARD_FIGURES = 3;

/**
 * The platforms' names as the page writes them (`platformName`, directions/shared/platforms.tsx; card.test.ts keeps
 * the two the same). Written here from the icon data alone: `platforms.tsx` imports the icon components, whose
 * client context would join the kit route's script through its card (ADR 0008).
 */
export const KIT_PLATFORM_NAMES: Readonly<Record<MediaKitPlatform, string>> = {
  instagram: siInstagram.title,
  tiktok: siTiktok.title,
  youtube: siYoutube.title,
  twitch: siTwitch.title,
  kick: siKick.title,
  x: siX.title,
  threads: siThreads.title,
  bluesky: siBluesky.title,
  facebook: siFacebook.title,
  linkedin: "LinkedIn",
  spotify: siSpotify.title,
  soundcloud: siSoundcloud.title,
  telegram: siTelegram.title,
  github: siGithub.title,
};

/**
 * The figures a media kit's card shows (ADR 0095): the first three accounts with a number, in the order the kit
 * shows them (the creator's own first, then each group as it first appears: `reachGroups`), each written exactly as
 * the kit writes it ("83.1K", "83,1 Tsd.", "83.1 ألف"). An account that is not the creator's own names its group, so
 * a brand's followers are never read as the creator's. A total is never added up: Linkyo computes no figure.
 */
export function kitCardFigures(page: Pick<Page, "profile">, words: { thousands: string; metric: (metric: MediaKitMetric) => string }): KitCardFigure[] {
  const { profile } = page;
  return reachGroups(profile.mediaKit, profile.displayName, "public")
    .flatMap((group) => group.items)
    .flatMap((account) =>
      account.value === undefined
        ? []
        : [{ runs: figureRuns(compactParts(account.value, profile.locale, words.thousands)), platform: KIT_PLATFORM_NAMES[account.platform], group: account.group ?? null, metric: words.metric(account.metric) }],
    )
    .slice(0, KIT_CARD_FIGURES);
}

/**
 * A media kit's link preview card, in the page's language (`./og-card.tsx` draws it): the kicker dated as the kit's
 * own ("Media kit · As of November 2026": the reach's date, else the page's last change), the name, the role line, the
 * figures and the kit's address. Server only; the routes call it after their own guards (found, not paused, kit on).
 */
export async function kitCard({ page, theme, address, updatedAt, badge }: { page: Page; theme: ResolvedCreatorTheme; address: string; updatedAt?: string | undefined; badge?: string | undefined }) {
  const { locale } = page.profile;
  const t = await getTranslations({ locale, namespace: "mediaKit" });
  const asOf = page.profile.mediaKit?.reachAsOf ?? updatedAt;
  const date = asOf ? kitDate(asOf, locale, "monthYear") : null;
  const figures = kitCardFigures(page, { thousands: t("units.thousands"), metric: (metric) => t(`metric.${metric}`) });
  return ogMediaKitCard({ page, theme, address, kicker: date ? t("kicker", { date }) : t("label"), figures, badge });
}
