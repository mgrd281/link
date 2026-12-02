"use client";

import type { MediaKit } from "@linkyo/blocks";
import { kitEmail } from "@linkyo/blocks/media-kit";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { Icon } from "@linkyo/ui";
import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { TextInput } from "../form";
import { FieldGroup } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import { PageWords, type KitFocus } from "./kit-preview";
import { pagePart } from "./kit-words";
import { useKitErrorText } from "./reach-sheet";
import { KIT_EMAIL_FIELD, useKitChange } from "./status-panel";
import { contactEmailError } from "./validate-kit";

/** The contact fields as typed: every one a text, empty when not given. */
type ContactFields = Record<"email" | "representedBy" | "reply" | "status" | "statusUntil", string>;

const fieldsOf = (kit: MediaKit): ContactFields => ({
  email: kit.email ?? "",
  representedBy: kit.representedBy ?? "",
  reply: kit.reply ?? "",
  status: kit.status ?? "",
  statusUntil: kit.statusUntil ?? "",
});

/**
 * The kit's business contact (ADR 0095): the address brands write to (the page's own unless another is given),
 * the agency that takes bookings, the reply time and the availability with the day it ends. The fields are written
 * when they are left, on Enter, and when the screen is left (as Settings › Visibility does); each write is one undo
 * step. A badly formed address is said under its field and kept out of the page; it stays in its field while the
 * other fields are written. The enquiry's subject is shown as brands will receive it, in the page's language and
 * marked with it.
 */
export function ContactGroup({ onFocus }: { onFocus: (focus: KitFocus) => void }) {
  const t = useTranslations("app.mediaKit.contact");
  const tSections = useTranslations("app.mediaKit.sections");
  const errorText = useKitErrorText();
  const { doc } = useSite();
  const { kit, change } = useKitChange();
  const saved = fieldsOf(kit);
  const [fields, setFields] = useState(saved);
  const [emailChecked, setEmailChecked] = useState(false);
  // An undo, a redo or a change from another device brings other values: a field follows only when its own value
  // moved, so a badly formed address, which is never saved, stays as typed with its error while another field is
  // written. (`shown` is the value of this render, so the order of the two updates does not matter.)
  const [shown, setShown] = useState(saved);
  if (JSON.stringify(shown) !== JSON.stringify(saved)) {
    setShown(saved);
    setFields((current) => {
      const next = { ...current };
      for (const key of Object.keys(saved) as (keyof ContactFields)[]) if (shown[key] !== saved[key]) next[key] = saved[key];
      return next;
    });
  }
  const emailError = contactEmailError(fields.email);
  const commit = (current: ContactFields = fields) => {
    const email = current.email.trim();
    const status = current.status.trim();
    change({
      // A badly formed address waits in its field: the page keeps the one it has.
      ...(contactEmailError(email) ? {} : { email: email || undefined }),
      representedBy: current.representedBy.trim() || undefined,
      reply: current.reply.trim() || undefined,
      status: status || undefined,
      // A date without the availability it ends has nothing to end.
      statusUntil: status && current.statusUntil ? current.statusUntil : undefined,
    });
  };
  // Leaving the screen with a field still focused writes it too.
  const typed = useRef(fields);
  const write = useRef(commit);
  useEffect(() => {
    typed.current = fields;
    write.current = commit;
  });
  useEffect(() => () => write.current(typed.current), []);

  const fromPage = kitEmail({ profile: { ...doc.profile, mediaKit: { ...kit, email: undefined } }, blocks: doc.blocks });
  const set = (patch: Partial<ContactFields>) => setFields((current) => ({ ...current, ...patch }));
  const leave = () => commit();
  const enter = (event: { key: string }) => {
    if (event.key === "Enter") commit();
  };
  const focus = () => onFocus({ section: "contact" });

  return (
    <FieldGroup title={tSections("contact")} titleId={NAV_ANCHORS.kitContact}>
      <TextInput
        id={KIT_EMAIL_FIELD}
        label={t("email")}
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        ltr
        value={fields.email}
        placeholder={fromPage ?? undefined}
        hint={fields.email.trim() === "" && fromPage ? t("fromPage", { email: fromPage }) : t("emailHint")}
        error={emailChecked ? errorText(emailError ?? undefined) : undefined}
        onValue={(email) => set({ email })}
        onFocus={focus}
        onBlur={() => {
          setEmailChecked(true);
          leave();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") setEmailChecked(true);
          enter(event);
        }}
        enterKeyHint="done"
      />
      <TextInput
        label={t("represented")}
        hint={t("representedHint")}
        value={fields.representedBy}
        maxLength={MEDIA_KIT_LIMITS.represented}
        onValue={(representedBy) => set({ representedBy })}
        onFocus={focus}
        onBlur={leave}
        onKeyDown={enter}
        enterKeyHint="done"
      />
      <TextInput label={t("reply")} hint={t("replyHint")} value={fields.reply} maxLength={MEDIA_KIT_LIMITS.reply} onValue={(reply) => set({ reply })} onFocus={focus} onBlur={leave} onKeyDown={enter} enterKeyHint="done" />
      <TextInput label={t("status")} hint={t("statusHint")} value={fields.status} maxLength={MEDIA_KIT_LIMITS.status} onValue={(status) => set({ status })} onFocus={focus} onBlur={leave} onKeyDown={enter} enterKeyHint="done" />
      {fields.status.trim() ? (
        <TextInput
          label={t("until")}
          type="date"
          value={fields.statusUntil}
          onValue={(statusUntil) => {
            set({ statusUntil });
            // A date picker has no blur to wait for on every platform: a picked day is written at once.
            commit({ ...fields, statusUntil });
          }}
          onFocus={focus}
          onBlur={leave}
        />
      ) : null}
      {/* What brands' e-mails start with, in the page's language: read only, set apart from the fields by a hairline
          and led by the envelope, as a line of the e-mail it previews. */}
      <PageWords>
        {(words) => (
          <p data-kit-subject className="flex items-start gap-3 border-t border-line pt-5 text-small font-regular text-fg-secondary">
            <Icon icon={Mail} size="sm" className="mt-0.5 shrink-0 text-fg-tertiary" />
            <span className="min-w-0 text-pretty wrap-anywhere">
              {t.rich("subject", { subject: words("enquiry.subject", { name: doc.profile.displayName }), page: pagePart(doc.profile.locale) })}
            </span>
          </p>
        )}
      </PageWords>
    </FieldGroup>
  );
}
