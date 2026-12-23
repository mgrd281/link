"use client";

import { Button, Icon, icons, TextArea, TextField } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";

import { useEarlyInput } from "@/lib/early-input";

import { CONTACT_FIELDS, CONTACT_LIMITS, contactProblems, type ContactField, type ContactInput } from "./form";

type Failure = "server" | "tooMany" | "unavailable";

/**
 * The contact form (/kontakt, ADR 0131): a name if one likes, the address to answer to, the message. Sent once, to
 * Linkyo's own mailbox; nothing is kept in the browser and no cookie is set. When it cannot be sent, what was typed stays
 * in the form and the line names the e-mail address, so there is always a way on.
 */
export function ContactForm({ contact, policy, marker }: { contact: string; policy: string | null; marker: string | null }) {
  const t = useTranslations("contact");
  const locale = useLocale() as ContactInput["locale"];
  const id = useId();
  const early = useEarlyInput();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [more, setMore] = useState("");
  const [problems, setProblems] = useState<readonly ContactField[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const doneTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (done !== null) doneTitle.current?.focus();
  }, [done]);

  const correct = (fields: readonly ContactField[]) => {
    setProblems(fields);
    document.getElementById(`${id}-${fields[0] ?? "message"}`)?.focus();
  };
  const change = (field: ContactField, set: (value: string) => void) => (event: { target: { value: string } }) => {
    set(event.target.value);
    setProblems((current) => current.filter((entry) => entry !== field));
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The button only looks busy (`Button loading`): Enter in a field would send the same message a second time.
    if (busy) return;
    setFailure(null);
    const found = contactProblems({ email, message });
    if (found.length > 0) {
      correct(found);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message, more, locale } satisfies ContactInput),
      });
      if (response.status === 201) {
        setDone(email.trim());
        setMessage("");
        return;
      }
      if (response.status === 400) {
        const { fields } = (await response.json().catch(() => ({}))) as { fields?: unknown };
        correct(CONTACT_FIELDS.filter((field) => Array.isArray(fields) && fields.includes(field)));
        return;
      }
      setFailure(response.status === 429 ? "tooMany" : response.status === 409 ? "unavailable" : "server");
    } catch {
      setFailure("server");
    } finally {
      setBusy(false);
    }
  };

  if (done !== null) {
    return (
      <div className="grid justify-items-start gap-4" data-contact-done>
        <h3 ref={doneTitle} tabIndex={-1} className="flex items-start gap-3 text-title outline-none">
          <Icon icon={icons.success} size="lg" className="shrink-0 text-success-strong" />
          {t("done.title")}
        </h3>
        <p className="max-w-prose text-body text-pretty text-fg-secondary">{t.rich("done.body", { email: () => <bdi className="wrap-anywhere">{done}</bdi> })}</p>
        <Button type="button" variant="secondary" size="lg" onClick={() => setDone(null)}>
          {t("done.another")}
        </Button>
      </div>
    );
  }

  return (
    <form method="dialog" noValidate onSubmit={(event) => void submit(event)} className="grid max-w-prose grid-cols-1 gap-6" data-contact-form>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <TextField ref={early(setName)} id={`${id}-name`} label={t("form.name")} value={name} onChange={(event) => setName(event.target.value)} maxLength={CONTACT_LIMITS.name.max} autoComplete="name" size="auto" />
        <TextField
          ref={early(setEmail)}
          id={`${id}-email`}
          type="email"
          label={t("form.email")}
          value={email}
          onChange={change("email", setEmail)}
          maxLength={CONTACT_LIMITS.email.max}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          ltr
          size="auto"
          error={problems.includes("email") ? t("errors.email") : undefined}
          required
          live
        />
      </div>
      <TextArea
        ref={early(setMessage)}
        id={`${id}-message`}
        label={t("form.message")}
        value={message}
        onChange={change("message", setMessage)}
        maxLength={CONTACT_LIMITS.message.max}
        count={{ limitLabel: t("form.limit") }}
        rows={5}
        error={problems.includes("message") ? t.markup("errors.message", { min: CONTACT_LIMITS.message.min, bdi: (chunks) => chunks }) : undefined}
        required
        live
      />
      {/* For programs that fill in every field: out of sight, out of the tab order and out of the accessibility tree. */}
      <div aria-hidden hidden>
        <input type="text" name="more" tabIndex={-1} autoComplete="off" value={more} onChange={(event) => setMore(event.target.value)} />
      </div>
      <p className="text-small text-pretty text-fg-secondary">
        {t.rich("form.privacy", {
          policy: (chunks) =>
            policy === null ? (
              chunks
            ) : (
              <a href={policy} target="_blank" rel="noopener" className="rounded-xs font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
                {chunks}
              </a>
            ),
        })}
        {marker ? (
          <>
            {" "}
            <bdi lang="de" data-review-marker className="font-semibold text-fg">
              {marker}
            </bdi>
          </>
        ) : null}
      </p>
      <div aria-live="polite" className="empty:hidden">
        {failure ? (
          <p role="alert" className="flex items-start gap-2 text-body text-danger-strong">
            <Icon icon={icons.error} size="md" className="mt-0.5 shrink-0" />
            <span className="min-w-0">{t.rich(`errors.${failure}`, { email: () => <bdi className="wrap-anywhere">{contact}</bdi> })}</span>
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="primary" size="cta" icon={icons.send} loading={busy} className="justify-self-stretch sm:justify-self-start">
        {t("form.submit")}
      </Button>
    </form>
  );
}
