"use client";

import { hasAudience } from "@linkyo/blocks/media-kit";
import { ConfirmDialog, toast } from "@linkyo/ui";
import { Activity, Globe, PersonStanding, Plus, Trash2, UsersRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useState, type ReactNode } from "react";

import { platformName } from "@/features/directions/shared/platforms";
import { ageBand, countryName, kitDate, percent } from "@/features/media-kit/format";
import { audienceView } from "@/features/media-kit/view";
import type { Locale } from "@/i18n/routing";

import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import { useKitChange } from "./status-panel";

/** "Add audience facts": where focus goes once the facts are removed. */
const KIT_AUDIENCE_ADD = "kit-audience-add";

/** "Germany 42 % · Austria 18 %": each share isolated left to right, so it keeps its sign in an Arabic line. */
function Shares({ items }: { items: readonly { label: string; share: number }[] }) {
  const locale = useLocale() as Locale;
  return (
    <>
      {items.map((item, index) => (
        <Fragment key={item.label}>
          {index > 0 ? " · " : null}
          {item.label} <bdi dir="ltr">{percent(item.share, locale)}</bdi>
        </Fragment>
      ))}
    </>
  );
}

/**
 * The audience (ADR 0095): folded until the creator adds facts from their platform's statistics; then a row per
 * part as the kit will read it (the countries by share, the age groups, women and men, the engagement rate), each
 * opening the sheet, with where and when the figures are from under the group, and a way to remove them all (asked
 * first, with Undo).
 */
export function AudiencePanel({ onEdit }: { onEdit: () => void }) {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const locale = useLocale() as Locale;
  const { latest, dispatch } = useSite();
  const { kit, change } = useKitChange();
  const [asking, setAsking] = useState(false);
  const view = hasAudience(kit.audience) ? audienceView(kit.audience) : null;

  const remove = () => {
    setAsking(false);
    const before = latest();
    change({ audience: undefined });
    toast({ title: t("audience.removed"), undoable: { before, latestOnly: true }, action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) } });
    // The Remove row goes with the facts, and the dialog has no opener to hand focus back to: "Add audience facts"
    // keeps the place.
    window.requestAnimationFrame(() => document.getElementById(KIT_AUDIENCE_ADD)?.focus({ preventScroll: true }));
  };

  const date = view?.meta ? kitDate(view.meta.date, locale, "long") : null;
  const source: ReactNode = !view?.meta || !date ? undefined : view.meta.words === "audience.source" ? t("audience.sourceLine", { platform: platformName(view.meta.platform), date }) : t("audience.dateLine", { date });
  const gender = view?.gender.filter((part) => part.key !== "other") ?? [];

  return (
    <>
      <ListGroup title={t("sections.audience")} titleId={NAV_ANCHORS.kitAudience} footer={source ?? t("audience.hint")}>
        {view === null ? (
          <ListRow id={KIT_AUDIENCE_ADD} icon={Plus} title={t("audience.add")} onClick={onEdit} accessory="none" />
        ) : (
          <>
            {view.countries.length > 0 ? (
              <ListRow
                icon={Globe}
                title={t("audience.countries")}
                subtitle={<Shares items={view.countries.map((country) => ({ label: countryName(country.code, locale), share: country.share }))} />}
                subtitleWrap
                onClick={onEdit}
              />
            ) : null}
            {view.ages.length > 0 ? (
              <ListRow icon={UsersRound} title={t("audience.ages")} subtitle={<Shares items={view.ages.map((age) => ({ label: ageBand(age.band), share: age.share }))} />} subtitleWrap onClick={onEdit} />
            ) : null}
            {gender.length > 0 ? (
              <ListRow
                icon={PersonStanding}
                title={t("audience.gender")}
                subtitle={<Shares items={gender.map((part) => ({ label: t(`audience.${part.key as "women" | "men"}`), share: part.share }))} />}
                subtitleWrap
                onClick={onEdit}
              />
            ) : null}
            {view.engagement === null ? null : <ListRow icon={Activity} title={t("audience.engagement")} value={<bdi dir="ltr">{percent(view.engagement, locale)}</bdi>} onClick={onEdit} />}
            <ListRow icon={Trash2} tone="danger" title={t("audience.remove")} onClick={() => setAsking(true)} accessory="none" />
          </>
        )}
      </ListGroup>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("audience.removeTitle")}
        description={t("audience.removeBody")}
        confirmLabel={t("audience.removeConfirm")}
        cancelLabel={tApp("edit.cancel")}
        destructive
        onConfirm={remove}
      />
    </>
  );
}
