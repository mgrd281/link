"use client";

import type { Block } from "@linkyo/blocks";
import { Banner, Button, Card, Combobox, FilterChip, Icon, icons, Segmented, Select, Sheet, Stepper } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { accountStore, useSignedIn } from "@/features/account/store";
import { isEmail, legalErrors, missingLegalFields } from "@/features/app/legal";
import { formatMinutes, zoneLabel } from "@/features/bookings/format";
import { HOLIDAY_REGIONS } from "@/features/bookings/holidays";
import { importRows, type ImportedService } from "@/features/bookings/import-rows";
import { checkVideoLink } from "@/features/bookings/video-link";
import { defaultWeek, presetHours, WEEK_PRESETS, type WeekPreset } from "@/features/bookings/week";
import { canonicalZone } from "@/features/bookings/zones";
import { zoneCountry, zoneOptions } from "@/features/bookings/zone-names";
import { isAvvVersion, type AvvVersion } from "@/features/legal/avv-versions";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { touchSegmented } from "@/lib/touch";

import { newBlockId } from "../blocks";
import { TextAreaInput, TextInput, UrlInput } from "../form";
import { usePublishing } from "../publishing/publishing-context";
import { useSite } from "../site-context";

import { SwitchRow } from "../switch-row";
import { acceptDpa } from "./accept-dpa";
import { reasonWord } from "./agreement";
import { BookingsProvider, useBookings } from "./context";
import { DpaTerms } from "./dpa-terms";
import { toFirstInvalid } from "./first-invalid";
import { hasPhone } from "./legal-phone";
import { refreshBookings } from "./live";
import { takeBookingNotice } from "./notice";
import { OpeningNote } from "./opening-note";
import { bookingsPaneHref } from "./panes";
import { PaidWay } from "./paid-note";
import { PlaceLink } from "./place-link";
import { centsOf, MAX_CENTS, priceOf } from "./services-pane";
import { missingHref } from "./to-missing";
import { errorCode, PLACE_KINDS, type BookingsState, type CalendarData, type GateReason, type Offer, type OfferPrice, type PlaceInput, type PlaceKind, type ServiceInput } from "./types";
import { useBookingWords } from "./words";

/*
 * "Buchungen einrichten" (ADR 0110 §14, plan B6 item 3): one sheet from Home's task, the place's empty state and the
 * welcome flow. Four steps (Leistung, Ort in detail, Zeiten, Rechtliches) gather a draft; nothing is saved before the
 * last button, so "Später" leaves bookings as they were. The finish depends on the state the save leaves: ready (the
 * one-time notice of §7, "Jetzt veröffentlichen" under manual publishing when the page got a new block), waiting (each
 * reason that still keeps visitors out, with its action) or health "Ja" (its own screen with the outside link).
 *
 * A price asks for what a paid service needs before it can be booked (ADR 0143): the words on how to pay beside it, and a
 * telephone number in the legal notice in the last step. Its contract can be withdrawn from; exceptions are set later.
 */

type Step = "service" | "place" | "hours" | "legal" | "ready" | "waiting" | "health";
const STEPS = ["service", "place", "hours", "legal"] as const;
type DraftStep = (typeof STEPS)[number];

const DURATIONS = [15, 30, 45, 60, 90, 120] as const;
const BUFFERS = [0, 10, 15, 20, 30, 45, 60] as const;
const PRICE_MODES: readonly OfferPrice[] = ["free", "fixed"];
const MAX_PAYMENT = 200;
const PLACE_ICON: Readonly<Record<PlaceKind, typeof icons.place>> = { studio: icons.place, visit: icons.home, video: icons.video, phone: icons.phone };

interface PlaceDraft {
  detail: string;
  selfLink: boolean;
  travelBefore: string;
  travelAfter: string;
  confirmFirst: boolean;
}

interface Draft {
  mode: "manual" | "import";
  title: string;
  minutes: string;
  priceMode: OfferPrice;
  amount: string;
  /** How people can pay (the settings' `paymentNote`). */
  payment: string;
  places: PlaceKind[];
  /** The imported services the creator keeps (by block id), with a length for those the row did not name. */
  picked: string[];
  asked: Record<string, string>;
  /** The amounts of the options whose price the page does not name exactly (by `amountKey`). */
  amounts: Record<string, string>;
  replaceRows: boolean;
  details: Record<PlaceKind, PlaceDraft>;
  zone: string;
  preset: WeekPreset;
  region: string;
  opening: "no" | "yes";
  replaceHours: boolean;
  legal: { name: string; address: string; email: string; phone: string };
  /** The version of the contract "Akzeptieren" was pressed for. */
  dpa: AvvVersion | null;
  health: "no" | "yes" | null;
}

const blankPlace = (): PlaceDraft => ({ detail: "", selfLink: false, travelBefore: "0", travelAfter: "0", confirmFirst: true });

/** Why the last button waits for the contract: not accepted, or, like the card above it, a version this build has no text for. */
export const dpaError = (newest: string | null) => (isAvvVersion(newest) ? ("setup.legal.errors.dpa" as const) : ("options.dpa.unavailable" as const));

const amountKey = (service: ImportedService, index: number) => `amount-${service.blockId}-${String(index)}`;

/** The browser's zone as a named zone the database knows, else Berlin. */
function browserZone(): string {
  try {
    return canonicalZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "Europe/Berlin";
  } catch {
    return "Europe/Berlin";
  }
}

/** The free-text hours the welcome flow wrote (a header "Öffnungszeiten" and the text under it), if the page has them. */
function hoursText(blocks: readonly Block[], titles: readonly string[]): { header: string; ids: string[] } | null {
  const wanted = new Set(titles.map((title) => title.trim().toLowerCase()));
  for (let index = 0; index < blocks.length - 1; index += 1) {
    const block = blocks[index];
    const next = blocks[index + 1];
    if (block?.type === "header" && wanted.has(block.title.trim().toLowerCase()) && next?.type === "text") return { header: block.title, ids: [block.id, next.id] };
  }
  return null;
}

export interface BookingSetupProps {
  open: boolean;
  onClose: () => void;
  /**
   * "health": straight to the outside link (Home's task after a health "Ja"). "waiting": an account that is set up
   * already, on what still keeps visitors from booking (Home's task "Buchungen noch nicht offen").
   */
  start?: "health" | "waiting" | undefined;
  /** False from the booking block's own sheet, which is that block. */
  addBlock?: boolean | undefined;
}

/** The sheet with its own read of the place (the client is shared, so the place's panes see what it saved). */
export function BookingSetupSheet(props: BookingSetupProps) {
  const t = useTranslations("app.bookings");
  const onFresh = useCallback((count: number) => t("fresh.arrived", { count }), [t]);
  return (
    <BookingsProvider onFresh={onFresh}>
      <Setup {...props} />
    </BookingsProvider>
  );
}

function Setup({ open, onClose, start, addBlock = true }: BookingSetupProps) {
  const t = useTranslations("app.bookings.setup");
  const tBookings = useTranslations("app.bookings");
  const tOptions = useTranslations("app.bookings.options");
  const tPlaces = useTranslations("app.bookings.services.places");
  const tServices = useTranslations("app.bookings.services");
  const tHours = useTranslations("app.bookings.hours");
  const tSettings = useTranslations("app.settings");
  const tWelcome = useTranslations("app.welcome.blocks");
  const lang = useLocale() as "de" | "en" | "ar";
  const words = useBookingWords();
  const { client, state, locale, refresh } = useBookings();
  const { account, site } = useSignedIn();
  const { doc, dispatch } = useSite();
  const publishing = usePublishing();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [calendar, setCalendar] = useState<CalendarData | null>(null);
  const [step, setStep] = useState<Step>(start ?? "service");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newBlock, setNewBlock] = useState(false);
  const [notice, setNotice] = useState(false);
  const [left, setLeft] = useState<GateReason[]>([]);
  const imported = useMemo(() => importRows(doc), [doc]);
  const hoursBlock = useMemo(() => hoursText(doc.blocks, [tWelcome("hours")]), [doc.blocks, tWelcome]);
  const [draft, setDraft] = useState<Draft>(() => {
    const zone = browserZone();
    const legalAddress = site.legal.address.trim();
    return {
      mode: "manual",
      title: "",
      minutes: "30",
      priceMode: "free",
      amount: "",
      payment: "",
      places: [],
      picked: [],
      asked: {},
      amounts: {},
      replaceRows: false,
      details: { studio: { ...blankPlace(), detail: legalAddress }, visit: blankPlace(), video: blankPlace(), phone: blankPlace() },
      zone,
      preset: defaultWeek({ language: typeof navigator === "undefined" ? undefined : navigator.language, zone }),
      region: "",
      opening: "no",
      replaceHours: false,
      legal: { name: site.legal.name.trim() || doc.profile.displayName, address: legalAddress, email: site.legal.email.trim() || account.email, phone: site.legal.phone.trim() },
      dpa: null,
      health: null,
    };
  });
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setPlace = (kind: PlaceKind, patch: Partial<PlaceDraft>) => setDraft((current) => ({ ...current, details: { ...current.details, [kind]: { ...current.details[kind], ...patch } } }));

  // What the account has: its places (a kind it has keeps its details), its week, its settings.
  useEffect(() => {
    if (!open || !client) return undefined;
    let live = true;
    Promise.all([client.offer(), client.calendar()]).then(
      ([nextOffer, nextCalendar]) => {
        if (!live) return;
        setOffer(nextOffer);
        setCalendar(nextCalendar);
      },
      (error: unknown) => {
        if (live) setProblem(words.errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [open, client, words]);
  // The saved answers, once read: the zone, the Bundesland, the opening-hours answer, the health answer.
  const [took, setTook] = useState(false);
  if (state && !took) {
    setTook(true);
    // An account with a bookable service never gets a second draft from here (it would add the service again and
    // switch bookings back on): the sheet shows what still keeps visitors from booking, or that they can.
    if (start !== "health" && !state.reasons.includes("services")) {
      setLeft([...state.reasons]);
      setStep(state.open ? "ready" : "waiting");
    }
    if (state.settings.revision > 0)
      setDraft((current) => ({
        ...current,
        zone: state.settings.timeZone,
        region: state.settings.holidayRegion ?? "",
        opening: state.settings.hoursAreOpening ? "yes" : "no",
        health: state.settings.healthAnswer,
        payment: state.settings.paymentNote,
      }));
  }

  const kept: ImportedService[] = imported.services.filter((service) => draft.picked.includes(service.blockId));
  const usedKinds: PlaceKind[] = useMemo(() => {
    const kinds = new Set<PlaceKind>(draft.places);
    if (draft.mode === "import") for (const service of kept) for (const option of service.options) if (option.place) kinds.add(option.place);
    return PLACE_KINDS.filter((kind) => kinds.has(kind));
  }, [draft.mode, draft.places, kept]);
  const existing = (kind: PlaceKind) => offer?.places.find((place) => place.kind === kind) ?? null;
  const detailKinds = usedKinds.filter((kind) => !existing(kind));
  const hasHours = (calendar?.hours.length ?? 0) > 0;
  const dpaNeeded = state ? !(state.dpa.ok && state.dpa.accepted === state.dpa.newest) : true;
  // Pressed for the version that stands there: a newer one that comes meanwhile is asked for again.
  const dpaPressed = draft.dpa !== null && draft.dpa === state?.dpa.newest;
  const isGerman = zoneCountry(draft.zone) === "DE";
  const priceHintId = useId();
  const priced = draft.mode === "manual" ? draft.priceMode !== "free" : kept.some((service) => service.options.some((option) => option.priceMode !== "free"));
  const missingLegal: (keyof Draft["legal"])[] = [...missingLegalFields(site.legal), ...(priced && !hasPhone(site.legal.phone) ? (["phone"] as const) : [])];
  const badAmount = (amount: string) => (centsOf(amount) ?? MAX_CENTS + 1) > MAX_CENTS;

  // ── Checks per step ──
  function check(at: DraftStep): Record<string, string> {
    const found: Record<string, string> = {};
    if (at === "service") {
      if (draft.mode === "manual") {
        if (draft.title.trim() === "") found.title = tServices("errors.title");
        if (draft.priceMode === "fixed" && badAmount(draft.amount)) found.amount = tServices("errors.amount");
        if (draft.places.length === 0) found.places = t("service.errors.places");
      } else {
        if (kept.length === 0) found.picked = t("service.errors.none");
        for (const service of kept)
          for (const [index, option] of service.options.entries()) {
            const key = amountKey(service, index);
            if (option.priceMode === "fixed" && option.priceCents === null && badAmount(draft.amounts[key] ?? "")) found[key] = tServices("errors.amount");
          }
        const unplaced = kept.some((service) => service.options.some((option) => option.place === null));
        if (unplaced && draft.places.length === 0) found.places = t("service.errors.places");
      }
      if (priced && draft.payment.trim() === "") found.payment = t("service.errors.payment");
    }
    if (at === "place") {
      for (const kind of detailKinds) {
        const detail = draft.details[kind];
        if ((kind === "studio" || kind === "visit") && detail.detail.trim() === "") found[kind] = tPlaces(kind === "studio" ? "errors.address" : "errors.area");
        if (kind === "video" && !detail.selfLink) {
          const checked = checkVideoLink(detail.detail, [window.location.host]);
          if (!checked.ok) found.video = tPlaces(`errors.video.${checked.problem}`);
        }
      }
    }
    if (at === "legal") {
      for (const field of missingLegal) {
        const value = draft.legal[field];
        if (field === "name" && value.trim().length < 2) found.name = tOptions("legal.name");
        if (field === "address" && value.trim() === "") found.address = tOptions("legal.address");
        if (field === "email" && !isEmail(value)) found.email = tOptions("legal.email");
        if (field === "phone") {
          if (!hasPhone(value)) found.phone = tOptions("legal.phone");
          else if (legalErrors({ ...site.legal, phone: value }).phone) found.phone = tSettings("legalErrors.phone");
        }
      }
      if (dpaNeeded && !dpaPressed && draft.health !== "yes") found.dpa = tBookings(dpaError(state?.dpa.newest ?? null));
      if (draft.health === null) found.health = t("legal.errors.health");
    }
    return found;
  }

  const draftIndex = (STEPS as readonly string[]).indexOf(step);
  const go = (next: Step) => {
    setErrors({});
    setProblem(null);
    setStep(next);
  };
  const forward = () => {
    const at = STEPS[draftIndex];
    if (!at) return;
    const found = check(at);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toFirstInvalid();
      return;
    }
    // A step with nothing to ask is passed over (every place already has its details).
    let next = STEPS[draftIndex + 1];
    if (next === "place" && detailKinds.length === 0) next = "hours";
    if (next) go(next);
    else void finish();
  };
  const backward = () => {
    let previous = STEPS[draftIndex - 1];
    if (previous === "place" && detailKinds.length === 0) previous = "service";
    if (previous) go(previous);
  };

  // ── The save ──
  async function finish() {
    if (!client) return;
    setBusy(true);
    setProblem(null);
    try {
      const accepts = dpaNeeded && dpaPressed ? draft.dpa : null;
      // The legal notice's missing fields first: the gate reads it, and the contract's acceptance keeps its name and
      // address. So it is saved before anything else happens, not half a second later as typing is.
      if (missingLegal.length > 0) {
        const patch = Object.fromEntries(missingLegal.map((field) => [field, draft.legal[field].trim()]));
        const saved = accountStore.updateSite((current) => ({ ...current, legal: { ...current.legal, ...patch } }));
        if (!saved.ok) throw new Error("legal");
      }
      if (missingLegal.length > 0 || accepts) {
        await accountStore.flush().catch(() => {
          throw new Error("legal");
        });
      }
      let revision = (await client.state()).settings.revision;
      const places = offer?.places ?? [];
      const added: PlaceInput[] = detailKinds.map((kind) => {
        const detail = draft.details[kind];
        const visit = kind === "visit";
        const video = kind === "video" && !detail.selfLink ? checkVideoLink(detail.detail, [window.location.host]) : null;
        return {
          kind,
          label: words.placeKind(kind),
          detail: kind === "studio" || kind === "visit" ? detail.detail.trim() : video?.ok ? video.url : null,
          travelBefore: visit ? Number(detail.travelBefore) : 0,
          travelAfter: visit ? Number(detail.travelAfter) : 0,
          approval: visit ? (detail.confirmFirst ? "manual" : "auto") : null,
        };
      });
      let placeIds = new Map<PlaceKind, string>(places.map((place) => [place.kind, place.id]));
      if (added.length > 0) {
        const saved = await client.savePlaces([...places, ...added], revision);
        revision = saved.revision;
        const all = [...places, ...added];
        placeIds = new Map(all.map((place, index) => [place.kind, saved.ids[index] ?? ""]));
        // A kind listed twice keeps the first of its places.
        for (const place of places) placeIds.set(place.kind, place.id);
      }
      const firstKind = draft.places[0] ?? usedKinds[0] ?? "studio";
      const base = { description: "", bufferBefore: 0, bufferAfter: 0, minNoticeMinutes: null, maxDaysAhead: null, approval: null, active: true, withdrawal: "standard" } as const;
      const services: ServiceInput[] =
        draft.mode === "manual"
          ? [
              {
                ...base,
                title: draft.title.trim(),
                currency: "EUR",
                options: draft.places.map((kind) => ({
                  minutes: Number(draft.minutes),
                  placeId: placeIds.get(kind) ?? "",
                  ...priceOf(draft.priceMode, draft.amount),
                })),
              },
            ]
          : kept.map((service) => ({
              ...base,
              title: service.title.slice(0, 80),
              currency: service.currency,
              options: service.options.flatMap((option, index) => {
                const kinds = option.place ? [option.place] : draft.places.length > 0 ? draft.places : [firstKind];
                const minutes = option.minutes ?? Number(draft.asked[service.blockId] ?? "60");
                const price = option.priceCents === null ? priceOf(option.priceMode, draft.amounts[amountKey(service, index)] ?? "") : { priceMode: option.priceMode, priceCents: option.priceCents };
                return kinds.map((kind) => ({ minutes, placeId: placeIds.get(kind) ?? "", ...price }));
              }),
            }));
      // One option per length and place (two rows of the page can name the same).
      for (const service of services) {
        const seen = new Set<string>();
        service.options = service.options.filter((option) => {
          const key = `${String(option.minutes)}:${option.placeId}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
      revision = (await client.saveServices([...(offer?.services ?? []), ...services], revision)).revision;
      if (!hasHours) revision = await client.saveHours(presetHours(draft.preset), revision);
      const healthYes = draft.health === "yes";
      revision = await client.saveSettings(
        {
          timeZone: draft.zone,
          holidayRegion: isGerman && draft.region !== "" ? draft.region : null,
          hoursAreOpening: draft.opening === "yes",
          ownerLocale: lang,
          ...(priced ? { paymentNote: draft.payment.trim() } : {}),
          enabled: !healthYes,
        },
        revision,
      );
      if (accepts) await acceptDpa(client, accepts);
      if (draft.health && draft.health !== state?.settings.healthAnswer) await client.answerHealth(draft.health);

      // The page gets the block (Chili's rows make way for it; a "Ja" to the hours question may replace the text).
      let blockAdded = false;
      if (addBlock && !doc.blocks.some((block) => block.type === "booking")) {
        const withHours = draft.opening === "yes" && draft.replaceHours && hoursBlock !== null;
        const block: Block = { id: newBlockId("booking"), type: "booking", visible: true, highlight: false, ...(withHours ? { hours: true } : {}) };
        const rows = draft.mode === "import" && draft.replaceRows && imported.replaceable ? imported.replaceable.ids : [];
        const hoursIds = withHours ? hoursBlock.ids : [];
        const gone = new Set([...rows, ...hoursIds]);
        const first = doc.blocks.findIndex((existingBlock) => gone.has(existingBlock.id));
        const contact = doc.blocks.findIndex((existingBlock) => existingBlock.type === "contact");
        const remaining = doc.blocks.filter((existingBlock) => !gone.has(existingBlock.id));
        const index = first >= 0 ? doc.blocks.slice(0, first).filter((existingBlock) => !gone.has(existingBlock.id)).length : contact >= 0 ? remaining.findIndex((existingBlock) => existingBlock.type === "contact") : remaining.length;
        if (gone.size > 0) dispatch({ type: "removeIds", ids: [...gone] });
        dispatch({ type: "add", block, index });
        dispatch({ type: "select", id: null });
        blockAdded = true;
      }
      setNewBlock(blockAdded);
      haptic();
      void refreshBookings();
      refresh();
      if (healthYes) {
        go("health");
        return;
      }
      const after = await client.state();
      if (after.open) {
        setNotice(takeBookingNotice(account.id));
        go("ready");
      } else {
        setLeft(after.reasons.filter((reason) => reason !== "disabled"));
        go("waiting");
      }
    } catch (error) {
      // Somebody saved meanwhile, or a newer version of the contract came: what the words say is loaded is loaded.
      if (errorCode(error) === "conflict") refresh();
      setProblem(error instanceof Error && error.message === "legal" ? tSettings("saveFailed") : words.errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const drafting = draftIndex >= 0;
  const errorCount = Object.keys(errors).length;
  const stepLabels = STEPS.map((key) => t(`steps.${key}`));
  const last = step === "legal";
  const confirmLabel = last ? (draft.health === "yes" ? t("next") : t("turnOn")) : t("next");
  const footer = drafting ? (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t("later")}
      </Button>
      <Button variant="primary" loading={busy} onClick={forward}>
        {confirmLabel}
      </Button>
    </>
  ) : (
    <Button variant="primary" onClick={onClose}>
      {t("close")}
    </Button>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={step === "health" ? t("health.title") : t("title")}
      closeLabel={t("close")}
      step={step}
      // The hours step starts with the zone's search field, which opens its list on focus: arrive on the sheet.
      initialFocus={step === "hours" ? "sheet" : "field"}
      detent="large"
      back={drafting && draftIndex > 0 ? { label: t("back"), onBack: backward } : undefined}
      confirm={drafting ? { label: confirmLabel, onConfirm: forward, busy } : undefined}
      cancel={drafting ? { label: t("later"), onCancel: onClose } : undefined}
      footer={footer}
    >
      <div className="grid min-w-0 grid-cols-1 gap-5" data-booking-setup={step}>
        {drafting ? <Stepper label={t("title")} steps={stepLabels} current={draftIndex} doneLabel={t("stepDone")} /> : null}
        {problem ? <Banner status="danger" title={problem} announce="assertive" /> : null}
        {errorCount > 0 ? (
          <p role="alert" className="rounded-md border border-danger-strong bg-danger-subtle p-3 text-small text-danger-strong">
            {Object.values(errors)[0]}
          </p>
        ) : null}

        {step === "service" ? (
          <div className="grid min-w-0 gap-5" data-setup-service>
            <p className="text-small text-pretty text-fg-secondary">{t("service.lead")}</p>
            {imported.services.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                <FilterChip label={t("service.import")} selected={draft.mode === "import"} onToggle={() => set(draft.mode === "import" ? { mode: "manual" } : { mode: "import", picked: draft.picked.length > 0 ? draft.picked : imported.services.map((service) => service.blockId) })} />
              </div>
            ) : null}
            {draft.mode === "import" ? (
              <fieldset className="grid min-w-0 gap-3" aria-describedby={priced ? priceHintId : undefined} data-setup-import>
                <legend className="mb-2 text-small font-semibold">{t("service.importLead")}</legend>
                {imported.services.map((service) => (
                  <div key={service.blockId} className="grid gap-2">
                    <SwitchRow
                      label={service.title}
                      description={service.options.map((option) => [option.minutes ? formatMinutes(locale, option.minutes) : null, option.place ? words.placeKind(option.place) : null, option.priceMode === "fixed" && option.priceCents === null ? null : words.priceOf(option.priceMode, option.priceCents, service.currency)].filter(Boolean).join(" · ")).join(" / ")}
                      checked={draft.picked.includes(service.blockId)}
                      onChecked={(on) => set({ picked: on ? [...draft.picked, service.blockId] : draft.picked.filter((id) => id !== service.blockId) })}
                    />
                    {draft.picked.includes(service.blockId) && service.options.some((option) => option.minutes === null) ? (
                      <Select
                        size="auto"
                        label={t("service.askMinutes", { title: service.title })}
                        value={draft.asked[service.blockId] ?? "60"}
                        onValueChange={(value) => set({ asked: { ...draft.asked, [service.blockId]: value } })}
                        options={DURATIONS.map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) }))}
                      />
                    ) : null}
                    {draft.picked.includes(service.blockId)
                      ? service.options.map((option, index) => {
                          if (option.priceMode === "free" || option.priceCents !== null) return null;
                          const key = amountKey(service, index);
                          // With several options each names its own length and place.
                          const which = service.options.length > 1 ? [option.minutes ? formatMinutes(locale, option.minutes) : null, option.place ? words.placeKind(option.place) : null] : [];
                          return (
                            <TextInput
                              key={key}
                              label={t("service.askAmount", { title: [service.title, ...which].filter(Boolean).join(" · "), currency: service.currency })}
                              inputMode="decimal"
                              value={draft.amounts[key] ?? ""}
                              onValue={(amount) => set({ amounts: { ...draft.amounts, [key]: amount } })}
                              error={errors[key]}
                              ltr
                              autoComplete="off"
                            />
                          );
                        })
                      : null}
                  </div>
                ))}
                {imported.replaceable ? (
                  <SwitchRow
                    label={t("service.replace", { header: imported.replaceable.header ?? "" })}
                    description={t("service.replaceHint")}
                    checked={draft.replaceRows}
                    onChecked={(replaceRows) => set({ replaceRows })}
                  />
                ) : null}
              </fieldset>
            ) : (
              <>
                <TextInput label={tServices("name")} value={draft.title} onValue={(title) => set({ title })} maxLength={80} error={errors.title} autoComplete="off" />
                <ChoiceGroup label={tServices("duration")}>
                  <Segmented
                    label={tServices("duration")}
                    value={draft.minutes}
                    onValueChange={(minutes) => set({ minutes })}
                    options={DURATIONS.map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) }))}
                    className={touchSegmented}
                  />
                </ChoiceGroup>
                <ChoiceGroup label={tServices("price")} describedBy={priced ? priceHintId : undefined}>
                  <Segmented label={tServices("price")} value={draft.priceMode} onValueChange={(priceMode) => set({ priceMode })} options={PRICE_MODES.map((mode) => ({ value: mode, label: tServices(`priceModes.${mode}`) }))} className={touchSegmented} />
                </ChoiceGroup>
                {draft.priceMode === "fixed" ? (
                  <TextInput label={tServices("amount", { currency: "EUR" })} inputMode="decimal" value={draft.amount} onValue={(amount) => set({ amount })} error={errors.amount} ltr autoComplete="off" />
                ) : null}
              </>
            )}
            {/* What a price says about the owner, the right to withdraw it brings, and how people pay; the page's own prices too. */}
            {priced ? (
              <>
                <div id={priceHintId} className="grid gap-2 text-caption text-pretty text-fg-secondary" data-price-hint="">
                  <p>{tServices("priceHint")}</p>
                  <p>{tServices("withdrawal.setup")}</p>
                </div>
                <TextAreaInput label={t("service.payment")} hint={t("service.paymentHint")} value={draft.payment} onValue={(payment) => set({ payment })} error={errors.payment} max={MAX_PAYMENT} rows={2} />
              </>
            ) : null}
            {draft.mode === "manual" || kept.some((service) => service.options.some((option) => option.place === null)) ? (
              <fieldset className="grid min-w-0 gap-2" data-setup-places>
                <legend className="mb-2 grid gap-0.5">
                  <span className="text-small font-semibold">{t("service.places")}</span>
                  <span className="text-caption text-fg-secondary">{t("service.placesHint")}</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {PLACE_KINDS.map((kind) => (
                    <FilterChip
                      key={kind}
                      label={words.placeKind(kind)}
                      selected={draft.places.includes(kind)}
                      onToggle={() => set({ places: draft.places.includes(kind) ? draft.places.filter((other) => other !== kind) : [...draft.places, kind] })}
                    />
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
        ) : null}

        {step === "place" ? (
          <div className="grid min-w-0 gap-6" data-setup-place>
            <p className="text-small text-pretty text-fg-secondary">{t("place.lead")}</p>
            {detailKinds.map((kind) => {
              const detail = draft.details[kind];
              return (
                <fieldset key={kind} className="grid min-w-0 gap-3" data-setup-place-kind={kind}>
                  <legend className="mb-2 flex items-center gap-2 text-body font-semibold">
                    <Icon icon={PLACE_ICON[kind]} size="sm" />
                    {words.placeKind(kind)}
                  </legend>
                  {kind === "studio" ? (
                    <TextAreaInput label={tPlaces("address")} hint={t("place.studioPublic")} value={detail.detail} onValue={(value) => setPlace("studio", { detail: value })} error={errors.studio} max={200} rows={2} />
                  ) : null}
                  {kind === "video" ? (
                    <>
                      <SwitchRow label={tPlaces("linkSelf")} description={tPlaces("linkSelfHint")} checked={detail.selfLink} onChecked={(selfLink) => setPlace("video", { selfLink })} />
                      {detail.selfLink ? null : (
                        <TextInput
                          label={tPlaces("link")}
                          hint={tPlaces("linkHint")}
                          type="url"
                          inputMode="url"
                          autoCapitalize="none"
                          spellCheck={false}
                          ltr
                          value={detail.detail}
                          onValue={(value) => setPlace("video", { detail: value })}
                          error={errors.video}
                          placeholder="https://"
                          maxLength={200}
                        />
                      )}
                    </>
                  ) : null}
                  {kind === "visit" ? (
                    <>
                      <TextInput label={tPlaces("area")} hint={tPlaces("areaHint")} placeholder={t("place.areaPlaceholder")} value={detail.detail} onValue={(value) => setPlace("visit", { detail: value })} error={errors.visit} maxLength={200} autoComplete="off" />
                      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                        <Select size="auto" label={tPlaces("travelBefore")} value={detail.travelBefore} onValueChange={(travelBefore) => setPlace("visit", { travelBefore })} options={BUFFERS.map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) }))} />
                        <Select size="auto" label={tPlaces("travelAfter")} value={detail.travelAfter} onValueChange={(travelAfter) => setPlace("visit", { travelAfter })} options={BUFFERS.map((minutes) => ({ value: String(minutes), label: formatMinutes(locale, minutes) }))} />
                      </div>
                      <SwitchRow label={tPlaces("confirmFirst")} description={tPlaces("confirmFirstHint")} checked={detail.confirmFirst} onChecked={(confirmFirst) => setPlace("visit", { confirmFirst })} />
                    </>
                  ) : null}
                  {kind === "phone" ? <p className="text-small text-fg-secondary">{t("place.phone")}</p> : null}
                </fieldset>
              );
            })}
          </div>
        ) : null}

        {step === "hours" ? (
          <div className="grid min-w-0 gap-6" data-setup-hours>
            {hasHours ? null : (
              <>
                <p className="text-small text-pretty text-fg-secondary">{t("hours.lead", { week: tHours(`week.preset.${draft.preset}`) })}</p>
                <ChoiceGroup label={tHours("week.presets")}>
                  <Segmented label={tHours("week.presets")} value={draft.preset} onValueChange={(preset) => set({ preset })} options={(Object.keys(WEEK_PRESETS) as WeekPreset[]).map((preset) => ({ value: preset, label: tHours(`week.preset.${preset}`) }))} className={touchSegmented} />
                </ChoiceGroup>
              </>
            )}
            <ZoneField zone={draft.zone} onZone={(zone) => set({ zone, region: zoneCountry(zone) === "DE" ? draft.region : "" })} lang={lang} locale={locale} />
            {isGerman ? (
              <Select
                size="auto"
                label={tHours("holidays.region")}
                value={draft.region}
                onValueChange={(region) => set({ region })}
                options={[{ value: "", label: tHours("holidays.noRegion") }, ...HOLIDAY_REGIONS.map((code) => ({ value: code, label: tHours(`regions.${code}`) })).sort((a, b) => a.label.localeCompare(b.label, lang))]}
              />
            ) : (
              <p className="text-small text-fg-secondary">{tHours("holidays.elsewhereUnknown")}</p>
            )}
            <ChoiceGroup label={tHours("opening.title")} hint={tHours("opening.lead")}>
              <Segmented
                label={tHours("opening.title")}
                value={draft.opening}
                onValueChange={(opening) => set({ opening, replaceHours: opening === "yes" ? draft.replaceHours : false })}
                options={[
                  { value: "no", label: tHours("opening.no") },
                  { value: "yes", label: tHours("opening.yes") },
                ]}
                className={touchSegmented}
              />
              {draft.opening === "yes" ? <OpeningNote zone={draft.zone} region={isGerman ? draft.region : null} /> : null}
            </ChoiceGroup>
            {draft.opening === "yes" && hoursBlock ? (
              <SwitchRow label={t("hours.replace", { title: hoursBlock.header })} description={t("hours.replaceHint")} checked={draft.replaceHours} onChecked={(replaceHours) => set({ replaceHours })} />
            ) : null}
          </div>
        ) : null}

        {step === "legal" ? (
          <div className="grid min-w-0 gap-6" data-setup-legal>
            <p className="text-small text-pretty text-fg-secondary">{missingLegal.length === 0 && !dpaNeeded ? t("legal.allSet") : t("legal.lead")}</p>
            {missingLegal.length > 0 ? (
              <fieldset className="grid min-w-0 gap-3" data-legal-fix>
                <legend className="mb-2 grid gap-0.5">
                  <span className="text-body font-semibold">{t("legal.notice")}</span>
                  <span className="text-small text-fg-secondary">{tOptions("legal.lead")}</span>
                </legend>
                {missingLegal.map((field) =>
                  field === "address" ? (
                    <TextAreaInput key={field} label={tSettings("legalAddress")} value={draft.legal.address} onValue={(address) => set({ legal: { ...draft.legal, address } })} max={300} rows={2} error={errors.address} />
                  ) : field === "phone" ? (
                    <TextInput
                      key={field}
                      label={tSettings("legalPhone")}
                      hint={t("legal.phoneWhy")}
                      value={draft.legal.phone}
                      onValue={(phone) => set({ legal: { ...draft.legal, phone } })}
                      error={errors.phone}
                      type="tel"
                      autoComplete="tel"
                      ltr
                    />
                  ) : (
                    <TextInput
                      key={field}
                      label={tSettings(field === "name" ? "legalName" : "legalEmail")}
                      value={draft.legal[field]}
                      onValue={(value) => set({ legal: { ...draft.legal, [field]: value } })}
                      error={errors[field]}
                      type={field === "email" ? "email" : "text"}
                      autoComplete={field === "email" ? "email" : "name"}
                      ltr={field === "email"}
                    />
                  ),
                )}
              </fieldset>
            ) : null}
            {dpaNeeded ? <DpaStep version={state?.dpa.newest ?? null} pressed={dpaPressed} onPress={(dpa) => set({ dpa })} /> : null}
            <ChoiceGroup label={t("legal.health")} hint={tOptions("health.question")}>
              <Segmented
                label={tOptions("health.label")}
                value={draft.health ?? ""}
                onValueChange={(health) => set({ health: health === "yes" ? "yes" : "no" })}
                options={[
                  { value: "no", label: tOptions("health.no") },
                  { value: "yes", label: tOptions("health.yes") },
                ]}
                className={touchSegmented}
              />
            </ChoiceGroup>
          </div>
        ) : null}

        {step === "ready" ? (
          <div className="grid min-w-0 gap-4" data-setup-done="ready">
            <span className="grid size-control-xl place-items-center rounded-full bg-success-subtle text-success-strong">
              <Icon icon={icons.confirm} size="lg" />
            </span>
            <h3 className="text-title">{t("ready.title")}</h3>
            <p className="text-small text-pretty text-fg-secondary">{t("ready.lead")}</p>
            {notice ? <BookingNotice /> : null}
            {newBlock && publishing?.available && publishing.manual ? (
              <Card size="sm" className="grid gap-3" data-setup-publish>
                <p className="text-small">{t("ready.publishLead")}</p>
                <Button variant="primary" icon={icons.send} className="justify-self-start" onClick={publishing.openSheet}>
                  {t("ready.publish")}
                </Button>
              </Card>
            ) : null}
            <PlaceLink href={bookingsPaneHref("overview")} icon={icons.booking} onClick={onClose}>
              {t("ready.toPlace")}
            </PlaceLink>
          </div>
        ) : null}

        {step === "waiting" && state ? <Waiting reasons={left} state={state} newBlock={newBlock} onClose={onClose} /> : null}

        {step === "health" ? <HealthFinish onDone={onClose} /> : null}
      </div>
    </Sheet>
  );
}

/**
 * The contract in the last step (`DpaTerms`): "Akzeptieren" is a switch here, for the version that stands above it, and what
 * it says is saved with the rest by the sheet's last button.
 */
export function DpaStep({ version, pressed, onPress }: { version: string | null; pressed: boolean; onPress: (version: AvvVersion | null) => void }) {
  const t = useTranslations("app.bookings");
  return (
    <Card as="section" size="sm" aria-labelledby="setup-dpa" className="grid min-w-0 gap-3" data-dpa>
      <h3 id="setup-dpa" className="text-body font-semibold">
        {t("setup.legal.dpa")}
      </h3>
      <DpaTerms version={version}>
        {(shown) => (
          <Button variant={pressed ? "secondary" : "primary"} size="sm" icon={pressed ? icons.confirm : undefined} aria-pressed={pressed} className="justify-self-start" onClick={() => onPress(pressed ? null : shown)}>
            {pressed ? t("setup.legal.dpaAccepted") : t("options.dpa.accept")}
          </Button>
        )}
      </DpaTerms>
    </Card>
  );
}

/** A labelled group around a control that names itself (Segmented): the words above it, the hint under them. */
function ChoiceGroup({ label, hint, describedBy, children }: { label: string; hint?: string | undefined; describedBy?: string | undefined; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} className="grid min-w-0 gap-2">
      <p className="text-small font-semibold">{label}</p>
      {hint ? <p className="text-caption text-pretty text-fg-secondary">{hint}</p> : null}
      {children}
    </div>
  );
}

function ZoneField({ zone, onZone, lang, locale }: { zone: string; onZone: (zone: string) => void; lang: "de" | "en" | "ar"; locale: string }) {
  const t = useTranslations("app.bookings.hours");
  const options = useMemo(() => zoneOptions(lang, new Date()), [lang]);
  const shown = useMemo(() => (options.some((option) => option.value === zone) ? options : [...options, { value: zone, label: zone, keywords: [], hint: "" }]), [options, zone]);
  return (
    <Combobox
      label={t("zone.title")}
      hint={zoneLabel(locale, zone, new Date())}
      options={shown}
      value={zone}
      onValueChange={(next) => {
        if (next && next !== zone) onZone(next);
      }}
      emptyLabel={t("zone.empty")}
      resultsLabel={(count) => t("zone.results", { count })}
    />
  );
}

/** The one-time notice of ADR 0110 §7: the derived action appears; "Ändern" opens "Auf meiner Seite zeigen". */
export function BookingNotice() {
  const t = useTranslations("app.bookings.notice");
  return (
    <Banner
      status="info"
      title={t("text")}
      announce="polite"
      action={
        <Link href={`${bookingsPaneHref("options")}#bookings-page`} className="inline-flex min-h-touch-target items-center gap-1 text-small font-semibold text-fg transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring">
          <Icon icon={icons.settings} size="sm" />
          {t("change")}
        </Link>
      }
    />
  );
}

/**
 * Visitors cannot book yet: each reason with its action (the page not public first). Right after the setup bookings
 * are on; from Home's task they may be off too ("Buchungen annehmen ist aus", with the way to the switch).
 */
function Waiting({ reasons, state, newBlock, onClose }: { reasons: readonly GateReason[]; state: BookingsState; newBlock: boolean; onClose: () => void }) {
  const t = useTranslations("app.bookings.setup");
  const tGate = useTranslations("app.bookings.gate");
  const tOptions = useTranslations("app.bookings.options");
  const publishing = usePublishing();
  const manual = Boolean(publishing?.available && publishing.manual);
  // The legal notice is not among them: it applies at once, published or not (`public_page`).
  const publish = manual && (newBlock || reasons.includes("not_public"));
  return (
    <div className="grid min-w-0 gap-4" data-setup-done="waiting">
      <h3 className="text-title">{state.settings.enabled ? t("waiting.title") : tGate("closed")}</h3>
      <p className="text-small text-pretty text-fg-secondary">{t("waiting.lead")}</p>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
      <ul role="list" className="grid min-w-0 gap-3">
        {reasons.map((reason) => (
          <Card as="li" size="sm" key={reason} className="grid min-w-0 gap-2" data-gate-reason={reason}>
            <p className="flex items-start gap-2 text-body font-semibold">
              <Icon icon={icons.warning} size="sm" className="mt-1 shrink-0" />
              {tGate(`reasons.${reasonWord(reason, state)}`)}
            </p>
            {reason === "not_public" ? <p className="text-small text-fg-secondary">{manual ? tOptions("reasons.notPublicManual") : `${tOptions("reasons.notPublic")} ${t("waiting.unconfirmedHint")}`}</p> : null}
            {reason === "legal" ? <LegalReason onClose={onClose} /> : null}
            {reason === "paused" ? <p className="text-small text-fg-secondary">{tOptions("reasons.paused")}</p> : null}
            {reason === "hidden" || reason === "stopped" ? <p className="text-small text-fg-secondary">{tOptions(`reasons.${reason}`)}</p> : null}
            {reason === "phone" || reason === "payment" ? (
              <>
                <p className="text-small text-fg-secondary">{tGate(`paid.${reason}`)}</p>
                <PaidWay reason={reason} onClick={onClose} />
              </>
            ) : null}
            {reason === "disabled" || reason === "dpa" || reason === "services" || reason === "health" ? (
              <PlaceLink href={reason === "dpa" || reason === "health" ? missingHref(reason) : bookingsPaneHref("options")} icon={icons.settings} onClick={onClose}>
                {tGate("toOptions")}
              </PlaceLink>
            ) : null}
          </Card>
        ))}
      </ul>
      {publish && publishing ? (
        <div className="grid gap-3" data-setup-publish>
          {newBlock ? <p className="text-small">{t("ready.publishLead")}</p> : null}
          <Button variant="primary" icon={icons.send} className="justify-self-start" onClick={publishing.openSheet}>
            {t("ready.publish")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** What the legal notice still lacks for bookings, and the way to it. Complete already: only the read is older. */
function LegalReason({ onClose }: { onClose: () => void }) {
  const t = useTranslations("app.bookings.options.legal");
  const tSettings = useTranslations("app.settings");
  const locale = useLocale();
  const { site } = useSignedIn();
  const labels = { name: tSettings("legalName"), address: tSettings("legalAddress"), email: tSettings("legalEmail") };
  const missing = missingLegalFields(site.legal).map((field) => labels[field]);
  if (missing.length === 0) return <p className="text-small text-fg-secondary">{t("wait")}</p>;
  return (
    <>
      <p className="text-small text-fg-secondary">{tSettings("legalMissing", { fields: new Intl.ListFormat(locale, { type: "conjunction" }).format(missing) })}</p>
      <PlaceLink href="/app/settings/legal" icon={icons.document} onClick={onClose}>
        {t("all")}
      </PlaceLink>
    </>
  );
}

/** Health "Ja": booking through Linkyo stays closed; the outside link gives the page a booking button all the same. */
function HealthFinish({ onDone }: { onDone: () => void }) {
  const t = useTranslations("app.bookings.setup.health");
  const tWelcome = useTranslations("app.welcome.blocks");
  const { doc, dispatch } = useSite();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const save = () => {
    const checked = checkVideoLink(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`, []);
    if (!checked.ok) {
      setError(t("invalid"));
      return;
    }
    // As the welcome flow's "Buchungslink": a highlighted link with the calendar icon, at the top.
    const index = doc.blocks.findIndex((block) => block.type !== "socials" && block.type !== "header");
    dispatch({ type: "add", block: { id: newBlockId("link"), type: "link", visible: true, highlight: true, title: tWelcome("booking"), url: checked.url, icon: "calendar" }, index: Math.max(0, index) });
    dispatch({ type: "select", id: null });
    haptic();
    onDone();
  };
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      data-setup-done="health"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="text-small text-pretty text-fg-secondary">{t("why")}</p>
      <UrlInput label={t("link")} hint={t("linkHint")} value={url} onValue={setUrl} error={error} />
      <Button type="submit" variant="primary" className="justify-self-start">
        {t("save")}
      </Button>
    </form>
  );
}
