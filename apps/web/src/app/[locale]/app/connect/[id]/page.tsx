import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ConnectScreen } from "@/features/app/assistants/task-screens";
import { mcpEnabled } from "@/features/mcp/config";

// The switch (LINKYO_MCP) is a server variable read on each request, as the endpoints read it.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("connect") };
}

/**
 * Connecting an AI assistant (ADR 0126): the consent screen its OAuth request leads to, a full-screen task of the
 * dashboard (the gate signs the creator in first). Never framed: next.config.ts sends frame-ancestors 'none' here.
 */
export default async function Page({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <ConnectScreen requestId={id} enabled={mcpEnabled()} />;
}
