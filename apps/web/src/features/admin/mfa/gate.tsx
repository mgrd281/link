"use client";

import { Button, Icon, Skeleton, toast } from "@linkyo/ui";
import { ArrowRight, Check, Copy, KeyRound, LogOut, Mail, RotateCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { FormError } from "@/features/account/auth/fields";
import { accountStore } from "@/features/account/store";
import { Link } from "@/i18n/navigation";

import { bdi, isolate } from "../bidi";
import { GateCard } from "../gate-card";
import { refreshLive } from "../live";
import type { MfaState } from "./answers";
import { startSetup, type CodeError } from "./client";
import { useCodeEntry, useCodeWords } from "./code-entry";
import { codeCheck, endSession } from "./flow";
import type { GateStep } from "./gate-step";
import { skipForNow } from "./skip";

const SetupQr = dynamic(() => import("./setup-qr").then((module) => module.SetupQr), { ssr: false, loading: () => <Skeleton className="aspect-square w-full rounded-md" /> });

interface CardProps {
  mfa: MfaState;
  owner: boolean;
  /** "Later", while the second step is no must; undefined once it is. */
  onSkip: (() => void) | undefined;
}

/**
 * The second step in front of the team area (H2.1): one card per state of the member (`gateStep`). While it is no must
 * every card can be skipped; back to the dashboard and another account are always there.
 */
export function MfaGate({ step, mfa, owner, accountId }: { step: Exclude<GateStep, "open">; mfa: MfaState; owner: boolean; accountId: string }) {
  // Back from another tab or app: an owner may have reset the second step meanwhile, or it was confirmed elsewhere.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void refreshLive();
    };
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  const props: CardProps = {
    mfa,
    owner,
    onSkip: mfa.required
      ? undefined
      : () => {
          skipForNow(accountId);
        },
  };
  if (step === "setup") return <SetupCard {...props} />;
  if (step === "mail") return <MailCard {...props} />;
  if (step === "lost") return <LostCard {...props} />;
  // Another factor is another card: what was typed for the old one goes.
  return step === "code" ? <CodeCard key={mfa.factor} {...props} /> : <ForeignCard key={mfa.factor} {...props} />;
}

/** The card's heading takes focus when the card appears or turns to its next `part`: a screen reader reads on from there. */
function useCardFocus(part?: string): string {
  const id = useId();
  useEffect(() => {
    document.getElementById(id)?.focus();
  }, [id, part]);
  return id;
}

/** The ways on that every card ends with: past it (while that is allowed), the dashboard, another account. */
function WaysOut({ skip, onSkip }: { skip: string; onSkip: (() => void) | undefined }) {
  const t = useTranslations("admin.gate");
  return (
    <div className="grid grid-cols-1 gap-2">
      {onSkip ? (
        <Button size="lg" block onClick={onSkip}>
          {skip}
        </Button>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <Link href="/app" className="inline-flex min-h-touch-target items-center rounded-md text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
          {t("backToApp")}
        </Link>
        <button
          type="button"
          onClick={() => {
            accountStore.logOut();
          }}
          className="inline-flex min-h-touch-target items-center rounded-md text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
        >
          {t("switchAccount")}
        </button>
      </div>
    </div>
  );
}

/** The only owner has nobody to ask: the database does it (docs/TEAM_MFA.md). */
function OwnerHelp() {
  const t = useTranslations("admin.mfa.code");
  return <p>{t.rich("lostOwner", { bdi })}</p>;
}

const Arrow = () => <Icon icon={ArrowRight} size="md" />;

interface CodeFormProps {
  factor: string;
  /** The factor is not the member's own yet: a right code makes it so. */
  registers: boolean;
  submit: string;
  describedBy: string;
  /** Takes focus at once: on the cards that ask for nothing else. */
  focused?: boolean;
  onBusy?: (busy: boolean) => void;
  onMail?: () => void;
  /** Between the boxes and the button. */
  after?: ReactNode;
}

function CodeForm({ factor, registers, submit, describedBy, focused = false, onBusy, onMail, after }: CodeFormProps) {
  const [check] = useState(() => codeCheck(factor, registers));
  const entry = useCodeEntry(async (code) => {
    onBusy?.(true);
    const outcome = await check(code);
    onBusy?.(false);
    // "mail": the gate has looked again and shows the card for it; the card shows it as well, should that look fail.
    if (outcome === "mail") onMail?.();
    return outcome === "open" || outcome === "mail" ? null : outcome;
  }, describedBy);
  const { id } = entry;
  useEffect(() => {
    if (focused) document.getElementById(id)?.focus();
  }, [id, focused]);
  return (
    <form
      noValidate
      aria-busy={entry.busy}
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        entry.submit();
      }}
      className="grid grid-cols-1 gap-5"
    >
      {entry.field}
      {after}
      <Button type="submit" variant="primary" size="lg" block loading={entry.busy} trailing={<Arrow />}>
        {submit}
      </Button>
    </form>
  );
}

function CodeCard({ mfa, owner, onSkip }: CardProps) {
  const t = useTranslations("admin.mfa.code");
  const id = useId();
  return (
    <GateCard id={id} icon={KeyRound} title={t("title")} lead={t.rich("lead", { bdi })}>
      <CodeForm factor={mfa.factor ?? ""} registers={false} submit={t("submit")} describedBy={`${id}-lead`} focused />
      <div className="grid grid-cols-1 gap-2 rounded-lg bg-canvas-muted p-4 text-small text-fg-secondary">
        <h2 className="text-small font-semibold text-fg">{t("lostTitle")}</h2>
        <p>{t("lostBody")}</p>
        {owner ? <OwnerHelp /> : null}
      </div>
      <WaysOut skip={t("skip")} onSkip={onSkip} />
    </GateCard>
  );
}

function ForeignCard(props: CardProps) {
  const { mfa, owner, onSkip } = props;
  const t = useTranslations("admin.mfa");
  const id = useId();
  const [mail, setMail] = useState(false);
  if (mail) return <MailCard {...props} />;
  return (
    <GateCard id={id} icon={ShieldAlert} title={t("foreign.title")} lead={t("foreign.lead")}>
      <CodeForm
        factor={mfa.factor ?? ""}
        registers
        submit={t("code.submit")}
        describedBy={`${id}-lead`}
        focused
        onMail={() => {
          setMail(true);
        }}
      />
      <div className="grid grid-cols-1 gap-2 rounded-lg bg-canvas-muted p-4 text-small text-fg-secondary">
        <p>{t("foreign.notMine")}</p>
        {owner ? <OwnerHelp /> : null}
      </div>
      <WaysOut skip={t("setup.later")} onSkip={onSkip} />
    </GateCard>
  );
}

function MailCard({ onSkip }: CardProps) {
  const t = useTranslations("admin.mfa");
  const id = useCardFocus();
  return (
    <GateCard id={id} icon={Mail} title={t("mail.title")} lead={t.rich("mail.lead", { bdi })}>
      <Button
        variant="primary"
        size="lg"
        block
        icon={LogOut}
        onClick={() => {
          accountStore.logOut();
        }}
      >
        {t("mail.submit")}
      </Button>
      <WaysOut skip={t("setup.later")} onSkip={onSkip} />
    </GateCard>
  );
}

function LostCard({ owner, onSkip }: CardProps) {
  const t = useTranslations("admin.mfa");
  const id = useCardFocus();
  return (
    <GateCard id={id} icon={ShieldAlert} title={t("lost.title")} lead={t("lost.lead")}>
      {owner ? (
        <div className="rounded-lg bg-canvas-muted p-4 text-small text-fg-secondary">
          <OwnerHelp />
        </div>
      ) : null}
      <WaysOut skip={t("setup.later")} onSkip={onSkip} />
    </GateCard>
  );
}

interface Key {
  id: string;
  secret: string;
  uri: string;
  until: number;
}

/** Explains first; the key is made when the member asks for it. */
function SetupCard(props: CardProps) {
  const { mfa, onSkip } = props;
  const t = useTranslations("admin.mfa.setup");
  const words = useCodeWords();
  const session = useTranslations("admin.mfa.errors");
  const [mail, setMail] = useState(false);
  const [key, setKey] = useState<Key | null>(null);
  const id = useCardFocus(key?.id);
  const [error, setError] = useState<CodeError | null>(null);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    // The code from the mailbox was not typed in this session: the database would refuse the new factor.
    if (!mfa.mailFresh) {
      setMail(true);
      return;
    }
    setBusy(true);
    setError(null);
    const setup = await startSetup();
    if (setup.ok) {
      setBusy(false);
      setKey(setup);
      return;
    }
    if (setup.error === "session") {
      endSession(session("session"));
      return;
    }
    // Another factor was confirmed meanwhile: look again, the gate then shows its card.
    if (setup.error === "blocked") await refreshLive();
    setBusy(false);
    // The words for "off" lead on by "later", which is there only while the second step is no must.
    setError(setup.error === "off" && !onSkip ? "failed" : setup.error);
  };

  if (mail) return <MailCard {...props} />;
  return (
    <GateCard id={id} icon={ShieldCheck} title={t("title")} lead={key ? t("scan") : t("lead")}>
      <FormError message={error ? words(error) : null} />
      {key ? (
        <KeyStep
          key={key.id}
          setup={key}
          describedBy={`${id}-lead`}
          renewing={busy}
          onRenew={() => void start()}
          onMail={() => {
            setMail(true);
          }}
        />
      ) : (
        <Button variant="primary" size="lg" block loading={busy} onClick={() => void start()} trailing={<Arrow />}>
          {t("start")}
        </Button>
      )}
      <WaysOut skip={t("later")} onSkip={onSkip} />
    </GateCard>
  );
}

/** The key as a picture and as text, and the first code from the app; five minutes later a new key is needed. */
function KeyStep({ setup, describedBy, renewing, onRenew, onMail }: { setup: Key; describedBy: string; renewing: boolean; onRenew: () => void; onMail: () => void }) {
  const t = useTranslations("admin.mfa.setup");
  const [expired, setExpired] = useState(false);
  const checking = useRef(false);
  const againId = useId();
  useEffect(() => {
    let timer = window.setTimeout(expire, setup.until - Date.now());
    function expire() {
      // A code is on its way: let it arrive first.
      if (checking.current) {
        timer = window.setTimeout(expire, 1000);
        return;
      }
      setExpired(true);
      // The code was right and only the network broke after it: the gate then asks to confirm the factor.
      void refreshLive();
    }
    return () => {
      window.clearTimeout(timer);
    };
  }, [setup.until]);
  useEffect(() => {
    if (expired) document.getElementById(againId)?.focus();
  }, [expired, againId]);

  if (expired) {
    return (
      <div className="grid grid-cols-1 gap-4">
        <p role="status" id={`${againId}-why`} className="text-body">
          {t.rich("expired", { bdi })}
        </p>
        <Button id={againId} aria-describedby={`${againId}-why`} variant="primary" size="lg" block icon={RotateCw} loading={renewing} onClick={onRenew}>
          {t("again")}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="mx-auto w-3/4 rounded-xl border border-line bg-white p-2 text-ink">
        <SetupQr uri={setup.uri} label={t.markup("qr", { bdi: isolate })} />
      </div>
      <KeyText secret={setup.secret} />
      <CodeForm
        factor={setup.id}
        registers
        submit={t("submit")}
        describedBy={describedBy}
        onBusy={(busy) => {
          checking.current = busy;
        }}
        onMail={onMail}
        after={<p className="text-small text-fg-secondary">{t("others")}</p>}
      />
    </div>
  );
}

/** The same key to type or copy: on the phone itself nobody can scan its own screen. */
function KeyText({ secret }: { secret: string }) {
  const t = useTranslations("admin.mfa.setup");
  const [copied, setCopied] = useState(false);
  const groups = secret.match(/.{1,4}/g)?.join(" ") ?? secret;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
      toast({ title: t("copyFailed"), tone: "danger" });
    }
  };
  return (
    <div className="grid grid-cols-1 gap-2">
      <p className="text-small text-fg-secondary">{t("key")}</p>
      <div className="grid grid-cols-1 gap-3 rounded-lg bg-canvas-muted p-4">
        <code dir="ltr" className="select-all font-mono text-body wrap-anywhere text-fg">
          {groups}
        </code>
        <Button size="md" icon={copied ? Check : Copy} className="justify-self-start" onClick={() => void copy()}>
          {copied ? t("copied") : t("copy")}
        </Button>
        <span role="status" className="sr-only">
          {copied ? t("copied") : ""}
        </span>
      </div>
    </div>
  );
}
