"use client";

import type { MediaKitWork } from "@linkyo/blocks";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useSite } from "../site-context";

import { KitSheet, useKitDraft } from "./kit-sheet";
import { useKitChange } from "./status-panel";
import { chosenWork, savedWork, toggleWork, workChoices, workRefKey } from "./work-choices";
import { useWorkPlace, WorkThumb } from "./work-list";

/**
 * "Choose from my page" (ADR 0095): every piece of the page the kit can show as a tile (videos, each short, projects,
 * cards with a picture), each a checkbox. Chosen ones carry their place in the kit (1, 2, 3 …: the order they were
 * chosen in), eight at most; once eight are chosen the others wait. The kit beside it follows; saving is one undo
 * step, and keeps the references whose block is switched off for now.
 */
export function WorkSheet({ onDone }: { onDone: () => void }) {
  const t = useTranslations("app.mediaKit.work");
  const { doc } = useSite();
  const { change } = useKitChange();
  const place = useWorkPlace();
  const choices = workChoices(doc);
  const [chosen, setChosen] = useState<MediaKitWork[]>(() => chosenWork(doc).map((choice) => choice.ref));
  const [initial] = useState(chosen);
  const full = chosen.length >= MEDIA_KIT_LIMITS.work;
  const dirty = JSON.stringify(chosen) !== JSON.stringify(initial);
  useKitDraft({ work: chosen });

  // Nothing changed: nothing written (no step in the history). A reference the sheet could not offer (its block
  // switched off for now) stays after the ticked ones.
  const onSave = () => {
    if (dirty) change({ work: savedWork(doc, chosen) });
    onDone();
  };

  return (
    <KitSheet title={t("choose")} description={t("hint")} form="work" dirty={dirty} errorCount={0} onSave={onSave} onDone={onDone}>
      {choices.length === 0 ? (
        <p className="text-small font-regular text-fg-secondary">{t("none")}</p>
      ) : (
        <div className="grid gap-3">
          <p aria-live="polite" className="text-small font-semibold text-fg-secondary tabular-nums">
            {t("chosen", { count: chosen.length })}
          </p>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
          <ul role="list" className="grid overflow-hidden rounded-lg border border-line bg-surface">
            {choices.map(({ ref, item }) => {
              const key = workRefKey(ref);
              const position = chosen.findIndex((candidate) => workRefKey(candidate) === key);
              const checked = position >= 0;
              const waiting = full && !checked;
              return (
                <li key={key} className="relative not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line">
                  <label
                    data-kit-work-choice={key}
                    className={cn(
                      "flex min-h-control-lg items-center gap-4 px-4 py-2 transition-colors duration-micro has-[:focus-visible]:focus-field lg:pointer-fine:min-h-touch-target",
                      waiting ? "cursor-not-allowed opacity-secondary" : "cursor-pointer hover:bg-hover active:bg-pressed",
                    )}
                  >
                    <input type="checkbox" className="peer sr-only" checked={checked} disabled={waiting} onChange={() => setChosen((current) => toggleWork(current, ref))} />
                    <WorkThumb item={item} />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="truncate text-body leading-snug">
                        <bdi dir="auto">{item.title}</bdi>
                      </span>
                      <span className="truncate text-small font-regular text-fg-secondary">{place(item)}</span>
                    </span>
                    {/* The box: empty (framed at 3:1, as the review's checkboxes), or the tile's place in the kit. It is drawn
                        for the eye; the checkbox carries the state, and the line after it the place, for assistive tech. */}
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full border text-caption font-semibold tabular-nums transition-colors duration-micro motion-reduce:transition-none",
                        checked ? "border-primary bg-primary text-primary-fg" : "border-line-input bg-surface",
                      )}
                    >
                      {checked ? String(position + 1) : null}
                    </span>
                    {/* The end of the checkbox's name: "Session 1, YouTube, No. 1 in the media kit". */}
                    {checked ? <span className="sr-only">{t("placeInKit", { position: position + 1 })}</span> : null}
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </KitSheet>
  );
}
