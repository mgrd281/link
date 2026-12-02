"use client";

import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { Icon } from "@linkyo/ui";
import { ChevronDown, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { languageName } from "@/features/media-kit/format";
import { LANGUAGE_CODES } from "@/features/media-kit/languages";
import type { Locale } from "@/i18n/routing";

import { ChipsInput } from "../chips-input";
import { SwitchRow, TextArea } from "../form";
import { FieldGroup } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import type { KitFocus } from "./kit-preview";
import { useKitChange } from "./status-panel";

/**
 * The languages the creator makes their work in (four at most), as chips named in the dashboard's language, and a
 * list of every ISO 639-1 language to add one from. Each change is one undo step.
 */
function LanguagesField({ values, onValues, onFocus }: { values: readonly string[]; onValues: (values: string[]) => void; onFocus: () => void }) {
  const t = useTranslations("app.mediaKit.languages");
  const tChips = useTranslations("app.portfolio");
  const locale = useLocale() as Locale;
  const id = useId();
  const options = useMemo(() => {
    const collator = new Intl.Collator(locale);
    return LANGUAGE_CODES.map((code) => ({ code, name: languageName(code, locale) })).sort((a, b) => collator.compare(a.name, b.name));
  }, [locale]);
  const full = values.length >= MEDIA_KIT_LIMITS.languages;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-2">
        <label htmlFor={id} className="text-small text-fg">
          {t("label")}
        </label>
        {full ? null : (
          // The system's own list, framed like a field: picking a language adds it and the list is ready for the next.
          <div className="relative grid">
            <select
              id={id}
              value=""
              onFocus={onFocus}
              onChange={(event) => {
                const code = event.target.value;
                if (code !== "" && !values.includes(code)) onValues([...values, code]);
              }}
              aria-describedby={`${id}-hint`}
              className="h-control-lg min-w-0 appearance-none rounded-md border border-line-input bg-surface-elevated ps-4 pe-10 text-body text-fg-secondary outline-none transition-[border-color,background-color] duration-micro ease-standard hover:border-fg-tertiary focus-visible:border-focus focus-visible:focus-field lg:pointer-fine:h-control-md lg:pointer-fine:ps-3"
            >
              <option value="">{t("choose")}</option>
              {options.map((option) => (
                <option key={option.code} value={option.code} disabled={values.includes(option.code)}>
                  {option.name}
                </option>
              ))}
            </select>
            <Icon icon={ChevronDown} size="sm" className="pointer-events-none absolute inset-y-0 end-3 my-auto text-fg-tertiary" />
          </div>
        )}
        <p id={`${id}-hint`} className="text-small font-regular text-fg-secondary">
          {t("hint")}
        </p>
      </div>
      {values.length > 0 ? (
        <ul aria-label={t("label")} className="flex flex-wrap gap-2">
          {values.map((code) => {
            const name = languageName(code, locale);
            return (
              <li key={code} className="flex min-w-0 max-w-full items-center rounded-full border border-line-strong bg-surface ps-3">
                <span className="min-w-0 truncate text-small font-medium">{name}</span>
                <button
                  type="button"
                  aria-label={tChips("removeChip", { label: name })}
                  onClick={() => onValues(values.filter((value) => value !== code))}
                  className="grid size-touch-target shrink-0 place-items-center rounded-full text-fg-secondary transition-colors duration-micro hover:bg-hover hover:text-fg focus-visible:focus-ring"
                >
                  <Icon icon={X} size="sm" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * How the kit introduces the creator to brands (ADR 0095): a few lines of their own (empty: the page's bio), the
 * topics they cover, the languages they make their work in, and whether the cover repeats the page's own headline
 * numbers. The text is written when the field is left and when the screen is left; topics, languages and the switch
 * at once. Each write is one undo step.
 */
export function IntroGroup({ onFocus }: { onFocus: (focus: KitFocus) => void }) {
  const t = useTranslations("app.mediaKit");
  const { doc } = useSite();
  const { kit, change } = useKitChange();
  const saved = kit.intro ?? "";
  const [intro, setIntro] = useState(saved);
  // An undo, a redo or a change from another device brings another text: the field follows it.
  const [shown, setShown] = useState(saved);
  if (shown !== saved) {
    setShown(saved);
    setIntro(saved);
  }
  const commit = (text: string = intro) => change({ intro: text.trim() || undefined });
  // Leaving the screen with the field still focused writes it too.
  const typed = useRef(intro);
  const write = useRef(commit);
  useEffect(() => {
    typed.current = intro;
    write.current = commit;
  });
  useEffect(() => () => write.current(typed.current), []);
  const focus = () => onFocus({ section: null });
  const stats = doc.profile.stats ?? [];

  return (
    <FieldGroup title={t("sections.intro")} titleId={NAV_ANCHORS.kitIntro}>
      <TextArea
        label={t("intro.label")}
        hint={t("intro.hint")}
        value={intro}
        onValue={setIntro}
        max={MEDIA_KIT_LIMITS.intro}
        count
        rows={3}
        placeholder={doc.profile.bio || undefined}
        onFocus={focus}
        onBlur={() => commit()}
      />
      <ChipsInput label={t("topics.label")} hint={t("topics.hint")} values={kit.topics ?? []} onValues={(topics) => change({ topics })} max={MEDIA_KIT_LIMITS.topics} maxLength={MEDIA_KIT_LIMITS.topic} />
      <LanguagesField values={kit.languages ?? []} onValues={(languages) => change({ languages })} onFocus={focus} />
      {stats.length > 0 ? <SwitchRow label={t("intro.headline")} description={t("intro.headlineHint")} checked={kit.headline !== false} onChecked={(next) => change({ headline: next })} /> : null}
    </FieldGroup>
  );
}
