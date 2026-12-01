import { useTranslations } from "next-intl";

/**
 * Where a part of the kit is still empty, in the owner's own view only (the dashboard's aside, ADR 0095): a dashed
 * box that names the part and where to add it. Brands and the person a page was prepared for never see one; never
 * on paper.
 */
export function KitPlaceholder({ title }: { title: string }) {
  const t = useTranslations("mediaKit");
  return (
    <div data-kit-placeholder className="grid content-start gap-1 rounded-creator-card border border-dashed border-creator-line-strong p-5 print:hidden">
      <p className="text-title font-semibold">{title}</p>
      <p className="text-small text-creator-fg-muted">{t("fill.owner")}</p>
    </div>
  );
}
