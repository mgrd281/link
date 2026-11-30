import { Icon } from "@linkyo/ui";
import { ShieldCheck } from "lucide-react";

import { PrivacyNotice as PrivacyNoticeIsland } from "./privacy";

/**
 * The privacy notice of a creator page (`./privacy.tsx`) with its shield drawn here: on a public page
 * on the server, so the island in the visitor's browser carries no icon kit (ADR 0008).
 */
export function PrivacyNotice({ providers, split = false }: { providers: string[]; /** A split page (ADR 0093): the bar's row lines up with its canvas. */ split?: boolean | undefined }) {
  return (
    <PrivacyNoticeIsland
      providers={providers}
      {...(split ? { split } : {})}
      icons={{
        shield: <Icon icon={ShieldCheck} size="md" />,
        manage: <Icon icon={ShieldCheck} size="md" className="text-creator-accent-text @column-wide:hidden" />,
      }}
    />
  );
}
