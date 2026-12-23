import { hostingIcon, icons } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";

import type { PromiseKey } from "./promises";

/** One glyph per promise, the same in the hero and on the cards. The gift means "invite someone" and stands for nothing here. */
export const PROMISE_ICONS: Record<PromiseKey, LucideIcon> = { free: icons.plan, privacy: icons.security, data: hostingIcon };
