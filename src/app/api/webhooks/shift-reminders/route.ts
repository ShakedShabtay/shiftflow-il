import { supabaseAdmin } from '@/lib/supabase-admin';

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
  gate_code: string | null;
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
  const webhookSecret = process.env.WEBHOOK_SECRET;
  if (!webhookSecret || request.headers.get('x-webhook-secret') !== webhookSecret) {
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
  for (const { id: organizationId } of organizations ?? []) {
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
    return Response.json(
      { success: false, error: 'לא ניתן לטעון את המשמרות לתזכורת.' },
      { status: 500 }
    );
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
    .eq('organization_id', organizationId);
  if (logsError) {
    console.error('Failed to load shift reminder logs:', logsError);
    return Response.json(
      { success: false, error: 'לא ניתן לבדוק אילו תזכורות כבר נשלחו.' },
      { status: 500 }
    );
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
      .select('id, name, gate_code')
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
    return Response.json(
      { success: false, error: 'לא ניתן לטעון את פרטי המשמרות.' },
      { status: 500 }
    );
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
      return Response.json(
        { success: false, error: 'נמצאה משמרת ללא פרטי עובד, אתר או תבנית.' },
        { status: 500 }
      );
    }

    const phone = employee.phone?.trim();
    if (!phone) {
      console.error(`Missing phone number for employee ${employee.id}.`);
      return Response.json(
        { success: false, error: `חסר מספר טלפון לעובד ${employee.full_name}.` },
        { status: 422 }
      );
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
        `קוד שער: ${site.gate_code?.trim() || 'לא הוגדר'}`,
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
      })),
      { onConflict: 'assignment_id', ignoreDuplicates: true }
    )
    .select('assignment_id');
  if (insertError) {
    console.error('Failed to reserve shift reminder logs:', insertError);
    return Response.json(
      { success: false, error: 'לא ניתן לרשום את התזכורות.' },
      { status: 500 }
    );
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
      .eq('organization_id', organizationId);
    if (deleteError) console.error('Failed to release shift reminder logs:', deleteError);
    return Response.json(
      { success: false, error: 'שליחת הודעות התזכורת נכשלה.' },
      { status: 502 }
    );
  }

  totalSent += unsentReminders.length;
  }

  return Response.json({ success: true, sent: totalSent });
}
