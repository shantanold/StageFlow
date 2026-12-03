// ─── Category emoji ───────────────────────────────────────────────────────────

import type { Item } from "../types";

const EMOJI_MAP: Record<string, string> = {
  sofa:    "🛋️",
  chair:   "🪑",
  table:   "🪑",
  lamp:    "💡",
  lighting:"💡",
  bed:     "🛏️",
  rug:     "🟫",
  art:     "🖼️",
  decor:   "🏺",
  plant:   "🌿",
  textile: "🧵",
  mirror:  "🪞",
  shelf:   "📚",
};

export function getCategoryEmoji(category: string): string {
  if (!category) return "📦";
  const key = category.toLowerCase();
  for (const [k, v] of Object.entries(EMOJI_MAP)) {
    if (key.includes(k)) return v;
  }
  return "📦";
}

export const CATEGORIES = [
  "Sofa", "Chair", "Table", "Lamp", "Bed",
  "Rug", "Art", "Decor", "Plant", "Textile",
  "Mirror", "Shelf", "Other",
] as const;

// ─── Date formatting ──────────────────────────────────────────────────────────

export function formatDate(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateShort(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Date-only fields (job start/end dates, purchase date) are Postgres `date`
// columns, which come back as UTC midnight of that day. Format them in UTC:
// local time shows the previous day anywhere west of UTC. Use formatDate /
// formatDateShort only for real timestamps (created_at, movement times).

export function formatCalendarDay(d: string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatCalendarDayShort(d: string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "14:30" → "2:30 PM". */
export function formatClockTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** A job visit's time: "9:00 AM – 11:30 AM", "3:15 PM" (default length), or null when all day. */
export function visitTimeLabel(start: string | null, end: string | null): string | null {
  if (!start) return null;
  return end ? `${formatClockTime(start)} – ${formatClockTime(end)}` : formatClockTime(start);
}

/** "yyyy-MM-dd" for the given moment's *local* day, for <input type="date"> defaults. */
export function localDateInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ─── Currency ─────────────────────────────────────────────────────────────────

export function formatCurrency(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));
}

// ─── Dimensions ───────────────────────────────────────────────────────────────

export function formatDimensions(
  width_in: string | number | null | undefined,
  depth_in: string | number | null | undefined,
  height_in: string | number | null | undefined
): string | null {
  if (width_in == null && depth_in == null && height_in == null) return null;
  const w = width_in != null ? `${Number(width_in)}"W` : null;
  const d = depth_in != null ? `${Number(depth_in)}"D` : null;
  const h = height_in != null ? `${Number(height_in)}"H` : null;
  return [w, d, h].filter(Boolean).join(" × ");
}

// ─── Status helpers ───────────────────────────────────────────────────────────

export function statusBadgeClass(status: string, condition?: string): string {
  if (status === "missing")   return "badge badge-red";
  if (condition === "damaged") return "badge badge-red";
  if (status === "available") return "badge badge-green";
  if (status === "staged")    return "badge badge-teal";
  if (status === "disposed")  return "badge badge-gray";
  return "badge badge-gray";
}

export function statusLabel(status: string, condition?: string): string {
  if (status === "missing")   return "Missing";
  if (condition === "damaged") return "Damaged";
  if (status === "available") return "Unstaged";
  if (status === "staged")    return "Staged";
  if (status === "disposed")  return "Disposed";
  return status;
}

/** User-facing label for a job-item lifecycle status. */
export function jobItemStatusLabel(status: string): string {
  switch (status) {
    case "assigned":
      return "Unstaged";
    case "loaded":
    case "delivered":
    case "picked_up":
      return "Staged";
    case "returned":
      return "Returned";
    case "missing":
      return "Missing";
    default:
      return status;
  }
}

export function movementDotColor(toStatus: string): string {
  if (toStatus === "staged")    return "var(--teal)";
  if (toStatus === "available") return "var(--green)";
  if (toStatus === "disposed")  return "var(--gray)";
  return "var(--red)";
}

// ─── Job status badge ────────────────────────────────────────────────────────

export function jobStatusBadgeClass(status: string): string {
  if (status === "active")    return "badge badge-teal";
  if (status === "planning")  return "badge badge-amber";
  if (status === "completed") return "badge badge-green";
  if (status === "cancelled") return "badge badge-gray";
  return "badge badge-gray";
}

/** Collapse duplicate catalog copies (same name/category/set) into one template. Prefer photo, then newest. */
export function uniqueItemTemplates(items: Item[]): Item[] {
  const byKey = new Map<string, Item>();
  for (const item of items) {
    if (item.status === "disposed") continue;
    const key = [
      item.name.trim().toLowerCase(),
      item.category.trim().toLowerCase(),
      item.set_id ?? "",
    ].join("|");
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, item);
      continue;
    }
    const prevPhoto = Boolean(prev.photo_url);
    const nextPhoto = Boolean(item.photo_url);
    if (nextPhoto !== prevPhoto) {
      if (nextPhoto) byKey.set(key, item);
      continue;
    }
    if (new Date(item.created_at).getTime() > new Date(prev.created_at).getTime()) {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ─── Quick pricing ────────────────────────────────────────────────────────────

/** Purchase cost is missing, unreadable, or exactly zero. */
export function needsPricing(item: { purchase_cost?: string | number | null }): boolean {
  if (item.purchase_cost === null || item.purchase_cost === undefined) return true;
  const trimmed = String(item.purchase_cost).trim();
  if (!trimmed) return true;
  const cost = Number(trimmed);
  if (!Number.isFinite(cost)) return true;
  return cost === 0;
}

/** Placeholder records not yet tied to a real furniture item; never priced one by one. */
const PRICING_EXCLUDED_NAMES = new Set(["red dot home services"]);

export function isPricingPlaceholder(item: { name?: string | null }): boolean {
  return PRICING_EXCLUDED_NAMES.has((item.name ?? "").trim().toLowerCase());
}

export function unpricedItems<T extends { name?: string | null; purchase_cost?: string | number | null }>(items: T[]): T[] {
  return items.filter((item) => needsPricing(item) && !isPricingPlaceholder(item));
}

/**
 * Accepts surrounding whitespace, a "$", and thousands separators ("$1,200", " 32.5 ").
 * Blank or unreadable text returns null.
 */
export function parsePriceInput(text: string): number | null {
  const cleaned = text.trim().replace(/\$/g, "").replace(/,/g, "");
  if (!cleaned) return null;
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return value;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}
