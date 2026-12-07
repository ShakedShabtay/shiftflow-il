import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getOrganizationForUser } from '@/lib/organization';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return Response.json({ success: false, error: 'יש להתחבר למערכת.' }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !anonKey) {
    return Response.json({ success: false, error: 'שירות האימות אינו מוגדר.' }, { status: 503 });
  }

  const supabaseAuth = createClient(supabaseUrl, anonKey);
  const {
    data: { user },
    error: authError,
  } = await supabaseAuth.auth.getUser(authorization.slice('Bearer '.length).trim());
  if (authError || !user) {
    return Response.json({ success: false, error: 'ההתחברות אינה תקפה.' }, { status: 401 });
  }
  const organization = await getOrganizationForUser(user.id);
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
  if (!isRecord(body) || !isUuid(body.assignment_id)) {
    return Response.json({ success: false, error: 'מזהה המשמרת אינו תקין.' }, { status: 400 });
  }

  const { data: assignment, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select(
      'id, site_id, template_id, employee_id, date, planned_start, status, actual_start_at, actual_start, checkin_token'
    )
    .eq('id', body.assignment_id)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (assignmentError) {
    console.error('Failed to load late assignment for WhatsApp reminder:', assignmentError);
    return Response.json({ success: false, error: 'לא ניתן לטעון את פרטי המשמרת.' }, { status: 500 });
  }
  if (!assignment?.employee_id || assignment.status !== 'PUBLISHED') {
    return Response.json({ success: false, error: 'המשמרת אינה משויכת לעובד או אינה מפורסמת.' }, { status: 409 });
  }
  if (
    assignment.actual_start_at ||
    assignment.actual_start ||
    Date.parse(assignment.planned_start) > Date.now() - 10 * 60_000
  ) {
    return Response.json({ success: false, error: 'המשמרת אינה עומדת בתנאי תזכורת האיחור.' }, { status: 409 });
  }

  const outboundUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (!outboundUrl) {
    return Response.json({ success: false, error: 'שירות שליחת WhatsApp אינו מוגדר.' }, { status: 503 });
  }

  const [
    { data: employee, error: employeeError },
    { data: site, error: siteError },
    { data: template, error: templateError },
  ] = await Promise.all([
    supabaseAdmin
      .from('employees')
      .select('full_name, phone')
      .eq('id', assignment.employee_id)
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from('sites')
      .select('name')
      .eq('id', assignment.site_id)
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from('shift_templates')
      .select('name')
      .eq('id', assignment.template_id)
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);
  if (employeeError || siteError || templateError) {
    console.error(
      'Failed to load details for late WhatsApp reminder:',
      employeeError ?? siteError ?? templateError
    );
    return Response.json({ success: false, error: 'לא ניתן לטעון את פרטי העובד או האתר.' }, { status: 500 });
  }
  if (!employee || !site || !template) {
    return Response.json({ success: false, error: 'פרטי העובד או המשמרת חסרים.' }, { status: 404 });
  }
  if (!employee.phone?.trim()) {
    return Response.json({ success: false, error: 'לעובד אין מספר טלפון מעודכן.' }, { status: 422 });
  }

  const startTime = new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jerusalem',
  }).format(new Date(assignment.planned_start));
  const checkinUrl = new URL(`/checkin/${assignment.checkin_token}`, request.url).toString();
  const message = [
    `שלום ${employee.full_name},`,
    `המשמרת ${template.name} באתר ${site.name} התחילה בשעה ${startTime}.`,
    'לא זוהתה עדיין החתמת כניסה.',
    `להחתמה באמצעות GPS: ${checkinUrl}`,
  ].join('\n');

  try {
    const response = await fetch(outboundUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ phone: employee.phone.trim(), message }]),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Failed to send late WhatsApp reminder:', error);
    return Response.json({ success: false, error: 'שליחת תזכורת ה-WhatsApp נכשלה.' }, { status: 502 });
  }

  return Response.json({ success: true });
}
