import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";

import { AssistantsScreen } from "@/features/app/assistants/assistants-screen";
import { mcpEnabled, MCP_PATH } from "@/features/mcp/config";
import { siteUrl } from "@/lib/site-url";

// The switch (LINKYO_MCP) is a server variable read on each request, as the endpoints read it.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const [t, tMeta] = await Promise.all([getTranslations({ locale, namespace: "app.settings.panes" }), getTranslations({ locale, namespace: "app.meta" })]);
  return { title: `${t("assistants")} · ${tMeta("settings")}` };
}

/**
 * Settings › KI-Assistenten (ADR 0126): connecting AI assistants over MCP. The server switch (LINKYO_MCP) and the
 * address to add in an assistant are read here, on the server, and handed to the screen.
 */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // The configured site address; only without one (local runs) the host this page was asked for.
  const configured = Boolean(process.env.NEXT_PUBLIC_SITE_URL) || Boolean(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const host = (await headers()).get("host");
  const origin = configured || !host ? siteUrl().origin : `${host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https"}://${host}`;
  return <AssistantsScreen enabled={mcpEnabled()} mcpUrl={`${origin}${MCP_PATH}`} />;
}
