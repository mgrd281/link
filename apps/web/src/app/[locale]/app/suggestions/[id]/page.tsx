import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { SuggestionScreen } from "@/features/app/assistants/task-screens";
import { mcpEnabled } from "@/features/mcp/config";

// The switch (LINKYO_MCP) is a server variable read on each request, as the endpoints read it.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("suggestion") };
}

/** A suggestion from an AI assistant (ADR 0126), reviewed and applied by the creator: a full-screen task of the dashboard. */
export default async function Page({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <SuggestionScreen suggestionId={id} enabled={mcpEnabled()} />;
}
