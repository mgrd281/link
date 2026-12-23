"use client";

import { Button, ConfirmDialog, icons, Sheet } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef } from "react";

import { useSignedIn } from "@/features/account/store";
import { diffCount, releaseDiff } from "@/features/publishing/diff";
import { haptic } from "@/lib/haptics";
import { bookingsEnabled } from "@/lib/flags";

import { ListGroup, ListRow } from "../list";
import { usePublishActions } from "./actions";
import { previewSearch } from "./preview-view";
import { publishReturnTarget, useDiscardQuestion, usePublishedDate, usePublishing } from "./publishing-context";

/** "View my page" itself (`/<locale>/app/preview`): Next's own path, as the provider reads it. */
const onPreview = (pathname: string | null) => pathname !== null && /\/app\/preview\/?$/.test(pathname);

/**
 * "Änderungen veröffentlichen" (ADR 0098): what a publish changes for visitors, a note on what always applies at
 * once, the private preview, the way back ("Änderungen verwerfen", after a question) and the confirm. Loaded only
 * through publish-sheet-lazy.tsx, with the diff (features/publishing/diff.ts), so the dashboard's first load
 * carries neither.
 *
 * Black and grey wherever it opens (`console`): also on "View my page", which has no dashboard frame. On phones it
 * takes the full height with the short confirm in the navigation row; from `lg` it stands beside the content. When
 * the button that opened it is gone (the changes were published or discarded), focus goes to the strip's checked
 * segment on "View my page", or to the screen's title.
 *
 * "Vorschau ansehen" closes the sheet: elsewhere by going to "View my page" (the provider closes the sheet when the
 * path changes), on "View my page" itself by closing it and showing the changes ("Mit Änderungen"). With nothing left
 * to publish (another tab or device published meanwhile) the confirm and the discard are `aria-disabled`.
 */
export function PublishSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("app.publishing");
  const tEdit = useTranslations("app.edit");
  const publishing = usePublishing();
  const question = useDiscardQuestion();
  const actions = usePublishActions();
  const { site } = useSignedIn();
  const release = site.release;
  const diff = useMemo(() => (release ? releaseDiff(release, site.page, site.theme) : null), [release, site.page, site.theme]);
  // Another tab or device published meanwhile: nothing is left, and the confirm has nothing to do.
  const nothing = diff === null || diffCount(diff) === 0;
  const busy = publishing?.busy ?? false;
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  const busyId = useId();
  const pathname = usePathname();

  const confirm = () => {
    if (busy || nothing) return;
    void actions?.publish();
  };
  const discard = () => {
    if (!busy && !nothing) publishing?.discard();
  };
  const close = () => onOpenChange(false);
  // Already on "View my page": its strip shows the changes, and the sheet gets out of the way.
  const showChanges = () => {
    window.history.replaceState(null, "", `${window.location.pathname}${previewSearch("changes")}`);
    close();
  };

  // Enter confirms. The sheet has no field: it takes focus itself when it opens, so Enter on the sheet publishes; a
  // focused button or link keeps its own Enter.
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || event.repeat) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.getAttribute("role") !== "dialog" || !target.querySelector("[data-publish-sheet]")) return;
      event.preventDefault();
      confirmRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const rows: { key: string; icon: LucideIcon; title: string }[] = diff
    ? [
        ...(diff.added > 0 ? [{ key: "added", icon: icons.add, title: t("sheet.added", { count: diff.added }) }] : []),
        ...(diff.changed > 0 ? [{ key: "changed", icon: icons.edit, title: t("sheet.changed", { count: diff.changed }) }] : []),
        ...(diff.removed > 0 ? [{ key: "removed", icon: icons.delete, title: t("sheet.removed", { count: diff.removed }) }] : []),
        ...(diff.moved ? [{ key: "moved", icon: icons.reorder, title: t("sheet.moved") }] : []),
        ...(diff.profile ? [{ key: "profile", icon: icons.account, title: t("sheet.profile") }] : []),
        ...(diff.theme ? [{ key: "theme", icon: icons.design, title: t("sheet.theme") }] : []),
      ]
    : [];
  const blocked = busy || nothing;

  return (
    <>
      <Sheet onDragClose={haptic}
        console
        open={open}
        onOpenChange={onOpenChange}
        title={t("sheet.title")}
        description={t(site.page.profile.visibility?.paused ? "sheet.descriptionPaused" : "sheet.description")}
        closeLabel={tEdit("close")}
        detent="large"
        returnFocus={publishReturnTarget}
        confirm={{ label: t("sheet.confirm"), onConfirm: confirm, busy, disabled: nothing }}
        titleRow
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            <Button variant="destructive" className="me-auto" aria-disabled={blocked ? true : undefined} onClick={discard}>
              {t("sheet.discard")}
            </Button>
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} aria-disabled={blocked ? true : undefined} aria-describedby={busy ? busyId : undefined} onClick={confirm}>
              {t("sheet.confirm")}
            </Button>
          </>
        }
      >
        <div data-publish-sheet className="grid grid-cols-1 gap-6">
          <ListGroup title={t("sheet.what")} footer={t(bookingsEnabled ? "sheet.alwaysBookings" : "sheet.always")}>
            {nothing ? <ListRow title={t("sheet.none")} /> : rows.map((row) => <ListRow key={row.key} icon={row.icon} title={row.title} />)}
          </ListGroup>
          <ListGroup>
            {onPreview(pathname) ? (
              <ListRow icon={icons.preview} title={t("sheet.preview")} onClick={showChanges} />
            ) : (
              <ListRow icon={icons.preview} title={t("sheet.preview")} href="/app/preview" />
            )}
          </ListGroup>
          {/* Phones: the footer is the navigation row, so the way back closes the form (the KitSheet pattern). */}
          <Button variant="destructive" size="lg" block className="lg:hidden" aria-disabled={blocked ? true : undefined} onClick={discard}>
            {t("sheet.discard")}
          </Button>
          <p id={busyId} role="status" className="sr-only">
            {busy ? t("busy") : ""}
          </p>
        </div>
      </Sheet>
      <ConfirmDialog
        console
        open={question?.asking ?? false}
        onOpenChange={(next) => question?.setAsking(next)}
        title={t("discard.title")}
        description={t("discard.body", { date })}
        confirmLabel={t("discard.confirm")}
        cancelLabel={tEdit("cancel")}
        onConfirm={() => actions?.confirmDiscard()}
        initialFocus="cancel"
      />
    </>
  );
}
