import { supabaseAdmin } from '@/lib/supabase-admin';
import { getOrganizationForUser } from '@/lib/organization';
import {
  autoScheduleWeek,
  type Assignment,
  type Constraint,
  type Employee,
  type Site,
  type ShiftTemplate,
} from '@/lib/scheduler';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T12:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return Response.json({ success: false, error: 'נדרשת התחברות כדי להפעיל שיבוץ אוטומטי.' }, { status: 401 });
  }

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return Response.json({ success: false, error: 'ההתחברות אינה תקפה. התחבר מחדש.' }, { status: 401 });
  }
  const organization = await getOrganizationForUser(authData.user.id);
  if (!organization.success) {
    return Response.json(
      { success: false, error: 'לא משויך לך ארגון. השלם תחילה את ההקמה.' },
      { status: organization.reason === 'query_failed' ? 500 : 403 }
    );
  }
  const organizationId = organization.organizationId;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }
  if (!isRecord(body) || !isDate(body.weekStart) || !isDate(body.weekEnd)) {
    return Response.json({ success: false, error: 'יש לשלוח weekStart ו-weekEnd תקינים.' }, { status: 400 });
  }

  const weekStart = body.weekStart;
  const weekEnd = body.weekEnd;
  const weekDays = (Date.parse(`${weekEnd}T00:00:00.000Z`) - Date.parse(`${weekStart}T00:00:00.000Z`)) /
    (24 * 60 * 60 * 1000);
  if (weekDays !== 6) {
    return Response.json({ success: false, error: 'טווח השיבוץ חייב לכלול שבוע מלא של שבעה ימים.' }, { status: 400 });
  }

  const [assignmentResult, employeeResult, siteResult, templateResult, constraintResult] =
    await Promise.all([
      supabaseAdmin
        .from('assignments')
        .select('*')
        .gte('date', addDays(weekStart, -1))
        .lte('date', addDays(weekEnd, 1))
        .eq('organization_id', organizationId),
      supabaseAdmin.from('employees').select('*').eq('is_active', true).eq('organization_id', organizationId),
      supabaseAdmin.from('sites').select('*').eq('organization_id', organizationId),
      supabaseAdmin.from('shift_templates').select('*').eq('organization_id', organizationId),
      supabaseAdmin
        .from('constraints')
        .select('*')
        .gte('date', weekStart)
        .lte('date', weekEnd)
        .eq('organization_id', organizationId),
    ]);

  const loadError =
    assignmentResult.error ||
    employeeResult.error ||
    siteResult.error ||
    templateResult.error ||
    constraintResult.error;
  if (loadError) {
    console.error('Failed to load data for automatic schedule generation:', loadError);
    return Response.json({ success: false, error: 'לא ניתן לטעון נתונים לשיבוץ האוטומטי.' }, { status: 500 });
  }

  const allAssignments = (assignmentResult.data ?? []) as Assignment[];
  const weekAssignments = allAssignments.filter(
    (assignment) => assignment.date >= weekStart && assignment.date <= weekEnd
  );
  const unassignedCount = weekAssignments.filter((assignment) => !assignment.employee_id).length;
  if (unassignedCount === 0) {
    return Response.json({ success: true, filled: 0, open: 0 });
  }

  const { updates } = autoScheduleWeek(
    weekAssignments,
    allAssignments,
    (employeeResult.data ?? []) as Employee[],
    (siteResult.data ?? []) as Site[],
    (templateResult.data ?? []) as ShiftTemplate[],
    (constraintResult.data ?? []) as Constraint[]
  );

  const writeResults = await Promise.all(
    updates.map((update) =>
      supabaseAdmin
        .from('assignments')
        .update({ employee_id: update.employee_id, status: update.status })
        .eq('id', update.id)
        .eq('organization_id', organizationId)
        .is('employee_id', null)
        .select('id')
        .maybeSingle()
    )
  );
  const failedWrite = writeResults.find((result) => result.error);
  if (failedWrite?.error) {
    console.error('Failed to save automatic schedule assignments:', failedWrite.error);
    return Response.json({ success: false, error: 'שמירת השיבוץ האוטומטי נכשלה.' }, { status: 500 });
  }

  const filled = writeResults.filter((result) => result.data?.id).length;
  return Response.json({
    success: true,
    filled,
    open: Math.max(0, unassignedCount - filled),
  });
}
