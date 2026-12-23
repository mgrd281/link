import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  Bell,
  Blocks,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CalendarSync,
  CalendarX2,
  Camera,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock,
  Contact,
  Copy,
  CreditCard,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Flag,
  FolderKanban,
  Gift,
  Globe,
  GripVertical,
  History,
  House,
  Image as ImageIcon,
  Inbox,
  Info,
  LayoutDashboard,
  LayoutTemplate,
  Link2,
  ListFilter,
  ListOrdered,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Minus,
  MonitorSmartphone,
  Music,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  QrCode,
  Radio,
  Receipt,
  Redo2,
  RefreshCw,
  Rows2,
  Search,
  Send,
  Settings,
  Share,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  Tag,
  Timer,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Undo2,
  Upload,
  UserRound,
  UsersRound,
  UserStar,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";

/**
 * Linkyo's icon registry: one glyph per meaning, on every surface (S-01). Screens import the meaning
 * (`icons.analytics`), not a lucide name, so a meaning never has two glyphs and a glyph never means two
 * things. Lucide stays the only library; brand logos come from Simple Icons (`PlatformIcon`).
 *
 * Some of these names are aliases inside lucide 1.x (TriangleAlert, CircleAlert, Music, Trash2 point at
 * renamed glyphs); the registry keeps the names the code base already uses, and the glyph is the same.
 * Deprecated aliases (AlertTriangle, MoreHorizontal, BarChart3, …) are banned by ESLint.
 */
export const icons = {
  // Actions
  add: Plus,
  edit: Pencil,
  delete: Trash2,
  copy: Copy,
  share: Share,
  close: X,
  search: Search,
  filter: ListFilter,
  sort: ArrowUpDown,
  more: Ellipsis,
  undo: Undo2,
  redo: Redo2,
  upload: Upload,
  download: Download,
  refresh: RefreshCw,
  reorder: GripVertical,
  send: Send,
  preview: Eye,
  hide: EyeOff,
  settings: Settings,
  confirm: Check,
  // Turning an address away (the team's sign-in log): a circle crossed through.
  block: Ban,
  // Linkyo as an app on a computer or a phone (Settings › "Linkyo als App", Home's hint).
  install: MonitorSmartphone,
  // Ways through the product
  back: ArrowLeft,
  forward: ArrowRight,
  next: ChevronRight,
  previous: ChevronLeft,
  external: ArrowUpRight,
  expand: ChevronDown,
  home: House,
  menu: Menu,
  signIn: LogIn,
  signOut: LogOut,
  sidebarOpen: PanelLeftOpen,
  sidebarClose: PanelLeftClose,
  // Between the team area and the creator dashboard, both ways: it points both ways, so it never mirrors.
  switchArea: ArrowLeftRight,
  // States
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  info: Info,
  help: CircleHelp,
  verified: BadgeCheck,
  locked: Lock,
  notifications: Bell,
  live: Radio,
  increase: TrendingUp,
  decrease: TrendingDown,
  unchanged: Minus,
  // Areas of the product
  // The creator's own page ("Seite"): a sheet of paper. It was a list with squares, which read as a task list.
  page: FileIcon,
  analytics: ChartNoAxesColumn,
  design: Palette,
  templates: LayoutTemplate,
  features: Blocks,
  portfolio: FolderKanban,
  invite: Gift,
  team: UsersRound,
  // The creators the team prepares pages for: a person with a star. It was a person in a square,
  // which at 16 px could not be told from the customers' contact card beside it.
  creators: UserStar,
  customers: Contact,
  // The team's overview: a board of figures.
  overview: LayoutDashboard,
  account: UserRound,
  billing: CreditCard,
  // A plan and its price: a price tag. The free plan wore the template glyph, which says nothing about cost.
  plan: Tag,
  orders: Receipt,
  security: ShieldCheck,
  activity: History,
  ai: Sparkles,
  shop: ShoppingBag,
  link: Link2,
  qrCode: QrCode,
  inbox: Inbox,
  // What visitors report from a creator page (DSA notice and action): the queue in the team area.
  reports: Flag,
  // Content
  music: Music,
  video: Video,
  image: ImageIcon,
  event: CalendarDays,
  place: MapPin,
  email: Mail,
  phone: Phone,
  website: Globe,
  photography: Camera,
  document: FileText,
  // A titled part of a page ("Abschnitt"): a box split into a title row and its content. The letter H
  // that stood for it read as a letter, not as a heading.
  section: Rows2,
  // Media transport: drawn solid (`<Icon solid />`), never mirrored
  play: Play,
  pause: Pause,
  stop: Square,
  // Bookings (ADR 0110; programme B1): a clock on a calendar is an appointment, never the `event` glyph of shows and
  // dates. Place, video and phone are the content meanings above, shared with contact rows.
  booking: CalendarClock,
  time: Clock,
  duration: Timer,
  addToCalendar: CalendarPlus,
  reschedule: CalendarSync,
  cancelBooking: CalendarX2,
  holiday: CalendarOff,
} as const satisfies Record<string, LucideIcon>;

export type IconMeaning = keyof typeof icons;

/** The meanings, in registry order (the /design page shows them all). */
export const ICON_MEANINGS = Object.keys(icons) as IconMeaning[];

/** The registry's groups, for the /design page. */
export const ICON_GROUPS = {
  actions: ["add", "edit", "delete", "copy", "share", "close", "search", "filter", "sort", "more", "undo", "redo", "upload", "download", "refresh", "reorder", "send", "preview", "hide", "settings", "confirm", "block", "install"],
  navigation: ["back", "forward", "next", "previous", "external", "expand", "home", "menu", "signIn", "signOut", "sidebarOpen", "sidebarClose", "switchArea"],
  states: ["success", "warning", "error", "info", "help", "verified", "locked", "notifications", "live", "increase", "decrease", "unchanged"],
  areas: ["page", "analytics", "design", "templates", "features", "portfolio", "invite", "team", "creators", "customers", "overview", "account", "billing", "plan", "orders", "security", "activity", "ai", "shop", "link", "qrCode", "inbox", "reports"],
  content: ["music", "video", "image", "event", "place", "email", "phone", "website", "photography", "document", "section"],
  media: ["play", "pause", "stop"],
  // Shown on /design only while bookings are on (NEXT_PUBLIC_BOOKINGS): nothing of them is visible before they are live.
  booking: ["booking", "time", "duration", "addToCalendar", "reschedule", "cancelBooking", "holiday"],
} as const satisfies Record<string, readonly IconMeaning[]>;

/**
 * The glyphs in use that point along the line of text. In right-to-left text `Icon` mirrors them itself (S-04), so "back"
 * points right in Arabic and a list's numbers sit on the right.
 *
 * Only glyphs the product draws: every page with an icon loads this set whole, and lucide's forty others cost it 2 KB. A
 * new one comes with its meaning (./icons.ts, ./glyphs.ts) or its table (`*-icons.ts`); `test/directional.test.ts` holds
 * lucide's full list and fails when one of them is drawn and missing here.
 */
export const DIRECTIONAL: ReadonlySet<LucideIcon> = new Set<LucideIcon>([
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  LogIn,
  LogOut,
  Send,
  // Until D2's last commit: no screen draws it after the icons codemod.
  ExternalLink,
  ListOrdered,
  PanelLeftOpen,
  PanelLeftClose,
  TrendingUp,
  TrendingDown,
]);

/** Whether a glyph mirrors in right-to-left text. */
export const isDirectional = (glyph: LucideIcon): boolean => DIRECTIONAL.has(glyph);
