"use client";

import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import {
  Banner,
  Button,
  Card,
  cn,
  EmptyState,
  IconButton,
  icons,
  Menu,
  RadioCard,
  Select,
  Sheet,
  Skeleton,
  Tabs,
  TextArea,
  TextField,
  toast,
  type BannerStatus,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";

import { themeStyle } from "@/features/creator/theme";
import { isRtl } from "@/i18n/routing";
import { bookingsEnabled } from "@/lib/flags";
import { haptic } from "@/lib/haptics";

import { BookingPickersSpecimen, ComboboxSpecimen } from "./kit-v3-pickers";
import { Specimen, SubSection } from "./section";

/** The length of the sample note (a short message to a creator): long enough to show the count near the end. */
const NOTE_MAX = 160;
/** Sample sizes of a creator's shirt (the large one sold out: an unavailable choice, said in words). */
const SIZES = ["s", "m", "l"] as const;
type Size = (typeof SIZES)[number];
const TABS = ["about", "links", "contact"] as const;
type Tab = (typeof TABS)[number];
const STATUSES: readonly BannerStatus[] = ["info", "success", "warning", "danger"];
/**
 * Two creator themes for the creator tone: a light one, and the one whose accent is too faint against its own tile
 * (Laufbahn dark, ADR 0127), where a chosen card's 2 px edge takes the creator's text colour.
 */
const CREATOR_THEMES: readonly { key: "light" | "edge"; config: CreatorThemeConfig }[] = [
  { key: "light", config: { template: "daylight", mode: "light" } },
  { key: "edge", config: { template: "laufbahn", mode: "dark" } },
];

/**
 * The kit's v3 pieces (ADR 0127, D2.2), loaded as an island of its own (`kit-v3-lazy.tsx`), so /design's first load
 * does not grow with them. Every word comes from `design.kitV3`; the pieces take them as props.
 */
export function KitV3() {
  useFragmentAfterReveal();
  return (
    <>
      <FieldsSpecimen />
      <ComboboxSpecimen />
      <TabsSpecimen />
      <SheetSpecimen />
      <CardsSpecimen />
      <RadioCardsSpecimen />
      {/* The booking pickers only in a build with bookings on (NEXT_PUBLIC_BOOKINGS=1; ADR 0110, off until live), as
          the booking glyphs in the icon section: the constant drops them from every other build's chunk. */}
      {bookingsEnabled ? <BookingPickersSpecimen /> : null}
      <BannersSpecimen />
      <EmptySpecimen />
      <SurfacesSpecimen />
      <CreatorToneSpecimen />
    </>
  );
}

/**
 * The island comes after the page's first paint: on a page this long React streams it as a segment of its own (a
 * finished Suspense boundary of more than 500 bytes is sent apart once the shell is past 12.8 KB) and shows it a moment
 * later. By then the browser has gone to a link's #fragment further down (#ai-run, #creatorTone), and the 4,000 px the
 * kit adds above push that place off the screen. Once the island has hydrated, a fragment below it that has been pushed
 * below the screen is brought back, at once (no smooth scroll over the whole kit). One the reader has already scrolled
 * past (above the screen) stays where they left it.
 */
function useFragmentAfterReveal() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const kit = document.getElementById("kitV3");
    const target = id ? document.getElementById(id) : null;
    if (!kit || !target || kit.contains(target) || !(kit.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    if (target.getBoundingClientRect().top < window.innerHeight) return;
    target.scrollIntoView({ block: "start", behavior: "instant" });
  }, []);
}

function FieldsSpecimen() {
  const t = useTranslations("design.kitV3.fields");
  const [note, setNote] = useState(t("noteSample"));
  const [size, setSize] = useState<Size | "">("");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <div className="grid gap-6 md:grid-cols-2">
        <TextField label={t("name")} hint={t("nameHint")} placeholder={t("namePlaceholder")} size="auto" />
        <Select
          label={t("size")}
          size="auto"
          value={size}
          onValueChange={setSize}
          placeholder={t("choose")}
          options={SIZES.map((value) => ({ value, label: t(`sizes.${value}`) }))}
          error={size === "" ? t("sizeError") : undefined}
        />
        <TextArea
          className="md:col-span-2"
          label={t("message")}
          hint={t("messageHint")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={NOTE_MAX}
          count={{ limitLabel: t("limit") }}
        />
      </div>
    </SubSection>
  );
}

function TabsSpecimen() {
  const t = useTranslations("design.kitV3.tabs");
  const [tab, setTab] = useState<Tab>("about");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <Specimen>
        <Tabs label={t("label")} value={tab} onValueChange={setTab} tabs={TABS.map((value) => ({ value, label: t(`tab.${value}`) }))} className="w-full">
          {(value) => <p className="max-w-prose text-body text-fg-secondary">{t(`panel.${value}`)}</p>}
        </Tabs>
      </Specimen>
    </SubSection>
  );
}

function SheetSpecimen() {
  const t = useTranslations("design.kitV3.sheet");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const close = () => setOpen(false);
  const save = () => {
    close();
    toast({ title: t("saved"), tone: "success" });
  };
  return (
    <SubSection title={t("title")} note={t("note")}>
      <Specimen>
        <Button variant="secondary" icon={icons.edit} onClick={() => setOpen(true)}>
          {t("open")}
        </Button>
      </Specimen>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        onDragClose={haptic}
        title={t("sheetTitle")}
        description={t("sheetDescription")}
        closeLabel={t("close")}
        confirm={{ label: t("save"), onConfirm: save }}
        cancel={{ label: t("cancel"), onCancel: close }}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {t("cancel")}
            </Button>
            <Button variant="primary" onClick={save}>
              {t("save")}
            </Button>
          </>
        }
      >
        <TextField label={t("field")} value={name} onChange={(event) => setName(event.target.value)} size="auto" live />
      </Sheet>
    </SubSection>
  );
}

function CardsSpecimen() {
  const t = useTranslations("design.kitV3.cards");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <div className="grid gap-4 md:grid-cols-3">
        {(["sm", "md", "lg"] as const).map((size) => (
          <Card key={size} size={size} className="grid gap-1">
            <p className="text-body font-semibold">{t(`size.${size}`)}</p>
            <p className="text-small text-fg-secondary">{t("sizeBody")}</p>
          </Card>
        ))}
        <Card tone="muted" className="grid gap-1">
          <p className="text-body font-semibold">{t("muted")}</p>
          <p className="text-small text-fg-secondary">{t("mutedBody")}</p>
        </Card>
        <Card asChild interactive className="grid gap-1 md:col-span-2">
          <a href="#kitV3">
            <span className="text-body font-semibold text-fg">{t("link")}</span>
            <span className="text-small text-fg-secondary">{t("linkBody")}</span>
          </a>
        </Card>
      </div>
    </SubSection>
  );
}

function SizeChoices({ tone }: { tone?: "creator" }) {
  const t = useTranslations("design.kitV3.radio");
  const name = useId();
  const [value, setValue] = useState<Size>("m");
  return (
    <fieldset className="grid gap-2">
      <legend className={cn("pb-2 text-small font-semibold", tone === "creator" ? "text-creator-fg" : "text-fg")}>{t("legend")}</legend>
      {SIZES.map((option) => (
        <RadioCard
          key={option}
          tone={tone}
          name={name}
          value={option}
          checked={value === option}
          onChange={() => setValue(option)}
          label={t(`option.${option}.label`)}
          hint={t(`option.${option}.hint`)}
          unavailableLabel={option === "l" ? t("soldOut") : undefined}
        />
      ))}
    </fieldset>
  );
}

function RadioCardsSpecimen() {
  const t = useTranslations("design.kitV3.radio");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <div className="max-w-prose">
        <SizeChoices />
      </div>
    </SubSection>
  );
}

function BannersSpecimen() {
  const t = useTranslations("design.kitV3.banner");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <div className="grid gap-3">
        {STATUSES.map((status) => (
          <Banner
            key={status}
            status={status}
            title={t(`${status}.title`)}
            announce="off"
            action={
              status === "warning" ? (
                <Button size="sm" variant="secondary">
                  {t("warning.action")}
                </Button>
              ) : undefined
            }
          >
            {t(`${status}.body`)}
          </Banner>
        ))}
      </div>
    </SubSection>
  );
}

function EmptySpecimen() {
  const t = useTranslations("design.kitV3.empty");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <EmptyState
        framed
        icon={icons.link}
        headingLevel={4}
        title={t("heading")}
        description={t("body")}
        action={
          <Button variant="primary" icon={icons.add}>
            {t("action")}
          </Button>
        }
      />
    </SubSection>
  );
}

function SurfacesSpecimen() {
  const t = useTranslations("design.kitV3.surfaces");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <Specimen>
        <Button variant="secondary" icon={icons.copy}>
          {t("copy")}
        </Button>
        <IconButton variant="secondary" icon={icons.share} label={t("share")} />
        <Menu
          trigger={<IconButton variant="secondary" icon={icons.more} label={t("more")} />}
          items={[
            { label: t("menu.edit"), icon: icons.edit, onSelect: () => toast({ title: t("menu.edit") }) },
            { label: t("menu.copy"), icon: icons.copy, onSelect: () => toast({ title: t("menu.copy") }) },
            { label: t("menu.delete"), icon: icons.delete, destructive: true, onSelect: () => toast({ title: t("menu.delete") }) },
          ]}
        />
      </Specimen>
    </SubSection>
  );
}

/** Each creator-tone piece on a creator's page, in one theme's colours (its `themeStyle`, as a creator page sets it). */
function CreatorSample({ config, label }: { config: CreatorThemeConfig; label: string }) {
  const t = useTranslations("design.kitV3.creator");
  const locale = useLocale();
  const theme = useMemo(() => resolveCreatorTheme(config, { rtlScript: isRtl(locale) }), [config, locale]);
  const [message, setMessage] = useState("");
  return (
    <figure className="grid min-w-0 gap-2">
      <div style={themeStyle(theme)} className="grid gap-5 rounded-xl border border-line bg-creator-bg p-5 font-creator-body text-creator-fg">
        <div className="flex flex-wrap gap-2">
          <Button tone="creator" variant="primary">
            {t("subscribe")}
          </Button>
          <Button tone="creator" variant="secondary">
            {t("later")}
          </Button>
          <Button tone="creator" variant="ghost">
            {t("question")}
          </Button>
        </div>
        <TextField tone="creator" label={t("name")} hint={t("nameHint")} size="auto" />
        <TextArea tone="creator" label={t("message")} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={NOTE_MAX} count={{ limitLabel: t("limit") }} />
        <SizeChoices tone="creator" />
        <Banner tone="creator" status="warning" title={t("bannerTitle")} announce="off">
          {t("bannerBody")}
        </Banner>
        <EmptyState tone="creator" framed icon={icons.link} title={t("emptyTitle")} description={t("emptyBody")} />
        <div className="grid gap-2" aria-hidden>
          <Skeleton tone="creator" className="h-4 w-2/3" />
          <Skeleton tone="creator" className="h-4 w-1/3" />
        </div>
      </div>
      <figcaption className="font-mono text-caption text-fg-tertiary">{label}</figcaption>
    </figure>
  );
}

function CreatorToneSpecimen() {
  const t = useTranslations("design.kitV3.creator");
  return (
    <SubSection title={t("title")} note={t("note")}>
      <div className="grid gap-6 lg:grid-cols-2">
        {CREATOR_THEMES.map(({ key, config }) => (
          <CreatorSample key={key} config={config} label={t(`theme.${key}`)} />
        ))}
      </div>
    </SubSection>
  );
}
