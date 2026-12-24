"use client";

import { Button, icons, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { isolate } from "../bidi";
import { WRAPS } from "../fits";
import { refreshLive } from "../live";
import { useAdmin } from "../session";
import type { PreparedDraft } from "../types";

/**
 * Saves the drafts of this browser for the team: they leave here once the database has them. `taken`: the links the code
 * uses; null until they are known, because no page of the team can go online under one of them.
 */
export function DeviceDrafts({ drafts, taken }: { drafts: readonly PreparedDraft[]; taken: readonly string[] | null }) {
  const t = useTranslations("admin.creators");
  const tErrors = useTranslations("admin.creator.publish.errors");
  const tCreate = useTranslations("admin.creators.create");
  const { can, me } = useAdmin();
  const [busy, setBusy] = useState(false);
  const withInvites = can("invites.manage");

  const save = async () => {
    if (busy || taken === null) return;
    setBusy(true);
    const all = drafts.length;
    try {
      // With the uploading, the copying and the block rules in a file of its own: only this press needs it.
      const { importDrafts } = await import("./import");
      const { done, full } = await importDrafts(drafts, { taken, withInvites, by: me.email });
      // The button goes with the last draft: the focus goes to what is still there.
      if (done === all) document.querySelector<HTMLElement>("#main h1")?.focus({ preventScroll: true });
      if (done === all) toast({ title: t.markup("toTeamDone", { count: done, bdi: isolate }), tone: "success" });
      else if (full) toast({ title: tCreate.markup("limit", { bdi: isolate }), tone: "danger" });
      else toast({ title: t.markup("toTeamSome", { done, all, bdi: isolate }), tone: "danger" });
    } catch {
      toast({ title: tErrors("failed"), tone: "danger" });
    } finally {
      setBusy(false);
      void refreshLive();
    }
  };

  return (
    <div className="grid grid-cols-1 justify-items-start gap-1">
      <Button icon={icons.upload} className={WRAPS.md} loading={busy} disabled={taken === null} onClick={() => void save()}>
        {t("toTeam")}
      </Button>
      {withInvites ? null : <p className="text-small text-fg-secondary">{t("toTeamNoInvites")}</p>}
    </div>
  );
}
