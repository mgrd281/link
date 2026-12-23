"use client";

import type { Block, BlockOf } from "@linkyo/blocks";
import { BOOKING_SERVICES_MAX, BOOKING_TITLE_MAX } from "@linkyo/blocks/rules";
import { Button, icons, Skeleton } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { TextInput } from "../form";

import { SwitchRow } from "../switch-row";
import { useBookingsLive } from "./live";
import type { OwnerLocale } from "./types";

/*
 * The booking block's edit sheet (ADR 0110 §7 and §14, plan B6 item 6): its heading, which services its rows show (all
 * bookable ones, or a chosen few in their order) and whether it draws the weekly hours. The services come from the
 * account's offer (live.ts), so the choice names what visitors can book; without a service the sheet offers the setup.
 * Loaded with the sheet (block-form.tsx), never with the editor's first load.
 */

const BookingSetupSheet = dynamic(() => import("./setup-sheet").then((module) => module.BookingSetupSheet), { ssr: false });

type BookingBlock = BlockOf<"booking">;

export function BookingFields({ block, onChange }: { block: BookingBlock; onChange: (block: Block) => void }) {
  const t = useTranslations("app.bookings.block");
  const live = useBookingsLive(useLocale() as OwnerLocale, true);
  const [setup, setSetup] = useState(false);
  const services = (live.offer?.services ?? []).filter((service) => service.active && service.options.length > 0);
  const chosen = block.services ?? null;
  const set = (patch: Partial<BookingBlock>) => onChange({ ...block, ...patch });
  const ordered = chosen ? [...chosen.flatMap((id) => services.filter((service) => service.id === id)), ...services.filter((service) => !chosen.includes(service.id))] : services;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6" data-booking-fields>
      <TextInput label={t("title")} hint={t("titleHint")} value={block.title ?? ""} onValue={(title) => set({ title: title.trim() === "" ? undefined : title })} maxLength={BOOKING_TITLE_MAX} autoComplete="off" />
      <fieldset className="grid min-w-0 gap-3">
        <legend className="mb-2 text-body font-semibold">{t("services")}</legend>
        {!live.offer ? (
          <div role="status" className="grid gap-2">
            <span className="sr-only">{t("loading")}</span>
            <Skeleton className="h-control-lg w-full" />
          </div>
        ) : services.length === 0 ? (
          <div className="grid justify-items-start gap-3">
            <p className="text-small text-fg-secondary">{t("none")}</p>
            <Button variant="secondary" icon={icons.booking} onClick={() => setSetup(true)}>
              {t("setup")}
            </Button>
          </div>
        ) : (
          <>
            <SwitchRow label={t("allServices")} description={t("allServicesHint")} checked={chosen === null} onChecked={(all) => set({ services: all ? undefined : services.slice(0, BOOKING_SERVICES_MAX).map((service) => service.id) })} />
            {chosen
              ? ordered.map((service) => (
                  <SwitchRow
                    key={service.id}
                    label={service.title}
                    checked={chosen.includes(service.id)}
                    disabled={!chosen.includes(service.id) && chosen.length >= BOOKING_SERVICES_MAX}
                    onChecked={(on) => set({ services: on ? [...chosen, service.id] : chosen.filter((id) => id !== service.id) })}
                  />
                ))
              : null}
          </>
        )}
      </fieldset>
      <SwitchRow label={t("hours")} description={t("hoursHint")} checked={block.hours ?? false} onChecked={(hours) => set({ hours: hours ? true : undefined })} />
      {setup ? <BookingSetupSheet open addBlock={false} onClose={() => setSetup(false)} /> : null}
    </div>
  );
}
