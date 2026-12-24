"use client";

import { Button, cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Panel } from "@/features/app/plain-screen";
import { errorReportsEnabled } from "@/lib/flags";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

import { bdi, isolate } from "./bidi";
import { parseClientErrors, type ClientErrorRow, type ClientErrorsAnswer } from "./client-errors-answer";
import { timeAgo } from "./format";
import { inTime } from "./live";
import { mfaRefusal } from "./mfa/answers";
import { backToGate } from "./mfa/step-up";
import { useLoad } from "./orders/load";
import { useAdmin } from "./session";

const DAYS = 7;
/** The panel names the kinds seen last; how many more there are is a sentence. */
const SHOWN = 10;

/** The last seven days' failures, or a throw: the panel then stays away, and the System card has its own line. */
export async function readClientErrors(): Promise<{ answer: ClientErrorsAnswer; now: number }> {
  const { data, error } = await inTime(browserSupabase().rpc("admin_client_errors", { days: DAYS }));
  if (mfaRefusal(error) === "mfaRequired") await backToGate();
  const answer = error === null ? parseClientErrors(data) : null;
  if (answer === null) throw new Error("client errors: no answer");
  return { answer, now: Date.now() };
}

/** One kind of failure. Everything in it came from a browser: text, never markup, and Latin runs keep their direction. */
function Failure({ row, now }: { row: ClientErrorRow; now: number }) {
  const t = useTranslations("admin.clientErrors");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="grid min-w-0 grid-cols-1 gap-1 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <p id={`${id}-title`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-small">
        <span className="font-medium">{t(`kind.${row.kind}`)}</span>{" "}
        <span className="min-w-0 wrap-anywhere text-fg-secondary">
          <bdi dir="ltr">{row.route}</bdi>
        </span>
      </p>
      {/* As wide as its text, so in Arabic a short message starts where the reader does. */}
      <code dir="ltr" className="w-fit max-w-full min-w-0 text-start font-mono text-caption break-words">
        {row.name}: {row.message}
      </code>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-fg-secondary">
        <span>{t("hits", { count: row.hits })}</span>
        <span>{t("lastSeen", { when: timeAgo(row.lastAt, now, locale) })}</span>
        {row.release === null ? null : <span>{t("release", { release: isolate(row.release) })}</span>}
        {row.browsers.length === 0 ? null : <bdi dir="ltr">{row.browsers.join(", ")}</bdi>}
      </p>
      {row.stack === "" ? null : (
        <>
          <Button
            variant="ghost"
            size="sm"
            id={`${id}-button`}
            aria-labelledby={`${id}-button ${id}-title`}
            aria-expanded={open}
            aria-controls={`${id}-stack`}
            onClick={() => setOpen((value) => !value)}
            className="h-auto min-h-control-sm max-w-full justify-self-start py-1 text-start whitespace-normal"
          >
            <Icon icon={icons.expand} size="sm" className={cn("transition-transform duration-standard ease-standard motion-reduce:transition-none", open && "rotate-180")} />
            {t("details")}
          </Button>
          <pre
            id={`${id}-stack`}
            hidden={!open}
            dir="ltr"
            // It takes focus, so the keyboard can scroll a long line.
            tabIndex={0}
            role="region"
            aria-label={t("details")}
            className="overflow-x-auto rounded-md border border-line bg-canvas-muted p-3 text-start font-mono text-caption focus-visible:focus-ring"
          >
            {row.stack}
          </pre>
        </>
      )}
    </li>
  );
}

/** The panel for one answer (client-errors.test.tsx draws it). */
export function ClientErrorsView({ answer: { today, total, rows }, now }: { answer: ClientErrorsAnswer; now: number }) {
  const t = useTranslations("admin.clientErrors");
  const shown = rows.slice(0, SHOWN);
  const more = total.kinds - shown.length;
  return (
    <Panel title={t("title")} id="client-errors-title">
      <p className="text-small text-fg-secondary">{t.rich("lead", { bdi })}</p>
      <p className="text-small font-medium">{total.hits === 0 ? t.rich("none", { bdi }) : t.rich("summary", { today: today.hits, week: total.hits, bdi })}</p>
      {today.capped ? <p className="text-small">{t.rich("capped", { bdi })}</p> : null}
      {shown.length > 0 ? (
        <ul aria-labelledby="client-errors-title" className="grid grid-cols-1 gap-4">
          {shown.map((row, index) => (
            // Two kinds may read the same (another stack); the list is read once and never reorders.
            <Failure key={index} row={row} now={now} />
          ))}
        </ul>
      ) : null}
      {more > 0 ? <p className="text-small text-fg-secondary">{t.rich("more", { count: more, bdi })}</p> : null}
    </Panel>
  );
}

function Reports() {
  const { state } = useLoad(readClientErrors, "client-errors");
  return state.status === "ready" ? <ClientErrorsView {...state.data} /> : null;
}

/**
 * "Fehler im Dashboard" (H3.1): what broke in the creators' and the team's browsers, for owners. Nothing at all for the
 * other roles ("Ansehen als" included), in the demo, without the switch, while it loads, and on a database that refuses
 * or does not have the function yet.
 */
export function ClientErrors() {
  const { role } = useAdmin();
  return role === "owner" && supabaseEnabled && errorReportsEnabled ? <Reports /> : null;
}
