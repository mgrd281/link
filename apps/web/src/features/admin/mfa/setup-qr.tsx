"use client";

import { useMemo } from "react";

import { qrModules } from "@/lib/qr";

/**
 * The QR code an authenticator app scans, drawn here from the address itself (never Supabase's own picture, a foreign
 * SVG), ink on white as every code of Linkyo. A chunk of its own (gate.tsx): the encoder loads with the set-up only.
 */
export function SetupQr({ uri, label }: { uri: string; label: string }) {
  const { size, path } = useMemo(() => qrModules(uri), [uri]);
  return (
    <svg viewBox={`0 0 ${String(size)} ${String(size)}`} role="img" aria-label={label} className="w-full" shapeRendering="crispEdges">
      <rect width={size} height={size} className="fill-white" />
      <path d={path} className="fill-ink" />
    </svg>
  );
}
