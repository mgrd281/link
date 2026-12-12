"use client";

import { Button, cn, ConfirmDialog, Icon, icons, IconButton, KpiTile, toast } from "@linkyo/ui";
import { HeartHandshake, MailCheck, Scale, ShieldCheck } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import { bridgeAvailable } from "@/features/app-mode/bridge";
import { appDownload } from "@/features/app-mode/bridge-files";
import { FAN_CONFIRM_DAYS, FAN_LIST_PAGE, FAN_UNSUBSCRIBED_DAYS } from "@/features/fans/limits";
import { fansCsv, type Fan, type FanList } from "@/features/fans/list";
import { Link } from "@/i18n/navigation";

import { blankBlock } from "../blocks";
import { legalStatus } from "../legal";
import { ListGroup, ListRow } from "../list";
import { Panel, Screen } from "../screen";
import { useSite } from "../site-context";

import { deleteFan, loadFans } from "./api";
import { LEGAL_HREF } from "./href";
import { sampleList } from "./sample";

/** The source the demo's samples name when the page has no sign-up block. */
const SAMPLE_SOURCE = "sample";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; list: FanList };

/** Real accounts: the list from GET /api/fans (asked again by "Try again" and after a failed delete). */
function useRealFans(enabled: boolean): [Load, () => void, (id: string) => void] {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadFans()
      .then((list) => {
        if (live) setLoad({ status: "ready", list });
      })
      .catch(() => {
        if (live) setLoad({ status: "error" });
      });
    return () => {
      live = false;
    };
  }, [enabled, round]);
  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    setRound((value) => value + 1);
  }, []);
  const drop = useCallback((id: string) => {
    setLoad((current) =>
      current.status === "ready"
        ? {
            status: "ready",
            list: {
              ...current.list,
              fans: current.list.fans.filter((fan) => fan.id !== id),
              counts: { ...current.list.counts, confirmed: Math.max(0, current.list.counts.confirmed - 1) },
            },
          }
        : current,
    );
  }, []);
  return [load, reload, drop];
}

/** Saves the list as a CSV file (in the iPhone app through the app: a WebView downloads nothing from a link). */
function downloadCsv(text: string, name: string) {
  // A byte order mark first, so spreadsheet apps read the file as UTF-8.
  const file = new Blob([String.fromCharCode(0xfeff), text], { type: "text/csv;charset=utf-8" });
  if (bridgeAvailable()) {
    void appDownload(file, name);
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

/** A calm card: an icon, a title, a sentence and what to do. */
function Note({ icon, title, body, children, tone = "default" }: { icon: typeof icons.info; title: string; body: ReactNode; children?: ReactNode; tone?: "default" | "sample" }) {
  return (
    <Panel>
      <div className="flex items-start gap-4" {...(tone === "sample" ? { "data-fans-sample": "" } : {})}>
        <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-selected text-selected-fg">
          <Icon icon={icon} size="md" />
        </span>
        <div className="grid min-w-0 justify-items-start gap-2">
          <h2 className="text-title rtl:tracking-normal">{title}</h2>
          <p className="max-w-prose text-small font-regular text-pretty text-fg-secondary">{body}</p>
          {children}
        </div>
      </div>
    </Panel>
  );
}

/** A link as the dashboard draws one: body coloured, bold, an icon, `hover:text-link-hover`, on its own line. */
function StandaloneLink({ href, icon, children }: { href: string; icon: typeof icons.info; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "relative inline-flex items-center gap-2 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring",
        "before:absolute before:inset-x-0 before:-inset-y-3 pointer-fine:before:hidden",
      )}
    >
      <Icon icon={icon} size="sm" className="shrink-0" />
      {children}
    </Link>
  );
}

/**
 * The Fans screen (ADR 0122): the creator's fan list. The numbers (confirmed, waiting for their link, left lately),
 * every confirmed address with when and through which sign-up block, deleting one, the CSV export, and how an address
 * gets onto the list (double opt-in). The demo shows labelled samples and keeps nothing; a real account reads its own
 * list (GET /api/fans). Before the fan list is switched on, or while the legal notice is incomplete, the screen says
 * why the page shows no form yet. Its own route, loaded on its own: the dashboard's first load carries none of it.
 */
export function FansScreen() {
  const t = useTranslations("app.fans");
  const tFields = useTranslations("app.fields");
  const format = useFormatter();
  const locale = useLocale();
  const { doc, site, label, edit } = useSite();
  const demo = accountStore.demo;
  const [real, reload, drop] = useRealFans(!demo);
  const signUps = doc.blocks.filter((block) => block.type === "newsletter");
  const [now] = useState(() => new Date());
  const [sample, setSample] = useState<FanList>(() => sampleList(now, signUps[0]?.id ?? SAMPLE_SOURCE));
  const load: Load = demo ? { status: "ready", list: sample } : real;
  const [shown, setShown] = useState(FAN_LIST_PAGE);
  const [removing, setRemoving] = useState<Fan | null>(null);
  const [busy, setBusy] = useState(false);
  const legalDone = legalStatus(site.legal) === "complete";

  const sourceName = useMemo(() => {
    const byId = new Map(doc.blocks.map((block) => [block.id, block]));
    // The demo's samples name the page's first sign-up block; without one there is no source to name (not a removed one).
    return (id: string) => {
      const block = byId.get(id);
      if (block) return label(block);
      return id === SAMPLE_SOURCE ? null : t("sourceGone");
    };
  }, [doc.blocks, label, t]);

  const rowLine = (when: string, source: string | null) => (source === null ? when : t("list.row", { date: when, source }));
  const list = load.status === "ready" ? load.list : null;
  const fans = list?.fans ?? [];
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);

  const exportCsv = () => {
    if (!list) return;
    const csv = fansCsv(list.fans, { email: t("csv.email"), confirmed: t("csv.confirmed"), source: t("csv.source") }, (id) => sourceName(id) ?? "");
    downloadCsv(csv, demo ? t("csv.fileSample") : t("csv.file", { date: new Date().toISOString().slice(0, 10) }));
  };

  const remove = async () => {
    const fan = removing;
    if (!fan) return;
    setBusy(true);
    try {
      if (demo) {
        setSample((current) => ({ ...current, fans: current.fans.filter((item) => item.id !== fan.id), counts: { ...current.counts, confirmed: Math.max(0, current.counts.confirmed - 1) } }));
      } else {
        await deleteFan(fan.id);
        drop(fan.id);
      }
      toast({ title: t("delete.done") });
    } catch {
      toast({ title: t("delete.failed"), tone: "danger" });
      reload();
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const addBlock = () => edit({ mode: "create", block: blankBlock("newsletter", { artist: "", newsletter: tFields("newsletterDefault") }) });

  return (
    <Screen
      title={t("title")}
      lead={t("lead")}
      actions={
        <Button icon={icons.download} onClick={exportCsv} disabled={fans.length === 0}>
          {t("csv.action")}
        </Button>
      }
    >
      {demo ? <Note icon={icons.info} title={t("sample.title")} body={t("sample.body")} tone="sample" /> : null}

      {load.status === "error" ? (
        <Note icon={icons.warning} title={t("error.title")} body={t("error.body")}>
          <Button onClick={reload}>{t("error.retry")}</Button>
        </Note>
      ) : null}

      {list && !list.available ? <Note icon={MailCheck} title={t("off.title")} body={t("off.body")} /> : null}

      {list?.available && !demo && !legalDone ? (
        <Note icon={Scale} title={t("legal.title")} body={t("legal.body")}>
          <StandaloneLink href={LEGAL_HREF} icon={Scale}>
            {t("legal.action")}
          </StandaloneLink>
        </Note>
      ) : null}

      {/* KpiTile is a <dt>/<dd> pair: the three belong to one description list. */}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-busy={load.status === "loading" || undefined}>
        <KpiTile label={t("counts.confirmed")} value={list ? number(list.counts.confirmed) : "–"} loading={load.status === "loading"} footer={list ? t("counts.cap", { count: number(list.counts.confirmed), cap: number(list.cap) }) : undefined} />
        <KpiTile label={t("counts.pending")} value={list ? number(list.counts.pending) : "–"} loading={load.status === "loading"} footer={t("counts.pendingNote", { days: FAN_CONFIRM_DAYS })} />
        <KpiTile label={t("counts.left")} value={list ? number(list.counts.unsubscribed) : "–"} loading={load.status === "loading"} footer={t("counts.leftNote", { days: FAN_UNSUBSCRIBED_DAYS })} />
      </dl>

      {list && fans.length === 0 ? (
        <Note icon={HeartHandshake} title={t("empty.title")} body={signUps.length > 0 ? t("empty.bodyBlock") : t("empty.body")}>
          {signUps.length === 0 && list.available ? <Button onClick={addBlock}>{t("empty.action")}</Button> : null}
        </Note>
      ) : null}

      {fans.length > 0 ? (
        <ListGroup title={t("list.title")} trailing={<span className="text-small text-fg-secondary">{number(fans.length)}</span>} footer={demo ? t("sample.footer") : undefined}>
          {fans.slice(0, shown).map((fan) => (
            <ListRow
              key={fan.id}
              icon={MailCheck}
              title={<bdi dir="ltr">{fan.email}</bdi>}
              subtitle={rowLine(date(fan.confirmedAt), sourceName(fan.source))}
              accessory={<IconButton icon={icons.delete} label={t("delete.label", { email: fan.email })} onClick={() => setRemoving(fan)} />}
            />
          ))}
        </ListGroup>
      ) : null}
      {fans.length > shown ? (
        <Button variant="ghost" className="justify-self-start" onClick={() => setShown((value) => value + FAN_LIST_PAGE)}>
          {t("list.more", { count: number(fans.length - shown) })}
        </Button>
      ) : null}

      <Panel title={t("optIn.title")}>
        <ol className="grid list-decimal gap-2 ps-5 text-small font-regular text-fg-secondary">
          <li>{t("optIn.form")}</li>
          <li>{t("optIn.mail")}</li>
          <li>{t("optIn.confirm", { days: FAN_CONFIRM_DAYS })}</li>
          <li>{t("optIn.leave")}</li>
        </ol>
        <p className="flex items-start gap-2 text-small font-regular text-fg-secondary">
          <Icon icon={ShieldCheck} size="sm" className="mt-0.5 shrink-0" />
          {t("privacy")}
        </p>
      </Panel>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setRemoving(null);
        }}
        title={t("delete.title")}
        description={t.rich("delete.body", { email: removing?.email ?? "", bdi: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
        confirmLabel={t("delete.confirm")}
        cancelLabel={t("delete.cancel")}
        onConfirm={() => void remove()}
        destructive
        loading={busy}
      />
    </Screen>
  );
}
