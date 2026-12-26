"use client";

import { Banner, Button, Card, ConfirmDialog, downIcon, IconButton, icons, Select, Sheet, Skeleton, toast, upIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, type ReactNode } from "react";

import { formatMinutes, listComma } from "@/features/bookings/format";
import { checkVideoLink } from "@/features/bookings/video-link";
import type { WithdrawalRight } from "@/features/legal/visitor-withdrawal";
import { haptic } from "@/lib/haptics";

import { Disclosure } from "../disclosure";
import { TextAreaInput, TextInput } from "../form";
import { useRowFocus } from "../row-focus";
import { SwitchRow } from "../switch-row";

import { Tile } from "../tile";
import { useBookings } from "./context";
import { toFirstInvalid } from "./first-invalid";
import { PaidNote } from "./paid-note";
import { errorCode, OFFER_PRICES, PLACE_KINDS, type Approval, type Currency, type Offer, type OfferPrice, type Place, type PlaceInput, type PlaceKind, type Service, type ServiceInput, type ServiceOption } from "./types";
import { useDiscard } from "./use-discard";
import { useBookingWords } from "./words";

/*
 * Leistungen (ADR 0110 §14): the services (at most 20, in the order visitors see them) and the places (at most 6). A
 * service's sheet shows its title, then a row of Dauer, Ort and Preis per option, then its description; buffers,
 * notice, window, approval and "aktiv" sit under "Mehr Optionen". A place's sheet holds what visitors need of it: a
 * studio's address (public), a visit's area and travel times with "Hausbesuche erst bestätigen (empfohlen)" on by
 * default, a video link (checked by video-link.ts) or "Link schicke ich selbst", nothing more for the phone.
 *
 * A price is fixed or there is none (ADR 0143). With a price the creator says whether the contract can be withdrawn from:
 * "Ja" is chosen already, an exception shows the law's own words, which come from the server page (`law`), never with
 * this code. An option saved before with another price is not bookable and asks for its amount here.
 */

export const MAX_SERVICES = 20;
export const MAX_PLACES = 6;
const MAX_OPTIONS = 8;
/** The durations offered first (ADR 0110 §14's setup); any other is typed. */
const DURATIONS = [15, 30, 45, 60, 90] as const;
const BUFFERS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
const NOTICES = [0, 60, 120, 240, 720, 1440, 2880, 10080] as const;
const WINDOWS = [7, 14, 30, 60, 90, 180, 365] as const;
const CURRENCIES: readonly Currency[] = ["EUR", "USD", "GBP", "CHF"];
export const MAX_CENTS = 1_000_000;
const PLACE_ICON: Readonly<Record<PlaceKind, typeof icons.place>> = { studio: icons.place, visit: icons.home, video: icons.video, phone: icons.phone };

type Editing = { kind: "service"; id: string | null } | { kind: "place"; id: string | null } | null;

/** The words of § 312g (2) BGB for the two exceptions, in German (`EXCEPTION_LAW`). */
export type ExceptionLaw = Readonly<Record<Exclude<WithdrawalRight, "standard">, string>>;

const isOldPrice = (option: Pick<ServiceOption, "priceMode">) => option.priceMode === "from" || option.priceMode === "on_request";

export function ServicesPane({ law }: { law: ExceptionLaw }) {
  const t = useTranslations("app.bookings.services");
  const words = useBookingWords();
  const { client, state, version, revision, setRevision, refresh, locale } = useBookings();
  const servicesId = useId();
  const placesId = useId();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.offer().then(
      (next) => {
        if (live) {
          setOffer(next);
          setProblem(null);
        }
      },
      (error: unknown) => {
        if (live) setProblem(words.errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [client, version, attempt, words]);

  /** Saves a whole list (an item's position is its order) and reads the offer again. */
  async function save(work: () => Promise<{ revision: number }>): Promise<boolean> {
    setSaving(true);
    try {
      const answer = await work();
      setRevision(answer.revision);
      setProblem(null);
      haptic();
      refresh();
      setAttempt((count) => count + 1);
      return true;
    } catch (error) {
      // Another tab saved first: read everything again, then say so.
      if (errorCode(error) === "conflict") refresh();
      setProblem(words.errorText(error));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const saveServices = (services: ServiceInput[]) => (client ? save(() => client.saveServices(services, revision)) : Promise.resolve(false));
  const savePlaces = (places: PlaceInput[]) => (client ? save(() => client.savePlaces(places, revision)) : Promise.resolve(false));

  // The arrows stay focusable (`aria-disabled`) while they rest: at an end, and while the list is on its way.
  const move = (index: number, by: -1 | 1) => {
    if (!offer || saving || !offer.services[index + by]) return;
    const list = offer.services.slice();
    const [item] = list.splice(index, 1);
    if (!item) return;
    list.splice(index + by, 0, item);
    setOffer({ ...offer, services: list });
    void saveServices(list);
  };

  if (!offer) {
    return problem ? (
      <Banner
        status="danger"
        title={problem}
        action={
          <Button size="sm" variant="secondary" onClick={() => setAttempt((count) => count + 1)}>
            {t("retry")}
          </Button>
        }
      />
    ) : (
      <div className="grid gap-3" aria-busy>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    );
  }

  const placeOf = (id: string) => offer.places.find((place) => place.id === id);
  const optionsLine = (service: Service) =>
    service.options
      .map((option) => [formatMinutes(locale, option.minutes), placeOf(option.placeId)?.label ?? "", words.priceOf(option.priceMode, option.priceCents, service.currency)].filter(Boolean).join(" · "))
      .join(listComma(locale));

  return (
    <div className="grid min-w-0 grid-cols-1 gap-8" data-bookings-services>
      {problem ? <Banner status="danger" title={problem} announce="assertive" /> : null}
      {state?.paid.reason ? <PaidNote reason={state.paid.reason} /> : null}
      <section aria-labelledby={servicesId} className="grid min-w-0 gap-2">
        <Heading id={servicesId} count={t("count", { count: offer.services.length, max: MAX_SERVICES })}>
          {t("title")}
        </Heading>
        {offer.services.length === 0 ? (
          <Card as="p" size="sm" className="text-small text-fg-secondary">{t("none")}</Card>
        ) : (
          // role="list": Safari (VoiceOver) drops the list semantics without it
          <Card as="ul" size="none" role="list" className="overflow-hidden">
            {offer.services.map((service, index) => (
              <li key={service.id} className="flex min-w-0 items-center gap-1 border-line pe-2 not-first:border-t" data-service={service.title}>
                <button
                  type="button"
                  onClick={() => setEditing({ kind: "service", id: service.id })}
                  className="flex min-h-touch-target min-w-0 flex-1 items-center gap-3 px-4 py-3 text-start transition-colors duration-micro hover:bg-hover focus-visible:focus-ring"
                >
                  <Tile icon={icons.booking} />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-body leading-snug wrap-anywhere">
                      {service.title}
                      {service.active ? null : <span className="text-fg-secondary"> · {t("inactive")}</span>}
                    </span>
                    <span className="text-small text-pretty text-fg-secondary">{optionsLine(service) || t("noOptions")}</span>
                    {service.options.some(isOldPrice) ? (
                      <span className="text-small font-medium text-pretty" data-old-price="">
                        {t("oldPrice")}
                      </span>
                    ) : null}
                  </span>
                </button>
                <IconButton icon={upIcon} label={t("up", { title: service.title })} aria-disabled={saving || index === 0 ? true : undefined} onClick={() => move(index, -1)} />
                <IconButton icon={downIcon} label={t("down", { title: service.title })} aria-disabled={saving || index === offer.services.length - 1 ? true : undefined} onClick={() => move(index, 1)} />
              </li>
            ))}
          </Card>
        )}
        {offer.places.length === 0 ? <p className="px-1 text-small text-fg-secondary">{t("placeFirst")}</p> : null}
        <Button
          variant="secondary"
          icon={icons.add}
          className="justify-self-start"
          disabled={offer.services.length >= MAX_SERVICES || offer.places.length === 0}
          onClick={() => setEditing({ kind: "service", id: null })}
        >
          {t("add")}
        </Button>
      </section>

      <section aria-labelledby={placesId} className="grid min-w-0 gap-2">
        <Heading id={placesId} count={t("count", { count: offer.places.length, max: MAX_PLACES })}>
          {t("places.title")}
        </Heading>
        {offer.places.length > 0 ? (
          // role="list": Safari (VoiceOver) drops the list semantics without it
          <Card as="ul" size="none" role="list" className="overflow-hidden">
            {offer.places.map((place) => (
              <li key={place.id} className="border-line not-first:border-t" data-place={place.label}>
                <button
                  type="button"
                  onClick={() => setEditing({ kind: "place", id: place.id })}
                  className="flex min-h-touch-target w-full min-w-0 items-center gap-3 px-4 py-3 text-start transition-colors duration-micro hover:bg-hover focus-visible:focus-ring"
                >
                  <Tile icon={PLACE_ICON[place.kind]} />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-body leading-snug wrap-anywhere">{place.label}</span>
                    <span className="text-small text-pretty wrap-anywhere text-fg-secondary">
                      {[
                        words.placeKind(place.kind),
                        place.kind === "visit" && place.approval !== "auto" ? t("places.confirmShort") : null,
                        place.kind === "video" ? (place.detail === null ? t("places.linkSelf") : t("places.linkSet")) : place.detail,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </Card>
        ) : (
          <Card as="p" size="sm" className="text-small text-fg-secondary">{t("places.none")}</Card>
        )}
        <Button variant="secondary" icon={icons.add} className="justify-self-start" disabled={offer.places.length >= MAX_PLACES} onClick={() => setEditing({ kind: "place", id: null })}>
          {t("places.add")}
        </Button>
      </section>

      {editing?.kind === "service" ? (
        <ServiceSheet
          law={law}
          offer={offer}
          service={offer.services.find((service) => service.id === editing.id) ?? null}
          onClose={() => setEditing(null)}
          onSave={async (next, removed) => {
            const list: ServiceInput[] = removed
              ? offer.services.filter((service) => service.id !== editing.id)
              : editing.id
                ? offer.services.map((service) => (service.id === editing.id ? next : service))
                : [...offer.services, next];
            const saved = await saveServices(list);
            if (saved) {
              toast({ title: removed ? t("removed") : t("saved") });
              setEditing(null);
            }
          }}
        />
      ) : null}
      {editing?.kind === "place" ? (
        <PlaceSheet
          place={offer.places.find((place) => place.id === editing.id) ?? null}
          usedBy={offer.services.filter((service) => service.options.some((option) => option.placeId === editing.id)).map((service) => service.title)}
          onClose={() => setEditing(null)}
          onSave={async (next, removed) => {
            const list: PlaceInput[] = removed
              ? offer.places.filter((place) => place.id !== editing.id)
              : editing.id
                ? offer.places.map((place) => (place.id === editing.id ? next : place))
                : [...offer.places, next];
            const saved = await savePlaces(list);
            if (saved) {
              toast({ title: removed ? t("places.removed") : t("places.saved") });
              setEditing(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}

function Heading({ id, count, children }: { id: string; count: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
      <h2 id={id} className="text-small font-semibold text-fg-secondary">
        {children}
      </h2>
      <span className="text-caption text-fg-secondary">{count}</span>
    </div>
  );
}

/** "90" or "90,50" → 9050 cents; null for anything else. */
export function centsOf(text: string): number | null {
  const match = /^\s*(\d{1,6})(?:[.,](\d{1,2}))?\s*$/.exec(text);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

/** What a typed price means: nothing, or 0, is free. */
export function priceOf(priceMode: OfferPrice, amount: string): { priceMode: OfferPrice; priceCents: number | null } {
  const cents = priceMode === "fixed" ? centsOf(amount) : null;
  return cents ? { priceMode: "fixed", priceCents: cents } : { priceMode: "free", priceCents: null };
}

/** 9050 → "90,50" in German, "90.50" in English; whole amounts without decimals. */
const amountText = (locale: string, cents: number | null) =>
  cents === null
    ? ""
    : new Intl.NumberFormat(locale, { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2, useGrouping: false, numberingSystem: "latn" }).format(cents / 100);

/** A choice of minutes that keeps a saved value that is not among the presets. */
const minuteOptions = (locale: string, presets: readonly number[], current: number) =>
  [...new Set([...presets, current])].sort((a, b) => a - b).map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) }));

interface ServiceDraft {
  title: string;
  description: string;
  currency: Currency;
  bufferBefore: string;
  bufferAfter: string;
  /** "default": the account's rule. */
  minNotice: string;
  maxDays: string;
  approval: Approval | "default";
  active: boolean;
  withdrawal: WithdrawalRight;
  options: OptionDraft[];
}

interface PlaceDraft {
  kind: PlaceKind;
  label: string;
  detail: string;
  /** A video place whose link the owner sends himself. */
  selfLink: boolean;
  travelBefore: string;
  travelAfter: string;
  confirmFirst: boolean;
}

interface OptionDraft {
  id: string | undefined;
  /** The row's key while editing: new rows have no id yet. */
  key: string;
  minutes: string;
  own: boolean;
  placeId: string;
  priceMode: OfferPrice;
  amount: string;
}

/** A sheet's frame: Save and Cancel, a question before a changed draft is thrown away, Remove for one that exists. */
function EditSheet({
  title,
  dirty,
  busy,
  onSave,
  onClose,
  remove,
  children,
  form,
}: {
  title: string;
  dirty: boolean;
  busy: boolean;
  onSave: () => void;
  onClose: () => void;
  remove?: { label: string; title: string; body: string; onRemove: () => void } | undefined;
  children: ReactNode;
  form: "service" | "place";
}) {
  const tEdit = useTranslations("app.edit");
  const { close, question } = useDiscard(dirty, onClose);
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
        onDragClose={haptic}
        title={title}
        closeLabel={tEdit("close")}
        detent="large"
        confirm={{ label: tEdit("save"), onConfirm: onSave, busy }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            {remove ? (
              <Button variant="destructive" icon={icons.delete} className="me-auto" onClick={() => setRemoving(true)}>
                {remove.label}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={onSave}>
              {tEdit("save")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          data-booking-form={form}
          className="grid min-w-0 grid-cols-1 gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          {children}
          {remove ? (
            // Phones show no footer: removing sits at the end of the form there.
            <Button variant="destructive" size="lg" block icon={icons.delete} className="lg:hidden" onClick={() => setRemoving(true)}>
              {remove.label}
            </Button>
          ) : null}
        </form>
      </Sheet>
      {question}
      {remove ? (
        <ConfirmDialog
          open={removing}
          onOpenChange={setRemoving}
          title={remove.title}
          description={remove.body}
          confirmLabel={remove.label}
          cancelLabel={tEdit("cancel")}
          onConfirm={() => {
            setRemoving(false);
            remove.onRemove();
          }}
        />
      ) : null}
    </>
  );
}

let rowCount = 0;
const rowKey = () => `row-${String((rowCount += 1))}`;

function ServiceSheet({ law, offer, service, onClose, onSave }: { law: ExceptionLaw; offer: Offer; service: Service | null; onClose: () => void; onSave: (service: ServiceInput, removed: boolean) => Promise<void> }) {
  const t = useTranslations("app.bookings.services");
  const tEdit = useTranslations("app.edit");
  const { locale } = useBookings();
  const priceHintId = useId();
  const firstPlace = offer.places[0]?.id ?? "";
  const [draft, setDraft] = useState<ServiceDraft>(() => {
    const notice = service?.minNoticeMinutes ?? null;
    const ahead = service?.maxDaysAhead ?? null;
    return {
      title: service?.title ?? "",
      description: service?.description ?? "",
      currency: service?.currency ?? "EUR",
      bufferBefore: String(service?.bufferBefore ?? 0),
      bufferAfter: String(service?.bufferAfter ?? 0),
      minNotice: notice === null ? "default" : String(notice),
      maxDays: ahead === null ? "default" : String(ahead),
      approval: service?.approval ?? "default",
      active: service?.active ?? true,
      withdrawal: service?.withdrawal ?? "standard",
      options: (service?.options ?? [{ id: undefined, minutes: 60, placeId: firstPlace, priceMode: "free" as const, priceCents: null }]).map(
        (option): OptionDraft => ({
          id: option.id,
          key: option.id ?? rowKey(),
          minutes: String(option.minutes),
          own: !(DURATIONS as readonly number[]).includes(option.minutes),
          placeId: option.placeId,
          // "ab 120 €" is no price to fix: its amount is typed anew.
          priceMode: option.priceMode === "free" ? "free" : "fixed",
          amount: isOldPrice(option) ? "" : amountText(locale, option.priceCents),
        }),
      ),
    };
  });
  const [initial] = useState(() => JSON.stringify(draft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== initial;
  const set = (patch: Partial<ServiceDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const [rowsRef, leaving] = useRowFocus<HTMLFieldSetElement>(draft.options.length);
  const setOption = (index: number, patch: Partial<OptionDraft>) =>
    setDraft((current) => ({ ...current, options: current.options.map((option, at) => (at === index ? { ...option, ...patch } : option)) }));

  async function save(removed = false) {
    const found: Record<string, string> = {};
    const title = draft.title.trim();
    if (!removed) {
      if (title.length === 0) found.title = t("errors.title");
      const seen = new Set<string>();
      for (const option of draft.options) {
        const minutes = Number(option.minutes);
        if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) found[`minutes-${option.key}`] = t("errors.minutes");
        if (!offer.places.some((place) => place.id === option.placeId)) found[`place-${option.key}`] = t("errors.place");
        if (option.priceMode === "fixed") {
          const cents = centsOf(option.amount);
          if (cents === null || cents > MAX_CENTS) found[`amount-${option.key}`] = t("errors.amount");
        }
        const pair = `${String(minutes)}:${option.placeId}`;
        if (seen.has(pair)) found[`minutes-${option.key}`] = t("errors.twice");
        seen.add(pair);
      }
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toFirstInvalid();
      return;
    }
    setBusy(true);
    await onSave(
      {
        id: service?.id,
        title,
        description: draft.description.trim(),
        currency: draft.currency,
        bufferBefore: Number(draft.bufferBefore),
        bufferAfter: Number(draft.bufferAfter),
        minNoticeMinutes: draft.minNotice === "default" ? null : Number(draft.minNotice),
        maxDaysAhead: draft.maxDays === "default" ? null : Number(draft.maxDays),
        approval: draft.approval === "default" ? null : draft.approval,
        active: draft.active,
        withdrawal: draft.withdrawal,
        options: draft.options.map((option) => ({
          id: option.id,
          minutes: Number(option.minutes),
          placeId: option.placeId,
          ...priceOf(option.priceMode, option.amount),
        })),
      },
      removed,
    );
    setBusy(false);
  }

  const paid = draft.options.some((option) => option.priceMode === "fixed");
  const placeOptions = offer.places.map((place) => ({ value: place.id, label: place.label }));
  const errorCount = Object.keys(errors).length;
  const dayOptions = [...new Set([...WINDOWS, ...(draft.maxDays === "default" ? [] : [Number(draft.maxDays)])])]
    .sort((a, b) => a - b)
    .map((days) => ({ value: String(days), label: t("days", { count: days }) }));
  const noticeOptions = minuteOptions(locale, NOTICES, draft.minNotice === "default" ? 0 : Number(draft.minNotice)).map((option) => (option.value === "0" ? { ...option, label: t("noNotice") } : option));
  return (
    <EditSheet
      title={service ? t("edit") : t("new")}
      dirty={dirty}
      busy={busy}
      onSave={() => void save()}
      onClose={onClose}
      form="service"
      remove={service ? { label: t("remove"), title: t("removeTitle", { title: service.title }), body: t("removeBody"), onRemove: () => void save(true) } : undefined}
    >
      {errorCount > 0 ? (
        <p role="alert" className="rounded-md border border-danger-strong bg-danger-subtle p-3 text-small text-danger-strong">
          {tEdit("fixErrors", { count: errorCount })}
        </p>
      ) : null}
      <TextInput label={t("name")} value={draft.title} onValue={(title) => set({ title })} error={errors.title} maxLength={80} autoComplete="off" />
      <fieldset ref={rowsRef} className="grid min-w-0 gap-3">
        <legend className="mb-2 text-small font-medium text-fg">{t("options")}</legend>
        {draft.options.map((option, index) => (
          <div key={option.key} className="grid min-w-0 gap-3 rounded-lg border border-line p-3" data-option-row>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
              <Select
                size="auto"
                label={t("duration")}
                value={option.own ? "own" : option.minutes}
                onValueChange={(value) => (value === "own" ? setOption(index, { own: true }) : setOption(index, { own: false, minutes: value }))}
                options={[...DURATIONS.map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) })), { value: "own", label: t("ownDuration") }]}
                error={option.own ? undefined : errors[`minutes-${option.key}`]}
              />
              <Select size="auto" label={t("place")} value={option.placeId} onValueChange={(placeId) => setOption(index, { placeId })} options={placeOptions} error={errors[`place-${option.key}`]} />
              <Select
                size="auto"
                label={t("price")}
                value={option.priceMode}
                onValueChange={(priceMode) => setOption(index, { priceMode })}
                options={OFFER_PRICES.map((mode) => ({ value: mode, label: t(`priceModes.${mode}`) }))}
                aria-describedby={option.priceMode === "free" ? undefined : priceHintId}
              />
            </div>
            {option.own ? (
              <TextInput
                label={t("minutes")}
                type="number"
                inputMode="numeric"
                min={5}
                max={480}
                step={5}
                value={option.minutes}
                onValue={(minutes) => setOption(index, { minutes })}
                error={errors[`minutes-${option.key}`]}
                hint={t("minutesHint")}
              />
            ) : null}
            {option.priceMode === "fixed" ? (
              <TextInput
                label={t("amount", { currency: draft.currency })}
                inputMode="decimal"
                value={option.amount}
                onValue={(amount) => setOption(index, { amount })}
                error={errors[`amount-${option.key}`]}
                ltr
                autoComplete="off"
              />
            ) : null}
            {draft.options.length > 1 ? (
              <Button
                size="sm"
                variant="ghost"
                icon={icons.delete}
                className="justify-self-start"
                aria-label={t("removeOptionNamed", { number: index + 1 })}
                data-row-remove
                onClick={() => {
                  leaving(index);
                  setDraft((current) => ({ ...current, options: current.options.filter((_, at) => at !== index) }));
                }}
              >
                {t("removeOption")}
              </Button>
            ) : null}
          </div>
        ))}
        {/* What a price says about the owner, and what it has to hold: once for all rows. */}
        {paid ? (
          <p id={priceHintId} className="text-caption text-pretty text-fg-secondary" data-price-hint="">
            {t("priceHint")}
          </p>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon={icons.add}
          className="justify-self-start"
          disabled={draft.options.length >= MAX_OPTIONS}
          data-row-add
          onClick={() => set({ options: [...draft.options, { id: undefined, key: rowKey(), minutes: "60", own: false, placeId: firstPlace, priceMode: "free", amount: "" }] })}
        >
          {t("addOption")}
        </Button>
      </fieldset>
      {paid ? (
        <WithdrawalChoice
          law={law}
          value={draft.withdrawal}
          urgent={draft.options.some((option) => option.priceMode === "fixed" && offer.places.some((place) => place.id === option.placeId && place.kind === "visit"))}
          onValue={(withdrawal) => set({ withdrawal })}
        />
      ) : null}
      <TextAreaInput label={t("description")} hint={t("descriptionHint")} value={draft.description} onValue={(description) => set({ description })} max={300} />
      <Disclosure summary={t("more")}>
        <div className="grid min-w-0 gap-4 pt-3">
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <Select size="auto" label={t("bufferBefore")} value={draft.bufferBefore} onValueChange={(bufferBefore) => set({ bufferBefore })} options={minuteOptions(locale, BUFFERS, Number(draft.bufferBefore))} />
            <Select size="auto" label={t("bufferAfter")} value={draft.bufferAfter} onValueChange={(bufferAfter) => set({ bufferAfter })} options={minuteOptions(locale, BUFFERS, Number(draft.bufferAfter))} />
            <Select size="auto" label={t("minNotice")} value={draft.minNotice} onValueChange={(minNotice) => set({ minNotice })} options={[{ value: "default", label: t("asOptions") }, ...noticeOptions]} />
            <Select size="auto" label={t("maxDays")} value={draft.maxDays} onValueChange={(maxDays) => set({ maxDays })} options={[{ value: "default", label: t("asOptions") }, ...dayOptions]} />
          </div>
          <p className="text-small text-fg-secondary">{t("bufferHint")}</p>
          <Select
            size="auto"
            label={t("approval")}
            value={draft.approval}
            onValueChange={(approval) => set({ approval })}
            options={[
              { value: "default", label: t("asOptions") },
              { value: "auto", label: t("approvalAuto") },
              { value: "manual", label: t("approvalManual") },
            ]}
          />
          <Select size="auto" label={t("currency")} value={draft.currency} onValueChange={(currency) => set({ currency })} options={CURRENCIES.map((currency) => ({ value: currency, label: currency }))} />
          <SwitchRow label={t("active")} description={t("activeHint")} checked={draft.active} onChecked={(active) => set({ active })} />
        </div>
      </Disclosure>
    </EditSheet>
  );
}

/**
 * Whether a paid service's contract can be withdrawn from. The urgent repair is there only for a paid home visit (or once
 * chosen). An exception shows the law it has to meet and who answers for it.
 */
export function WithdrawalChoice({ law, value, urgent, onValue }: { law: ExceptionLaw; value: WithdrawalRight; urgent: boolean; onValue: (value: WithdrawalRight) => void }) {
  const t = useTranslations("app.bookings.services.withdrawal");
  const rights: WithdrawalRight[] = ["standard", "leisure", ...(urgent || value === "urgent" ? (["urgent"] as const) : [])];
  return (
    <div className="grid min-w-0 gap-3" data-withdrawal={value}>
      <Select size="auto" label={t("label")} value={value} onValueChange={onValue} options={rights.map((right) => ({ value: right, label: t(right) }))} hint={t(`${value}Hint`)} />
      {value === "standard" ? null : (
        <div className="grid min-w-0 gap-2 rounded-lg border border-line p-3 text-small">
          <p className="font-semibold">{t("law")}</p>
          <blockquote lang="de" dir="ltr" className="text-start text-pretty wrap-anywhere text-fg-secondary" data-withdrawal-law="">
            {law[value]}
          </blockquote>
          <p className="text-pretty" data-withdrawal-warn="">
            {t("warn")}
          </p>
        </div>
      )}
    </div>
  );
}

function PlaceSheet({ place, usedBy, onClose, onSave }: { place: Place | null; usedBy: string[]; onClose: () => void; onSave: (place: PlaceInput, removed: boolean) => Promise<void> }) {
  const t = useTranslations("app.bookings.services.places");
  const tEdit = useTranslations("app.edit");
  const words = useBookingWords();
  const { locale } = useBookings();
  const [draft, setDraft] = useState<PlaceDraft>(() => ({
    kind: place?.kind ?? "studio",
    label: place?.label ?? "",
    detail: place?.detail ?? "",
    selfLink: place ? place.kind === "video" && place.detail === null : false,
    travelBefore: String(place?.travelBefore ?? 0),
    travelAfter: String(place?.travelAfter ?? 0),
    // A visit is confirmed first unless switched off (ADR 0110 §3).
    confirmFirst: place ? place.approval !== "auto" : true,
  }));
  const [initial] = useState(() => JSON.stringify(draft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== initial;
  const set = (patch: Partial<PlaceDraft>) => setDraft((current) => ({ ...current, ...patch }));

  async function save(removed = false) {
    const found: Record<string, string> = {};
    const label = draft.label.trim() || words.placeKind(draft.kind);
    let detail: string | null = null;
    if (!removed) {
      if (draft.kind === "studio" || draft.kind === "visit") {
        detail = draft.detail.trim();
        if (detail.length === 0) found.detail = t(draft.kind === "studio" ? "errors.address" : "errors.area");
      }
      if (draft.kind === "video" && !draft.selfLink) {
        const checked = checkVideoLink(draft.detail, [window.location.host]);
        if (checked.ok) detail = checked.url;
        else found.detail = t(`errors.video.${checked.problem}`);
      }
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toFirstInvalid();
      return;
    }
    setBusy(true);
    const visit = draft.kind === "visit";
    await onSave(
      {
        id: place?.id,
        kind: draft.kind,
        label,
        detail,
        travelBefore: visit ? Number(draft.travelBefore) : 0,
        travelAfter: visit ? Number(draft.travelAfter) : 0,
        approval: visit ? (draft.confirmFirst ? "manual" : "auto") : place?.kind === draft.kind ? place.approval : null,
      },
      removed,
    );
    setBusy(false);
  }

  const errorCount = Object.keys(errors).length;
  return (
    <EditSheet
      title={place ? t("edit") : t("new")}
      dirty={dirty}
      busy={busy}
      onSave={() => void save()}
      onClose={onClose}
      form="place"
      remove={
        place
          ? {
              label: t("remove"),
              title: t("removeTitle", { label: place.label }),
              body: usedBy.length > 0 ? t("removeUsed", { services: usedBy.join(listComma(locale)) }) : t("removeBody"),
              onRemove: () => void save(true),
            }
          : undefined
      }
    >
      {errorCount > 0 ? (
        <p role="alert" className="rounded-md border border-danger-strong bg-danger-subtle p-3 text-small text-danger-strong">
          {tEdit("fixErrors", { count: errorCount })}
        </p>
      ) : null}
      <Select
        size="auto"
        label={t("kind")}
        value={draft.kind}
        onValueChange={(kind) => set({ kind, detail: kind === place?.kind ? (place.detail ?? "") : "" })}
        options={PLACE_KINDS.map((kind) => ({ value: kind, label: words.placeKind(kind) }))}
      />
      <TextInput label={t("label")} hint={t("labelHint")} value={draft.label} onValue={(label) => set({ label })} maxLength={60} placeholder={words.placeKind(draft.kind)} autoComplete="off" />
      {draft.kind === "studio" ? (
        <TextInput label={t("address")} hint={t("addressHint")} value={draft.detail} onValue={(detail) => set({ detail })} error={errors.detail} maxLength={200} autoComplete="street-address" />
      ) : null}
      {draft.kind === "visit" ? (
        <>
          <TextInput label={t("area")} hint={t("areaHint")} value={draft.detail} onValue={(detail) => set({ detail })} error={errors.detail} maxLength={200} autoComplete="off" />
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <Select size="auto" label={t("travelBefore")} value={draft.travelBefore} onValueChange={(travelBefore) => set({ travelBefore })} options={minuteOptions(locale, BUFFERS, Number(draft.travelBefore))} />
            <Select size="auto" label={t("travelAfter")} value={draft.travelAfter} onValueChange={(travelAfter) => set({ travelAfter })} options={minuteOptions(locale, BUFFERS, Number(draft.travelAfter))} />
          </div>
          <SwitchRow label={t("confirmFirst")} description={t("confirmFirstHint")} checked={draft.confirmFirst} onChecked={(confirmFirst) => set({ confirmFirst })} />
        </>
      ) : null}
      {draft.kind === "video" ? (
        <>
          <SwitchRow label={t("linkSelf")} description={t("linkSelfHint")} checked={draft.selfLink} onChecked={(selfLink) => set({ selfLink })} />
          {draft.selfLink ? null : (
            <TextInput
              label={t("link")}
              hint={t("linkHint")}
              type="url"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              ltr
              value={draft.detail}
              onValue={(detail) => set({ detail })}
              error={errors.detail}
              placeholder="https://"
              maxLength={200}
            />
          )}
        </>
      ) : null}
      {draft.kind === "phone" ? <p className="text-small text-fg-secondary">{t("phoneNote")}</p> : null}
    </EditSheet>
  );
}
