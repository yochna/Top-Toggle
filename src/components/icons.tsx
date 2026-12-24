import {
  AirVent, BadgeIndianRupee, Wallet, BarChart3, Bell, Briefcase, Bug, Building2, CalendarClock, CalendarDays, ClipboardList,
  Cog, Droplets, Hammer, History, Home, LayoutDashboard, ListChecks, MessageSquareWarning, PaintRoller, ReceiptIndianRupee,
  ScrollText, Settings, Plus, MapPin, Power, Inbox, BadgeCheck, ShieldCheck, Sparkles, Star, Store, Tags, User, UserCog, Users, WashingMachine, Wrench, Zap,
  type LucideIcon,
} from "lucide-react";

/** Curated icon registry so server components can reference icons by name without bundling all of lucide. */
export const ICONS = {
  "air-vent": AirVent,
  "badge-indian-rupee": BadgeIndianRupee,
  wallet: Wallet,
  "bar-chart": BarChart3,
  bell: Bell,
  briefcase: Briefcase,
  bug: Bug,
  building: Building2,
  "calendar-clock": CalendarClock,
  calendar: CalendarDays,
  clipboard: ClipboardList,
  cog: Cog,
  droplets: Droplets,
  hammer: Hammer,
  history: History,
  home: Home,
  dashboard: LayoutDashboard,
  "list-checks": ListChecks,
  plus: Plus,
  "map-pin": MapPin,
  power: Power,
  inbox: Inbox,
  "badge-check": BadgeCheck,
  complaint: MessageSquareWarning,
  "paint-roller": PaintRoller,
  receipt: ReceiptIndianRupee,
  scroll: ScrollText,
  settings: Settings,
  shield: ShieldCheck,
  star: Star,
  sparkles: Sparkles,
  store: Store,
  tags: Tags,
  user: User,
  "user-cog": UserCog,
  users: Users,
  "washing-machine": WashingMachine,
  wrench: Wrench,
  zap: Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export const SERVICE_ICON_NAMES = [
  "zap", "droplets", "hammer", "air-vent", "washing-machine", "paint-roller", "bug", "wrench", "home", "shield",
] as const satisfies readonly IconName[];

export function Icon({ name, className }: { name: string; className?: string }) {
  const C = (ICONS as Record<string, LucideIcon>)[name] ?? Wrench;
  return <C className={className} aria-hidden />;
}
