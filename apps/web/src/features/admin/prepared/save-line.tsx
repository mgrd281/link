"use client";

import { Button, Icon, icons, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useSite } from "@/features/app/site-context";

import { readWhole, saver, typeOn, useSaveState, watchPage } from "./store";

/**
 * Hands over what the editor still holds back, whenever its page is about to be read anew or the tab to be closed, and
 * says while a sheet is open: no newer version slips in under it.
 */
export function HeldBack({ slug }: { slug: string }) {
  const { flush, drafting } = useSite();
  useEffect(() => watchPage(slug, flush), [slug, flush]);
  useEffect(() => (drafting ? typeOn(slug) : undefined), [slug, drafting]);
  return null;
}

/** "Gespeichert", at the end of the editor's status row. */
export function SaveLine({ slug }: { slug: string }) {
  const t = useTranslations("admin.creator.save");
  const { state } = useSaveState(slug);
  return (
    <span className="grid">
      {/* Holds the room of the longer word, so the row never changes its lines while somebody types. */}
      <span aria-hidden className="invisible col-start-1 row-start-1">
        {t("saving")}
      </span>
      <span role="status" className="col-start-1 row-start-1">
        {state === "saving" ? t("saving") : state === "saved" ? t("saved") : null}
      </span>
    </span>
  );
}

const BOX = "mx-auto flex max-w-content flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 text-small md:px-8";

/** Below the editor's header row, in the bar that stays: why the last change is not stored and what helps, or that it took the approval away. */
export function SaveNotice({ slug }: { slug: string }) {
  const t = useTranslations("admin.creator");
  const { state, draftAgain } = useSaveState(slug);
  /** The button is at work: the line stays until there is an answer. */
  const [trying, setTrying] = useState<"failed" | "conflict" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** The focus is on the button. When the button goes, no blur comes for it. */
  const focused = useRef(false);
  const problem = state === "saved" || state === "saving" ? trying : state;
  if (trying !== null && (state === "saved" || (trying === "failed" && state !== "saving"))) setTrying(null);
  // The line goes with its button: the focus stays on the page instead of getting lost.
  useLayoutEffect(() => {
    if (!focused.current || box.current?.contains(document.activeElement)) return;
    focused.current = false;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [problem]);

  const retry = () => {
    setTrying("failed");
    saver.retry(slug);
  };
  const newest = async () => {
    setTrying("conflict");
    if ((await readWhole(slug)) === "failed") toast({ title: t("publish.errors.failed"), tone: "danger" });
    setTrying(null);
  };

  if (problem) {
    return (
      <div ref={box} role="alert" data-save-problem={problem} className={BOX}>
        {/* One piece: on a phone the sign stays beside its words, and only the button goes below them. */}
        <span className="flex min-w-0 items-center gap-2">
          <Icon icon={icons.error} size="sm" className="shrink-0 text-danger-strong" />
          <span className="min-w-0">{problem === "forbidden" ? t("readOnly") : t(`save.${problem}`)}</span>
        </span>
        {problem === "tooLarge" ? null : (
          <Button
            variant="secondary"
            loading={trying !== null}
            onFocus={() => {
              focused.current = true;
            }}
            onBlur={() => {
              focused.current = false;
            }}
            onClick={() => (problem === "failed" ? retry() : void newest())}
          >
            {problem === "failed" ? t("save.retry") : t("save.newest")}
          </Button>
        )}
      </div>
    );
  }
  // Always there, so that what appears in it is read out.
  return (
    <div role="status">
      {draftAgain ? (
        <div data-draft-again className={BOX}>
          <span className="flex min-w-0 items-center gap-2">
            <Icon icon={icons.info} size="sm" className="shrink-0 text-fg-secondary" />
            <span className="min-w-0">{t("save.draftAgain")}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
