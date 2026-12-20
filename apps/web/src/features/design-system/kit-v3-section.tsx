import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { KitV3Lazy } from "./kit-v3-lazy";
import { Section } from "./section";

/**
 * Kit v3 (ADR 0127, D2.2): fields on one shell, tabs on the segmented track, the sheet, cards, radio cards, banners,
 * empty states, hover fills and floating frames, and the creator tone. The heading is rendered on the server; the
 * specimens are an island of their own (`kit-v3-lazy.tsx`).
 */
export function KitV3Section({ index }: { index: string }) {
  const t = useTranslations("design.kitV3");
  return (
    <Section id="kitV3" index={index} title={t("title")} description={t("description")}>
      {/* Its own boundary: `next/dynamic` with SSR adds none, and without one the island's chunk holds up the
          hydration of the whole page (the UI kit above it stayed dead until it came). */}
      <Suspense>
        <KitV3Lazy />
      </Suspense>
    </Section>
  );
}
