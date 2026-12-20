import { useTranslations } from "next-intl";

import { CreatorToneLazy } from "./creator-tone-lazy";
import { Section } from "./section";

/**
 * "Creator tone in every look" (ADR 0127, D2.2): each piece a creator page can show, in all 17 templates, light, dark
 * and vivid. The heading is rendered on the server; the looks are drawn in the browser (`creator-tone-lazy.tsx`).
 */
export function CreatorToneSection({ index }: { index: string }) {
  const t = useTranslations("design.creatorTone");
  return (
    <Section id="creatorTone" index={index} title={t("title")} description={t("description")}>
      <CreatorToneLazy />
    </Section>
  );
}
