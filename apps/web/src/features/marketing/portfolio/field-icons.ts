import { Camera, CodeXml, PenTool, type LucideIcon } from "lucide-react";

import type { Profession } from "./model";

export const FIELD_ICONS: Record<Profession, LucideIcon> = { photography: Camera, design: PenTool, build: CodeXml };
