import type { Assignment } from '@/lib/scheduler';
import {
  getIsraeliNightHours,
  getIsraeliRatePeriods,
  type SpecialRateDay,
} from '@/lib/israeli-holidays';

export interface SpecialRateBreakdown {
  reason: string;
  hours: number;
  rate_multiplier: number;
  pay: number;
}

export interface PayrollShiftResult {
  assignment_id: string;
  employee_id: string;
  shift_date: string;
  is_night_shift: boolean;
  total_hours: number;
  regular_hours_100: number;
  overtime_hours_125: number;
  overtime_hours_150: number;
  overtime_hours_total: number;
  shabbat_hours_150: number;
  shabbat_hours_175: number;
  shabbat_hours_200: number;
  special_rate_breakdown: SpecialRateBreakdown[];
  rate_reasons: string[];
  gross_pay: number;
}

const HOUR_MS = 60 * 60 * 1000;

function roundHours(value: number): number {
  return Number(value.toFixed(2));
}

export function calculateShiftPayroll(
  assignment: Assignment,
  hourlyRate: number,
  specialRateDays: SpecialRateDay[] = []
): PayrollShiftResult {
  const startValue = assignment.actual_start_at || assignment.actual_start || assignment.planned_start;
  const endValue = assignment.actual_end_at || assignment.actual_end || assignment.planned_end;
  const start = new Date(startValue).getTime();
  const end = new Date(endValue).getTime();

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new RangeError(`Invalid shift time range for assignment ${assignment.id}`);
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    throw new RangeError(`Invalid hourly rate for assignment ${assignment.id}`);
  }

  const totalHours = (end - start) / HOUR_MS;
  const isNightShift = getIsraeliNightHours(start, end) >= 2;
  const standardLimit = isNightShift ? 7 : 8;
  const regularEnd = Math.min(end, start + standardLimit * HOUR_MS);
  const overtime125End = Math.min(end, start + (standardLimit + 2) * HOUR_MS);
  const ratePeriods = getIsraeliRatePeriods(start, end, specialRateDays, assignment.site_id);
  const boundaries = [
    start,
    end,
    regularEnd,
    overtime125End,
    ...ratePeriods.flatMap((period) => [period.start, period.end]),
  ]
    .filter((boundary) => boundary >= start && boundary <= end)
    .sort((a, b) => a - b)
    .filter((boundary, index, values) => index === 0 || boundary !== values[index - 1]);

  let regular100 = 0;
  let overtime125 = 0;
  let overtime150 = 0;
  let overtimeTotal = 0;
  let shabbat150 = 0;
  let shabbat175 = 0;
  let shabbat200 = 0;
  let grossPay = 0;
  const reasonSet = new Set<string>();
  const specialBreakdown = new Map<string, SpecialRateBreakdown>();

  for (let index = 0; index < boundaries.length - 1; index++) {
    const segmentStart = boundaries[index];
    const segmentEnd = boundaries[index + 1];
    const hours = (segmentEnd - segmentStart) / HOUR_MS;
    if (hours <= 0) continue;

    const overtimeBonus =
      segmentStart >= overtime125End ? 0.5 : segmentStart >= regularEnd ? 0.25 : 0;
    const ratePeriod = ratePeriods.find(
      (period) => period.start <= segmentStart && period.end >= segmentEnd
    );
    const baseMultiplier = ratePeriod?.rate_multiplier ?? 1;
    const effectiveMultiplier = baseMultiplier + overtimeBonus;
    grossPay += hours * hourlyRate * effectiveMultiplier;

    if (overtimeBonus > 0) overtimeTotal += hours;
    for (const reason of ratePeriod?.reasons ?? []) reasonSet.add(reason);

    if (baseMultiplier === 1) {
      if (overtimeBonus === 0) regular100 += hours;
      else if (overtimeBonus === 0.25) overtime125 += hours;
      else overtime150 += hours;
      continue;
    }

    if (ratePeriod?.includes_shabbat) {
      if (overtimeBonus === 0) shabbat150 += hours;
      else if (overtimeBonus === 0.25) shabbat175 += hours;
      else shabbat200 += hours;
      continue;
    }

    const reason = ratePeriod?.reasons.join(' · ') ?? '';
    const key = `${reason}:${effectiveMultiplier}`;
    const breakdown = specialBreakdown.get(key) ?? {
      reason,
      hours: 0,
      rate_multiplier: effectiveMultiplier,
      pay: 0,
    };
    breakdown.hours += hours;
    breakdown.pay += hours * hourlyRate * effectiveMultiplier;
    specialBreakdown.set(key, breakdown);
  }

  return {
    assignment_id: assignment.id,
    employee_id: assignment.employee_id || '',
    shift_date: assignment.date,
    is_night_shift: isNightShift,
    total_hours: roundHours(totalHours),
    regular_hours_100: roundHours(regular100),
    overtime_hours_125: roundHours(overtime125),
    overtime_hours_150: roundHours(overtime150),
    overtime_hours_total: roundHours(overtimeTotal),
    shabbat_hours_150: roundHours(shabbat150),
    shabbat_hours_175: roundHours(shabbat175),
    shabbat_hours_200: roundHours(shabbat200),
    special_rate_breakdown: [...specialBreakdown.values()].map((breakdown) => ({
      ...breakdown,
      hours: roundHours(breakdown.hours),
      pay: Number(breakdown.pay.toFixed(2)),
    })),
    rate_reasons: [...reasonSet],
    gross_pay: Number(grossPay.toFixed(2)),
  };
}
