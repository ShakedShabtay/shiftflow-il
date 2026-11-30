export const WEEKDAYS = [
  { value: 0, short: "א׳", name: "ראשון" },
  { value: 1, short: "ב׳", name: "שני" },
  { value: 2, short: "ג׳", name: "שלישי" },
  { value: 3, short: "ד׳", name: "רביעי" },
  { value: 4, short: "ה׳", name: "חמישי" },
  { value: 5, short: "ו׳", name: "שישי" },
  { value: 6, short: "ש׳", name: "שבת" },
] as const;

export const CERT_OPTIONS = [
  "בטיחות",
  "עבודה בגובה",
  "מלגזה",
  "חשמל",
  "עזרה ראשונה",
  "עבודה בלילה",
] as const;

export function sundayOf(date: Date) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() - next.getDay());
  return next;
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function isoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseIsoDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function weekDates(weekStartIso: string) {
  const start = parseIsoDate(weekStartIso);
  return Array.from({ length: 7 }, (_, index) => isoDate(addDays(start, index)));
}

export function formatDayHeading(iso: string) {
  const date = parseIsoDate(iso);
  const weekday = WEEKDAYS[date.getDay()]?.name ?? "";
  const numeric = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "numeric",
  }).format(date);
  return { weekday, numeric };
}

export function formatWeekRange(weekStartIso: string) {
  const dates = weekDates(weekStartIso);
  const start = parseIsoDate(dates[0]);
  const end = parseIsoDate(dates[6]);
  const sameMonth = start.getMonth() === end.getMonth();
  const startText = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: sameMonth ? undefined : "long",
  }).format(start);
  const endText = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(end);
  return `${startText}–${endText}`;
}

export function formatClock(iso: string) {
  return new Intl.DateTimeFormat("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatHours(hours: number) {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function expiryState(expiry: string | null, today: string) {
  if (!expiry) return "none" as const;
  if (expiry <= today) return "expired" as const;
  const limit = parseIsoDate(today);
  limit.setDate(limit.getDate() + 30);
  if (expiry <= isoDate(limit)) return "soon" as const;
  return "ok" as const;
}

export function humanError(message: string) {
  if (/permission denied|row-level security/i.test(message)) {
    return "אין הרשאה לטבלאות ב-Supabase. ב-SQL Editor הריצו: grant select, insert, update, delete on public.sites, public.shift_templates, public.employees, public.constraints, public.assignments to anon, authenticated;";
  }
  return message;
}

export function newId() {
  return crypto.randomUUID();
}
