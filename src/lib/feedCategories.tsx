import type { ReactNode } from "react";
import { BellRing, Calendar, Compass, Lightbulb, Mail, MapPin, ShoppingBag, type LucideIcon } from "lucide-react";
import type { FeedCategoryDto } from "./hermesApi";

const CATEGORIES: Record<FeedCategoryDto, { label: string; icon: LucideIcon }> = {
  weekend: { label: "Wochenende", icon: Compass },
  local: { label: "Lokal", icon: MapPin },
  calendar: { label: "Kalender", icon: Calendar },
  mail: { label: "Mails", icon: Mail },
  deal: { label: "Angebote", icon: ShoppingBag },
  alert: { label: "Hinweis", icon: BellRing },
  idea: { label: "Idee", icon: Lightbulb },
};

export function feedCategoryLabel(category: FeedCategoryDto): string {
  return (CATEGORIES[category] ?? CATEGORIES.idea).label;
}

/** Appointments, mail and notices are news, not taste: away means "done", not "never again". */
export function isFeedNotice(category: FeedCategoryDto): boolean {
  return category === "alert" || category === "calendar" || category === "mail";
}

export function feedCategoryIcon(category: FeedCategoryDto, size = 16): ReactNode {
  const Icon = (CATEGORIES[category] ?? CATEGORIES.idea).icon;
  return <Icon size={size} strokeWidth={size > 40 ? 1.4 : 2} aria-hidden="true" />;
}
