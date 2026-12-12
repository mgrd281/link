"use client";

import { Button, Icon, icons, Skeleton } from "@linkyo/ui";
import { Bot, Eye, Lightbulb, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import { accessToken } from "@/lib/supabase/access-token";

import { useSite } from "../site-context";

type Request =
  | { status: "loading" }
  | { status: "gone" }
  | { status: "failed" }
  | { status: "ready"; clientName: string | null; redirectHost: string; scopes: string[]; connected: boolean; nonce: string };

/**
 * The two isolations of the consent's texts: `<bdi>` keeps a name's own direction (the app names itself, maybe in
 * Arabic), `<ltr>` sets left to right for what is always Latin or figures (the @handle, the address the browser goes
 * back to, which may be only figures such as 127.0.0.1:9), so "@" and the sentence's full stop stay put in Arabic.
 */
const tags = { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>, ltr: (chunks: ReactNode) => <bdi dir="ltr">{chunks}</bdi> };

async function call(id: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  return fetch(`/api/mcp/consent/${encodeURIComponent(id)}`, {
    ...init,
    cache: "no-store",
    headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

/** Who asks for which page, and where the browser goes back to afterwards. */
export function ConsentAsk({ name, username, host }: { name: string; username: string; host: string }) {
  const t = useTranslations("app.assistants.consent");
  return (
    <>
      <p className="text-body-lg">{t.rich("ask", { ...tags, name, account: `@${username}` })}</p>
      <p className="text-small text-fg-secondary">{t.rich("returns", { ...tags, host })}</p>
    </>
  );
}

/**
 * Connecting an AI assistant (ADR 0126): the consent screen an assistant's OAuth request leads to, inside the signed-in
 * dashboard (the gate signs the creator in first and comes back here). It names the app as it named itself (untrusted:
 * in <bdi>, with a warning that Linkyo did not check it), where the browser goes back to, what the app may do and
 * what never. Allow or deny goes to our server with the nonce this screen got; the browser then returns to the app.
 * The page is never framed (next.config.ts sends frame-ancestors 'none').
 */
export function ConnectScreen({ requestId, enabled }: { requestId: string; enabled: boolean }) {
  const t = useTranslations("app.assistants.consent");
  const { account } = useSite();
  const demo = accountStore.demo;
  const [request, setRequest] = useState<Request>({ status: "loading" });
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || demo) return;
    let current = true;
    void call(requestId)
      .then(async (response): Promise<Request> => {
        if (response.status === 404) return { status: "gone" };
        if (!response.ok) return { status: "failed" };
        const data = (await response.json()) as { clientName?: unknown; redirectHost?: unknown; scopes?: unknown; connected?: unknown; nonce?: unknown };
        if (typeof data.nonce !== "string" || typeof data.redirectHost !== "string") return { status: "failed" };
        return {
          status: "ready",
          clientName: typeof data.clientName === "string" ? data.clientName : null,
          redirectHost: data.redirectHost,
          scopes: Array.isArray(data.scopes) ? data.scopes.filter((scope): scope is string => typeof scope === "string") : [],
          connected: data.connected === true,
          nonce: data.nonce,
        };
      })
      .catch((): Request => ({ status: "failed" }))
      .then((next) => {
        if (current) setRequest(next);
      });
    return () => {
      current = false;
    };
  }, [demo, enabled, requestId]);

  const decide = async (decision: "allow" | "deny") => {
    if (request.status !== "ready" || busy) return;
    setBusy(decision);
    setFailed(false);
    try {
      const response = await call(requestId, { method: "POST", body: JSON.stringify({ decision, nonce: request.nonce }) });
      const data = (await response.json().catch(() => ({}))) as { redirect?: unknown };
      if (response.ok && typeof data.redirect === "string") {
        window.location.assign(data.redirect);
        return;
      }
      if (response.status === 404) setRequest({ status: "gone" });
      else setFailed(true);
    } catch {
      setFailed(true);
    }
    setBusy(null);
  };

  let body: ReactNode;
  if (!enabled || demo) {
    body = <p className="text-body text-fg-secondary">{demo ? t("demo") : t("off")}</p>;
  } else if (request.status === "loading") {
    body = (
      <div aria-busy className="grid gap-3">
        <span className="sr-only">{t("loading")}</span>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  } else if (request.status === "gone" || request.status === "failed") {
    body = (
      <p className="flex items-start gap-2 text-body text-fg-secondary">
        <Icon icon={icons.error} size="sm" className="mt-1 shrink-0" />
        {request.status === "gone" ? t("gone") : t("failed")}
      </p>
    );
  } else {
    const name = request.clientName ?? t("unnamed");
    const suggest = request.scopes.includes("page:suggest");
    body = (
      <>
        <ConsentAsk name={name} username={account.username} host={request.redirectHost} />
        <ul className="grid divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          <li className="flex items-start gap-3 p-4">
            <Icon icon={Eye} size="sm" className="mt-0.5 shrink-0" />
            <span className="grid gap-0.5">
              <span className="text-body font-semibold">{t("read")}</span>
              <span className="text-small text-fg-secondary">{t("readNote")}</span>
            </span>
          </li>
          {suggest ? (
            <li className="flex items-start gap-3 p-4">
              <Icon icon={Lightbulb} size="sm" className="mt-0.5 shrink-0" />
              <span className="grid gap-0.5">
                <span className="text-body font-semibold">{t("suggest")}</span>
                <span className="text-small text-fg-secondary">{t("suggestNote")}</span>
              </span>
            </li>
          ) : null}
          <li className="flex items-start gap-3 p-4">
            <Icon icon={ShieldCheck} size="sm" className="mt-0.5 shrink-0" />
            <span className="grid gap-0.5">
              <span className="text-body font-semibold">{t("never")}</span>
              <span className="text-small text-fg-secondary">{t("neverNote")}</span>
            </span>
          </li>
        </ul>
        <p className="text-small text-fg-secondary">{t.rich("warning", tags)}</p>
        {request.connected ? <p className="text-small text-fg-secondary">{t("again")}</p> : null}
        <p role="status" className="text-small text-danger-strong">
          {failed ? t("failed") : null}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Button variant="secondary" size="lg" block loading={busy === "deny"} aria-disabled={busy !== null ? true : undefined} onClick={() => void decide("deny")}>
            {t("deny")}
          </Button>
          <Button variant="primary" size="lg" block loading={busy === "allow"} aria-disabled={busy !== null ? true : undefined} onClick={() => void decide("allow")}>
            {t("allow")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <div data-console="frame" className="flex min-h-dvh flex-col bg-canvas text-fg">
      <header className="sticky top-0 layer-sticky h-16 border-b border-line bg-canvas">
        <div className="mx-auto flex h-full max-w-prose items-center gap-3 px-4">
          <Icon icon={Bot} size="sm" />
          <p className="min-w-0 flex-1 truncate text-body-lg font-semibold">Linkyo</p>
        </div>
      </header>
      <main id="main" className="mx-auto grid w-full max-w-prose grid-cols-1 content-start gap-4 px-4 pt-6 pb-10">
        <h1 className="text-h2 tracking-tight rtl:tracking-normal">{t("title")}</h1>
        {body}
      </main>
    </div>
  );
}
