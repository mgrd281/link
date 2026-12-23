import { Icon, icons } from "@linkyo/ui";

import { PrivacyNotice as PrivacyNoticeIsland } from "./privacy";
import { noticeClasses } from "./privacy-classes";

/**
 * The privacy notice of a creator page (`./privacy.tsx`) with its shield drawn and its class lists joined here: on a
 * public page on the server, so the island in the visitor's browser carries no icon kit and no class list (ADR 0008).
 */
export function PrivacyNotice({ providers, canvas = false }: { providers: string[]; /** A canvas page (ADR 0093): the bar's row lines up with its canvas. */ canvas?: boolean | undefined }) {
  return (
    <PrivacyNoticeIsland
      providers={providers}
      {...(canvas ? { canvas } : {})}
      classes={noticeClasses}
      icons={{
        shield: <Icon icon={icons.security} size="md" />,
        manage: <Icon icon={icons.security} size="md" className="text-creator-accent-text @column-wide:hidden" />,
      }}
    />
  );
}
