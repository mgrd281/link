import { receive } from "@/features/errors/client-error/server/receive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Failure reports of the dashboard and the team area (ADR 0128). No cookie is read or set. */
export const POST = receive;
