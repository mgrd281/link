"use client";

import { Badge, Button, ConfirmDialog, IconButton, Skeleton, Spinner, toast } from "@linkyo/ui";
import { Copy, CreditCard, ExternalLink, Globe, Hourglass, Lock, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useState, type ReactNode, type SubmitEvent } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";
import { checkDomainNow, connectDomain, loadDomains, removeDomain, type Refused } from "@/features/custom-domains/client";
import { normalizeHostname } from "@/features/custom-domains/hostname";
import { DEFAULT_TARGETS, requiredRecords } from "@/features/custom-domains/records";
import type { DomainRecord, DomainStatus, DomainView } from "@/features/custom-domains/types";
import { copyText } from "@/lib/clipboard";
import { pageAddress } from "@/lib/page-url";
import { supabaseEnabled } from "@/lib/supabase/config";

import { TextInput } from "../form";
import { FieldGroup, FormActions, ListGroup, ListRow } from "../list";
import { SETTINGS_HREF } from "../routes";
import { ColumnGroups, Screen } from "../screen";
import { useSite } from "../site-context";

/*
 * Settings › Eigene Domain (ADR 0125): the creator's page under a domain they own. A route of its own, so none of
 * this is in the dashboard's first load.
 *
 * - Real accounts: GET /api/domains says whether the feature runs here (`available`: the Vercel token is set and the
 *   migration is on the database), whether the account has Pro now, and its domain. Off: "kommt bald", nothing else.
 *   Free: what it is, one plain note that it comes with Pro and one row to the plan (no dialog, no nagging). Pro: the
 *   form, then the records to set with copy buttons, "Jetzt prüfen" and the state in plain words; removing asks first.
 * - The demo is Free: the same note, then a sample clearly marked "Beispiel" that runs the whole flow in this browser
 *   (nothing stored, nothing sent).
 * - In the iPhone app (ADR 0087) no word about Pro: "not available for this account" and the row to the plan.
 */

/** What the pane can do with a domain: the server's routes, or the demo's sample in memory. */
interface DomainApi {
  connect(host: string): Promise<{ ok: true; domain: DomainView } | Refused>;
  /** Checks the domain shown (`current`; the server reads its own row). */
  check(current: DomainView): Promise<{ ok: true; domain: DomainView } | Refused>;
  remove(): Promise<{ ok: true } | Refused>;
}

const REAL_API: DomainApi = { connect: connectDomain, check: () => checkDomainNow(), remove: removeDomain };

/** The sample's TXT value: 32 hex characters, as a real token. */
const SAMPLE_TOKEN = "5f2c9a71d04b8e36a1c7f09d2e4b6a83";

const STATUS_TONE: Record<DomainStatus, "neutral" | "warning" | "success" | "danger"> = { pending: "warning", verified: "neutral", active: "success", failing: "danger" };

/**
 * A host, an address, a record name or an example value inside a sentence: isolated left to right (so an Arabic
 * sentence keeps its order and its full stop on its own side), and one unit on the line: as an inline block it moves
 * to the next line whole instead of breaking at its hyphens, and wraps inside only when it is longer than a line.
 */
const bdi = { bdi: (chunks: ReactNode) => <bdi dir="ltr" className="inline-block max-w-full">{chunks}</bdi> };

/** The same isolation in plain text (a toast's title): U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE. */
const plainBdi = { bdi: (chunks: string) => `\u2066${chunks}\u2069` };

/**
 * The demo's sample, all in this browser: connecting checks the typed domain with the same rules and shows the
 * records; the first check finds them, the domain turns active; removing forgets it.
 */
const SAMPLE_API: DomainApi = {
  connect: (input) => {
    const checked = normalizeHostname(input);
    if (!checked.ok) return Promise.resolve({ ok: false, error: "invalid", problem: checked.problem });
    const records = requiredRecords(checked.host, SAMPLE_TOKEN, DEFAULT_TARGETS);
    return Promise.resolve({ ok: true, domain: { hostname: checked.host, status: "pending", problem: null, checkedAt: null, activeAt: null, records, forwarding: false } });
  },
  check: (domain) => {
    const now = new Date().toISOString();
    return Promise.resolve({ ok: true, domain: { ...domain, status: "active", problem: null, checkedAt: now, activeAt: domain.activeAt ?? now } });
  },
  remove: () => Promise.resolve({ ok: true }),
};

export function DomainScreen() {
  const t = useTranslations("app.settings");
  const tApp = useTranslations("app");
  return (
    <Screen title={t("panes.domain")} back={{ href: SETTINGS_HREF, label: tApp("nav.settings") }} grow>
      <ColumnGroups>{supabaseEnabled ? <RealDomain /> : <SampleDomain />}</ColumnGroups>
    </Screen>
  );
}

/** What a custom domain is, with the page's own address that keeps working. */
function Intro() {
  const t = useTranslations("app.domain");
  const { account } = useSite();
  return (
    <ListGroup>
      <ListRow icon={Globe} title={t("introTitle")} subtitle={t.rich("intro", { ...bdi, address: pageAddress(account.username) })} subtitleWrap />
    </ListGroup>
  );
}

/** Free: one note and one row to the plan. In the iPhone app without the word "Pro". */
function ProNote() {
  const t = useTranslations("app.domain");
  const app = useAppMode();
  return (
    <ListGroup>
      <ListRow icon={Lock} title={t.rich(app ? "appOnly" : "proOnly", bdi)} subtitle={app ? undefined : t.rich("proBody", bdi)} subtitleWrap />
      <ListRow icon={CreditCard} title={t("planLink")} href="/app/settings/plan" />
    </ListGroup>
  );
}

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; available: boolean; pro: boolean; domain: DomainView | null };

/** GET /api/domains as the pane's state. */
async function loaded(): Promise<Loaded> {
  const answer = await loadDomains();
  return answer.ok ? { status: "ready", available: answer.available, pro: answer.pro, domain: answer.domain } : { status: "failed" };
}

function RealDomain() {
  const t = useTranslations("app.domain");
  const [state, setState] = useState<Loaded>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void loaded().then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, []);
  const retry = () => {
    setState({ status: "loading" });
    void loaded().then(setState);
  };

  if (state.status === "loading") {
    return (
      <div aria-busy className="grid gap-2">
        <Skeleton className="mx-4 h-4 w-24" />
        <Skeleton className="h-control-xl rounded-lg" />
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <ListGroup>
        <ListRow icon={TriangleAlert} title={t("loadFailed")} subtitleWrap />
        <ListRow icon={RefreshCw} title={t("retry")} accessory="none" onClick={retry} />
      </ListGroup>
    );
  }
  const setDomain = (domain: DomainView | null) => setState({ ...state, domain });
  if (state.domain) return <DomainPanel domain={state.domain} api={REAL_API} onDomain={setDomain} />;
  return (
    <>
      <Intro />
      {!state.available ? (
        <ListGroup>
          <ListRow icon={Hourglass} title={t("soon")} subtitle={t("soonBody")} subtitleWrap />
        </ListGroup>
      ) : state.pro ? (
        <ConnectForm api={REAL_API} onDomain={setDomain} />
      ) : (
        <ProNote />
      )}
    </>
  );
}

/** The demo: Free (the note), then the flow as a marked sample that stores nothing and sends nothing. */
function SampleDomain() {
  const t = useTranslations("app.domain");
  const titleId = useId();
  const [domain, setDomain] = useState<DomainView | null>(null);
  return (
    <>
      <Intro />
      <ProNote />
      <section aria-labelledby={titleId} data-domain-sample className="grid gap-4">
        <div className="grid gap-1 px-4">
          <h2 id={titleId} className="flex items-center gap-2 text-small font-semibold text-fg-secondary">
            {t.rich("sample.title", bdi)}
            <Badge tone="outline" size="sm">
              {t("sample.badge")}
            </Badge>
          </h2>
          <p className="text-small text-fg-secondary">{t("sample.lead")}</p>
        </div>
        {domain ? <DomainPanel domain={domain} api={SAMPLE_API} onDomain={setDomain} sample /> : <ConnectForm api={SAMPLE_API} onDomain={setDomain} sample />}
      </section>
    </>
  );
}

/** The message for a refusal, in plain words: as rich text under the field, as plain text in a toast. */
function useRefusalText() {
  const t = useTranslations("app.domain");
  return {
    rich: (refused: Refused): ReactNode => (refused.error === "invalid" ? t.rich(`problems.${refused.problem ?? "format"}`, bdi) : t(`errors.${refused.error}`)),
    plain: (refused: Refused): string => (refused.error === "invalid" ? t.markup(`problems.${refused.problem ?? "format"}`, plainBdi) : t(`errors.${refused.error}`)),
  };
}

function ConnectForm({ api, onDomain, sample = false }: { api: DomainApi; onDomain: (domain: DomainView) => void; sample?: boolean }) {
  const t = useTranslations("app.domain");
  const refusalText = useRefusalText();
  const [value, setValue] = useState("");
  const [error, setError] = useState<ReactNode>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy) return;
    const checked = normalizeHostname(value);
    if (!checked.ok) {
      setError(t.rich(`problems.${checked.problem}`, bdi));
      return;
    }
    setBusy(true);
    const answer = await api.connect(checked.host);
    setBusy(false);
    if (!answer.ok) {
      setError(refusalText.rich(answer));
      return;
    }
    toast({ title: t(sample ? "sample.connected" : "connected"), tone: "success" });
    onDomain(answer.domain);
  };
  return (
    <FieldGroup title={t("groups.connect")} description={t.rich("connectLead", bdi)}>
      <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-4">
        <TextInput
          label={t("field")}
          icon={Globe}
          ltr
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("placeholder")}
          hint={t.rich("hint", bdi)}
          error={error}
          value={value}
          onValue={(next) => {
            setValue(next);
            setError(undefined);
          }}
        />
        <FormActions>
          <Button type="submit" variant="primary" size="md" loading={busy}>
            {t("connect")}
          </Button>
        </FormActions>
      </form>
    </FieldGroup>
  );
}

/** The state in plain words: what works, or the first thing missing. */
function useStateText() {
  const t = useTranslations("app.domain");
  const { account } = useSite();
  return (domain: DomainView): ReactNode => {
    if (domain.forwarding) return t.rich("states.forwarding", { ...bdi, address: pageAddress(account.username) });
    if (domain.status === "active") return t.rich("states.active", bdi);
    if (domain.problem) return t.rich(`problem.${domain.problem}`, bdi);
    return t.rich(`states.${domain.status}`, bdi);
  };
}

function DomainPanel({ domain, api, onDomain, sample = false }: { domain: DomainView; api: DomainApi; onDomain: (domain: DomainView | null) => void; sample?: boolean }) {
  const t = useTranslations("app.domain");
  const format = useFormatter();
  const { account } = useSite();
  const refusalText = useRefusalText();
  const stateText = useStateText();
  const [checking, setChecking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState("");
  const host = domain.hostname;
  const live = domain.status === "active" && !domain.forwarding;

  const check = async () => {
    if (checking) return;
    setChecking(true);
    setSaid("");
    const answer = await api.check(domain);
    setChecking(false);
    if (!answer.ok) {
      toast({ title: refusalText.plain(answer), tone: "danger" });
      if (answer.error === "notFound") onDomain(null);
      return;
    }
    onDomain(answer.domain);
    // Said once in the live region below; the row above shows the same state for good.
    setSaid(answer.domain.status === "active" && !answer.domain.problem ? t("checkedActive") : t("checkedMissing"));
  };

  const remove = async () => {
    setRemoving(true);
    const answer = await api.remove();
    setRemoving(false);
    setConfirming(false);
    if (!answer.ok && answer.error !== "notFound") {
      toast({ title: refusalText.plain(answer), tone: "danger" });
      return;
    }
    toast({ title: t("removed"), tone: "success" });
    onDomain(null);
  };

  const copyAddress = async () => {
    toast(await copyText(`https://${host}`) ? { title: t("copied"), tone: "success" } : { title: t("copyFailed"), tone: "danger" });
  };

  return (
    <>
      <ListGroup
        title={t("groups.domain")}
        footer={domain.checkedAt ? t("checked", { when: format.dateTime(new Date(domain.checkedAt), { dateStyle: "medium", timeStyle: "short" }) }) : t("never")}
      >
        {/* The state's badge follows the domain in the title, so on a narrow phone it wraps under a long domain
            instead of taking a column of its own and squeezing the domain and the sentence under it. */}
        <ListRow
          icon={Globe}
          title={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <bdi dir="ltr" className="min-w-0 font-semibold wrap-anywhere">
                {host}
              </bdi>
              <Badge tone={domain.forwarding ? "neutral" : STATUS_TONE[domain.status]}>{t(domain.forwarding ? "status.forwarding" : `status.${domain.status}`)}</Badge>
            </span>
          }
          subtitle={stateText(domain)}
          subtitleWrap
        />
        {live && !sample ? <ListRow icon={ExternalLink} title={t("open")} href={`https://${host}`} external /> : null}
        {live ? <ListRow icon={Copy} title={t("copyAddress")} accessory="none" onClick={() => void copyAddress()} /> : null}
        <ListRow
          icon={RefreshCw}
          title={t(checking ? "checking" : "check")}
          accessory={checking ? <Spinner className="size-icon-sm text-fg-tertiary" /> : "none"}
          onClick={() => void check()}
        />
      </ListGroup>
      <p role="status" className="sr-only">
        {said}
      </p>
      {/* An active domain needs no records set, also while it forwards for want of Pro (nothing to do at the provider). */}
      {domain.status === "active" && !domain.problem ? null : <RecordsGroup records={domain.records} />}
      <ListGroup footer={t.rich("removeNote", { ...bdi, address: pageAddress(account.username) })}>
        <ListRow icon={Trash2} tone="danger" title={t("remove")} accessory="none" onClick={() => setConfirming(true)} />
      </ListGroup>
      <ConfirmDialog
        console
        open={confirming}
        onOpenChange={(open) => {
          if (!removing) setConfirming(open);
        }}
        title={t("removeTitle")}
        description={t.rich("removeBody", { ...bdi, host, address: pageAddress(account.username) })}
        confirmLabel={t("removeConfirm")}
        cancelLabel={t("cancel")}
        loading={removing}
        onConfirm={() => void remove()}
      />
    </>
  );
}

/** The records to set, each with its name and value to copy; phones stack them, nothing is cut off. */
function RecordsGroup({ records }: { records: readonly DomainRecord[] }) {
  const t = useTranslations("app.domain");
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="grid gap-2">
      <h2 id={titleId} className="px-4 text-small font-semibold text-fg-secondary">
        {t("groups.records")}
      </h2>
      <p className="px-4 text-small text-fg-secondary">{t.rich("recordsLead", bdi)}</p>
      <ul className="grid gap-2">
        {records.map((record) => (
          <li key={`${record.type} ${record.name} ${record.value}`} className="grid gap-3 rounded-lg bg-group p-4 lg:border lg:border-line">
            <p className="flex flex-wrap items-center gap-2 text-small text-fg-secondary">
              <Badge tone="outline" size="sm">
                <bdi dir="ltr">{record.type}</bdi>
              </Badge>
              {t.rich(`purpose.${record.purpose}`, bdi)}
            </p>
            <dl className="grid gap-2">
              <RecordField label={t("name")} value={record.name} copyLabel={t("copyName", { type: record.type })} />
              <RecordField label={t("value")} value={record.value} copyLabel={t("copyValue", { type: record.type })} />
            </dl>
          </li>
        ))}
      </ul>
      <p className="px-4 text-small text-fg-secondary">{t.rich("recordsHint", bdi)}</p>
    </section>
  );
}

function RecordField({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  const t = useTranslations("app.domain");
  const copy = async () => {
    toast(await copyText(value) ? { title: t("copied"), tone: "success" } : { title: t("copyFailed"), tone: "danger" });
  };
  // One <div> per name–value pair holding only its <dt> and <dd> (a valid list for axe and screen readers); the copy
  // button belongs to the value, so it sits in the <dd> beside it. The value's span follows the page's direction, so
  // in Arabic it starts on the right while the value itself reads left to right.
  return (
    <div className="grid gap-0.5">
      <dt className="text-caption text-fg-secondary">{label}</dt>
      <dd className="flex items-center gap-2">
        <span className="min-w-0 flex-1 font-mono text-small wrap-anywhere">
          <bdi dir="ltr">{value}</bdi>
        </span>
        <IconButton icon={Copy} label={copyLabel} onClick={() => void copy()} />
      </dd>
    </div>
  );
}
