import { supabaseAdmin } from '@/lib/supabase-admin';
import { getOrganizationForUser } from '@/lib/organization';
import type { Assignment, Employee, Site } from '@/lib/scheduler';

type ScheduleAssignment = Pick<
  Assignment,
  'id' | 'site_id' | 'employee_id' | 'date' | 'planned_start' | 'planned_end' | 'status'
>;
type ScheduleEmployee = Pick<Employee, 'id' | 'full_name'> & { phone: string | null };
type ScheduleSite = Pick<Site, 'id' | 'name'>;

interface PublishMessage {
  phone: string;
  full_name: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isWeekRange(start: string, end: string): boolean {
  return (
    (Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) /
      (24 * 60 * 60 * 1000) ===
    6
  );
}

function formatDate(date: string): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  const weekday = new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(value);
  const dayAndMonth = new Intl.DateTimeFormat('he-IL', {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  }).format(value);
  return `${weekday}, ${dayAndMonth}`;
}

function formatTime(timestamp: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jerusalem',
  }).format(new Date(timestamp));
}

type PublishResult =
  | { success: true; count: number; published: number }
  | { success: false; status: number; error: string; published?: boolean };

async function publishSchedule(
  weekStart: string,
  weekEnd: string,
  organizationId: string
): Promise<PublishResult> {
  const { data: assignmentData, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select('id, site_id, employee_id, date, planned_start, planned_end, status')
    .not('employee_id', 'is', null)
    .gte('date', weekStart)
    .lte('date', weekEnd)
    .eq('organization_id', organizationId);
  if (assignmentError) {
    console.error('Failed to load assignments for schedule publication:', assignmentError);
    return { success: false, status: 500, error: 'לא ניתן לטעון את סידור העבודה.' };
  }

  const toPublish = ((assignmentData ?? []) as ScheduleAssignment[]).filter(
    (assignment) => assignment.status === 'DRAFT'
  );
  if (toPublish.length === 0) {
    return { success: false, status: 409, error: 'אין טיוטות חדשות לפרסום' };
  }

  const employeeIds = [
    ...new Set(
      toPublish
        .map((assignment) => assignment.employee_id)
        .filter((employeeId): employeeId is string => Boolean(employeeId))
    ),
  ];
  const assignedAssignments = toPublish.filter((assignment) => assignment.employee_id);
  const siteIds = [...new Set(assignedAssignments.map((assignment) => assignment.site_id))];
  const [employeeResult, siteResult] = await Promise.all([
    employeeIds.length
      ? supabaseAdmin
          .from('employees')
          .select('id, full_name, phone')
          .eq('organization_id', organizationId)
          .in('id', employeeIds)
      : Promise.resolve({ data: [], error: null }),
    siteIds.length
      ? supabaseAdmin
          .from('sites')
          .select('id, name')
          .eq('organization_id', organizationId)
          .in('id', siteIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (employeeResult.error || siteResult.error) {
    console.error(
      'Failed to load schedule notification recipients:',
      employeeResult.error ?? siteResult.error
    );
    return { success: false, status: 500, error: 'לא ניתן לטעון פרטי עובדים ואתרים.' };
  }

  const employees = (employeeResult.data ?? []) as ScheduleEmployee[];
  const sites = (siteResult.data ?? []) as ScheduleSite[];
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const siteById = new Map(sites.map((site) => [site.id, site.name]));
  const grouped = new Map<string, { employee: ScheduleEmployee; shifts: ScheduleAssignment[] }>();

  for (const assignment of assignedAssignments) {
    const employee = assignment.employee_id
      ? employeeById.get(assignment.employee_id)
      : undefined;
    if (!employee) {
      console.error(`Employee missing for assignment ${assignment.id}.`);
      return { success: false, status: 500, error: 'נמצא שיבוץ ללא פרטי עובד תואמים.' };
    }
    if (!siteById.has(assignment.site_id)) {
      console.error(`Site missing for assignment ${assignment.id}.`);
      return { success: false, status: 500, error: 'נמצא שיבוץ ללא פרטי אתר תואמים.' };
    }
    const group = grouped.get(employee.id) ?? { employee, shifts: [] };
    group.shifts.push(assignment);
    grouped.set(employee.id, group);
  }

  const missingPhones = [...grouped.values()]
    .filter(({ employee }) => !employee.phone?.trim())
    .map(({ employee }) => employee.full_name);
  if (missingPhones.length > 0) {
    return {
      success: false,
      status: 422,
      error: `חסר מספר טלפון לעובדים הבאים: ${missingPhones.join(', ')}`,
    };
  }

  const buildMessage = (
    employee: ScheduleEmployee,
    shifts: ScheduleAssignment[]
  ): PublishMessage => {
    shifts.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Date.parse(a.planned_start) - Date.parse(b.planned_start)
    );
    const shiftLines = shifts.map((shift) => {
      const siteName = siteById.get(shift.site_id) ?? 'אתר לא ידוע';
      return `• ${formatDate(shift.date)} | ${siteName} | ${formatTime(
        shift.planned_start
      )}–${formatTime(shift.planned_end)}`;
    });
    return {
      phone: employee.phone?.trim() ?? '',
      full_name: employee.full_name,
      message: `שלום ${employee.full_name}, סידור העבודה שלך לשבוע ${weekStart}–${weekEnd}:\n\n${shiftLines.join(
        '\n'
      )}\n\nבהצלחה!`,
    };
  };
  const webhookUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (grouped.size > 0 && !webhookUrl) {
    return { success: false, status: 503, error: 'שירות שליחת WhatsApp אינו מוגדר.' };
  }

  const assignmentIds = toPublish.map((assignment) => assignment.id);
  const { data: publishedAssignments, error: publishError } = await supabaseAdmin
    .from('assignments')
    .update({ status: 'PUBLISHED' })
    .in('id', assignmentIds)
    .eq('organization_id', organizationId)
    .eq('status', 'DRAFT')
    .select('id');
  if (publishError) {
    console.error('Failed to publish schedule assignments:', publishError);
    return { success: false, status: 500, error: 'עדכון סטטוס המשמרות לפרסום נכשל.' };
  }
  const publishedCount = publishedAssignments?.length ?? 0;
  const publishedIds = new Set((publishedAssignments ?? []).map((assignment) => assignment.id));
  const changedAssignments = toPublish.filter((assignment) => publishedIds.has(assignment.id));
  const changedEmployeeIds = new Set(
    changedAssignments.map((assignment) => assignment.employee_id).filter(Boolean)
  );
  const changedMessages = [...grouped.values()]
    .filter(({ employee }) => changedEmployeeIds.has(employee.id))
    .map(({ employee }) =>
      buildMessage(
        employee,
        changedAssignments.filter((assignment) => assignment.employee_id === employee.id)
      )
    );
  if (publishedCount !== assignmentIds.length) {
    console.error(
      `Schedule publication updated ${publishedCount} of ${assignmentIds.length} assignments.`
    );
    return {
      success: false,
      status: 500,
      error: 'הסידור עודכן רק חלקית. בדקו את לוח השיבוצים לפני ניסיון נוסף.',
      published: publishedCount > 0,
    };
  }

  if (changedMessages.length === 0) {
    return { success: true, count: 0, published: publishedCount };
  }
  if (!webhookUrl) {
    return {
      success: false,
      status: 503,
      error: 'הסידור פורסם אך שירות שליחת WhatsApp אינו מוגדר.',
      published: true,
    };
  }

  try {
    const webhookResponse = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changedMessages),
      signal: AbortSignal.timeout(15_000),
    });
    if (!webhookResponse.ok) throw new Error(`n8n returned HTTP ${webhookResponse.status}`);
  } catch (error) {
    console.error('Schedule published but WhatsApp delivery failed:', error);
    return {
      success: false,
      status: 502,
      error: 'הסידור פורסם, אך שליחת ההודעות ב-WhatsApp נכשלה.',
      published: true,
    };
  }

  return { success: true, count: changedMessages.length, published: publishedCount };
}

export async function publishScheduleRequest(request: Request): Promise<Response> {
  const authorization = request.headers.get('authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return Response.json(
      { success: false, error: 'נדרשת התחברות כדי לפרסם את הסידור.' },
      { status: 401 }
    );
  }

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return Response.json(
      { success: false, error: 'ההתחברות אינה תקפה. התחבר מחדש.' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { success: false, error: 'גוף הבקשה חייב להיות JSON תקין.' },
      { status: 400 }
    );
  }
  if (
    !isRecord(body) ||
    !isDate(body.weekStart) ||
    !isDate(body.weekEnd) ||
    !isWeekRange(body.weekStart, body.weekEnd)
  ) {
    return Response.json(
      { success: false, error: 'יש לשלוח טווח שבוע תקין של שבעה ימים.' },
      { status: 400 }
    );
  }

  const organization = await getOrganizationForUser(authData.user.id);
  if (!organization.success) {
    return Response.json(
      {
        success: false,
        error:
          organization.reason === 'query_failed'
            ? 'לא ניתן לבדוק הרשאות ארגון.'
            : 'לא משויך לך ארגון. השלם תחילה את ההקמה.',
      },
      { status: organization.reason === 'query_failed' ? 500 : 403 }
    );
  }

  const result = await publishSchedule(
    body.weekStart,
    body.weekEnd,
    organization.organizationId
  );
  if (!result.success) {
    return Response.json(
      {
        success: false,
        error: result.error,
        ...(result.published ? { published: true } : {}),
      },
      { status: result.status }
    );
  }
  return Response.json({
    success: true,
    count: result.count,
    published: result.published,
  });
}
