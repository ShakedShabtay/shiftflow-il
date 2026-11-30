const ISRAEL_TIME_ZONE = 'Asia/Jerusalem';
const israelDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ISRAEL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getIsraelDateParts(instant: Date): { year: number; month: number; day: number } {
  const parts = israelDateTimeFormatter.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

function getIsraelLocalParts(instantMs: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = israelDateTimeFormatter.formatToParts(new Date(instantMs));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  };
}

function formatIsoDate({ year, month, day }: { year: number; month: number; day: number }): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function createUtcTimestamp(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0
): number {
  const value = new Date(0);
  value.setUTCFullYear(year, month - 1, day);
  value.setUTCHours(hour, minute, second, 0);
  return value.getTime();
}

function getIsraelOffsetMs(instantMs: number): number {
  const local = getIsraelLocalParts(instantMs);
  const localClockAsUtcMs = createUtcTimestamp(
    local.year,
    local.month,
    local.day,
    local.hour,
    local.minute,
    local.second
  );
  return localClockAsUtcMs - Math.floor(instantMs / 1000) * 1000;
}

export function getIsraelCalendarDates(nowMs: number): { today: string; tomorrow: string } {
  const israelTodayParts = getIsraelDateParts(new Date(nowMs));
  const tomorrowAsUtcDate = new Date(
    createUtcTimestamp(
      israelTodayParts.year,
      israelTodayParts.month,
      israelTodayParts.day + 1,
      12,
      0
    )
  );
  return {
    today: formatIsoDate(israelTodayParts),
    tomorrow: formatIsoDate(getIsraelDateParts(tomorrowAsUtcDate)),
  };
}

export function israelLocalDateTimeToEpochMs(date: string, time: string): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dateMatch || !timeMatch) return null;

  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText] = timeMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const wallClockMs = createUtcTimestamp(year, month, day, hour, minute);
  const utcWallClock = new Date(wallClockMs);
  if (
    utcWallClock.getUTCFullYear() !== year ||
    utcWallClock.getUTCMonth() + 1 !== month ||
    utcWallClock.getUTCDate() !== day
  ) {
    return null;
  }

  const offsets = new Set<number>();
  let candidateMs = wallClockMs;
  for (let iteration = 0; iteration < 2; iteration++) {
    const offsetMs = getIsraelOffsetMs(candidateMs);
    offsets.add(offsetMs);
    candidateMs = wallClockMs - offsetMs;
  }
  offsets.add(getIsraelOffsetMs(candidateMs));
  for (const hoursFromWallClock of [-24, -12, 12, 24]) {
    offsets.add(getIsraelOffsetMs(wallClockMs + hoursFromWallClock * 60 * 60 * 1000));
  }

  const candidates = [...offsets].map((offsetMs) => wallClockMs - offsetMs);
  const exactMatches = candidates.filter((candidate) => {
    const local = getIsraelLocalParts(candidate);
    return (
      formatIsoDate(local) === date &&
      local.hour === hour &&
      local.minute === minute
    );
  });
  // During the autumn overlap, use the earlier of the two exact instants.
  if (exactMatches.length > 0) return Math.min(...exactMatches);

  // A spring-forward gap has no exact instant, so move the wall time forward through the gap.
  const firstValidAfterGap = candidates
    .map((candidate) => {
      const local = getIsraelLocalParts(candidate);
      return {
        candidate,
        localWallClock: createUtcTimestamp(
          local.year,
          local.month,
          local.day,
          local.hour,
          local.minute,
          local.second
        ),
      };
    })
    .filter(({ localWallClock }) => localWallClock > wallClockMs)
    .sort(
      (a, b) =>
        a.localWallClock - b.localWallClock || a.candidate - b.candidate
    )[0];
  return firstValidAfterGap?.candidate ?? null;
}
