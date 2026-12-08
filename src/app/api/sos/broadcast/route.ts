import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getOrganizationForUser } from '@/lib/organization';
import {
  buildShiftTimestamps,
  checkEmployeeEligibility,
  getShiftCategory,
  getWeeklyHours,
  normalizeAgendaPolicy,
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

function isDateString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) &&
    new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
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

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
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
  const organization = await getOrganizationForUser(user.id);
  if (!organization.success) {
    return Response.json(
      { success: false, error: 'לא משויך לך ארגון. השלם תחילה את ההקמה.' },
      { status: organization.reason === 'query_failed' ? 500 : 403 }
    );
  }
  const organizationId = organization.organizationId;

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
  } catch (error) {
    return Response.json(
      {
        success: false,
        error: 'גוף הבקשה חייב להיות JSON תקין.',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
  if (
    !isRecord(body) ||
    (body.assignment_id !== null && body.assignment_id !== undefined && !isUuid(body.assignment_id)) ||
    !isUuid(body.site_id) ||
    !isDateString(body.date) ||
    !isUuid(body.shift_template_id)
  ) {
    return Response.json(
      {
        success: false,
        error: 'פרטי המשמרת אינם תקינים.',
        details: 'Required fields: site_id, date, and shift_template_id; assignment_id must be a UUID or null.',
      },
      { status: 400 }
    );
  }

  let assignment: Assignment | null = null;
  if (isUuid(body.assignment_id)) {
    const { data, error } = await supabaseAdmin
      .from('assignments')
      .select('*')
      .eq('id', body.assignment_id)
      .eq('organization_id', organizationId)
      .maybeSingle();
    if (error) {
      console.error('Failed to load SOS assignment:', error);
      return Response.json(
        { success: false, error: 'לא ניתן לטעון את המשמרת.', details: error.message },
        { status: 500 }
      );
    }
    assignment = data as Assignment | null;
  }

  if (
    assignment &&
    (assignment.site_id !== body.site_id ||
      assignment.date !== body.date ||
      assignment.template_id !== body.shift_template_id)
  ) {
    return Response.json(
      {
        success: false,
        error: 'פרטי המשמרת אינם תואמים לרשומה.',
        details: 'assignment_id must match site_id, date, and shift_template_id.',
      },
      { status: 400 }
    );
  }

  const [
    { data: site, error: siteError },
    { data: template, error: templateError },
  ] = await Promise.all([
    supabaseAdmin
      .from('sites')
      .select('*')
      .eq('id', body.site_id)
      .eq('organization_id', organizationId)
      .single(),
    supabaseAdmin
      .from('shift_templates')
      .select('*')
      .eq('id', body.shift_template_id)
      .eq('organization_id', organizationId)
      .single(),
  ]);
  if (siteError && siteError.code !== 'PGRST116') {
    console.error('Failed to load SOS site or shift template:', { siteError, templateError });
    return Response.json(
      { success: false, error: 'לא ניתן לטעון את האתר.', details: siteError.message },
      { status: 500 }
    );
  }
  if (!site || siteError) {
    return Response.json(
      {
        success: false,
        error: 'האתר לא נמצא.',
        details: siteError?.message ?? 'No site row matched site_id.',
      },
      { status: 404 }
    );
  }
  if (templateError && templateError.code !== 'PGRST116') {
    console.error('Failed to load SOS site or shift template:', { siteError, templateError });
    return Response.json(
      { success: false, error: 'לא ניתן לטעון את תבנית המשמרת.', details: templateError.message },
      { status: 500 }
    );
  }
  if (!template || templateError) {
    return Response.json(
      {
        success: false,
        error: 'תבנית המשמרת לא נמצאה.',
        details: templateError?.message ?? 'No shift template row matched shift_template_id.',
      },
      { status: 404 }
    );
  }
  if ((template as ShiftTemplate).site_id !== body.site_id) {
    return Response.json(
      {
        success: false,
        error: 'תבנית המשמרת אינה שייכת לאתר שנבחר.',
        details: 'shift_template_id must belong to site_id.',
      },
      { status: 400 }
    );
  }

  const scheduleDate = body.date;
  const siteId = body.site_id;
  const shiftTemplateId = body.shift_template_id;
  const typedSite = site as Site;
  const typedTemplate = template as ShiftTemplate;
  const queryStartDate = addDays(scheduleDate, -1);
  const queryEndDate = addDays(scheduleDate, 1);
  const plannedTimes = assignment
    ? { planned_start: assignment.planned_start, planned_end: assignment.planned_end }
    : buildShiftTimestamps(scheduleDate, typedTemplate.start_time, typedTemplate.end_time);

  const [
    { data: employees, error: employeesError },
    { data: dailyAssignments, error: dailyAssignmentsError },
    { data: constraints, error: constraintsError },
  ] = await Promise.all([
    supabaseAdmin
      .from('employees')
      .select('*')
      .eq('is_active', true)
      .eq('organization_id', organizationId),
    supabaseAdmin
      .from('assignments')
      .select('*')
      .gte('date', queryStartDate)
      .lte('date', queryEndDate)
      .eq('organization_id', organizationId),
    supabaseAdmin
      .from('constraints')
      .select('*')
      .eq('date', scheduleDate)
      .eq('organization_id', organizationId),
  ]);
  if (
    employeesError ||
    dailyAssignmentsError ||
    constraintsError
  ) {
    console.error('Failed to load SOS shift data:', {
      employeesError,
      dailyAssignmentsError,
      constraintsError,
    });
    const error = employeesError || dailyAssignmentsError || constraintsError;
    return Response.json(
      { success: false, error: 'לא ניתן לטעון את נתוני המשמרת.', details: error?.message },
      { status: 500 }
    );
  }

  const bounds = getWeekBounds(scheduleDate);
  const { data: weekAssignments, error: weekError } = await supabaseAdmin
    .from('assignments')
    .select('*')
    .gte('date', bounds.start)
    .lte('date', bounds.end)
    .eq('organization_id', organizationId);
  if (weekError) {
    console.error('Failed to load SOS weekly assignments:', weekError);
    return Response.json(
      { success: false, error: 'לא ניתן לחשב שעות שבועיות למועמדים.', details: weekError.message },
      { status: 500 }
    );
  }

  const typedDailyAssignments = (dailyAssignments ?? []) as Assignment[];
  const typedConstraints = (constraints ?? []) as Constraint[];
  const typedWeekAssignments = (weekAssignments ?? []) as Assignment[];
  const shiftCategory = getShiftCategory(typedTemplate.start_time);
  const agendaPolicy = normalizeAgendaPolicy(typedSite.agenda_policy);
  const shiftDurationHours =
    (Date.parse(plannedTimes.planned_end) - Date.parse(plannedTimes.planned_start)) / 3_600_000;
  const candidates = (employees ?? [])
    .filter((employee) => {
      const typedEmployee = employee as Employee;
      if (!typedEmployee.phone || normalizePhone(typedEmployee.phone).length < 9) return false;
      if (
        typedDailyAssignments.some(
          (item) => item.date === scheduleDate && item.employee_id === typedEmployee.id
        )
      ) return false;
      const eligibility = checkEmployeeEligibility(
        typedEmployee,
        typedSite,
        plannedTimes.planned_start,
        plannedTimes.planned_end,
        scheduleDate,
        shiftCategory,
        typedDailyAssignments,
        typedConstraints,
        assignment?.id
      );
      if (!eligibility.eligible) return false;
      const weeklyLimit = Math.min(
        agendaPolicy.maxWeeklyHours,
        typedEmployee.max_weekly_hours ?? 42
      );
      return (
        getWeeklyHours(typedEmployee.id, typedWeekAssignments) + shiftDurationHours <=
        weeklyLimit
      );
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
    message: `משמרת ${typedTemplate.name} באתר ${typedSite.name} בתאריך ${scheduleDate} התפנתה. הראשון שמשיב "אני" משובץ אוטומטית.`,
  }));
  const { data: requestId, error: openError } = await supabaseAdmin.rpc('open_sos_request', {
    p_assignment_id: assignment?.id ?? null,
    p_site_id: siteId,
    p_date: scheduleDate,
    p_shift_template_id: shiftTemplateId,
    p_candidate_employee_ids: uniqueCandidates.map(({ employee }) => employee.id),
    p_candidate_phones: uniqueCandidates.map(({ phone }) => phone),
  });
  if (openError || typeof requestId !== 'string') {
    console.error('Failed to open SOS request:', openError);
    return Response.json(
      { success: false, error: 'לא ניתן לפתוח בקשת בלת״ם למשמרת.', details: openError?.message },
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
