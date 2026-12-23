import type { BlockType } from "@linkyo/blocks";
import { icons } from "@linkyo/ui";
import { AtSign, CalendarDays, Clapperboard, FolderGit2, FolderKanban, Handshake, Image as ImageIcon, Images, LetterText, Link2, Mail, Milestone, Minus, PanelsTopLeft, Quote, Radio, Send, ShoppingBag, Smartphone, UserRound, Video, Wrench, type LucideIcon } from "lucide-react";

export const blockIcon: Record<BlockType, LucideIcon> = {
  link: Link2,
  card: PanelsTopLeft,
  // A titled part of the page. Not the letter H: that read as a letter, not as a heading.
  header: icons.section,
  // Not FileText: that one stands for documents (PDF links, the media kit).
  text: LetterText,
  divider: Minus,
  socials: AtSign,
  image: ImageIcon,
  gallery: Images,
  video: Video,
  shorts: Clapperboard,
  music: icons.music,
  events: CalendarDays,
  product: ShoppingBag,
  newsletter: Mail,
  live: Radio,
  brands: Handshake,
  app: Smartphone,
  repo: FolderGit2,
  project: FolderKanban,
  about: UserRound,
  tools: Wrench,
  timeline: Milestone,
  quotes: Quote,
  contact: Send,
  booking: icons.booking,
};
