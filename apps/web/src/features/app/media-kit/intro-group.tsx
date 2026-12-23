"use client";

import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { Button, cn, Icon, Switch } from "@linkyo/ui";
import { ChevronDown, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { languageName } from "@/features/media-kit/format";
import { LANGUAGE_CODES } from "@/features/media-kit/languages";
import type { Locale } from "@/i18n/routing";
import { haptic } from "@/lib/haptics";

import { ChipsInput } from "../chips-input";
import { TextAreaInput } from "../form";
import { FieldGroup } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import type { KitFocus } from "./kit-preview";
import { useKitChange } from "./status-panel";

/**
 * The languages the creator makes their work in (four at most), as chips named in the dashboard's language, and a
 * list of every ISO 639-1 language to choose one from, added with "Add language": never on the list's own change,
 * which arrow keys and type-ahead fire on a closed list on Windows, Linux and ChromeOS (choosing must not act, WCAG
 * G80/F37). The list stays (disabled at four), so its label always names it; focus returns as in `ChipsInput` (to the
 * list after an addition, to the next chip's ✕ after a removal). Each change is one undo step.
 */
function LanguagesField({ values, onValues, onFocus }: { values: readonly string[]; onValues: (values: string[]) => void; onFocus: () => void }) {
  const t = useTranslations("app.mediaKit.languages");
  const tChips = useTranslations("app.portfolio");
  const locale = useLocale() as Locale;
  const id = useId();
  const [picked, setPicked] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where focus goes once the stored languages have changed: a chip's ✕ by its place, or -1 for the list.
  const refocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = refocus.current;
    refocus.current = null;
    if (index === null) return;
    (list.current?.children[index]?.querySelector<HTMLElement>("button") ?? select.current)?.focus();
  }, [values]);
  const options = useMemo(() => {
    const collator = new Intl.Collator(locale);
    return LANGUAGE_CODES.map((code) => ({ code, name: languageName(code, locale) })).sort((a, b) => collator.compare(a.name, b.name));
  }, [locale]);
  const full = values.length >= MEDIA_KIT_LIMITS.languages;
  const add = () => {
    if (picked === "" || values.includes(picked)) return;
    const next = [...values, picked];
    setPicked("");
    // The fourth disables the list and its button: focus goes to the new chip's ✕ instead.
    refocus.current = next.length >= MEDIA_KIT_LIMITS.languages ? next.length - 1 : -1;
    onValues(next);
  };
  const remove = (index: number) => {
    refocus.current = Math.min(index, values.length - 2);
    onValues(values.filter((_, at) => at !== index));
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-2">
        <label htmlFor={id} className="text-small font-medium text-fg">
          {t("label")}
        </label>
        {/* The system's own list, framed like a field. */}
        <div className="relative grid">
          <select
            ref={select}
            id={id}
            value={picked}
            disabled={full}
            onFocus={onFocus}
            onChange={(event) => setPicked(event.target.value)}
            aria-describedby={`${id}-hint`}
            className={cn(
              "h-control-lg min-w-0 appearance-none rounded-md border border-line-input bg-surface-elevated ps-4 pe-10 text-body outline-none transition-[border-color,background-color] duration-micro ease-standard hover:border-fg-tertiary focus-visible:border-focus focus-visible:focus-field disabled:cursor-not-allowed disabled:opacity-disabled lg:pointer-fine:h-control-md lg:pointer-fine:ps-3",
              picked === "" ? "text-fg-secondary" : "text-fg",
            )}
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
        <p id={`${id}-hint`} className="text-small font-regular text-fg-secondary">
          {t("hint")}
        </p>
      </div>
      <Button type="button" size="lg" icon={Plus} disabled={full || picked === ""} onClick={add} className="justify-self-start">
        {t("add")}
      </Button>
      {values.length > 0 ? (
        <ul ref={list} aria-label={t("label")} className="flex flex-wrap gap-2">
          {values.map((code, index) => {
            const name = languageName(code, locale);
            return (
              <li key={code} className="flex min-w-0 max-w-full items-center rounded-full border border-line-strong bg-surface ps-3">
                <span className="min-w-0 truncate text-small font-medium">{name}</span>
                <button
                  type="button"
                  aria-label={tChips("removeChip", { label: name })}
                  onClick={() => remove(index)}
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
 * A switch at the foot of a field group: a hairline above it and the words of a list row (body and small), not a
 * framed box inside the group's own frame.
 */
function FootSwitch({ label, description, checked, onChecked }: { label: string; description: string; checked: boolean; onChecked: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start gap-4 border-t border-line pt-5">
      <label htmlFor={id} className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-body leading-snug">{label}</span>
        <span id={`${id}-description`} className="text-small text-pretty text-fg-secondary">
          {description}
        </span>
      </label>
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        checked={checked}
        onCheckedChange={(value) => {
          haptic();
          onChecked(value);
        }}
      />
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
      <TextAreaInput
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
      {stats.length > 0 ? <FootSwitch label={t("intro.headline")} description={t("intro.headlineHint")} checked={kit.headline !== false} onChecked={(next) => change({ headline: next })} /> : null}
    </FieldGroup>
  );
}
