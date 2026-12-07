import { supabaseAdmin } from '@/lib/supabase-admin';
import { getIsraelCalendarDates, israelLocalDateTimeToEpochMs } from '@/lib/israeli-time';
import type { Assignment, Employee, ShiftTemplate } from '@/lib/scheduler';

const ISRAEL_TIME_ZONE = 'Asia/Jerusalem';
const DEFAULT_REMINDER_TEMPLATE =
  'שלום {{name}}, תזכורת למשמרת {{shift}} באתר {{site}} בתאריך {{date}} בשעה {{start_time}}.';

type ReminderMode = 'BEFORE_SHIFT' | 'DAY_BEFORE_FIXED';
type ReminderOffset = 30 | 60 | 120 | 180 | 240;

type ReminderAssignment = Pick<
  Assignment,
  'id' | 'site_id' | 'template_id' | 'employee_id' | 'date' | 'planned_start'
>;
type ReminderEmployee = Pick<Employee, 'id' | 'full_name'> & { phone: string | null };
type ReminderSite = {
  id: string;
  name: string;
  reminder_enabled: boolean;
  reminder_mode: ReminderMode;
  reminder_offset_minutes: ReminderOffset;
  reminder_fixed_time: string;
  reminder_template: string;
};
type ReminderTemplate = Pick<ShiftTemplate, 'id' | 'name'>;

interface Reminder {
  phone: string;
  employee_name: string;
  message: string;
  assignment_id: string;
  organization_id: string;
}

function isReminderDue(
  assignment: ReminderAssignment,
  site: ReminderSite,
  nowMs: number,
  israelToday: string,
  tomorrow: string
): boolean {
  if (!site.reminder_enabled) return false;

  if (site.reminder_mode === 'BEFORE_SHIFT') {
    const offset = site.reminder_offset_minutes;
    if (![30, 60, 120, 180, 240].includes(offset)) return false;
    const shiftStartUtcMs = Date.parse(assignment.planned_start);
    if (!Number.isFinite(shiftStartUtcMs)) return false;
    const diffMinutes = (shiftStartUtcMs - nowMs) / 60000;
    return diffMinutes > 0 && diffMinutes <= offset;
  }

  if (site.reminder_mode === 'DAY_BEFORE_FIXED' && assignment.date === tomorrow) {
    const reminderTargetUtcMs = israelLocalDateTimeToEpochMs(
      israelToday,
      site.reminder_fixed_time.slice(0, 5)
    );
    if (reminderTargetUtcMs === null) return false;
    const minutesSinceTarget = (nowMs - reminderTargetUtcMs) / 60000;
    return minutesSinceTarget >= 0 && minutesSinceTarget <= 30;
  }

  return false;
}

function formatShiftDate(date: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function formatStartTime(timestamp: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ISRAEL_TIME_ZONE,
  }).format(new Date(timestamp));
}

function renderReminder(
  template: string,
  employee: ReminderEmployee,
  site: ReminderSite,
  shift: ReminderTemplate,
  assignment: ReminderAssignment
): string {
  const values: Record<string, string> = {
    name: employee.full_name,
    site: site.name,
    shift: shift.name,
    date: formatShiftDate(assignment.date),
    start_time: formatStartTime(assignment.planned_start),
  };
  return template.replace(/\{\{\s*(name|site|shift|date|start_time)\s*\}\}/g, (_match, key: string) =>
    values[key] ?? ''
  );
}

export async function GET(request: Request) {
  const webhookSecret = process.env.WEBHOOK_SECRET;
  if (!webhookSecret || request.headers.get('x-webhook-secret') !== webhookSecret) {
    return Response.json({ success: false, error: 'הבקשה אינה מורשית.' }, { status: 401 });
  }

  const queryDates = getIsraelCalendarDates(Date.now());
  const { data: organizations, error: organizationsError } = await supabaseAdmin
    .from('organizations')
    .select('id');
  if (organizationsError) {
    console.error('Failed to load organizations for scheduled reminders:', organizationsError);
    return Response.json(
      { success: false, error: 'לא ניתן לטעון ארגונים לתזכורות.' },
      { status: 500 }
    );
  }

  const allReminders: Reminder[] = [];
  for (const { id: organizationId } of organizations ?? []) {
  const { data: assignmentData, error: assignmentsError } = await supabaseAdmin
    .from('assignments')
    .select('id, site_id, template_id, employee_id, date, planned_start')
    .not('employee_id', 'is', null)
    .in('date', [queryDates.today, queryDates.tomorrow])
    .eq('organization_id', organizationId);
  if (assignmentsError) {
    console.error('Failed to load assignments for WhatsApp reminders:', assignmentsError);
    return Response.json({ success: false, error: 'לא ניתן לטעון את המשמרות לתזכורת.' }, { status: 500 });
  }

  const assignments = (assignmentData ?? []) as ReminderAssignment[];
  if (assignments.length === 0) continue;

  const employeeIds = [
    ...new Set(
      assignments
        .map((assignment) => assignment.employee_id)
        .filter((employeeId): employeeId is string => Boolean(employeeId))
    ),
  ];
  const siteIds = [...new Set(assignments.map((assignment) => assignment.site_id))];
  const templateIds = [...new Set(assignments.map((assignment) => assignment.template_id))];
  const [employeeResult, siteResult, templateResult] = await Promise.all([
    supabaseAdmin
      .from('employees')
      .select('id, full_name, phone')
      .eq('organization_id', organizationId)
      .in('id', employeeIds),
    supabaseAdmin
      .from('sites')
      .select(
        'id, name, reminder_enabled, reminder_mode, reminder_offset_minutes, reminder_fixed_time, reminder_template'
      )
      .eq('organization_id', organizationId)
      .in('id', siteIds),
    supabaseAdmin
      .from('shift_templates')
      .select('id, name')
      .eq('organization_id', organizationId)
      .in('id', templateIds),
  ]);
  if (employeeResult.error || siteResult.error || templateResult.error) {
    console.error(
      'Failed to load details for WhatsApp reminders:',
      employeeResult.error ?? siteResult.error ?? templateResult.error
    );
    return Response.json({ success: false, error: 'לא ניתן לטעון את פרטי המשמרות.' }, { status: 500 });
  }

  const employees = (employeeResult.data ?? []) as ReminderEmployee[];
  const sites = (siteResult.data ?? []) as ReminderSite[];
  const templates = (templateResult.data ?? []) as ReminderTemplate[];
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const siteById = new Map(sites.map((site) => [site.id, site]));
  const templateById = new Map(templates.map((template) => [template.id, template]));
  const nowMs = Date.now();
  const { today, tomorrow } = getIsraelCalendarDates(nowMs);
  const dueAssignments: {
    assignment: ReminderAssignment;
    employee: ReminderEmployee;
    site: ReminderSite;
    shift: ReminderTemplate;
  }[] = [];

  for (const assignment of assignments) {
    if (!assignment.employee_id) continue;
    const employee = employeeById.get(assignment.employee_id);
    const site = siteById.get(assignment.site_id);
    const shift = templateById.get(assignment.template_id);
    if (!employee || !site || !shift) {
      console.error(`Missing employee, site, or shift template for assignment ${assignment.id}.`);
      return Response.json(
        { success: false, error: 'נמצאה משמרת ללא פרטי עובד, אתר או תבנית.' },
        { status: 500 }
      );
    }
    if (isReminderDue(assignment, site, nowMs, today, tomorrow)) {
      dueAssignments.push({ assignment, employee, site, shift });
    }
  }

  if (dueAssignments.length === 0) continue;

  const { data: loggedAssignments, error: logsError } = await supabaseAdmin
    .from('reminder_logs')
    .select('assignment_id')
    .in(
      'assignment_id',
      dueAssignments.map(({ assignment }) => assignment.id)
    )
    .eq('organization_id', organizationId);
  if (logsError) {
    console.error('Failed to load reminder logs:', logsError);
    return Response.json({ success: false, error: 'לא ניתן לבדוק תזכורות שכבר נשלחו.' }, { status: 500 });
  }

  const loggedIds = new Set((loggedAssignments ?? []).map((row) => row.assignment_id));
  const newCandidates = dueAssignments.filter(
    ({ assignment }) => !loggedIds.has(assignment.id)
  );
  if (newCandidates.length === 0) continue;

  const missingPhones = newCandidates
    .filter(({ employee }) => !employee.phone?.trim())
    .map(({ employee }) => employee.full_name);
  if (missingPhones.length > 0) {
    console.error('Cannot send shift reminders because phone numbers are missing:', missingPhones);
    return Response.json(
      {
        success: false,
        error: `חסר מספר טלפון לעובדים: ${missingPhones.join(', ')}`,
      },
      { status: 422 }
    );
  }

  const reminderByAssignmentId = new Map<string, Reminder>();
  for (const { assignment, employee, site, shift } of newCandidates) {
    const phone = employee.phone?.trim();
    if (!phone) {
      return Response.json(
        { success: false, error: `חסר מספר טלפון לעובד ${employee.full_name}.` },
        { status: 422 }
      );
    }
    reminderByAssignmentId.set(assignment.id, {
      phone,
      employee_name: employee.full_name,
      message: renderReminder(
        site.reminder_template?.trim() || DEFAULT_REMINDER_TEMPLATE,
        employee,
        site,
        shift,
        assignment
      ),
      assignment_id: assignment.id,
      organization_id: organizationId,
    });
  }

  const { data: insertedLogs, error: insertError } = await supabaseAdmin
    .from('reminder_logs')
    .upsert(
      newCandidates.map(({ assignment }) => ({
        assignment_id: assignment.id,
        organization_id: organizationId,
      })),
      { onConflict: 'assignment_id', ignoreDuplicates: true }
    )
    .select('assignment_id');
  if (insertError) {
    console.error('Failed to record sent WhatsApp reminders:', insertError);
    return Response.json({ success: false, error: 'לא ניתן לרשום את התזכורות שנשלחו.' }, { status: 500 });
  }

  const reminders = (insertedLogs ?? [])
    .map((row) => reminderByAssignmentId.get(row.assignment_id))
    .filter((reminder): reminder is Reminder => Boolean(reminder));
  allReminders.push(...reminders);
  }
  return Response.json({ reminders: allReminders });
}
