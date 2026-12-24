"use client";

import type { CreatorTemplateId } from "@linkyo/tokens";
import { cn, Icon, icons, Segmented } from "@linkyo/ui";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useState, type CSSProperties } from "react";

import { Screen } from "@/features/app/plain-screen";
import { TEMPLATE_PREVIEW_SIZES, templatePreview } from "@/features/directions/poster/template-previews";
import { CardFace, type GalleryItem } from "@/features/examples/gallery-card";
import { touchSegmented } from "@/lib/touch";

/**
 * A design's thumbnail: its captured first screen in the reader's language (template-previews.ts); a
 * design without one yet shows its colours. Decorative: the card's link is named by the design's name.
 */
function DesignThumb({ design }: { design: DesignCard }) {
  const preview = templatePreview(design.id, useLocale());
  return preview ? (
    <span aria-hidden className="border-line relative block aspect-short overflow-hidden rounded-lg border md:rounded-xl">
      <Image src={preview} alt="" fill sizes={TEMPLATE_PREVIEW_SIZES} className="object-cover object-top" />
    </span>
  ) : (
    <span
      style={design.style}
      aria-hidden
      className="aspect-short border-line bg-creator-bg font-creator-body text-creator-fg grid content-end gap-2 overflow-hidden rounded-lg border p-4 md:rounded-xl"
    >
      <span className="font-creator-display text-h2 leading-none">{design.label}</span>
    </span>
  );
}

/** One design of the theme engine, prepared on the server: its name, line and colours. */
export interface DesignCard {
  id: CreatorTemplateId;
  label: string;
  description: string;
  style: CSSProperties;
}

type Filter = "designs" | "examples" | "people";

const cardLink = "group grid grid-cols-1 gap-2 rounded-lg focus-visible:focus-ring md:rounded-xl";
/** Two cards beside each other on a phone, then three and four; with letters at twice their size fewer, never out of the window. */
const CARDS =
  "grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),40%)),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),28%)),1fr))] lg:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),22%)),1fr))]";

/**
 * Vorlagen: every design the editor offers and every page of the public gallery, in one place for the
 * team. Each card opens the real page in a new tab; nothing here changes data.
 */
export function TemplatesScreen({
  designs,
  examples,
  people,
}: {
  designs: DesignCard[];
  examples: GalleryItem[];
  people: GalleryItem[];
}) {
  const t = useTranslations("admin.templates");
  const tNav = useTranslations("admin.nav");
  const tGallery = useTranslations("examples");
  const [filter, setFilter] = useState<Filter>("designs");
  const label = (item: GalleryItem) =>
    item.badge ? tGallery(`badges.${item.badge}`) : tGallery(`categories.${item.category}`);
  const pages = filter === "examples" ? examples : people;

  return (
    <Screen
      title={t("title")}
      lead={t("lead", { designs: designs.length, pages: examples.length + people.length })}
      wide
      back={{ href: "/admin/creators", label: tNav("creators") }}
    >
      <div className="grid grid-cols-1 gap-6">
        <Segmented<Filter>
          label={t("filterLabel")}
          value={filter}
          onValueChange={setFilter}
          className={touchSegmented}
          options={[
            { value: "designs", label: t("designs", { count: designs.length }) },
            { value: "examples", label: t("examples", { count: examples.length }) },
            { value: "people", label: t("people", { count: people.length }) },
          ]}
        />

        {/* One more card a row where the wide screen grows (2xl, layout.content-wide): cards keep their size. */}
        {filter === "designs" ? (
          <ul className={cn(CARDS, "2xl:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),18%)),1fr))]")}>
            {designs.map((design) => (
              <li key={design.id}>
                <a
                  href={`/directions/poster?template=${design.id}`}
                  target="_blank"
                  rel="noopener"
                  className={cardLink}
                >
                  {/* The design's real first screen, as the editor's picker shows it (the link's text names it). */}
                  <DesignThumb design={design} />
                  <span className="grid gap-1">
                    <span className="text-body group-hover:text-link flex items-center gap-1 font-semibold">
                      {design.label}
                      <Icon icon={icons.external} size="sm" className="text-fg-tertiary shrink-0" />
                    </span>
                    <span className="text-small text-fg-secondary">{design.description}</span>
                    <span className="sr-only">{t("newTab")}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <ul className={cn(CARDS, "xl:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),18%)),1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--spacing-32),15%)),1fr))]")}>
            {pages.map((item) => (
              <li key={item.slug}>
                <a
                  href={`/${item.locale}/p/${item.slug}`}
                  target="_blank"
                  rel="noopener"
                  className={cardLink}
                >
                  <span aria-hidden>
                    <CardFace item={item} label={label(item)} />
                  </span>
                  <span className="grid gap-1">
                    <span
                      lang={item.locale}
                      className="text-body group-hover:text-link truncate font-semibold"
                    >
                      {item.name}
                    </span>
                    <bdi dir="ltr" className="max-w-full justify-self-start truncate text-small text-fg-secondary">
                      /p/{item.slug}
                    </bdi>
                    <span className="sr-only">{t("newTab")}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Screen>
  );
}
