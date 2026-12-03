import { isBlockActive, type Block, type BlockOf, type Page, type Profile } from "@linkyo/blocks";
import { hasImage } from "@linkyo/blocks/rules";
import type { DrawnLayout } from "@linkyo/tokens/creator";

import { desktopQrFit, desktopQrShown, type DesktopQrFit } from "@/features/creator/desktop-qr";
import type { Locale } from "@/i18n/routing";
import { desktopQrBase } from "@/lib/desktop-qr-url";

import { blockHiddenIn, pageHiddenIn, type MyModeration } from "./moderation-state";

/*
 * What the dashboard's QR codes of the owner's page hold (ADR 0101, spec §2.6). Pure on purpose: the screens pass the
 * origin they run at (`location.origin`), so the rules are tested without a browser. No code here is ever marked
 * `?src=qr`: the owner's own test scans must not add "QR-Code" visits to the page's statistics.
 */

/**
 * The code in Settings › Sichtbarkeit's preview. A real account: the page's own address (`desktopQrBase`, the
 * canonical one once the creator domain is configured, else this deployment's), unmarked. A demo account has no
 * public page and a demo build serves no `/<username>`, so its code leads to Linkyo's start page in the dashboard's
 * language: a scan never ends on "not found".
 */
export function previewQrValue({ demo, origin, username, dashboardLocale }: { demo: boolean; origin: string; username: string; dashboardLocale: Locale }): string {
  return demo ? `${origin}/${dashboardLocale}` : desktopQrBase(origin, username);
}

/** The box "View my page" draws: what its code holds, where it stands, and the language it speaks (the page's). */
export interface OwnerDesktopQr {
  value: string;
  fit: DesktopQrFit;
  pageLocale: Profile["locale"];
}

const isProject = (block: Block): block is BlockOf<"project"> => block.type === "project";

/**
 * Whether "View my page" may draw the box at all, before the team's answer: never for a demo account (no public page),
 * a paused page or a page whose owner switched the box off (`profile`, the working copy's live settings). The screen
 * asks `my_moderation()` only while this holds (`useMyModeration({ enabled })`), so a database that does not have the
 * function yet is not asked for a box that cannot show.
 */
export function ownerDesktopQrPossible({ demo, profile }: { demo: boolean; profile: Page["profile"] }): boolean {
  return !demo && profile.visibility?.paused !== true && desktopQrShown(profile);
}

/**
 * The box of "View my page" (spec §3.3), which shows the page as visitors see it, the box included, or null when
 * visitors would not see it or its code would lead to "not found":
 * - none for a demo account (no public page), a paused page, a page whose owner switched the box off (`profile`, the
 *   working copy's live settings), and while the team's answer is not in (`moderation.known`), or while the team has
 *   the page unpublished or the account suspended;
 * - with a project opened in place (`opened`, the block id the renderer opens), the project's own address and the
 *   `work` fit, as on its public page; none when `shown` has no such active project, while the team hides that block,
 *   or, with manual publishing (ADR 0098), when the page visitors see (`published`) has no active project at that
 *   address yet;
 * - otherwise the page's address, fitted to the drawn layout (`layout`, the resolved theme's) and the shown page's
 *   photo, as the public route fits it.
 * `now` is the instant the page is drawn for (scheduled projects). The value never carries `?src=qr`.
 */
export function ownerDesktopQr({
  demo,
  origin,
  username,
  profile,
  shown,
  published,
  layout,
  opened,
  moderation,
  now,
}: {
  demo: boolean;
  origin: string;
  username: string;
  profile: Page["profile"];
  shown: Page;
  published: Page | null;
  layout: DrawnLayout;
  opened: string | null;
  moderation: MyModeration;
  now: Date;
}): OwnerDesktopQr | null {
  if (!ownerDesktopQrPossible({ demo, profile })) return null;
  if (!moderation.known || pageHiddenIn(moderation.answer)) return null;
  const pageLocale = shown.profile.locale;
  if (opened === null) {
    const fit = desktopQrFit(layout, { photo: hasImage(shown.profile.hero ?? shown.profile.avatar), project: false });
    return { value: desktopQrBase(origin, username), fit, pageLocale };
  }
  const project = shown.blocks.find((block): block is BlockOf<"project"> => isProject(block) && block.id === opened && isBlockActive(block, now));
  if (!project || blockHiddenIn(moderation.answer, opened)) return null;
  if (published && !published.blocks.some((block) => isProject(block) && block.slug === project.slug && isBlockActive(block, now))) return null;
  return { value: desktopQrBase(origin, username, project.slug), fit: desktopQrFit(layout, { photo: false, project: true }), pageLocale };
}
