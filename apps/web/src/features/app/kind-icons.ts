import { BadgePercent, BriefcaseBusiness, Camera, Clapperboard, CodeXml, DraftingCompass, Feather, Gamepad2, GraduationCap, Images, Laptop, Megaphone, Mic, Music, Newspaper, Palette, Presentation, Scale, Shapes, ShoppingBag, Smartphone, SquarePlay, Store, Warehouse, type LucideIcon } from "lucide-react";

import type { CreatorKind } from "./kinds";

/**
 * One outline glyph per kind, so the grid is one style: the three platform kinds used to wear the
 * platform's filled logo beside everyone else's line drawing. A new kind must name its glyph here.
 */
export const KIND_ICONS: Record<CreatorKind, LucideIcon> = {
  // Short videos, pictures and long videos, drawn as what they are, not as the platform's mark.
  tiktok: Clapperboard,
  instagram: Images,
  youtube: SquarePlay,
  podcast: Mic,
  affiliate: BadgePercent,
  marketing: Megaphone,
  coach: Presentation,
  apps: Smartphone,
  developer: CodeXml,
  designer: Palette,
  photographer: Camera,
  freelancer: Laptop,
  writer: Feather,
  journalist: Newspaper,
  business: BriefcaseBusiness,
  shop: Store,
  store: ShoppingBag,
  engineer: DraftingCompass,
  lawyer: Scale,
  student: GraduationCap,
  warehouse: Warehouse,
  music: Music,
  // A streamer is not only on Twitch: the kind gets an outline glyph, not a platform's logo.
  streamer: Gamepad2,
  other: Shapes,
};
