"use client";

import type { BlockOf } from "@linkyo/blocks";
import { MessageSquareQuote } from "lucide-react";
import { useTranslations } from "next-intl";

import { ListGroup, PickerRow } from "../list";
import { useSite } from "../site-context";

import { useKitChange } from "./status-panel";

type Quotes = BlockOf<"quotes">;

/**
 * Testimonials (ADR 0095): one of the page's quotes sections shown in the kit as it is, or none. Offered only while
 * the page has one: the kit copies no quote, it shows the page's own (with each quote's consent). A section hidden
 * on the page says so: the kit leaves it out until it is shown again.
 */
export function QuotesRow() {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const { doc } = useSite();
  const { kit, change } = useKitChange();
  const sections = doc.blocks.filter((block): block is Quotes => block.type === "quotes");
  if (sections.length === 0) return null;
  const current = sections.some((block) => block.id === kit.quotes) ? (kit.quotes ?? "") : "";
  // A section's own title, else its first person's name, else the kit's word for them.
  const name = (block: Quotes) => {
    // An empty title is no title.
    const own = block.title?.trim() === "" ? undefined : block.title?.trim();
    const title = own ?? block.items[0]?.name ?? t("sections.quotes");
    return block.visible ? title : `${title} · ${tApp("editor.hidden")}`;
  };
  return (
    <ListGroup title={t("sections.quotes")} footer={t("quotes.hint")}>
      <PickerRow
        icon={MessageSquareQuote}
        label={t("quotes.label")}
        value={current}
        options={[{ value: "", label: t("quotes.none") }, ...sections.map((block) => ({ value: block.id, label: name(block) }))]}
        onValue={(id) => change({ quotes: id === "" ? undefined : id })}
      />
    </ListGroup>
  );
}
