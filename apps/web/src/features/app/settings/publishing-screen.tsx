"use client";

import { useTranslations } from "next-intl";

import { ManualSwitch } from "../publishing/manual-switch";
import { usePublishing } from "../publishing/publishing-context";
import { SETTINGS_HREF } from "../routes";
import { Panel, Screen } from "../screen";

/**
 * Settings › Veröffentlichen (ADR 0098): whether saved changes are public at once or wait for "Veröffentlichen", as one
 * switch with what it means under it (`ManualSwitch`), beside the live page. Settings, the section panel and the
 * palette lead here only where publishing by hand works (`settingsPanes`); a build without it answers 404
 * (features/errors/gated-routes.ts). Somebody who types the address while the database cannot do it reads that
 * instead of a switch that would do nothing.
 */
export function PublishingScreen() {
  const t = useTranslations("app.settings.panes");
  const tApp = useTranslations("app");
  const available = usePublishing()?.available === true;
  return (
    <Screen title={t("publishing")} back={{ href: SETTINGS_HREF, label: tApp("nav.settings") }} preview>
      {available ? (
        <ManualSwitch />
      ) : (
        <Panel>
          <p className="text-body text-pretty">{tApp("publishing.setting.unavailable")}</p>
        </Panel>
      )}
    </Screen>
  );
}
