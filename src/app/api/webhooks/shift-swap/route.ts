import { supabaseAdmin } from '@/lib/supabase-admin';
import {
  checkEmployeeEligibility,
  getShiftCategory,
  getWeeklyHours,
  type Assignment,
  type Constraint,
  type Employee,
  type ShiftTemplate,
  type Site,
} from '@/lib/scheduler';

type SwapEmployee = Omit<Employee, 'phone'> & {
  phone: string | null;
  organization_id: string;
};
type SwapAssignment = Assignment & {
  organization_id: string;
  swap_status: string | null;
  actual_start_at: string | null;
};

interface SwapMessage {
  phone: string;
  full_name: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function phoneSuffix(phone: string): string {
  return normalizePhone(phone).slice(-9);
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function formatShiftDate(date: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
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
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function findActiveEmployee(phone: string, organizationId?: string): Promise<{
  employee: SwapEmployee | null;
  error: unknown;
  ambiguous: boolean;
}> {
  const suffix = phoneSuffix(phone);
  let query = supabaseAdmin
    .from('employees')
    .select('*')
    .eq('is_active', true)
    .not('organization_id', 'is', null);
  if (organizationId) query = query.eq('organization_id', organizationId);
  const { data, error } = await query;
  if (error) return { employee: null, error, ambiguous: false };
  const employees = ((data ?? []) as SwapEmployee[]).filter(
    (candidate) =>
      typeof candidate.phone === 'string' &&
      phoneSuffix(candidate.phone) === suffix
  );
  if (employees.length > 1) return { employee: null, error: null, ambiguous: true };
  return { employee: employees[0] ?? null, error: null, ambiguous: false };
}

async function loadSwapContext(assignment: SwapAssignment): Promise<{
  employees: SwapEmployee[];
  site: Site | null;
  template: ShiftTemplate | null;
  assignments: Assignment[];
  constraints: Constraint[];
  error: unknown;
}> {
  const bounds = getWeekBounds(assignment.date);
  const [employeeResult, siteResult, templateResult, assignmentResult, constraintResult] =
    await Promise.all([
      supabaseAdmin
        .from('employees')
        .select('*')
        .eq('organization_id', assignment.organization_id),
      supabaseAdmin
        .from('sites')
        .select('*')
        .eq('id', assignment.site_id)
        .eq('organization_id', assignment.organization_id)
        .maybeSingle(),
      supabaseAdmin
        .from('shift_templates')
        .select('*')
        .eq('id', assignment.template_id)
        .eq('organization_id', assignment.organization_id)
        .maybeSingle(),
      supabaseAdmin
        .from('assignments')
        .select('*')
        .gte('date', addDays(bounds.start, -1))
        .lte('date', addDays(bounds.end, 1))
        .eq('organization_id', assignment.organization_id),
      supabaseAdmin
        .from('constraints')
        .select('*')
        .gte('date', bounds.start)
        .lte('date', bounds.end)
        .eq('organization_id', assignment.organization_id),
    ]);
  const error =
    employeeResult.error ||
    siteResult.error ||
    templateResult.error ||
    assignmentResult.error ||
    constraintResult.error;
  if (error) {
    return {
      employees: [],
      site: null,
      template: null,
      assignments: [],
      constraints: [],
      error,
    };
  }
  if (!siteResult.data || !templateResult.data) {
    return {
      employees: [],
      site: null,
      template: null,
      assignments: [],
      constraints: [],
      error: new Error('פרטי האתר או תבנית המשמרת חסרים.'),
    };
  }
  return {
    employees: (employeeResult.data ?? []) as SwapEmployee[],
    site: siteResult.data as Site,
    template: templateResult.data as ShiftTemplate,
    assignments: (assignmentResult.data ?? []) as Assignment[],
    constraints: (constraintResult.data ?? []) as Constraint[],
    error: null,
  };
}

function findEligibleCandidates(
  requesterId: string,
  assignment: SwapAssignment,
  employees: SwapEmployee[],
  site: Site,
  template: ShiftTemplate,
  assignments: Assignment[],
  constraints: Constraint[]
): { employee: SwapEmployee; phone: string; weeklyHours: number }[] {
  const bounds = getWeekBounds(assignment.date);
  const weekAssignments = assignments.filter(
    (candidate) => candidate.date >= bounds.start && candidate.date <= bounds.end
  );
  const category = getShiftCategory(template.start_time);
  const shiftDuration =
    (Date.parse(assignment.planned_end) - Date.parse(assignment.planned_start)) / 3_600_000;

  return employees
    .filter((employee) => employee.id !== requesterId && employee.is_active)
    .flatMap((employee) => {
      const phone = employee.phone?.trim();
      if (!phone || phoneSuffix(phone).length < 9) return [];

      const typedEmployee: Employee = { ...employee, phone };
      const eligibility = checkEmployeeEligibility(
        typedEmployee,
        site,
        assignment.planned_start,
        assignment.planned_end,
        assignment.date,
        category,
        assignments,
        constraints,
        assignment.id
      );
      const weeklyHours = getWeeklyHours(employee.id, weekAssignments);
      if (
        !eligibility.eligible ||
        !Number.isFinite(shiftDuration) ||
        shiftDuration <= 0 ||
        weeklyHours + shiftDuration > employee.max_weekly_hours
      ) {
        return [];
      }
      return [{ employee, phone, weeklyHours }];
    })
    .sort(
      (a, b) =>
        a.weeklyHours - b.weeklyHours ||
        a.employee.full_name.localeCompare(b.employee.full_name, 'he') ||
        a.employee.id.localeCompare(b.employee.id)
    )
    .filter(
      (candidate, index, candidates) =>
        candidates.findIndex((other) => phoneSuffix(other.phone) === phoneSuffix(candidate.phone)) ===
        index
    )
    .slice(0, 5);
}

async function setOfferStatuses(
  assignmentId: string,
  acceptedOfferId: string,
  acceptedEmployeeId: string,
  organizationId: string
): Promise<{ error: unknown }> {
  const expireResult = await supabaseAdmin
    .from('shift_swap_offers')
    .update({ status: 'EXPIRED' })
    .eq('assignment_id', assignmentId)
    .eq('organization_id', organizationId)
    .eq('status', 'PENDING')
    .neq('offered_to_employee_id', acceptedEmployeeId);

  const acceptResult = await supabaseAdmin
    .from('shift_swap_offers')
    .update({ status: 'ACCEPTED' })
    .eq('id', acceptedOfferId)
    .eq('organization_id', organizationId)
    .eq('status', 'PENDING')
    .select('id')
    .maybeSingle();
  if (expireResult.error || acceptResult.error || !acceptResult.data) {
    return {
      error:
        expireResult.error ??
        acceptResult.error ??
        new Error('הצעת ההחלפה לא עודכנה ל-ACCEPTED.'),
    };
  }
  return { error: null };
}

async function handleRequest(
  employee: SwapEmployee,
  outboundUrl: string
) {
  const now = new Date();
  const { data: assignmentData, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select('*')
    .eq('employee_id', employee.id)
    .eq('organization_id', employee.organization_id)
    .eq('status', 'PUBLISHED')
    .gte('planned_start', now.toISOString())
    .lte('planned_start', new Date(now.getTime() + 48 * 60 * 60_000).toISOString())
    .is('actual_start_at', null)
    .is('actual_start', null)
    .order('planned_start', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (assignmentError) {
    console.error('Failed to find next shift for swap request:', assignmentError);
    return Response.json({ success: false, reply: 'לא ניתן למצוא את המשמרת להחלפה כרגע.' }, { status: 500 });
  }
  if (!assignmentData) {
    return Response.json({ success: false, reply: 'לא נמצאה משמרת שפורסמה ב-48 השעות הקרובות.' }, { status: 404 });
  }

  const assignment = assignmentData as SwapAssignment;
  if (assignment.swap_status && assignment.swap_status !== 'NONE') {
    return Response.json({ success: false, reply: 'כבר קיימת בקשת החלפה למשמרת הזו.' }, { status: 409 });
  }

  const context = await loadSwapContext(assignment);
  if (context.error || !context.site || !context.template) {
    console.error('Failed to load swap candidate data:', context.error);
    return Response.json({ success: false, reply: 'לא ניתן לבדוק עובדים כשירים להחלפה.' }, { status: 500 });
  }

  const candidates = findEligibleCandidates(
    employee.id,
    assignment,
    context.employees,
    context.site,
    context.template,
    context.assignments,
    context.constraints
  );
  if (candidates.length === 0) {
    return Response.json({ success: false, reply: 'לא נמצאו עובדים כשירים ופנויים למשמרת הזו.' }, { status: 409 });
  }

  const { data: requestedAssignment, error: requestError } = await supabaseAdmin
    .from('assignments')
    .update({ swap_status: 'REQUESTED' })
    .eq('id', assignment.id)
    .eq('employee_id', employee.id)
    .eq('organization_id', employee.organization_id)
    .eq('status', 'PUBLISHED')
    .or('swap_status.eq.NONE,swap_status.is.null')
    .gt('planned_start', now.toISOString())
    .is('actual_start_at', null)
    .is('actual_start', null)
    .select('id')
    .maybeSingle();
  if (requestError) {
    console.error('Failed to mark shift as requested for swap:', requestError);
    return Response.json({ success: false, reply: 'לא ניתן לפתוח בקשת החלפה.' }, { status: 500 });
  }
  if (!requestedAssignment) {
    return Response.json({ success: false, reply: 'המשמרת כבר עודכנה או שבקשת ההחלפה כבר נפתחה.' }, { status: 409 });
  }

  const createdAt = new Date().toISOString();
  const { error: offersError } = await supabaseAdmin
    .from('shift_swap_offers')
    .upsert(
      candidates.map(({ employee: candidate }) => ({
        assignment_id: assignment.id,
        organization_id: employee.organization_id,
        offered_to_employee_id: candidate.id,
        status: 'PENDING',
        created_at: createdAt,
      })),
      { onConflict: 'assignment_id,offered_to_employee_id' }
    );
  if (offersError) {
    console.error('Failed to create swap offers:', offersError);
    const { error: rollbackError } = await supabaseAdmin
      .from('assignments')
      .update({ swap_status: 'NONE' })
      .eq('id', assignment.id)
      .eq('organization_id', employee.organization_id)
      .eq('swap_status', 'REQUESTED');
    if (rollbackError) console.error('Failed to roll back swap request:', rollbackError);
    return Response.json({ success: false, reply: 'לא ניתן ליצור הצעות החלפה.' }, { status: 500 });
  }

  const messages: SwapMessage[] = candidates.map(({ employee: candidate, phone }) => ({
    phone,
    full_name: candidate.full_name,
    message: `התפנתה משמרת ב-${context.site?.name} בתאריך ${formatShiftDate(
      assignment.date
    )} בשעות ${formatShiftTime(assignment.planned_start)}–${formatShiftTime(
      assignment.planned_end
    )}. מעוניין לתפוס אותה? השב 1`,
  }));
  try {
    const response = await fetch(outboundUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Failed to send shift swap offers:', error);
    const { error: expireError } = await supabaseAdmin
      .from('shift_swap_offers')
      .update({ status: 'EXPIRED' })
      .eq('assignment_id', assignment.id)
      .eq('organization_id', employee.organization_id)
      .eq('status', 'PENDING');
    if (expireError) console.error('Failed to expire undelivered shift swap offers:', expireError);
    const { error: rollbackError } = await supabaseAdmin
      .from('assignments')
      .update({ swap_status: 'NONE' })
      .eq('id', assignment.id)
      .eq('organization_id', employee.organization_id)
      .eq('swap_status', 'REQUESTED');
    if (rollbackError) console.error('Failed to roll back failed shift swap request:', rollbackError);
    return Response.json({ success: false, reply: 'שליחת הצעות ההחלפה נכשלה.' }, { status: 502 });
  }

  return Response.json({
    success: true,
    reply: `בקשת ההחלפה נשלחה ל-${messages.length} עובדים כשירים.`,
    count: messages.length,
  });
}

async function handleAccept(
  employee: SwapEmployee,
  outboundUrl: string
) {
  const { data: offer, error: offerError } = await supabaseAdmin
    .from('shift_swap_offers')
    .select('id, assignment_id, created_at')
    .eq('offered_to_employee_id', employee.id)
    .eq('organization_id', employee.organization_id)
    .eq('status', 'PENDING')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (offerError) {
    console.error('Failed to find pending shift swap offer:', offerError);
    return Response.json({ success: false, reply: 'לא ניתן לבדוק הצעת החלפה כרגע.' }, { status: 500 });
  }
  if (!offer) {
    return Response.json({ success: false, reply: 'לא נמצאה עבורך הצעת החלפה פעילה.' }, { status: 404 });
  }

  const { data: assignmentData, error: assignmentError } = await supabaseAdmin
    .from('assignments')
    .select('*')
    .eq('id', offer.assignment_id)
    .eq('organization_id', employee.organization_id)
    .maybeSingle();
  if (assignmentError) {
    console.error('Failed to load assignment for swap acceptance:', assignmentError);
    return Response.json({ success: false, reply: 'לא ניתן לטעון את פרטי המשמרת.' }, { status: 500 });
  }
  if (!assignmentData) {
    return Response.json({ success: false, reply: 'המשמרת להצעה אינה קיימת.' }, { status: 404 });
  }

  const assignment = assignmentData as SwapAssignment;
  const now = new Date();
  if (
    assignment.swap_status !== 'REQUESTED' ||
    assignment.status !== 'PUBLISHED' ||
    !assignment.employee_id ||
    assignment.employee_id === employee.id ||
    Date.parse(assignment.planned_start) <= now.getTime() ||
    assignment.actual_start_at ||
    assignment.actual_start
  ) {
    const { error: expireError } = await supabaseAdmin
      .from('shift_swap_offers')
      .update({ status: 'EXPIRED' })
      .eq('id', offer.id)
      .eq('organization_id', employee.organization_id)
      .eq('status', 'PENDING');
    if (expireError) {
      console.error('Failed to expire stale shift swap offer:', expireError);
      return Response.json({ success: false, reply: 'ההצעה אינה פעילה ולא ניתן לעדכן אותה.' }, { status: 500 });
    }
    return Response.json({ success: false, reply: 'הצעת ההחלפה כבר אינה פעילה.' }, { status: 409 });
  }

  const context = await loadSwapContext(assignment);
  if (context.error || !context.site || !context.template) {
    console.error('Failed to load swap acceptance eligibility data:', context.error);
    return Response.json({ success: false, reply: 'לא ניתן לבדוק את כשירותך למשמרת.' }, { status: 500 });
  }
  const currentEmployee = context.employees.find((candidate) => candidate.id === employee.id);
  const oldEmployee = context.employees.find((candidate) => candidate.id === assignment.employee_id);
  if (!currentEmployee || !oldEmployee?.phone?.trim()) {
    return Response.json({ success: false, reply: 'פרטי העובד המוחלף אינם זמינים.' }, { status: 422 });
  }

  const bounds = getWeekBounds(assignment.date);
  const weekAssignments = context.assignments.filter(
    (candidate) => candidate.date >= bounds.start && candidate.date <= bounds.end
  );
  const duration =
    (Date.parse(assignment.planned_end) - Date.parse(assignment.planned_start)) / 3_600_000;
  const eligibility = checkEmployeeEligibility(
    { ...currentEmployee, phone: currentEmployee.phone ?? '' },
    context.site,
    assignment.planned_start,
    assignment.planned_end,
    assignment.date,
    getShiftCategory(context.template.start_time),
    context.assignments,
    context.constraints,
    assignment.id
  );
  if (
    !eligibility.eligible ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    getWeeklyHours(employee.id, weekAssignments) + duration > currentEmployee.max_weekly_hours
  ) {
    const { error: expireError } = await supabaseAdmin
      .from('shift_swap_offers')
      .update({ status: 'EXPIRED' })
      .eq('id', offer.id)
      .eq('organization_id', employee.organization_id)
      .eq('status', 'PENDING');
    if (expireError) {
      console.error('Failed to expire now-ineligible swap offer:', expireError);
      return Response.json({ success: false, reply: 'ההצעה אינה זמינה והעדכון נכשל.' }, { status: 500 });
    }
    return Response.json({ success: false, reply: 'אינך זמין/כשיר עוד למשמרת הזו.' }, { status: 409 });
  }

  const { data: oldEmployeeData, error: oldEmployeeError } = await supabaseAdmin
    .from('employees')
    .select('full_name, phone')
    .eq('id', assignment.employee_id)
    .eq('organization_id', employee.organization_id)
    .maybeSingle();
  if (oldEmployeeError) {
    console.error('Failed to load original employee for swap confirmation:', oldEmployeeError);
    return Response.json({ success: false, reply: 'לא ניתן לטעון את פרטי העובד המוחלף.' }, { status: 500 });
  }
  if (!oldEmployeeData?.phone?.trim()) {
    return Response.json({ success: false, reply: 'לעובד המוחלף חסר מספר טלפון מעודכן.' }, { status: 422 });
  }

  const { data: updatedAssignment, error: updateError } = await supabaseAdmin
    .from('assignments')
    .update({ employee_id: employee.id, swap_status: 'FILLED' })
    .eq('id', assignment.id)
    .eq('organization_id', employee.organization_id)
    .eq('employee_id', assignment.employee_id)
    .eq('status', 'PUBLISHED')
    .eq('swap_status', 'REQUESTED')
    .gt('planned_start', now.toISOString())
    .is('actual_start_at', null)
    .is('actual_start', null)
    .select('id')
    .maybeSingle();
  if (updateError) {
    console.error('Atomic shift swap update failed:', updateError);
    return Response.json({ success: false, reply: 'עדכון ההחלפה נכשל.' }, { status: 500 });
  }
  if (!updatedAssignment) {
    return Response.json({ success: false, reply: 'המשמרת כבר התחילה או שבקשת ההחלפה אינה פעילה.' }, { status: 409 });
  }

  const { error: offersUpdateError } = await setOfferStatuses(
    assignment.id,
    offer.id,
    employee.id,
    employee.organization_id
  );
  if (offersUpdateError) {
    console.error('Failed to update statuses for completed shift swap offers:', offersUpdateError);
  }

  const shiftDetails = `${context.site.name} בתאריך ${formatShiftDate(
    assignment.date
  )} בשעות ${formatShiftTime(assignment.planned_start)}–${formatShiftTime(
    assignment.planned_end
  )}`;
  const messages: SwapMessage[] = [
    {
      phone: employee.phone?.trim() ?? '',
      full_name: employee.full_name,
      message: `ההחלפה אושרה. המשמרת ב-${shiftDetails} הועברה אליך.`,
    },
    {
      phone: oldEmployeeData.phone.trim(),
      full_name: oldEmployeeData.full_name,
      message: `ההחלפה אושרה. ${employee.full_name} יחליף אותך במשמרת ב-${shiftDetails}.`,
    },
  ];

  try {
    const response = await fetch(outboundUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Shift swap completed but confirmation messages failed:', error);
    return Response.json(
      { success: false, reply: 'ההחלפה הושלמה, אך שליחת הודעות האישור נכשלה.' },
      { status: 502 }
    );
  }

  if (offersUpdateError) {
    return Response.json(
      { success: false, reply: 'ההחלפה הושלמה והודעות נשלחו, אך עדכון יתר ההצעות נכשל.' },
      { status: 500 }
    );
  }
  return Response.json({ success: true, reply: 'ההחלפה אושרה והודעות נשלחו לשני העובדים.' });
}

export async function POST(request: Request) {
  const webhookSecret = process.env.WEBHOOK_SECRET;
  if (!webhookSecret || request.headers.get('x-webhook-secret') !== webhookSecret) {
    return Response.json({ success: false, reply: 'הבקשה אינה מורשית.' }, { status: 401 });
  }

  const outboundUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (!outboundUrl) {
    return Response.json({ success: false, reply: 'שירות שליחת WhatsApp אינו מוגדר.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, reply: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }
  if (
    !isRecord(body) ||
    (body.action !== 'REQUEST' && body.action !== 'ACCEPT') ||
    typeof body.phone !== 'string' ||
    phoneSuffix(body.phone).length < 9 ||
    (body.organization_id !== undefined && !isUuid(body.organization_id))
  ) {
    return Response.json(
      { success: false, reply: 'יש לשלוח action תקין ומספר טלפון של עובד.' },
      { status: 400 }
    );
  }

  const { employee, error: employeeError, ambiguous } = await findActiveEmployee(
    body.phone,
    typeof body.organization_id === 'string' ? body.organization_id : undefined
  );
  if (employeeError) {
    console.error('Failed to find employee for shift swap webhook:', employeeError);
    return Response.json({ success: false, reply: 'לא ניתן לזהות את העובד כרגע.' }, { status: 500 });
  }
  if (ambiguous) {
    return Response.json(
      { success: false, reply: 'המספר משויך ליותר מארגון אחד. יש לציין organization_id בבקשה.' },
      { status: 409 }
    );
  }
  if (!employee) {
    return Response.json({ success: false, reply: 'מספר הטלפון לא משויך לעובד פעיל.' }, { status: 404 });
  }

  if (body.action === 'REQUEST') {
    return handleRequest(employee, outboundUrl);
  }

  const incomingText =
    typeof body.text === 'string'
      ? body.text
      : typeof body.message === 'string'
        ? body.message
        : '';
  if (
    incomingText &&
    !/^(?:1|מאשר|מאשרת|מאשרים)[.! ]*$/u.test(incomingText.trim())
  ) {
    return Response.json({ success: false, reply: 'כדי לאשר החלפה יש להשיב 1 או „מאשר”.' }, { status: 400 });
  }
  return handleAccept(employee, outboundUrl);
}
