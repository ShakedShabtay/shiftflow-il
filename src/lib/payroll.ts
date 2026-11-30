import type { Assignment } from '@/lib/scheduler';

export interface PayrollShiftResult {
  assignment_id: string;
  employee_id: string;
  shift_date: string;
  is_night_shift: boolean;
  total_hours: number;
  regular_hours_100: number;
  overtime_hours_125: number;
  overtime_hours_150: number;
  shabbat_hours_150: number;
  shabbat_hours_175: number;
  shabbat_hours_200: number;
  gross_pay: number;
}

interface TimeInterval {
  start: number;
  end: number;
}

function overlapHours(start: number, end: number, interval: TimeInterval): number {
  return Math.max(0, Math.min(end, interval.end) - Math.max(start, interval.start)) / 3_600_000;
}

function localDayStart(timestamp: number, offsetDays: number): Date {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offsetDays);
  return date;
}

function getNightIntervals(start: number, end: number): TimeInterval[] {
  const intervals: TimeInterval[] = [];
  for (let day = localDayStart(start, -1); day.getTime() < end; day.setDate(day.getDate() + 1)) {
    const nightStart = new Date(day);
    nightStart.setHours(22, 0, 0, 0);
    const nightEnd = new Date(day);
    nightEnd.setDate(nightEnd.getDate() + 1);
    nightEnd.setHours(6, 0, 0, 0);
    intervals.push({ start: nightStart.getTime(), end: nightEnd.getTime() });
  }
  return intervals;
}

function getShabbatIntervals(start: number, end: number): TimeInterval[] {
  const intervals: TimeInterval[] = [];
  for (let day = localDayStart(start, -7); day.getTime() < end; day.setDate(day.getDate() + 1)) {
    if (day.getDay() !== 5) continue;

    const shabbatStart = new Date(day);
    shabbatStart.setHours(17, 0, 0, 0);
    const shabbatEnd = new Date(day);
    shabbatEnd.setDate(shabbatEnd.getDate() + 1);
    shabbatEnd.setHours(20, 0, 0, 0);
    intervals.push({ start: shabbatStart.getTime(), end: shabbatEnd.getTime() });
  }
  return intervals;
}

function sumOverlap(start: number, end: number, intervals: TimeInterval[]): number {
  return intervals.reduce((sum, interval) => sum + overlapHours(start, end, interval), 0);
}

function roundHours(value: number): number {
  return Number(value.toFixed(2));
}

export function calculateShiftPayroll(
  assignment: Assignment,
  hourlyRate: number
): PayrollShiftResult {
  const startValue = assignment.actual_start || assignment.planned_start;
  const endValue = assignment.actual_end || assignment.planned_end;
  const start = new Date(startValue).getTime();
  const end = new Date(endValue).getTime();

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new RangeError(`Invalid shift time range for assignment ${assignment.id}`);
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    throw new RangeError(`Invalid hourly rate for assignment ${assignment.id}`);
  }

  const totalHours = (end - start) / 3_600_000;
  const nightHours = sumOverlap(start, end, getNightIntervals(start, end));
  const isNightShift = nightHours >= 2;
  const standardLimit = isNightShift ? 7 : 8;
  const shabbatIntervals = getShabbatIntervals(start, end);

  const regularEnd = Math.min(end, start + standardLimit * 3_600_000);
  const overtime125End = Math.min(end, start + (standardLimit + 2) * 3_600_000);
  const regularTotal = Math.max(0, (regularEnd - start) / 3_600_000);
  const overtime125Total = Math.max(0, (overtime125End - regularEnd) / 3_600_000);
  const overtime150Total = Math.max(0, (end - overtime125End) / 3_600_000);

  const shabbatRegular = sumOverlap(start, regularEnd, shabbatIntervals);
  const shabbatOvertime125 = sumOverlap(regularEnd, overtime125End, shabbatIntervals);
  const shabbatOvertime150 = sumOverlap(overtime125End, end, shabbatIntervals);
  const regular100 = regularTotal - shabbatRegular;
  const overtime125 = overtime125Total - shabbatOvertime125;
  const overtime150 = overtime150Total - shabbatOvertime150;

  const grossPay =
    regular100 * hourlyRate +
    overtime125 * hourlyRate * 1.25 +
    overtime150 * hourlyRate * 1.5 +
    shabbatRegular * hourlyRate * 1.5 +
    shabbatOvertime125 * hourlyRate * 1.75 +
    shabbatOvertime150 * hourlyRate * 2;

  return {
    assignment_id: assignment.id,
    employee_id: assignment.employee_id || '',
    shift_date: assignment.date,
    is_night_shift: isNightShift,
    total_hours: roundHours(totalHours),
    regular_hours_100: roundHours(regular100),
    overtime_hours_125: roundHours(overtime125),
    overtime_hours_150: roundHours(overtime150),
    shabbat_hours_150: roundHours(shabbatRegular),
    shabbat_hours_175: roundHours(shabbatOvertime125),
    shabbat_hours_200: roundHours(shabbatOvertime150),
    gross_pay: Number(grossPay.toFixed(2)),
  };
}
