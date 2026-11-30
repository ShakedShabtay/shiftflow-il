import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-admin';
import {
  checkEmployeeEligibility,
  getShiftCategory,
  getWeeklyHours,
  type Assignment,
  type Constraint,
  type Employee,
  type Site,
  type ShiftTemplate,
} from '@/lib/scheduler';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function getWeekBounds(date: string): { start: string; end: string } {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  const start = new Date(parsed);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ error: 'חסר אסימון התחברות' }, { status: 401 });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const supabaseAuth = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
  const {
    data: { user },
    error: authError,
  } = await supabaseAuth.auth.getUser(token);
  if (authError || !user) {
    return Response.json(
      {
        error: authError?.message
          ? `פג תוקף ההתחברות, נא להתחבר מחדש: ${authError.message}`
          : 'פג תוקף ההתחברות, נא להתחבר מחדש',
      },
      { status: 401 }
    );
  }

  const webhookUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return Response.json(
      { success: false, error: 'שירות שליחת הודעות WhatsApp אינו מוגדר.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ success: false, error: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }
  if (!isRecord(body) || !isUuid(body.assignment_id)) {
    return Response.json({ success: false, error: 'מזהה המשמרת אינו תקין.' }, { status: 400 });
  }

  const { data: assignment, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select('*')
    .eq('id', body.assignment_id)
    .single();
  if (assignmentError || !assignment) {
    return Response.json({ success: false, error: 'המשמרת לא נמצאה.' }, { status: 404 });
  }

  const [
    { data: site, error: siteError },
    { data: template, error: templateError },
    { data: employees, error: employeesError },
    { data: dailyAssignments, error: dailyAssignmentsError },
    { data: constraints, error: constraintsError },
  ] = await Promise.all([
    supabaseAdmin.from('sites').select('*').eq('id', assignment.site_id).single(),
    supabaseAdmin.from('shift_templates').select('*').eq('id', assignment.template_id).single(),
    supabaseAdmin.from('employees').select('*').eq('is_active', true),
    supabaseAdmin.from('assignments').select('*').eq('date', assignment.date),
    supabaseAdmin.from('constraints').select('*').eq('date', assignment.date),
  ]);
  if (
    siteError ||
    templateError ||
    employeesError ||
    dailyAssignmentsError ||
    constraintsError ||
    !site ||
    !template
  ) {
    console.error('Failed to load SOS shift data:', {
      siteError,
      templateError,
      employeesError,
      dailyAssignmentsError,
      constraintsError,
    });
    return Response.json({ success: false, error: 'לא ניתן לטעון את נתוני המשמרת.' }, { status: 500 });
  }

  const bounds = getWeekBounds(assignment.date);
  const { data: weekAssignments, error: weekError } = await supabaseAdmin
    .from('assignments')
    .select('*')
    .gte('date', bounds.start)
    .lte('date', bounds.end);
  if (weekError) {
    console.error('Failed to load SOS weekly assignments:', weekError);
    return Response.json({ success: false, error: 'לא ניתן לחשב שעות שבועיות למועמדים.' }, { status: 500 });
  }

  const typedSite = site as Site;
  const typedTemplate = template as ShiftTemplate;
  const typedDailyAssignments = (dailyAssignments ?? []) as Assignment[];
  const typedConstraints = (constraints ?? []) as Constraint[];
  const typedWeekAssignments = (weekAssignments ?? []) as Assignment[];
  const shiftCategory = getShiftCategory(typedTemplate.start_time);
  const candidates = (employees ?? [])
    .filter((employee) => {
      const typedEmployee = employee as Employee;
      if (!typedEmployee.phone || normalizePhone(typedEmployee.phone).length < 9) return false;
      if (typedDailyAssignments.some((item) => item.employee_id === typedEmployee.id)) return false;
      return checkEmployeeEligibility(
        typedEmployee,
        typedSite,
        assignment.planned_start,
        assignment.planned_end,
        assignment.date,
        shiftCategory,
        typedDailyAssignments,
        typedConstraints,
        assignment.id
      ).eligible;
    })
    .map((employee) => {
      const typedEmployee = employee as Employee;
      return {
        employee: typedEmployee,
        phone: normalizePhone(typedEmployee.phone),
        weeklyHours: getWeeklyHours(typedEmployee.id, typedWeekAssignments),
      };
    })
    .sort(
      (a, b) =>
        a.weeklyHours - b.weeklyHours ||
        a.employee.full_name.localeCompare(b.employee.full_name, 'he')
    );

  const uniqueCandidates: typeof candidates = [];
  const seenPhoneSuffixes = new Set<string>();
  for (const candidate of candidates) {
    const suffix = candidate.phone.slice(-9);
    if (seenPhoneSuffixes.has(suffix)) continue;
    seenPhoneSuffixes.add(suffix);
    uniqueCandidates.push(candidate);
    if (uniqueCandidates.length === 5) break;
  }
  if (uniqueCandidates.length === 0) {
    return Response.json(
      { success: false, error: 'לא נמצאו עובדים זמינים וכשירים למשמרת הזו.' },
      { status: 409 }
    );
  }

  const messages = uniqueCandidates.map(({ employee, phone }) => ({
    phone,
    full_name: employee.full_name,
    message: `משמרת ${typedTemplate.name} באתר ${typedSite.name} בתאריך ${assignment.date} התפנתה. הראשון שמשיב "אני" משובץ אוטומטית.`,
  }));
  const { data: requestId, error: openError } = await supabaseAdmin.rpc('open_sos_request', {
    p_assignment_id: assignment.id,
    p_candidate_employee_ids: uniqueCandidates.map(({ employee }) => employee.id),
    p_candidate_phones: uniqueCandidates.map(({ phone }) => phone),
  });
  if (openError || typeof requestId !== 'string') {
    console.error('Failed to open SOS request:', openError);
    return Response.json(
      { success: false, error: 'לא ניתן לפתוח בקשת בלת״ם למשמרת.' },
      { status: 409 }
    );
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Failed to send SOS WhatsApp messages:', error);
    const { error: cancelError } = await supabaseAdmin.rpc('cancel_sos_request', {
      p_request_id: requestId,
    });
    if (cancelError) console.error('Failed to cancel undelivered SOS request:', cancelError);
    return Response.json(
      { success: false, error: 'שליחת הודעות ה-WhatsApp נכשלה; בקשת הבלת״ם בוטלה.' },
      { status: 502 }
    );
  }

  return Response.json({ success: true, count: messages.length });
}
