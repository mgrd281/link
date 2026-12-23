"use client";

import { craftedIcon, icons, thanksIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { accountStore } from "@/features/account/store";

import type { HomeRequest } from "../bookings/lapsing";
import { handOffFocus, usePublishedDate, usePublishing } from "../publishing/publishing-context";
import { usePublishBlock } from "../publishing/save-block";
import { useSite } from "../site-context";
import { Notice } from "./notice";
import type { WaitingProposal } from "./use-waiting-proposal";

/*
 * What Home says before the next step, one at a time (`homeNotice` decides which). Each is a component of its own, so
 * its words are asked for only while it shows: the booking words reach the browser only with bookings on.
 */

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * A proposal from our team is waiting (real accounts with the page service). What it says about who made it follows how
 * it was made (a page with AI content says so, with Sparkles; one designed by the team says that, with a pen), never the
 * package that was bought.
 */
export function ProposalNotice({ proposal }: { proposal: WaitingProposal }) {
  const t = useTranslations("app.home.proposal");
  return <Notice kind="proposal" icon={proposal.aiAssisted ? icons.ai : craftedIcon} title={t("title")} text={t(proposal.aiAssisted ? "bodyAi" : "bodyTeam")} href={`/app/proposals/${proposal.id}`} />;
}

/** A booking request that lapses within two hours: by when to answer, and whose it is. */
export function RequestNotice({ request }: { request: HomeRequest }) {
  const t = useTranslations("app.bookings.home.lapse");
  return (
    <Notice
      kind="request"
      icon={icons.booking}
      title={t.rich("title", { time: request.time, bdi })}
      text={request.name ? t.rich("body", { name: request.name, bdi }) : t("bodyNoName")}
      href={`/app/bookings?booking=${encodeURIComponent(request.id)}`}
    />
  );
}

/** A page our team prepared and handed over, until its owner has looked or closed the notice. */
export function PreparedNotice() {
  const t = useTranslations("app.home");
  return (
    <Notice
      kind="prepared"
      icon={thanksIcon}
      title={t("preparedTitle")}
      text={t("preparedBody")}
      href="/app/preview"
      onDismiss={{
        label: t("preparedDismiss"),
        run: () => accountStore.updateSite((current) => ({ ...current, prepared: { at: current.prepared?.at ?? new Date().toISOString(), seen: true } })),
      }}
    />
  );
}

/**
 * Changes visitors do not see yet (manual publishing, ADR 0098): opens the publish sheet, which has the preview and
 * "Veröffentlichen". While nothing can be published (`usePublishBlock`) it says why in place of the date, and on a
 * paused page that visitors see none.
 */
export function ChangesNotice() {
  const t = useTranslations("app.publishing");
  const tSave = useTranslations("app.save");
  const publishing = usePublishing();
  const block = usePublishBlock();
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  const paused = useSite().doc.profile.visibility?.paused;
  return (
    <Notice
      kind="changes"
      icon={icons.upload}
      title={t("notice.title")}
      text={block ? <span className={block === "unsavedLegal" ? undefined : "text-danger-strong"}>{tSave(block)}</span> : paused ? t("notice.paused") : t("panel.body", { date })}
      onOpen={publishing?.openSheet}
      buttonRef={handOffFocus}
      busy={publishing?.busy ? t("busy") : undefined}
      blocked={block !== null}
    />
  );
}
