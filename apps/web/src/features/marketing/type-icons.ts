import { icons } from "@linkyo/ui";
import { Clapperboard, FolderGit2, Image as ImageIcon, Radio, ShoppingBag, Smartphone, Ticket, Video, type LucideIcon } from "lucide-react";

export const TYPE_ICONS: Record<string, LucideIcon> = { music: icons.music, video: Video, shorts: Clapperboard, events: Ticket, product: ShoppingBag, live: Radio, image: ImageIcon, app: Smartphone, repo: FolderGit2 };
