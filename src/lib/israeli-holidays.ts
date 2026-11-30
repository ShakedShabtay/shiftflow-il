import {
  CandleLightingEvent,
  HavdalahEvent,
  HebrewCalendar,
  HolidayEvent,
  Location,
  type Event,
} from '@hebcal/core';

const ISRAEL_TIME_ZONE = 'Asia/Jerusalem';
const HOUR_MS = 60 * 60 * 1000;
const jerusalemLocation = Location.lookup('Jerusalem');

export interface SpecialRateDay {
  id: string;
  date: string;
  name: string;
  rate_multiplier: number;
  site_id: string | null;
}

export interface IsraeliRatePeriod {
  start: number;
  end: number;
  rate_multiplier: number;
  reasons: string[];
  includes_shabbat: boolean;
}

interface RateInterval {
  start: number;
  end: number;
  rate_multiplier: number;
  reason: string;
  is_shabbat: boolean;
}

interface HolidayDay {
  date: string;
  chagNames: Set<string>;
  isIndependenceDay: boolean;
}

interface HolidayWindow extends RateInterval {
  holiday_date: string;
}

const holidayWindowsByYear = new Map<number, HolidayWindow[]>();

const knownHolidayNames: Record<string, string> = {
  'Rosh Hashana': 'ראש השנה',
  'Yom Kippur': 'יום כיפור',
  Sukkot: 'סוכות',
  'Shmini Atzeret': 'שמיני עצרת',
  'Simchat Torah': 'שמחת תורה',
  Pesach: 'פסח',
  Shavuot: 'שבועות',
  "Yom HaAtzma'ut": 'יום העצמאות',
};

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ISRAEL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): number {
  const value = Number(parts.find((part) => part.type === type)?.value);
  if (!Number.isFinite(value)) throw new Error(`Could not read ${type} in Jerusalem time.`);
  return value;
}

function israelDate(timestamp: number): string {
  const parts = dateFormatter.formatToParts(new Date(timestamp));
  const year = getPart(parts, 'year');
  const month = String(getPart(parts, 'month')).padStart(2, '0');
  const day = String(getPart(parts, 'day')).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function eventDate(event: Event): string {
  // Hebcal's Gregorian date is local midnight; preserve that date instead of shifting its timestamp.
  const date = event.greg();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function weekday(date: string): number {
  return new Date(`${date}T12:00:00.000Z`).getUTCDay();
}

function jerusalemDateTime(date: string, hour: number, minute: number): number {
  const [year, month, day] = date.split('-').map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  const localParts = new Intl.DateTimeFormat('en-US', {
    timeZone: ISRAEL_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(desiredUtc));
  const representedAsUtc = Date.UTC(
    getPart(localParts, 'year'),
    getPart(localParts, 'month') - 1,
    getPart(localParts, 'day'),
    getPart(localParts, 'hour'),
    getPart(localParts, 'minute'),
    getPart(localParts, 'second')
  );
  return desiredUtc + desiredUtc - representedAsUtc;
}

function holidayBaseName(event: Event): string {
  return event instanceof HolidayEvent ? event.basename() : event.getDesc();
}

function holidayName(event: Event): string {
  const baseName = holidayBaseName(event);
  return (
    knownHolidayNames[baseName] ??
    event
      .render('he')
      .replace(/[\u0591-\u05C7]/g, '')
      .trim()
  );
}

function getYearEvents(year: number): Event[] {
  if (!jerusalemLocation) throw new Error('Hebcal could not find Jerusalem as a location.');
  return HebrewCalendar.calendar({
    year,
    il: true,
    candlelighting: true,
    location: jerusalemLocation,
  });
}

function getHolidayWindowsForYear(year: number): HolidayWindow[] {
  const cached = holidayWindowsByYear.get(year);
  if (cached) return cached;

  const events = [year - 1, year, year + 1].flatMap(getYearEvents);
  const days = new Map<string, HolidayDay>();

  for (const event of events) {
    const isChag = event.hasFlag('CHAG');
    const isIndependenceDay = event.getDesc() === "Yom HaAtzma'ut";
    if (!isChag && !isIndependenceDay) continue;

    const date = eventDate(event);
    const existing = days.get(date) ?? {
      date,
      chagNames: new Set<string>(),
      isIndependenceDay: false,
    };
    if (isChag) existing.chagNames.add(holidayName(event));
    if (isIndependenceDay) existing.isIndependenceDay = true;
    days.set(date, existing);
  }

  const chagDays = [...days.values()]
    .filter((day) => day.chagNames.size > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const windows: HolidayWindow[] = [];

  for (let index = 0; index < chagDays.length; ) {
    const first = chagDays[index];
    let last = first;
    const names = new Set(first.chagNames);
    index++;

    while (index < chagDays.length && chagDays[index].date === addDays(last.date, 1)) {
      last = chagDays[index];
      for (const name of last.chagNames) names.add(name);
      index++;
    }

    const start = getHolidayStart(first.date, events);
    const end = getHolidayEnd(last.date, events);
    windows.push({
      holiday_date: first.date,
      start,
      end,
      rate_multiplier: 1.5,
      reason: `חג: ${[...names].join(' / ')}`,
      is_shabbat: false,
    });
  }

  for (const day of days.values()) {
    if (!day.isIndependenceDay) continue;
    windows.push({
      holiday_date: day.date,
      start: jerusalemDateTime(addDays(day.date, -1), 17, 0),
      end: jerusalemDateTime(addDays(day.date, 1), 20, 0),
      rate_multiplier: 1.5,
      reason: 'חג: יום העצמאות',
      is_shabbat: false,
    });
  }

  const yearWindows = windows.filter(
    (window) => Number(window.holiday_date.slice(0, 4)) === year
  );
  holidayWindowsByYear.set(year, yearWindows);
  return yearWindows;
}

function getHolidayStart(firstHolidayDate: string, events: Event[]): number {
  const erevDate = addDays(firstHolidayDate, -1);
  const candleLighting = events
    .filter(
      (event): event is CandleLightingEvent =>
        event instanceof CandleLightingEvent &&
        event.linkedEvent instanceof HolidayEvent &&
        event.linkedEvent.getDesc().startsWith('Erev ') &&
        israelDate(event.eventTime.getTime()) === erevDate
    )
    .sort((a, b) => b.eventTime.getTime() - a.eventTime.getTime())[0];

  return candleLighting?.eventTime.getTime() ?? jerusalemDateTime(erevDate, 17, 0);
}

function getHolidayEnd(lastHolidayDate: string, events: Event[]): number {
  const holidayDayStart = jerusalemDateTime(lastHolidayDate, 0, 0);
  const linkedHavdalah = events.find(
    (event): event is HavdalahEvent =>
      event instanceof HavdalahEvent &&
      event.linkedEvent instanceof HolidayEvent &&
      eventDate(event.linkedEvent) === lastHolidayDate
  );
  if (linkedHavdalah) return linkedHavdalah.eventTime.getTime();

  const nextHavdalah = events
    .filter(
      (event): event is HavdalahEvent =>
        event instanceof HavdalahEvent &&
        event.eventTime.getTime() >= holidayDayStart &&
        event.eventTime.getTime() <= holidayDayStart + 48 * HOUR_MS
    )
    .sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime())[0];

  return (
    nextHavdalah?.eventTime.getTime() ??
    jerusalemDateTime(addDays(lastHolidayDate, 1), 20, 0)
  );
}

function intervalsOverlap(start: number, end: number, interval: RateInterval): boolean {
  return start < interval.end && end > interval.start;
}

function getShabbatIntervals(startDate: string, endDate: string): RateInterval[] {
  const intervals: RateInterval[] = [];
  for (let date = addDays(startDate, -7); date <= endDate; date = addDays(date, 1)) {
    if (weekday(date) !== 5) continue;
    intervals.push({
      start: jerusalemDateTime(date, 17, 0),
      end: jerusalemDateTime(addDays(date, 1), 20, 0),
      rate_multiplier: 1.5,
      reason: 'שבת',
      is_shabbat: true,
    });
  }
  return intervals;
}

export function getIsraeliNightHours(start: number, end: number): number {
  const startDate = israelDate(start);
  const endDate = israelDate(end);
  let totalNightMs = 0;
  for (let date = addDays(startDate, -1); date <= endDate; date = addDays(date, 1)) {
    const nightStart = jerusalemDateTime(date, 22, 0);
    const nightEnd = jerusalemDateTime(addDays(date, 1), 6, 0);
    totalNightMs += Math.max(0, Math.min(end, nightEnd) - Math.max(start, nightStart));
  }
  return totalNightMs / HOUR_MS;
}

export function getIsraeliRatePeriods(
  start: number,
  end: number,
  specialRateDays: SpecialRateDay[],
  siteId: string
): IsraeliRatePeriod[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];

  const startDate = israelDate(start);
  const endDate = israelDate(end);
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  const intervals = getShabbatIntervals(startDate, endDate);

  for (let year = startYear - 1; year <= endYear + 1; year++) {
    intervals.push(...getHolidayWindowsForYear(year));
  }

  for (const specialDay of specialRateDays) {
    if (
      !Number.isFinite(specialDay.rate_multiplier) ||
      specialDay.rate_multiplier <= 1 ||
      (specialDay.site_id !== null && specialDay.site_id !== siteId)
    ) {
      continue;
    }
    intervals.push({
      start: jerusalemDateTime(specialDay.date, 0, 0),
      end: jerusalemDateTime(addDays(specialDay.date, 1), 0, 0),
      rate_multiplier: specialDay.rate_multiplier,
      reason: `יום מיוחד: ${specialDay.name}`,
      is_shabbat: false,
    });
  }

  const applicableIntervals = intervals.filter((interval) => intervalsOverlap(start, end, interval));
  const boundaries = [
    start,
    end,
    ...applicableIntervals.flatMap((interval) => [
      Math.max(start, interval.start),
      Math.min(end, interval.end),
    ]),
  ].sort((a, b) => a - b);
  const uniqueBoundaries = boundaries.filter(
    (boundary, index) => index === 0 || boundary !== boundaries[index - 1]
  );
  const periods: IsraeliRatePeriod[] = [];

  for (let index = 0; index < uniqueBoundaries.length - 1; index++) {
    const periodStart = uniqueBoundaries[index];
    const periodEnd = uniqueBoundaries[index + 1];
    const activeIntervals = applicableIntervals.filter(
      (interval) => interval.start <= periodStart && interval.end >= periodEnd
    );
    if (activeIntervals.length === 0) continue;

    const highestRate = Math.max(...activeIntervals.map((interval) => interval.rate_multiplier));
    const highestRateIntervals = activeIntervals.filter(
      (interval) => interval.rate_multiplier === highestRate
    );
    const reasons = [...new Set(highestRateIntervals.map((interval) => interval.reason))];
    const includesShabbat = highestRateIntervals.some((interval) => interval.is_shabbat);
    const previous = periods[periods.length - 1];

    if (
      previous &&
      previous.end === periodStart &&
      previous.rate_multiplier === highestRate &&
      previous.includes_shabbat === includesShabbat &&
      previous.reasons.join('|') === reasons.join('|')
    ) {
      previous.end = periodEnd;
    } else {
      periods.push({
        start: periodStart,
        end: periodEnd,
        rate_multiplier: highestRate,
        reasons,
        includes_shabbat: includesShabbat,
      });
    }
  }

  return periods;
}
