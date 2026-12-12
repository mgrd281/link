"use client";

import {
  addedLanguages,
  PAGE_LANGUAGES,
  pageLanguages,
  translationOf,
  translationProgress,
  withLanguage,
  withoutLanguage,
  type PageLanguage,
  type TranslatableText,
  type Translations,
} from "@linkyo/blocks/translations";
import { Button, cn, ConfirmDialog, Icon, icons, IconButton, Segmented, toast } from "@linkyo/ui";
import { Languages, Plus, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";

import { needsPro, refreshQuota, useAiQuota } from "@/features/ai/quota";
import { Link } from "@/i18n/navigation";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";

import { FieldGroup, ListGroup, ListRow } from "../list";
import { ProgressBar } from "../progress-bar";
import { TAB_HREF } from "../routes";
import { Panel, Screen, UndoRedo } from "../screen";
import { useSite } from "../site-context";

import { askTranslation } from "./api";
import { LanguagePreviewAside, LanguagePreviewButton, type CreatorMessages } from "./language-preview";
import { committed, fieldWord, languageStatus, sampleSuggestions, textGroups, textId, textsToAsk, withTaken, type TextGroup } from "./texts";
import { TranslationField } from "./translation-field";

/** The editor's heading: focused when a language is added, so keyboard and screen reader users land on its texts. */
const EDITOR_HEADING = "languages-editor";
const LIST_HEADING = "languages-list";

interface Suggestions {
  language: PageLanguage;
  items: ReadonlyMap<string, string>;
  /** The demo's sample (the originals, copied): no AI was asked. */
  sample: boolean;
}

const focusSoon = (id: string) => window.requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: false }));

/**
 * The Languages screen (ADR 0124): the page's main language and the ones added to it, each with how much is
 * translated; adding and removing one (behind a confirmation, with Undo); every text of the page beside its
 * original, grouped by block, each field one step in the history; an AI suggestion for the empty ones that the owner
 * checks before anything is kept; and the page beside it in either language. Its own route, loaded on its own: the
 * dashboard's first load carries none of it.
 */
export function LanguagesScreen({ creatorMessages }: { creatorMessages: CreatorMessages }) {
  const t = useTranslations("app.languages");
  const tApp = useTranslations("app");
  const { doc, dispatch, latest, account } = useSite();
  const main = doc.profile.locale;
  const added = addedLanguages(doc.profile);
  const [chosen, setChosen] = useState<PageLanguage | null>(null);
  const language = chosen !== null && added.includes(chosen) ? chosen : (added[0] ?? null);
  const [shownChoice, setShownChoice] = useState<PageLanguage | null>(null);
  const shown = shownChoice !== null && (shownChoice === main || added.includes(shownChoice)) ? shownChoice : (language ?? main);
  const [removing, setRemoving] = useState<PageLanguage | null>(null);
  const name = (code: PageLanguage) => t(`names.${code}`);

  const write = (translations: Translations | undefined) => dispatch({ type: "profile", patch: { translations } });
  const undoToast = (title: string, before: ReturnType<typeof latest>) =>
    toast({ title, undoable: { before, latestOnly: true }, action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) } });

  const add = (code: PageLanguage) => {
    const before = latest();
    write(withLanguage(before.profile, code));
    setChosen(code);
    setShownChoice(code);
    undoToast(t("added", { language: name(code) }), before);
    focusSoon(EDITOR_HEADING);
  };

  const remove = () => {
    if (removing === null) return;
    const before = latest();
    write(withoutLanguage(before.profile, removing));
    undoToast(t("removeDialog.done", { language: name(removing) }), before);
    setRemoving(null);
    focusSoon(LIST_HEADING);
  };

  // A page with no text of its own yet (a new account that skipped the welcome flow) has nothing to translate: one
  // clear way on instead of "0 of 0", a bar with nothing to fill and an AI that would have nothing to do.
  const hasTexts = textGroups(doc).length > 0;
  const languages = [main, ...added];
  const preview = { languages, shown, onShown: setShownChoice, messages: creatorMessages };
  const missing = PAGE_LANGUAGES.filter((code) => code !== main && !added.includes(code));
  const removingCount = removing ? translationProgress(doc, removing).done : 0;

  return (
    <Screen
      title={tApp("nav.languages")}
      lead={t("lead")}
      grow
      previewAside={<LanguagePreviewAside {...preview} />}
      actions={
        <>
          <UndoRedo />
          <LanguagePreviewButton className="desk:hidden" {...preview} />
        </>
      }
    >
      <ListGroup title={t("list.title")} titleId={LIST_HEADING} footer={t("list.footer")}>
        <ListRow icon={Languages} title={name(main)} subtitle={pageAddress(account.username)} subtitleDir="ltr" value={t("list.main")} />
        {added.map((code) => {
          const { done, total } = translationProgress(doc, code);
          return (
            <ListRow
              key={code}
              icon={Languages}
              title={name(code)}
              subtitle={t(`list.${languageStatus({ done, total })}`, { done, total })}
              subtitleWrap
              accessory={<IconButton icon={icons.delete} label={t("list.remove", { language: name(code) })} onClick={() => setRemoving(code)} />}
            />
          );
        })}
        {missing.map((code) => (
          <ListRow key={code} icon={Plus} title={t("list.add", { language: name(code) })} onClick={() => add(code)} accessory="none" />
        ))}
      </ListGroup>

      {!hasTexts ? (
        <NoTexts />
      ) : language === null ? (
        <Panel>
          <p className="text-small font-regular text-pretty text-fg-secondary">{t("editor.none")}</p>
        </Panel>
      ) : (
        <LanguageTexts
          key={language}
          language={language}
          added={added}
          onChoose={(code) => {
            setChosen(code);
            setShownChoice(code);
          }}
        />
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={removing ? t("removeDialog.title", { language: name(removing) }) : ""}
        description={removing ? t("removeDialog.body", { language: name(removing), count: removingCount }) : ""}
        confirmLabel={t("removeDialog.confirm")}
        cancelLabel={t("removeDialog.cancel")}
        onConfirm={remove}
        destructive
      />
    </Screen>
  );
}

/**
 * The page has no text to translate yet: what to do first, and the way to the editor (a dashboard link: body coloured,
 * bold, with an icon). Its heading takes the editor's place, so adding a language still lands the focus here.
 */
export function NoTexts() {
  const t = useTranslations("app.languages");
  return (
    <Panel>
      <div className="flex items-start gap-4" data-languages-empty="">
        <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-selected text-selected-fg">
          <Icon icon={Languages} size="md" />
        </span>
        <div className="grid min-w-0 justify-items-start gap-2">
          <h2 id={EDITOR_HEADING} tabIndex={-1} className="text-title outline-none rtl:tracking-normal">
            {t("empty.title")}
          </h2>
          <p className="max-w-prose text-small font-regular text-pretty text-fg-secondary">{t("empty.body")}</p>
          <Link
            href={TAB_HREF.page}
            className="inline-flex min-h-touch-target items-center gap-2 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring"
          >
            <Icon icon={icons.edit} size="sm" className="shrink-0" />
            {t("empty.action")}
          </Link>
        </div>
      </div>
    </Panel>
  );
}

/** One added language: its progress and address, the AI's suggestion, and every text beside its original. */
function LanguageTexts({ language, added, onChoose }: { language: PageLanguage; added: readonly PageLanguage[]; onChoose: (language: PageLanguage) => void }) {
  const t = useTranslations("app.languages");
  const tApp = useTranslations("app");
  const { doc, dispatch, latest, label, account } = useSite();
  const main = doc.profile.locale;
  const name = (code: PageLanguage) => t(`names.${code}`);
  const groups = textGroups(doc);
  const { done, total } = translationProgress(doc, language);
  const live = pageLanguages(doc).includes(language);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const open = suggestions?.language === language ? suggestions : null;
  // Only suggestions for texts that are still empty count (a field filled by hand meanwhile keeps its text).
  const pending = open ? groups.flatMap((group) => group.texts.filter((text) => open.items.has(textId(text)) && translationOf(doc.profile, language, text) === "")) : [];

  const write = (translations: Translations | undefined) => dispatch({ type: "profile", patch: { translations } });
  const commit = (text: TranslatableText, value: string) => {
    const next = committed(latest(), language, text, value);
    if (next !== null) write(next);
  };
  const take = (texts: readonly TranslatableText[]) => {
    if (!open) return;
    const before = latest();
    write(withTaken(before, language, texts, open.items, !open.sample));
    toast({
      title: t("suggestions.taken", { count: texts.length }),
      tone: "success",
      undoable: { before, latestOnly: true },
      action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
  };

  return (
    <>
      <Panel>
        <div className="grid gap-3">
          <h2 id={EDITOR_HEADING} tabIndex={-1} className="text-title outline-none rtl:tracking-normal">
            {t("editor.title", { language: name(language) })}
          </h2>
          {added.length > 1 ? (
            <Segmented
              label={t("editor.chooser")}
              value={language}
              onValueChange={onChoose}
              options={added.map((code) => ({ value: code, label: name(code) }))}
              className="justify-self-start"
            />
          ) : null}
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3 text-small">
              <span className="font-medium">{t("editor.progress", { language: name(language) })}</span>
              <span className="tabular-nums text-fg-secondary" aria-hidden>
                {t("editor.progressValue", { done, total })}
              </span>
            </div>
            <ProgressBar value={done} max={total} label={t("editor.progress", { language: name(language) })} valueText={t("editor.progressValue", { done, total })} />
          </div>
          {live ? (
            // The address on a line of its own, so a narrow phone never breaks it beside its label.
            <div className="grid gap-0.5 text-small">
              <p className="font-regular text-fg-secondary">{t("editor.address", { language: name(language) })}</p>
              <p className="font-medium wrap-break-word text-fg">
                <bdi dir="ltr">{`${CREATOR_DOMAIN}/${language}/${account.username}`}</bdi>
              </p>
            </div>
          ) : (
            <p className="text-small font-regular text-pretty text-fg-secondary">{t("editor.notLive", { language: name(language) })}</p>
          )}
        </div>
      </Panel>

      <AiPanel language={language} onSuggestions={setSuggestions} />

      {open && pending.length > 0 ? (
        <Panel>
          <div className="grid gap-3" data-language-suggestions={open.sample ? "sample" : "ai"} role="region" aria-label={open.sample ? t("suggestions.sampleTitle") : t("suggestions.title", { count: pending.length })}>
            <h2 className="text-title rtl:tracking-normal">{open.sample ? t("suggestions.sampleTitle") : t("suggestions.title", { count: pending.length })}</h2>
            <p className="text-small font-regular text-pretty text-fg-secondary">{open.sample ? t("suggestions.sampleBody", { language: name(language) }) : t("suggestions.body")}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={icons.confirm} onClick={() => take(pending)}>
                {t("suggestions.takeAll")}
              </Button>
              <Button variant="ghost" onClick={() => setSuggestions(null)}>
                {t("suggestions.discard")}
              </Button>
            </div>
          </div>
        </Panel>
      ) : null}

      {groups.map((group) => (
        <TextGroupFields
          key={group.scope}
          group={group}
          title={group.block ? label(group.block) : t("editor.profile")}
          main={main}
          language={language}
          stored={(text) => translationOf(doc.profile, language, text)}
          suggestion={(text) => (open && translationOf(doc.profile, language, text) === "" ? open.items.get(textId(text)) : undefined)}
          sample={open?.sample ?? false}
          onCommit={commit}
          onTake={(text) => take([text])}
        />
      ))}
    </>
  );
}

/** One group (the profile, or a block): each text's original beside its translation, and a suggestion under an empty one. */
function TextGroupFields({
  group,
  title,
  main,
  language,
  stored,
  suggestion,
  sample,
  onCommit,
  onTake,
}: {
  group: TextGroup;
  title: string;
  main: PageLanguage;
  language: PageLanguage;
  stored: (text: TranslatableText) => string;
  suggestion: (text: TranslatableText) => string | undefined;
  sample: boolean;
  onCommit: (text: TranslatableText, value: string) => void;
  onTake: (text: TranslatableText) => void;
}) {
  const t = useTranslations("app.languages");
  const name = (code: PageLanguage) => t(`names.${code}`);
  const base = useId();
  // A list field's texts are numbered ("Event 2") when the field has more than one.
  const counts = new Map<string, number>();
  for (const text of group.texts) counts.set(text.field, (counts.get(text.field) ?? 0) + 1);
  return (
    <FieldGroup title={title}>
      {group.texts.map((text, index) => {
        const word = t(`fields.${fieldWord(text.field)}`);
        const field = text.index !== undefined && (counts.get(text.field) ?? 0) > 1 ? t("editor.numbered", { field: word, number: text.index + 1 }) : word;
        const originalId = `${base}-${String(index)}`;
        const offered = suggestion(text);
        return (
          <div key={textId(text)} className={cn("grid gap-3 lg:grid-cols-2 lg:gap-6", index > 0 && "border-t border-line pt-5")} data-translation-row={textId(text)}>
            <div className="grid content-start gap-1">
              <p className="text-small text-fg">{field}</p>
              <p className="sr-only">{t("editor.original", { language: name(main) })}</p>
              <p id={originalId} lang={main} dir="auto" className="text-small font-regular wrap-break-word whitespace-pre-line text-fg-secondary">
                {text.source}
              </p>
            </div>
            <div className="grid content-start gap-3">
              <TranslationField
                label={t("editor.fieldIn", { field, language: name(language) })}
                stored={stored(text)}
                max={text.max}
                language={language}
                describedBy={originalId}
                onCommit={(value) => onCommit(text, value)}
              />
              {offered !== undefined ? (
                <Suggestion
                  label={sample ? t("suggestions.sampleLabel") : t("suggestions.label")}
                  // The demo's sample is the original, copied: it is written in the main language.
                  language={sample ? main : language}
                  text={offered}
                  action={
                    <Button size="sm" icon={icons.confirm} aria-label={t("suggestions.takeLabel", { field })} onClick={() => onTake(text)} className="justify-self-start">
                      {t("suggestions.take")}
                    </Button>
                  }
                />
              ) : null}
            </div>
          </div>
        );
      })}
    </FieldGroup>
  );
}

/** A suggestion under its field: marked as one (never mistaken for what is stored), in the language it is written in. */
function Suggestion({ label, language, text, action }: { label: string; language: PageLanguage; text: string; action: ReactNode }) {
  return (
    <div className="grid gap-2 rounded-md border border-dashed border-line-strong p-3" data-suggestion="">
      <p className="flex items-center gap-1 text-caption font-medium text-fg-secondary">
        <Icon icon={Sparkles} size="sm" className="shrink-0" />
        {label}
      </p>
      <p lang={language} dir={language === "ar" ? "rtl" : "ltr"} className="text-small wrap-break-word whitespace-pre-line text-fg">
        {text}
      </p>
      {action}
    </div>
  );
}

type AiErrorWords = "busy" | "budget" | "limit" | "failures" | "timeout" | "disabled" | "server";
const AI_ERRORS: ReadonlySet<string> = new Set<AiErrorWords>(["busy", "budget", "limit", "failures", "timeout", "disabled", "server"]);

/**
 * "Translate with AI": the empty texts of this language as a suggestion (POST /api/ai/translate), one AI draft of the
 * owner's allowance. Off, or with nothing left, it says so and the owner translates by hand. The demo asks no AI and
 * shows a labelled sample instead (nothing leaves the browser).
 */
function AiPanel({ language, onSuggestions }: { language: PageLanguage; onSuggestions: (suggestions: Suggestions) => void }) {
  const t = useTranslations("app.languages");
  const tAi = useTranslations("app.ai");
  const { doc, account, latest } = useSite();
  const quota = useAiQuota({ account: account.id });
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<{ text: string; tone: "status" | "alert" } | null>(null);
  const empty = textsToAsk(doc, language).length;
  const demo = quota.off === "demo";

  const ask = async () => {
    const current = latest();
    const texts = textsToAsk(current, language);
    if (texts.length === 0) return;
    setAsking(true);
    setSaid(null);
    const answer = await askTranslation({ from: current.profile.locale, to: language, texts });
    setAsking(false);
    void refreshQuota();
    if (answer.ok) {
      onSuggestions({ language, items: new Map(answer.suggestions.map((entry) => [entry.key, entry.text])), sample: false });
      setSaid({ text: t("ai.done", { count: answer.suggestions.length }), tone: "status" });
      return;
    }
    const text =
      answer.error === "empty" ? t("ai.errors.empty") : answer.error === "quota" ? t("ai.errors.quota") : AI_ERRORS.has(answer.error) ? tAi(`errors.${answer.error as AiErrorWords}`) : tAi("errors.server");
    setSaid({ text, tone: "alert" });
  };

  const showSample = () => {
    const items = sampleSuggestions(latest(), language);
    onSuggestions({ language, items, sample: true });
    setSaid({ text: t("ai.done", { count: items.size }), tone: "status" });
  };

  const none = quota.quota !== null && quota.quota.left <= 0;
  let body: ReactNode;
  if (demo) {
    body = (
      <>
        <p className="text-small font-regular text-pretty text-fg-secondary">{t("ai.demo")}</p>
        <Button icon={Sparkles} onClick={showSample} disabled={empty === 0} className="justify-self-start">
          {t("ai.sampleAction")}
        </Button>
      </>
    );
  } else if (quota.status === "off") {
    body = <p className="text-small font-regular text-pretty text-fg-secondary">{quota.off === "failed" ? tAi("errors.server") : t("ai.off")}</p>;
  } else {
    body = (
      <>
        <p className="text-small font-regular text-pretty text-fg-secondary">{t("ai.body")}</p>
        <Button icon={Sparkles} loading={asking} disabled={quota.status !== "ready" || none || empty === 0} onClick={() => void ask()} className="justify-self-start">
          {t("ai.action")}
        </Button>
        <p className="text-small font-regular text-pretty text-fg-secondary">
          {none ? (needsPro(quota.quota) ? tAi("errors.quotaFree") : t("ai.noneLeft")) : quota.quota ? `${t("ai.count")} ${quota.quota.plan === "free" ? tAi("quota.free") : tAi("quota.left", { count: quota.quota.left })}` : t("ai.count")}
        </p>
        <p className="text-small font-regular text-pretty text-fg-secondary">{t("ai.privacy")}</p>
      </>
    );
  }
  return (
    <Panel title={t("ai.title")}>
      {body}
      {empty === 0 && (demo || quota.status === "ready") ? <p className="text-small font-regular text-fg-secondary">{t("ai.nothingEmpty")}</p> : null}
      {/* Kept in place from the start, so what the run answers is read out. */}
      <p role="status" className="text-small font-regular text-pretty empty:hidden">
        {said?.tone === "status" ? said.text : null}
      </p>
      <p role="alert" className="text-small font-medium text-pretty text-danger-strong empty:hidden">
        {said?.tone === "alert" ? said.text : null}
      </p>
    </Panel>
  );
}
