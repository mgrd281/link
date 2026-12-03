import type { Profile } from "@linkyo/blocks";
import type { CreatorThemeConfig, ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { qrInk, qrModules, type QrModules } from "@/lib/qr";

import { desktopQrAddress, type DesktopQrFit, type DesktopQrFoot } from "./desktop-qr";
import { DesktopQrView } from "./desktop-qr-view";

/**
 * The QR code of a public creator page on computers (ADR 0101): a server component, drawn into the page's HTML with
 * no script, no island and no client words (`creator.desktopQr` stays out of `CREATOR_ISLANDS`). The four creator
 * routes place it right after the page (PosterRenderer or ProjectPage) while `desktopQrShown(page.profile)`.
 *
 * `url` is what the code holds (`desktopQrUrl` on /u, `exampleQrUrl` on /p); `config` the page's unresolved theme,
 * for the ink; `locale` the page's own language, never a route's plain string. A code that cannot be encoded (only
 * data far longer than any page address) is logged once and leaves the page without a box: the page never fails
 * because of it.
 */
export async function DesktopQrBox({
  url,
  config,
  theme,
  locale,
  fit,
  foot = "plain",
}: {
  url: string;
  config: CreatorThemeConfig;
  theme: ResolvedCreatorTheme;
  locale: Profile["locale"];
  fit: DesktopQrFit;
  foot?: DesktopQrFoot | undefined;
}): Promise<ReactNode> {
  let modules: QrModules;
  try {
    modules = qrModules(url);
  } catch (error) {
    console.error("desktop QR", error);
    return null;
  }
  const t = await getTranslations({ locale, namespace: "creator.desktopQr" });
  return (
    <DesktopQrView
      placement="page"
      fit={fit}
      foot={foot}
      locale={locale}
      theme={theme}
      ink={qrInk(config)}
      modules={modules}
      words={{ title: t("title"), hint: t("hint"), label: t("label", { address: desktopQrAddress(url) }) }}
    />
  );
}
