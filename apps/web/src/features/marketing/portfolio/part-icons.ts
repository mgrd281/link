import { BookOpenText, ChartNoAxesColumn, Expand, EyeOff, Images, Link2, type LucideIcon } from "lucide-react";

/** What a project page holds, each with its glyph (in the order a visitor reads a project). */
export const PROJECT_PARTS: { key: string; icon: LucideIcon }[] = [
  { key: "figures", icon: ChartNoAxesColumn },
  { key: "story", icon: BookOpenText },
  { key: "pictures", icon: Images },
  { key: "large", icon: Expand },
  { key: "address", icon: Link2 },
  { key: "confidential", icon: EyeOff },
];
