"use client";

import { assistantIcon, ConfirmDialog, hintIcon, IconButton, icons, Skeleton, toast } from "@linkyo/ui";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import { useAppMode } from "@/features/app-mode/use-app-mode";
import { copyText } from "@/lib/clipboard";

import { ListGroup, ListRow } from "../list";
import { SETTINGS_HREF } from "../routes";
import { ColumnGroups, Screen } from "../screen";
import { useSite } from "../site-context";

import { isolate, loadConnections, loadPro, loadSuggestions, revokeConnection, suggestionHref, type Connection, type WaitingSuggestion } from "./data";

/** A waiting suggestion with the number of its changes that can be read. */
type Waiting = WaitingSuggestion & { count: number };
type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; pro: boolean; connections: Connection[]; suggestions: Waiting[] };

const bdi = { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi> };

/** The changes counted, where something waits: what reads them brings Zod, so it loads only then (ADR 0137). */
async function counted(suggestions: readonly WaitingSuggestion[]): Promise<Waiting[]> {
  if (suggestions.length === 0) return [];
  const { readOps } = await import("@/features/mcp/ops");
  return suggestions.map((suggestion) => ({ ...suggestion, count: readOps(suggestion.ops).length }));
}

/** The connections and suggestions of a real account, read again on `reload`. */
function useAssistants(accountId: string, active: boolean): { state: Loaded; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>({ status: "loading" });
  useEffect(() => {
    if (!active) return;
    let current = true;
    void Promise.all([loadPro(), loadConnections(accountId), loadSuggestions(accountId).then(counted)])
      .then(([pro, connections, suggestions]): Loaded => ({ status: "ready", pro, connections, suggestions }))
      .catch((): Loaded => ({ status: "failed" }))
      .then((next) => {
        if (current) setState(next);
      });
    return () => {
      current = false;
    };
  }, [accountId, active, attempt]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { state, reload };
}

/** The address an assistant connects to, with a quiet copy button beside it; left to right in every language. */
function Address({ url }: { url: string }) {
  const t = useTranslations("app.assistants.connect");
  return (
    <div className="flex items-center gap-2">
      <p dir="ltr" className="min-w-0 flex-1 text-body font-semibold wrap-anywhere rtl:text-end">
        {url}
      </p>
      <IconButton
        variant="tinted"
        icon={icons.copy}
        label={t("copy")}
        onClick={() => {
          void copyText(url).then((ok) => toast({ title: ok ? t("copied") : t("copyFailed"), tone: ok ? "success" : "danger" }));
        }}
      />
    </div>
  );
}

/** The account has no Pro (ADR 0144): one note and one row to the plan, as for custom domains. In the iPhone app without the word "Pro". */
export function ProNote({ paused }: { paused: boolean }) {
  const t = useTranslations("app.assistants.pro");
  const app = useAppMode();
  return (
    <ListGroup>
      <ListRow icon={icons.locked} title={t.rich(app ? "appOnly" : "title", bdi)} subtitle={t.rich(paused ? (app ? "appPaused" : "paused") : app ? "appBody" : "body", bdi)} subtitleWrap />
      <ListRow icon={icons.billing} title={t("planLink")} href="/app/settings/plan" />
    </ListGroup>
  );
}

/**
 * Settings › KI-Assistenten (ADR 0126): how to connect an AI assistant (the address to add in it, in a few honest
 * steps), what an assistant may do and never does, the assistants connected (each can be ended after a question),
 * and the suggestions waiting for review. With the server switch off it says the feature is coming; in the demo it
 * shows how it works with a sample assistant, clearly marked, and connects nothing. Connecting is part of Pro (ADR 0144):
 * without it a note and the way to the plan stand first, and connections made before stay listed and wait.
 */
export function AssistantsScreen({ enabled, mcpUrl }: { enabled: boolean; mcpUrl: string }) {
  const t = useTranslations("app.assistants");
  const tApp = useTranslations("app");
  const format = useFormatter();
  const { account } = useSite();
  const demo = accountStore.demo;
  const { state, reload } = useAssistants(account.id, enabled && !demo);
  const [asking, setAsking] = useState<Connection | null>(null);
  const [now] = useState(() => Date.now());

  const back = { href: SETTINGS_HREF, label: tApp("nav.settings") };
  const name = (value: string | null) => value ?? t("unnamed");
  const date = (at: string) => format.dateTime(new Date(at), { dateStyle: "medium" });
  const used = (at: string | null) => (at ? t("connections.used", { time: format.relativeTime(new Date(at), { now, numberingSystem: "latn" }) }) : t("connections.neverUsed"));

  if (!enabled) {
    return (
      <Screen title={t("title")} lead={t("lead")} back={back} preview grow>
        <ColumnGroups>
          <ListGroup title={t("soon.title")} titleId="assistants-soon">
            <ListRow icon={assistantIcon} title={t("soon.title")} subtitle={t("soon.body")} subtitleWrap />
          </ListGroup>
        </ColumnGroups>
      </Screen>
    );
  }

  const revoke = async () => {
    const connection = asking;
    if (!connection) return;
    const ok = await revokeConnection(connection.id);
    toast({ title: ok ? t("toast.revoked", { name: isolate(name(connection.clientName)) }) : t("toast.failed"), tone: ok ? "success" : "danger" });
    reload();
  };

  let connections: ReactNode;
  let suggestions: ReactNode;
  if (demo) {
    // The demo's sample: marked as one in its own words; nothing behind it.
    connections = <ListRow icon={assistantIcon} title={<bdi>{t("sample.name")}</bdi>} subtitle={t("sample.note")} subtitleWrap />;
    suggestions = <ListRow icon={hintIcon} title={t("suggestions.empty")} />;
  } else if (state.status === "loading") {
    const skeleton = (
      <li aria-busy className="grid gap-2 px-4 py-3">
        <span className="sr-only">{t("loading")}</span>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-1/2" />
      </li>
    );
    connections = skeleton;
    suggestions = skeleton;
  } else if (state.status === "failed") {
    const failed = (
      <>
        <ListRow icon={icons.error} title={t("failed")} subtitleWrap />
        <ListRow icon={icons.refresh} title={t("retry")} accessory="none" onClick={reload} />
      </>
    );
    connections = failed;
    suggestions = null;
  } else {
    connections =
      state.connections.length === 0 ? (
        <ListRow icon={assistantIcon} title={t("connections.empty")} />
      ) : (
        state.connections.map((connection) => (
          <ListRow
            key={connection.id}
            icon={assistantIcon}
            title={<bdi>{name(connection.clientName)}</bdi>}
            subtitle={`${t("connections.since", { date: date(connection.createdAt) })} · ${used(connection.lastUsedAt)}`}
            subtitleWrap
            value={t("connections.revoke")}
            accessory="none"
            onClick={() => setAsking(connection)}
          />
        ))
      );
    suggestions =
      state.suggestions.length === 0 ? (
        <ListRow icon={hintIcon} title={t("suggestions.empty")} />
      ) : (
        state.suggestions.map((suggestion) => (
          <ListRow
            key={suggestion.id}
            icon={hintIcon}
            title={t.rich("suggestions.from", { ...bdi, name: name(suggestion.clientName) })}
            subtitle={`${t("suggestions.count", { count: suggestion.count })} · ${date(suggestion.updatedAt)}`}
            href={suggestionHref(suggestion.id)}
          />
        ))
      );
  }

  return (
    <Screen title={t("title")} lead={t("lead")} back={back} preview grow>
      <ColumnGroups>
        {state.status === "ready" && !state.pro ? <ProNote paused={state.connections.length > 0} /> : null}
        <section aria-labelledby="assistants-connect" className="grid grid-cols-1 gap-3 rounded-lg bg-group p-4 lg:border lg:border-line lg:p-6">
          <h2 id="assistants-connect" className="text-caption font-semibold text-fg-secondary">
            {t("connect.title")}
          </h2>
          <Address url={mcpUrl} />
          <ol className="grid list-decimal gap-2 ps-5 text-small text-fg-secondary">
            <li>{t.rich("connect.step1", bdi)}</li>
            <li>{t.rich("connect.step2", bdi)}</li>
            <li>{t.rich("connect.step3", bdi)}</li>
          </ol>
          <p className="text-small text-fg-secondary">{demo ? t.rich("connect.demo", bdi) : t.rich("connect.footer", bdi)}</p>
        </section>

        <ListGroup title={t("may.title")} titleId="assistants-may">
          <ListRow icon={icons.preview} title={t("may.read")} subtitle={t("may.readNote")} subtitleWrap />
          <ListRow icon={hintIcon} title={t("may.suggest")} subtitle={t("may.suggestNote")} subtitleWrap />
          <ListRow icon={icons.security} title={t("may.never")} subtitle={t("may.neverNote")} subtitleWrap />
        </ListGroup>

        <ListGroup title={t("connections.title")} titleId="assistants-connections" footer={t("connections.footer")}>
          {connections}
        </ListGroup>

        {suggestions ? (
          <ListGroup title={t("suggestions.title")} titleId="assistants-suggestions" footer={t("suggestions.footer")}>
            {suggestions}
          </ListGroup>
        ) : null}
      </ColumnGroups>

      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={t("confirm.title", { name: asking ? isolate(name(asking.clientName)) : "" })}
        description={t("confirm.body")}
        confirmLabel={t("confirm.confirm")}
        cancelLabel={t("confirm.cancel")}
        destructive
        initialFocus="cancel"
        onConfirm={() => void revoke()}
      />
    </Screen>
  );
}
