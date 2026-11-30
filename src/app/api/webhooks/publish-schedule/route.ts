import { supabaseAdmin } from '@/lib/supabase-admin';
import type { Assignment, Employee, Site } from '@/lib/scheduler';

type ScheduleAssignment = Pick<
  Assignment,
  'id' | 'site_id' | 'employee_id' | 'date' | 'planned_start' | 'planned_end'
>;
type ScheduleEmployee = Pick<Employee, 'id' | 'full_name'> & { phone: string | null };
type ScheduleSite = Pick<Site, 'id' | 'name'>;

interface PublishMessage {
  phone: string;
  full_name: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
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

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return Response.json({ success: false, error: 'נדרשת התחברות כדי לפרסם את הסידור.' }, { status: 401 });
  }

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return Response.json({ success: false, error: 'ההתחברות אינה תקפה. התחבר מחדש.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }

  if (!isRecord(body) || !isDate(body.weekStart) || !isDate(body.weekEnd) || body.weekStart > body.weekEnd) {
    return Response.json(
      { success: false, error: 'יש לשלוח טווח שבוע תקין (weekStart ו-weekEnd).' },
      { status: 400 }
    );
  }

  const { data: assignmentData, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select('id, site_id, employee_id, date, planned_start, planned_end')
    .not('employee_id', 'is', null)
    .gte('date', body.weekStart)
    .lte('date', body.weekEnd);
  if (assignmentError) {
    console.error('Failed to load assignments for WhatsApp publishing:', assignmentError);
    return Response.json({ success: false, error: 'לא ניתן לטעון את סידור העבודה.' }, { status: 500 });
  }

  const assignments = (assignmentData ?? []) as ScheduleAssignment[];
  const employeeIds = [
    ...new Set(
      assignments
        .map((assignment) => assignment.employee_id)
        .filter((employeeId): employeeId is string => Boolean(employeeId))
    ),
  ];
  const siteIds = [...new Set(assignments.map((assignment) => assignment.site_id))];

  const [employeeResult, siteResult] = await Promise.all([
    employeeIds.length
      ? supabaseAdmin.from('employees').select('id, full_name, phone').in('id', employeeIds)
      : Promise.resolve({ data: [], error: null }),
    siteIds.length
      ? supabaseAdmin.from('sites').select('id, name').in('id', siteIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (employeeResult.error || siteResult.error) {
    console.error('Failed to load WhatsApp schedule recipients or sites:', employeeResult.error ?? siteResult.error);
    return Response.json({ success: false, error: 'לא ניתן לטעון פרטי עובדים ואתרים.' }, { status: 500 });
  }

  const employees = (employeeResult.data ?? []) as ScheduleEmployee[];
  const sites = (siteResult.data ?? []) as ScheduleSite[];
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const siteById = new Map(sites.map((site) => [site.id, site.name]));
  const grouped = new Map<string, { employee: ScheduleEmployee; shifts: ScheduleAssignment[] }>();

  const assignmentWithoutSite = assignments.find((assignment) => !siteById.has(assignment.site_id));
  if (assignmentWithoutSite) {
    console.error(`Site ${assignmentWithoutSite.site_id} was not found for an assigned shift.`);
    return Response.json(
      { success: false, error: 'נמצא שיבוץ ללא פרטי אתר תואמים.' },
      { status: 500 }
    );
  }

  for (const assignment of assignments) {
    if (!assignment.employee_id) continue;
    const employee = employeeById.get(assignment.employee_id);
    if (!employee) {
      console.error(`Employee ${assignment.employee_id} was not found for an assigned shift.`);
      return Response.json(
        { success: false, error: 'נמצא שיבוץ ללא פרטי עובד תואמים.' },
        { status: 500 }
      );
    }
    const group = grouped.get(employee.id) ?? { employee, shifts: [] };
    group.shifts.push(assignment);
    grouped.set(employee.id, group);
  }

  const missingPhones = [...grouped.values()]
    .filter(({ employee }) => !employee.phone?.trim())
    .map(({ employee }) => employee.full_name);
  if (missingPhones.length > 0) {
    return Response.json(
      {
        success: false,
        error: `חסר מספר טלפון לעובדים הבאים: ${missingPhones.join(', ')}`,
      },
      { status: 422 }
    );
  }

  const messages: PublishMessage[] = [...grouped.values()].map(({ employee, shifts }) => {
    shifts.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        new Date(a.planned_start).getTime() - new Date(b.planned_start).getTime()
    );
    const shiftLines = shifts.map((shift) => {
      const siteName = siteById.get(shift.site_id) ?? 'אתר לא ידוע';
      return `• ${formatDate(shift.date)} | ${formatTime(shift.planned_start)}–${formatTime(
        shift.planned_end
      )} | ${siteName}`;
    });

    return {
      phone: employee.phone?.trim() ?? '',
      full_name: employee.full_name,
      message: `שלום ${employee.full_name}, סידור העבודה שלך לשבוע ${body.weekStart}–${body.weekEnd}:\n\n${shiftLines.join(
        '\n'
      )}\n\nבהצלחה!`,
    };
  });

  const webhookUrl = process.env.N8N_PUBLISH_WEBHOOK_URL;
  if (!webhookUrl) {
    return Response.json({ success: true, mode: 'simulation', count: messages.length, messages });
  }

  try {
    const webhookResponse = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    if (!webhookResponse.ok) {
      console.error(`n8n publish webhook returned HTTP ${webhookResponse.status}.`);
      return Response.json(
        { success: false, error: 'שליחת הסידור ל-WhatsApp נכשלה.' },
        { status: 502 }
      );
    }
  } catch (error) {
    console.error('Failed to send schedule to n8n:', error);
    return Response.json(
      { success: false, error: 'לא ניתן להתחבר לשירות שליחת WhatsApp.' },
      { status: 502 }
    );
  }

  return Response.json({ success: true, mode: 'sent', count: messages.length });
}
