import { supabaseAdmin } from '@/lib/supabase-admin';
import { isWebhookRequestAuthorized } from '@/lib/webhook-auth';

type Assignment = {
  id: string;
  site_id: string;
  template_id: string;
  employee_id: string;
  date: string;
  planned_start: string;
  planned_end: string;
  checkin_token: string;
};

type Employee = {
  id: string;
  full_name: string;
  phone: string | null;
};

type Site = {
  id: string;
  name: string;
};

type ShiftTemplate = {
  id: string;
  name: string;
};

function formatShiftDate(date: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function formatShiftTime(timestamp: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jerusalem',
  }).format(new Date(timestamp));
}

export async function GET(request: Request) {
  if (!isWebhookRequestAuthorized(request)) {
    return Response.json({ success: false, error: 'הבקשה אינה מורשית.' }, { status: 401 });
  }

  const outboundUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (!outboundUrl) {
    return Response.json(
      { success: false, error: 'שירות שליחת הודעות WhatsApp אינו מוגדר.' },
      { status: 503 }
    );
  }

  const { data: organizations, error: organizationsError } = await supabaseAdmin
    .from('organizations')
    .select('id');
  if (organizationsError) {
    console.error('Failed to load organizations for shift reminders:', organizationsError);
    return Response.json(
      { success: false, error: 'לא ניתן לטעון ארגונים לתזכורות.' },
      { status: 500 }
    );
  }

  let totalSent = 0;
  let failedOrganizations = 0;
  for (const { id: organizationId } of organizations ?? []) {
    try {
  const now = Date.now();
  const windowStart = new Date(now + 90 * 60_000).toISOString();
  const windowEnd = new Date(now + 150 * 60_000).toISOString();
  const { data: assignmentData, error: assignmentsError } = await supabaseAdmin
    .from('assignments')
    .select(
      'id, site_id, template_id, employee_id, date, planned_start, planned_end, checkin_token'
    )
    .eq('status', 'PUBLISHED')
    .not('employee_id', 'is', null)
    .gte('planned_start', windowStart)
    .lte('planned_start', windowEnd)
    .eq('organization_id', organizationId);
  if (assignmentsError) {
    console.error('Failed to load assignments for shift reminders:', assignmentsError);
    throw assignmentsError;
  }

  const assignments = (assignmentData ?? []) as Assignment[];
  if (assignments.length === 0) continue;

  const { data: loggedAssignments, error: logsError } = await supabaseAdmin
    .from('reminder_logs')
    .select('assignment_id')
    .in(
      'assignment_id',
      assignments.map((assignment) => assignment.id)
    )
    .eq('kind', 'T_MINUS_2H')
    .eq('organization_id', organizationId);
  if (logsError) {
    console.error('Failed to load shift reminder logs:', logsError);
    throw logsError;
  }

  const loggedIds = new Set((loggedAssignments ?? []).map((row) => row.assignment_id));
  const unloggedAssignments = assignments.filter(
    (assignment) => !loggedIds.has(assignment.id)
  );
  if (unloggedAssignments.length === 0) continue;

  const employeeIds = [...new Set(unloggedAssignments.map((assignment) => assignment.employee_id))];
  const siteIds = [...new Set(unloggedAssignments.map((assignment) => assignment.site_id))];
  const templateIds = [...new Set(unloggedAssignments.map((assignment) => assignment.template_id))];
  const [employeeResult, siteResult, templateResult] = await Promise.all([
    supabaseAdmin
      .from('employees')
      .select('id, full_name, phone')
      .eq('organization_id', organizationId)
      .in('id', employeeIds),
    supabaseAdmin
      .from('sites')
      .select('id, name')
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
      'Failed to load details for shift reminders:',
      employeeResult.error ?? siteResult.error ?? templateResult.error
    );
    throw employeeResult.error ?? siteResult.error ?? templateResult.error;
  }

  const employees = (employeeResult.data ?? []) as Employee[];
  const sites = (siteResult.data ?? []) as Site[];
  const templates = (templateResult.data ?? []) as ShiftTemplate[];
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const siteById = new Map(sites.map((site) => [site.id, site]));
  const templateById = new Map(templates.map((template) => [template.id, template]));
  const reminders: { assignment: Assignment; phone: string; message: string }[] = [];

  for (const assignment of unloggedAssignments) {
    const employee = employeeById.get(assignment.employee_id);
    const site = siteById.get(assignment.site_id);
    const template = templateById.get(assignment.template_id);
    if (!employee || !site || !template) {
      console.error(`Missing employee, site, or shift template for assignment ${assignment.id}.`);
      throw new Error(`Missing employee, site, or shift template for assignment ${assignment.id}.`);
    }

    const phone = employee.phone?.trim();
    if (!phone) {
      console.error(`Missing phone number for employee ${employee.id}.`);
      throw new Error(`Missing phone number for employee ${employee.full_name}.`);
    }

    const checkinUrl = new URL(`/checkin/${assignment.checkin_token}`, request.url).toString();
    reminders.push({
      assignment,
      phone,
      message: [
        `שלום ${employee.full_name}, תזכורת למשמרת שלך:`,
        `משמרת: ${template.name}`,
        `אתר: ${site.name}`,
        `תאריך: ${formatShiftDate(assignment.date)}`,
        `שעות: ${formatShiftTime(assignment.planned_start)}–${formatShiftTime(assignment.planned_end)}`,
        `קישור להחתמת נוכחות GPS: ${checkinUrl}`,
      ].join('\n'),
    });
  }

  const { data: insertedLogs, error: insertError } = await supabaseAdmin
    .from('reminder_logs')
    .upsert(
      reminders.map(({ assignment }) => ({
        assignment_id: assignment.id,
        organization_id: organizationId,
        kind: 'T_MINUS_2H',
      })),
      { onConflict: 'assignment_id,kind', ignoreDuplicates: true }
    )
    .select('assignment_id, kind');
  if (insertError) {
    console.error('Failed to reserve shift reminder logs:', insertError);
    throw insertError;
  }

  const insertedIds = new Set((insertedLogs ?? []).map((row) => row.assignment_id));
  const unsentReminders = reminders.filter(({ assignment }) => insertedIds.has(assignment.id));
  if (unsentReminders.length === 0) continue;

  try {
    const response = await fetch(outboundUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        unsentReminders.map(({ phone, message }) => ({ phone, message }))
      ),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Failed to send shift reminder WhatsApp messages:', error);
    const { error: deleteError } = await supabaseAdmin
      .from('reminder_logs')
      .delete()
      .in(
        'assignment_id',
        unsentReminders.map(({ assignment }) => assignment.id)
      )
      .eq('organization_id', organizationId)
      .eq('kind', 'T_MINUS_2H');
    if (deleteError) console.error('Failed to release shift reminder logs:', deleteError);
    throw error;
  }

  totalSent += unsentReminders.length;
    } catch (error) {
      failedOrganizations++;
      console.error(`Failed to process shift reminders for organization ${organizationId}:`, error);
    }
  }

  return Response.json(
    { success: failedOrganizations === 0, sent: totalSent, failedOrganizations },
    { status: failedOrganizations > 0 ? 500 : 200 }
  );
}
