import { israelLocalDateTimeToEpochMs } from '@/lib/israeli-time';

export interface AgendaPolicy {
  balanceHoursWeight: number;
  avoidOvertimeWeight: number;
  maxWeeklyHours: number;
  requireVeteranNight: boolean;
  excludedEmployeeIds: string[];
  preferredEmployeeIds: string[];
  tags: string[];
}

export const DEFAULT_AGENDA_POLICY: AgendaPolicy = {
  balanceHoursWeight: 50,
  avoidOvertimeWeight: 50,
  maxWeeklyHours: 42,
  requireVeteranNight: false,
  excludedEmployeeIds: [],
  preferredEmployeeIds: [],
  tags: [],
};

export function normalizeAgendaPolicy(value: unknown): AgendaPolicy {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_AGENDA_POLICY };
  }
  const policy = value as Partial<AgendaPolicy>;
  const weight = (candidate: unknown, fallback: number) =>
    typeof candidate === 'number' && Number.isFinite(candidate)
      ? Math.min(100, Math.max(0, candidate))
      : fallback;
  const ids = (candidate: unknown) =>
    Array.isArray(candidate)
      ? candidate.filter((item): item is string => typeof item === 'string')
      : [];
  return {
    balanceHoursWeight: weight(policy.balanceHoursWeight, DEFAULT_AGENDA_POLICY.balanceHoursWeight),
    avoidOvertimeWeight: weight(policy.avoidOvertimeWeight, DEFAULT_AGENDA_POLICY.avoidOvertimeWeight),
    maxWeeklyHours:
      typeof policy.maxWeeklyHours === 'number' && Number.isFinite(policy.maxWeeklyHours)
        ? Math.min(168, Math.max(1, policy.maxWeeklyHours))
        : DEFAULT_AGENDA_POLICY.maxWeeklyHours,
    requireVeteranNight: policy.requireVeteranNight === true,
    excludedEmployeeIds: ids(policy.excludedEmployeeIds),
    preferredEmployeeIds: ids(policy.preferredEmployeeIds),
    tags: Array.isArray(policy.tags)
      ? policy.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
  };
}

export interface Site {
  id: string;
  name: string;
  client_name: string | null;
  address: string | null;
  gate_code: string | null;
  alarm_code: string | null;
  procedures: string | null;
  contacts: Array<{ name: string; role: string; phone: string }>;
  asset_paths: string[];
  latitude: number | null;
  longitude: number | null;
  geofence_radius_meters: number;
  required_certifications?: string[];
  required_certs?: string[];
  is_active: boolean;
  agenda_policy?: AgendaPolicy | null;
  reminder_enabled?: boolean;
  reminder_mode?: 'BEFORE_SHIFT' | 'DAY_BEFORE_FIXED';
  reminder_offset_minutes?: 30 | 60 | 120 | 180 | 240;
  reminder_fixed_time?: string;
  reminder_template?: string;
}

export interface EmployeeCertification {
  name: string;
  expires_at: string | null;
}

export interface ShiftTemplate {
  id: string;
  site_id: string;
  name: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  duration_hours: number;
  required_headcount: number;
}

export interface Employee {
  id: string;
  full_name: string;
  phone: string;
  hourly_rate: number;
  max_weekly_hours: number;
  certified_site_ids?: string[] | null;
  certifications: EmployeeCertification[];
  cert_expiry_date: string | null;
  blocked_site_ids: string[];
  is_active: boolean;
  is_veteran?: boolean;
}

export interface Constraint {
  id: string;
  employee_id: string;
  date: string;
  shift_type: 'MORNING' | 'EVENING' | 'NIGHT' | 'ALL_DAY';
  status: 'UNAVAILABLE' | 'PREFERRED';
  source: string;
  notes: string | null;
}

export interface Assignment {
  id: string;
  checkin_token: string;
  site_id: string;
  template_id: string;
  employee_id: string | null;
  date: string;
  planned_start: string;
  planned_end: string;
  actual_start_at?: string | null;
  actual_end_at?: string | null;
  handover_note?: string | null;
  checkout_lat?: number | null;
  checkout_lng?: number | null;
  is_approved_by_manager?: boolean;
  actual_start: string | null;
  actual_end: string | null;
  checkin_latitude: number | null;
  checkin_longitude: number | null;
  checkin_distance_meters: number | null;
  checkout_latitude: number | null;
  checkout_longitude: number | null;
  checkout_distance_meters: number | null;
  status: 'OPEN_HOLE' | 'DRAFT' | 'PUBLISHED';
}

export function buildShiftTimestamps(dateStr: string, startTime: string, endTime: string) {
  const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
  const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3, 5));
  const endDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (endMinutes <= startMinutes) endDate.setUTCDate(endDate.getUTCDate() + 1);

  const startMs = israelLocalDateTimeToEpochMs(dateStr, startTime.slice(0, 5));
  const endMs = israelLocalDateTimeToEpochMs(
    endDate.toISOString().slice(0, 10),
    endTime.slice(0, 5)
  );
  if (startMs === null || endMs === null) {
    throw new RangeError('Invalid Israeli local shift date or time.');
  }
  return {
    planned_start: new Date(startMs).toISOString(),
    planned_end: new Date(endMs).toISOString(),
  };
}

export function getShiftCategory(startTime: string): 'MORNING' | 'EVENING' | 'NIGHT' {
  const hour = Number(startTime.split(':')[0]);
  if (hour >= 5 && hour < 13) return 'MORNING';
  if (hour >= 13 && hour < 21) return 'EVENING';
  return 'NIGHT';
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: string[];
  hasRestOrOverlapIssue: boolean;
}

export function getCertificationIssues(
  employee: Employee,
  site: Site | undefined,
  shiftDate: string
): string[] {
  if (!site) return [];
  const requiredCertifications =
    site.required_certifications ?? site.required_certs ?? [];
  const missing: string[] = [];
  const expired: string[] = [];

  for (const requiredName of requiredCertifications) {
    const certification = employee.certifications?.find(
      (item) => Boolean(item) && typeof item.name === 'string' && item.name.trim() === requiredName
    );
    if (!certification) {
      missing.push(requiredName);
    } else if (!certification.expires_at || certification.expires_at <= shiftDate) {
      expired.push(requiredName);
    }
  }

  const issues: string[] = [];
  if (missing.length > 0) {
    issues.push(`חסר רישיון / הסמכה: ${missing.join(', ')}`);
  }
  if (expired.length > 0) {
    issues.push(`רישיון / הסמכה פג תוקף או חסר תאריך תפוגה: ${expired.join(', ')}`);
  }
  return issues;
}

export function checkEmployeeEligibility(
  emp: Employee,
  site: Site | undefined,
  targetStartIso: string,
  targetEndIso: string,
  targetDate: string,
  shiftCategory: 'MORNING' | 'EVENING' | 'NIGHT',
  allAssignments: Assignment[],
  allConstraints: Constraint[],
  ignoreAssignmentId?: string
): EligibilityResult {
  const reasons: string[] = [];
  let hasRestOrOverlapIssue = false;

  if (!emp.is_active) {
    reasons.push('עובד לא פעיל');
  }

  if (site && (emp.blocked_site_ids || []).includes(site.id)) {
    reasons.push('פסול מלעבוד באתר זה');
  }

  if (
    emp.certified_site_ids?.length &&
    (!site || !emp.certified_site_ids.includes(site.id))
  ) {
    reasons.push('העובד אינו מוסמך לעבוד באתר זה');
  }

  reasons.push(...getCertificationIssues(emp, site, targetDate));

  const blockingConstraint = allConstraints.find(
    (c) =>
      c.employee_id === emp.id &&
      c.date === targetDate &&
      c.status === 'UNAVAILABLE' &&
      (c.shift_type === 'ALL_DAY' || c.shift_type === shiftCategory)
  );
  if (blockingConstraint) {
    reasons.push(`אילוץ עובד: לא זמין${blockingConstraint.notes ? ` (${blockingConstraint.notes})` : ''}`);
  }

  const tStart = new Date(targetStartIso).getTime();
  const tEnd = new Date(targetEndIso).getTime();

  const empShifts = allAssignments.filter(
    (a) => a.employee_id === emp.id && a.id !== ignoreAssignmentId
  );

  for (const s of empShifts) {
    const sStart = new Date(s.planned_start).getTime();
    const sEnd = new Date(s.planned_end).getTime();

    if (tStart < sEnd && tEnd > sStart) {
      reasons.push('כפל משמרת (חפיפה בשעות)');
      hasRestOrOverlapIssue = true;
      continue;
    }

    if (sEnd <= tStart) {
      const gapHours = (tStart - sEnd) / (1000 * 60 * 60);
      if (gapHours < 8) {
        reasons.push(`חריגת מנוחה: ${gapHours.toFixed(1)} שעות ממשמרת קודמת`);
        hasRestOrOverlapIssue = true;
      }
    }

    if (sStart >= tEnd) {
      const gapHours = (sStart - tEnd) / (1000 * 60 * 60);
      if (gapHours < 8) {
        reasons.push(`חריגת מנוחה: ${gapHours.toFixed(1)} שעות לפני המשמרת הבאה`);
        hasRestOrOverlapIssue = true;
      }
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    hasRestOrOverlapIssue,
  };
}

export function getWeeklyHours(empId: string, weekAssignments: Assignment[]): number {
  return weekAssignments
    .filter((a) => a.employee_id === empId)
    .reduce((sum, a) => {
      const hrs = (new Date(a.planned_end).getTime() - new Date(a.planned_start).getTime()) / (1000 * 60 * 60);
      return sum + Math.max(0, hrs);
    }, 0);
}

export function autoScheduleWeek(
  weekAssignments: Assignment[],
  allAssignments: Assignment[],
  employees: Employee[],
  sites: Site[],
  templates: ShiftTemplate[],
  constraints: Constraint[]
): { updates: { id: string; employee_id: string; status: 'DRAFT' }[]; filled: number; open: number } {
  const workingAll = allAssignments.map((a) => ({ ...a }));
  const openSlots = workingAll
    .filter((a) => weekAssignments.some((w) => w.id === a.id) && !a.employee_id)
    .sort((a, b) => new Date(a.planned_start).getTime() - new Date(b.planned_start).getTime());

  const updates: { id: string; employee_id: string; status: 'DRAFT' }[] = [];
  let filled = 0;
  let open = 0;

  for (const slot of openSlots) {
    const site = sites.find((s) => s.id === slot.site_id);
    const tpl = templates.find((t) => t.id === slot.template_id);
    const category = tpl ? getShiftCategory(tpl.start_time) : 'MORNING';
    const shiftDuration = (new Date(slot.planned_end).getTime() - new Date(slot.planned_start).getTime()) / (1000 * 60 * 60);
    const policy = normalizeAgendaPolicy(site?.agenda_policy);

    const weekIds = new Set(weekAssignments.map((w) => w.id));
    const currentWeekState = workingAll.filter((a) => weekIds.has(a.id));
    const veteranAlreadyAssignedToShift = category === 'NIGHT' && workingAll.some((assignment) => {
      const employee = employees.find((candidate) => candidate.id === assignment.employee_id);
      return (
        assignment.date === slot.date &&
        assignment.template_id === slot.template_id &&
        employee?.is_veteran === true
      );
    });
    const requiresVeteran =
      policy.requireVeteranNight && category === 'NIGHT' && !veteranAlreadyAssignedToShift;

    const candidates = employees
      .map((emp) => {
        const check = checkEmployeeEligibility(
          emp,
          site,
          slot.planned_start,
          slot.planned_end,
          slot.date,
          category,
          workingAll,
          constraints,
          slot.id
        );
        const currentHours = getWeeklyHours(emp.id, currentWeekState);
        const alreadyAssignedToTemplate = currentWeekState.some(
          (assignment) =>
            assignment.id !== slot.id &&
            assignment.employee_id === emp.id &&
            assignment.date === slot.date &&
            assignment.template_id === slot.template_id
        );
        const weeklyLimit = Math.min(
          policy.maxWeeklyHours || 42,
          emp.max_weekly_hours ?? 42
        );
        const preferredByConstraint = constraints.some(
          (constraint) =>
            constraint.employee_id === emp.id &&
            constraint.date === slot.date &&
            constraint.status === 'PREFERRED' &&
            (constraint.shift_type === 'ALL_DAY' || constraint.shift_type === category)
        );
        const projectedHours = currentHours + shiftDuration;
        return {
          emp,
          check,
          alreadyAssignedToTemplate,
          currentHours,
          weeklyLimit,
          projectedHours,
          isPreferred:
            preferredByConstraint || policy.preferredEmployeeIds.includes(emp.id),
        };
      })
      .filter(
        (candidate) =>
          candidate.check.eligible &&
          !candidate.alreadyAssignedToTemplate &&
          !policy.excludedEmployeeIds.includes(candidate.emp.id) &&
          candidate.projectedHours <= candidate.weeklyLimit &&
          (!requiresVeteran || candidate.emp.is_veteran === true)
      );

    if (candidates.length === 0) {
      open++;
      continue;
    }

    candidates.sort(
      (a, b) =>
        Number(b.isPreferred) - Number(a.isPreferred) ||
        a.currentHours - b.currentHours ||
        a.emp.full_name.localeCompare(b.emp.full_name, 'he') ||
        a.emp.id.localeCompare(b.emp.id)
    );

    const chosen = candidates[0].emp;
    slot.employee_id = chosen.id;
    slot.status = 'DRAFT';
    updates.push({ id: slot.id, employee_id: chosen.id, status: 'DRAFT' });
    filled++;
  }

  return { updates, filled, open };
}
