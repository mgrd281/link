"use client";

import type { Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import { Button, Card, cn, ConfirmDialog, Icon, IconButton, icons, Segmented, Skeleton, toast } from "@linkyo/ui";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import { DRAFT_PHONE_HEIGHT, DraftColumns, DraftPhone } from "@/features/ai/draft-phone";
import { rememberAppliedDraft } from "@/features/ai/use-ai-run";
import { blockTitle } from "@/features/directions/editor/block-title";
import { applyOps, opBlock, readOps, type McpOp, type PageParts } from "@/features/mcp/ops";
import { useRouter } from "@/i18n/navigation";

import { usePublishing } from "../publishing/publishing-context";
import { useSite, withSettings, type SiteDoc } from "../site-context";
import { useScrolled } from "../use-scrolled";

import { closeSuggestion, isolate, isSuggestionId, loadSuggestion, type WaitingSuggestion } from "./data";

type Loaded = { status: "loading" } | { status: "gone" } | { status: "failed" } | { status: "ready"; suggestion: WaitingSuggestion; ops: McpOp[] };

const ASSISTANTS_HREF = "/app/settings/assistants";
const bdi = { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi> };

const partsOf = (doc: SiteDoc): PageParts => ({ profile: doc.profile, blocks: doc.blocks, theme: doc.theme });

/** One change, with its box: ticked changes are applied; one that no longer fits the page cannot be ticked. */
function OpRow({ label, detail, checked, fits, onToggle }: { label: ReactNode; detail: ReactNode; checked: boolean; fits: boolean; onToggle: () => void }) {
  const t = useTranslations("app.assistants.review");
  const on = checked && fits;
  return (
    <li>
      <label className={cn("flex min-h-touch-target items-center gap-3 px-4 py-3", fits ? "cursor-pointer transition-colors duration-micro hover:bg-hover has-[:focus-visible]:focus-ring" : "text-fg-secondary")}>
        <input type="checkbox" checked={on} disabled={!fits} onChange={onToggle} className="sr-only" />
        <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-sm border-emphasis", on ? "border-primary bg-primary text-primary-fg" : "border-line-input bg-surface")}>
          {on ? <Icon icon={icons.confirm} size="sm" /> : null}
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-body font-medium">{label}</span>
          <span className="text-small text-fg-secondary">{fits ? detail : t("noLonger")}</span>
        </span>
      </label>
    </li>
  );
}

/**
 * A suggestion from an AI assistant (ADR 0126), reviewed before anything changes: the changes one by one (each with
 * its box; one that no longer fits the page as it is now is shown and left out), the page before and after in a
 * phone, and Apply, which makes the ticked changes one step of the page's history (one Undo) and then saves like any
 * edit; under manual publishing it still waits for "Veröffentlichen". Discard removes the suggestion. The assistant
 * never publishes: this screen is the only way its suggestion reaches the page.
 *
 * For an account that has just been made (ADR 0144) it opens before the welcome flow and leads to its last step, as an AI
 * draft does: the name and the address, and only then is the page online.
 */
export function SuggestionScreen({ suggestionId, enabled }: { suggestionId: string; enabled: boolean }) {
  const t = useTranslations("app.assistants.review");
  const tAssist = useTranslations("app.assistants");
  const tApp = useTranslations("app");
  const tTypes = useTranslations("dashboard.types");
  const format = useFormatter();
  const router = useRouter();
  const scrolled = useScrolled();
  const { account, site, doc, dispatch, latest } = useSite();
  const fresh = !site.onboarded;
  const manual = usePublishing()?.manual === true;
  const demo = accountStore.demo;
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [view, setView] = useState<"before" | "after">("after");
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  useEffect(() => {
    if (!enabled || demo || !isSuggestionId(suggestionId)) return;
    let current = true;
    void loadSuggestion(account.id, suggestionId)
      .then((suggestion): Loaded => (suggestion ? { status: "ready", suggestion, ops: readOps(suggestion.ops) } : { status: "gone" }))
      .catch((): Loaded => ({ status: "failed" }))
      .then((next) => {
        if (current) setLoaded(next);
      });
    return () => {
      current = false;
    };
  }, [account.id, demo, enabled, suggestionId]);

  const ops = useMemo(() => (loaded.status === "ready" ? loaded.ops : []), [loaded]);
  const before = useMemo(() => partsOf(doc), [doc]);
  // Which changes fit the page as it is now (all applied in order), and the page the ticked ones make.
  const fits = useMemo(() => applyOps(before, ops).applied, [before, ops]);
  const chosen = useMemo(() => ops.filter((_, index) => fits[index] && !excluded.has(index)), [ops, fits, excluded]);
  const after = useMemo(() => applyOps(before, chosen).parts, [before, chosen]);
  const shown = view === "after" ? after : before;
  const page: Page = { profile: { ...shown.profile, username: account.username }, blocks: shown.blocks };

  const label = (op: McpOp): { title: ReactNode; detail: ReactNode } => {
    const block = opBlock(op, before.blocks);
    const title = block ? blockTitle(block, (type) => tTypes(type)) : "";
    switch (op.op) {
      case "add":
        return { title: t.rich("ops.add", { ...bdi, title }), detail: tTypes(op.block.type) };
      case "update":
        return { title: t.rich("ops.update", { ...bdi, title }), detail: block ? tTypes(block.type) : "" };
      case "remove":
        return { title: t.rich("ops.remove", { ...bdi, title }), detail: block ? tTypes(block.type) : "" };
      case "order":
        return { title: t("ops.order"), detail: t("ops.orderDetail", { count: op.ids.length }) };
      case "profile":
        return { title: t("ops.profile"), detail: format.list(Object.keys(op.changes).map((field) => t(`fields.${field as "bio"}`)), { type: "conjunction" }) };
      case "theme": {
        const template = op.template && op.template in creatorTokens.templates ? creatorTokens.templates[op.template as keyof typeof creatorTokens.templates].label : null;
        return { title: t("ops.theme"), detail: template ? <bdi>{template}</bdi> : op.accent === null ? t("ops.templateColor") : t("ops.accent") };
      }
    }
  };

  const toggle = (index: number) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const apply = async () => {
    if (busy || loaded.status !== "ready" || chosen.length === 0) return;
    setBusy(true);
    const was = latest();
    const result = applyOps(partsOf(was), chosen);
    // The page's own settings (visibility, media kit) stay: the suggestion never touches them.
    const applied: SiteDoc = withSettings({ profile: result.parts.profile, blocks: result.parts.blocks, sizes: was.sizes, theme: result.parts.theme }, was.profile);
    dispatch({ type: "replace", doc: applied });
    await closeSuggestion(loaded.suggestion.id);
    if (fresh) {
      rememberAppliedDraft({ before: was, applied });
      router.replace("/app/welcome?from=ai");
      return;
    }
    toast({
      title: t("applied"),
      // With manual publishing on, the change waits for "Veröffentlichen" like any other (ADR 0098).
      ...(manual ? { description: tApp("publishing.appliedNote") } : {}),
      tone: "success",
      action: { label: tApp("undo"), onAction: () => dispatch(latest() === applied ? { type: "undo" } : { type: "replace", doc: was }) },
    });
    router.push("/app/editor");
  };

  const discard = async () => {
    if (loaded.status !== "ready") return;
    setBusy(true);
    const ok = await closeSuggestion(loaded.suggestion.id);
    setBusy(false);
    toast({ title: ok ? t("discarded") : tAssist("toast.failed"), tone: ok ? "success" : "danger" });
    if (ok) router.push(ASSISTANTS_HREF);
  };

  const name = loaded.status === "ready" ? (loaded.suggestion.clientName ?? tAssist("unnamed")) : "";
  const header = (
    <header className={cn("sticky top-0 layer-sticky h-16 bg-canvas", scrolled && "border-b border-line")}>
      <div className="mx-auto flex h-full max-w-content items-center gap-2 pr-[max(var(--spacing-2),env(safe-area-inset-right))] pl-[max(var(--spacing-2),env(safe-area-inset-left))] md:px-6">
        <IconButton icon={icons.close} label={t("later")} onClick={() => router.push(ASSISTANTS_HREF)} />
        <h1 className="min-w-0 flex-1 truncate text-body-lg font-semibold">{loaded.status === "ready" ? t.rich("title", { ...bdi, name }) : t("titlePlain")}</h1>
      </div>
    </header>
  );

  if (loaded.status !== "ready" || !enabled || demo) {
    const message = !enabled ? tAssist("soon.body") : demo ? t("demo") : loaded.status === "gone" || !isSuggestionId(suggestionId) ? t("gone") : loaded.status === "failed" ? tAssist("failed") : null;
    return (
      <div data-console="frame" className="flex min-h-dvh flex-col bg-canvas text-fg">
        {header}
        <main id="main" className="mx-auto grid w-full max-w-content gap-4 px-4 pt-6 md:px-8">
          {message ? (
            <p className="flex items-start gap-2 text-body text-fg-secondary">
              <Icon icon={icons.error} size="sm" className="mt-1 shrink-0" />
              {message}
            </p>
          ) : (
            <div aria-busy className="grid gap-4">
              <span className="sr-only">{tAssist("loading")}</span>
              <Skeleton className="h-10 rounded-lg" />
              <Skeleton className="h-32 rounded-lg" />
            </div>
          )}
        </main>
      </div>
    );
  }

  const phone = (
    <>
      <Segmented
        label={t("compare")}
        size="sm"
        value={view}
        onValueChange={(next) => setView(next === "before" ? "before" : "after")}
        options={[
          { value: "before", label: t("before") },
          { value: "after", label: t("after") },
        ]}
      />
      <DraftPhone page={page} theme={shown.theme} label={view === "after" ? t("phoneAfter") : t("phoneBefore")} busy={false} scrollable className={DRAFT_PHONE_HEIGHT.review} />
    </>
  );

  return (
    <div data-console="frame" className="flex min-h-dvh flex-col bg-canvas text-fg">
      {header}
      <main id="main">
        <DraftColumns phone={phone} top="review" className="pb-0">
          <p className="text-body text-fg-secondary">{t("lead")}</p>
          <fieldset className="grid min-w-0 grid-cols-1 gap-3">
            <legend className="mb-1 grid gap-0.5">
              <span className="text-title">{t("changes")}</span>
              <span className="text-small text-fg-secondary">{t("hint")}</span>
            </legend>
            <Card as="ul" size="none" className="grid divide-y divide-line overflow-hidden">
              {ops.map((op, index) => {
                const { title, detail } = label(op);
                return <OpRow key={index} label={title} detail={detail} checked={!excluded.has(index)} fits={fits[index] === true} onToggle={() => toggle(index)} />;
              })}
            </Card>
          </fieldset>
          <p className="text-small text-fg-secondary">{fresh ? t("newNote") : manual ? t("manualNote") : t("liveNote")}</p>
          <div data-review-actions className="sticky bottom-0 layer-sticky -mx-4 border-t border-line bg-canvas px-4 pt-3 pb-[max(var(--spacing-3),env(safe-area-inset-bottom))] md:-mx-8 md:px-8 lg:mx-0 lg:px-0">
            <p role="status" className="pb-2 text-small text-fg-secondary">
              {chosen.length === 0 ? t("none") : t("count", { count: chosen.length })}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Button variant="secondary" size="lg" block aria-disabled={busy ? true : undefined} onClick={() => setDiscarding(true)}>
                {t("discard")}
              </Button>
              <Button variant="primary" size="lg" block loading={busy} aria-disabled={busy || chosen.length === 0 ? true : undefined} onClick={() => void apply()}>
                {t("apply")}
              </Button>
            </div>
          </div>
          <div aria-hidden className="pb-4" />
        </DraftColumns>
      </main>

      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title={t("discardConfirm.title")}
        description={t("discardConfirm.body", { name: isolate(name) })}
        confirmLabel={t("discard")}
        cancelLabel={t("discardConfirm.cancel")}
        destructive
        initialFocus="cancel"
        onConfirm={() => void discard()}
      />
    </div>
  );
}
