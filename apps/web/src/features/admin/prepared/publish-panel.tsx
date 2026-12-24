"use client";

import { Button, ConfirmDialog, icons, Segmented, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Panel } from "@/features/app/plain-screen";
import { useSite } from "@/features/app/site-context";
import { touchSegmented } from "@/lib/touch";

import { bdi } from "../bidi";
import { EmailText } from "../email-text";
import { WRAPS } from "../fits";
import { date } from "../format";
import { STEP_UP_CANCELLED } from "../mfa/step-up";
import { focusIfLost } from "../pager";
import { useAdmin } from "../session";
import { StatusBadge } from "../status-badge";
import type { PreparedDraft } from "../types";
import { usePageActions, type Outcome } from "./actions";
import { Locked } from "./locked";

const HEADING = "publish-title";
/** The refusals with a sentence of their own (`errors`); `notReady` has the one that stands below the button. */
const REASONS = ["conflict", "usernameTaken", "pictures", "builtIn", "notReady"] as const;
type Why = (typeof REASONS)[number] | "failed";

/** Approval and publishing of a page of the team: one press, and the page is online for everybody who has its link. */
export function TeamPublishPanel({ draft, server }: { draft: PreparedDraft; server: NonNullable<PreparedDraft["server"]> }) {
  const t = useTranslations("admin.creator.publish");
  const tDelete = useTranslations("admin.creator.delete");
  const tStatus = useTranslations("admin.status");
  const locale = useLocale();
  const { db, can } = useAdmin();
  const actions = usePageActions();
  const { flush } = useSite();
  const hint = useId();
  const [busy, setBusy] = useState<"publish" | "offline" | null>(null);
  /** The status just chosen, until the database has it. */
  const [wanted, setWanted] = useState<PreparedDraft["status"] | null>(null);
  const [refusal, setRefusal] = useState<Why | null>(null);
  const [asking, setAsking] = useState(false);

  const allowed = can("pages.publish");
  const { online, changed } = server;
  const current = online !== null && !changed;
  const status = wanted ?? draft.status;
  const member = online?.by ? (db.members.find(({ email }) => email === online.by)?.name ?? online.by) : null;

  /** With what was typed until now, and nothing that comes after the press. What is not stored is said by the save line. */
  const run = async (act: () => Promise<Outcome>): Promise<boolean> => {
    setRefusal(null);
    flush();
    const outcome = await act();
    if (outcome === true) return true;
    if (outcome !== STEP_UP_CANCELLED && outcome !== "unsaved") setRefusal(REASONS.find((why) => why === outcome) ?? "failed");
    return false;
  };
  const decide = async (next: PreparedDraft["status"]) => {
    if (wanted !== null || busy !== null) return;
    setWanted(next);
    await run(() => actions.status(draft.slug, next));
    setWanted(null);
  };
  /** Pressed right after "Bereit", it waits for that: the actions of a page run one after the other. */
  const turn = async (what: NonNullable<typeof busy>) => {
    if (busy !== null) return;
    setBusy(what);
    const done = await run(() => (what === "publish" ? actions.publish(draft.slug) : actions.unpublish(draft.slug)));
    setBusy(null);
    if (!done) return;
    toast({ title: t(what === "publish" ? "done" : "offlineDone"), tone: "success" });
    focusIfLost(HEADING);
  };

  return (
    <Panel title={t("title")} id={HEADING}>
      {online ? (
        <p className="text-small wrap-anywhere">
          <EmailText>{member === null ? t.rich("onlineUnknown", { date: date(online.at, locale), bdi }) : t.rich("online", { date: date(online.at, locale), member, bdi })}</EmailText>
        </p>
      ) : null}
      {!allowed ? (
        <div className="flex items-center gap-2">
          <StatusBadge status={current ? "published" : draft.status} />
        </div>
      ) : current ? null : (
        <Segmented
          label={t("status")}
          value={status}
          onValueChange={(next) => void decide(next)}
          options={(["draft", "ready"] as const).map((value) => ({ value, label: tStatus(value) }))}
          className={touchSegmented}
        />
      )}
      <p className="text-small text-fg-secondary">{current ? t("current") : online ? t("pending") : status === "ready" ? t("readyBody") : t("draftBody")}</p>
      {allowed ? (
        <div className="grid grid-cols-1 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {current ? null : (
              <Button
                variant="primary"
                icon={icons.upload}
                className={WRAPS.md}
                loading={busy === "publish"}
                disabled={status !== "ready" && busy !== "publish"}
                aria-describedby={status === "ready" ? undefined : hint}
                onClick={() => void turn("publish")}
              >
                {online ? t("again") : t("now")}
              </Button>
            )}
            {online ? (
              <Button variant="secondary" className={WRAPS.md} loading={busy === "offline"} onClick={() => setAsking(true)}>
                {t("offline")}
              </Button>
            ) : null}
          </div>
          {current || status === "ready" ? null : (
            <p id={hint} className="text-caption text-fg-tertiary">
              {t("readyFirst")}
            </p>
          )}
          {refusal ? (
            <p role="alert" className="text-small text-danger-strong">
              {refusal === "notReady" ? t("readyFirst") : t.rich(`errors.${refusal}`, { bdi })}
            </p>
          ) : null}
        </div>
      ) : (
        <Locked>{t("locked")}</Locked>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("offlineTitle")}
        description={t("offlineBody")}
        confirmLabel={t("offline")}
        cancelLabel={tDelete("cancel")}
        onConfirm={() => void turn("offline")}
      />
    </Panel>
  );
}
