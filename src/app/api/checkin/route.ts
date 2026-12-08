import { supabaseAdmin } from '@/lib/supabase-admin';

type CheckinAction = 'checkin' | 'checkout';

function isValidToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function isValidCoordinate(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLng = radians(lng2 - lng1);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function loadAssignment(token: string) {
  return supabaseAdmin
    .from('assignments')
    .select(
      'id, organization_id, site_id, template_id, employee_id, date, planned_start, planned_end, actual_start_at, actual_end_at, actual_start, actual_end, handover_note, checkin_latitude, checkin_longitude, checkin_distance_meters, checkout_lat, checkout_lng, checkout_latitude, checkout_longitude, checkout_distance_meters'
    )
    .eq('checkin_token', token)
    .not('organization_id', 'is', null)
    .not('employee_id', 'is', null)
    .maybeSingle();
}

export async function GET(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return Response.json({ error: 'שירות ההחתמה אינו מוגדר בשרת.' }, { status: 503 });
  }
  const token = new URL(request.url).searchParams.get('token');
  if (!isValidToken(token)) {
    return Response.json({ error: 'קישור ההחתמה אינו תקין.' }, { status: 400 });
  }

  const { data: assignment, error: assignmentError } = await loadAssignment(token);
  if (assignmentError) {
    console.error('Failed to load check-in assignment:', assignmentError);
    return Response.json({ error: 'לא ניתן לטעון את פרטי המשמרת.' }, { status: 500 });
  }
  if (!assignment?.employee_id) {
    return Response.json({ error: 'המשמרת אינה קיימת או שאינה משויכת לעובד.' }, { status: 404 });
  }

  const [{ data: employee, error: employeeError }, { data: site, error: siteError }, { data: template, error: templateError }] =
    await Promise.all([
      supabaseAdmin
        .from('employees')
        .select('full_name')
        .eq('id', assignment.employee_id)
        .eq('organization_id', assignment.organization_id)
        .maybeSingle(),
      supabaseAdmin
        .from('sites')
        .select('id, name, address, gate_code, alarm_code, procedures, latitude, longitude, geofence_radius_meters')
        .eq('id', assignment.site_id)
        .eq('organization_id', assignment.organization_id)
        .maybeSingle(),
      supabaseAdmin
        .from('shift_templates')
        .select('name')
        .eq('id', assignment.template_id)
        .eq('organization_id', assignment.organization_id)
        .maybeSingle(),
    ]);

  if (employeeError || siteError || templateError) {
    console.error('Failed to load check-in details:', employeeError ?? siteError ?? templateError);
    return Response.json({ error: 'לא ניתן לטעון את פרטי המשמרת.' }, { status: 500 });
  }
  if (!employee || !site) {
    return Response.json({ error: 'פרטי העובד או האתר אינם זמינים.' }, { status: 404 });
  }

  const actualStart = assignment.actual_start_at ?? assignment.actual_start;
  const actualEnd = assignment.actual_end_at ?? assignment.actual_end;
  const siteManualVisible = Boolean(actualStart) && !actualEnd;

  return Response.json({
    assignment: {
      date: assignment.date,
      planned_start: assignment.planned_start,
      planned_end: assignment.planned_end,
      actual_start_at: actualStart,
      actual_end_at: actualEnd,
      handover_note: assignment.handover_note,
      checkin_distance_meters: assignment.checkin_distance_meters,
      checkout_distance_meters: assignment.checkout_distance_meters,
    },
    employee_name: employee.full_name,
    site: {
      id: site.id,
      name: site.name,
      address: site.address,
      gate_code: siteManualVisible ? site.gate_code : null,
      alarm_code: siteManualVisible ? site.alarm_code : null,
      procedures: siteManualVisible ? site.procedures : null,
      latitude: site.latitude,
      longitude: site.longitude,
      geofence_radius_meters: site.geofence_radius_meters ?? 150,
    },
    shift_name: template?.name ?? 'משמרת',
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return Response.json({ error: 'שירות ההחתמה אינו מוגדר בשרת.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }
  if (
    !body ||
    typeof body !== 'object' ||
    !('token' in body) ||
    !isValidToken(body.token) ||
    !('action' in body) ||
    (body.action !== 'checkin' && body.action !== 'checkout') ||
    !('lat' in body) ||
    !isValidCoordinate(body.lat, -90, 90) ||
    !('lng' in body) ||
    !isValidCoordinate(body.lng, -180, 180) ||
    ('handover_note' in body &&
      body.handover_note !== null &&
      (typeof body.handover_note !== 'string' || body.handover_note.length > 5000))
  ) {
    return Response.json({ error: 'נתוני ההחתמה אינם תקינים.' }, { status: 400 });
  }

  const { token, action, lat, lng, handover_note } = body as {
    token: string;
    action: CheckinAction;
    lat: number;
    lng: number;
    handover_note?: string | null;
  };
  const { data: assignment, error: assignmentError } = await loadAssignment(token);
  if (assignmentError) {
    console.error('Failed to load check-in assignment:', assignmentError);
    return Response.json({ error: 'לא ניתן לטעון את פרטי המשמרת.' }, { status: 500 });
  }
  if (!assignment) {
    return Response.json({ error: 'המשמרת אינה קיימת או שאינה משויכת לעובד.' }, { status: 404 });
  }

  const actualStart = assignment.actual_start_at ?? assignment.actual_start;
  const actualEnd = assignment.actual_end_at ?? assignment.actual_end;
  if (action === 'checkin' && actualStart) {
    return Response.json({ error: 'כבר קיימת החתמת כניסה למשמרת.' }, { status: 409 });
  }
  if (action === 'checkout' && !actualStart) {
    return Response.json({ error: 'יש להחתים כניסה לפני החתמת יציאה.' }, { status: 409 });
  }
  if (action === 'checkout' && actualEnd) {
    return Response.json({ error: 'כבר קיימת החתמת יציאה למשמרת.' }, { status: 409 });
  }

  const { data: site, error: siteError } = await supabaseAdmin
    .from('sites')
    .select('latitude, longitude, geofence_radius_meters')
    .eq('id', assignment.site_id)
    .eq('organization_id', assignment.organization_id)
    .maybeSingle();
  if (siteError) {
    console.error('Failed to load check-in site:', siteError);
    return Response.json({ error: 'לא ניתן לאמת את מיקום האתר.' }, { status: 500 });
  }
  if (!site) return Response.json({ error: 'האתר אינו זמין.' }, { status: 404 });

  const hasSiteLocation =
    typeof site.latitude === 'number' &&
    Number.isFinite(site.latitude) &&
    typeof site.longitude === 'number' &&
    Number.isFinite(site.longitude);
  if (!hasSiteLocation) {
    return Response.json({ error: 'לאתר לא הוגדר מיקום GPS' }, { status: 409 });
  }

  const nowMs = Date.now();
  const plannedStartMs = Date.parse(assignment.planned_start);
  const plannedEndMs = Date.parse(assignment.planned_end);
  if (!Number.isFinite(plannedStartMs) || !Number.isFinite(plannedEndMs)) {
    console.error('Assignment has invalid planned check-in times:', assignment.id);
    return Response.json({ error: 'לא ניתן לאמת את חלון ההחתמה.' }, { status: 500 });
  }
  if (
    action === 'checkin' &&
    (nowMs < plannedStartMs - 30 * 60_000 || nowMs > plannedEndMs)
  ) {
    return Response.json(
      { error: 'ניתן להחתים כניסה רק החל מ-30 דקות לפני תחילת המשמרת ועד לסיומה.' },
      { status: 403 }
    );
  }
  if (action === 'checkout' && nowMs > plannedEndMs + 4 * 60 * 60_000) {
    return Response.json(
      { error: 'חלון ההחתמה נסגר, פנה לאישור מנהל' },
      { status: 403 }
    );
  }

  const distance = distanceMeters(lat, lng, site.latitude, site.longitude);
  const radius =
    typeof site.geofence_radius_meters === 'number' && site.geofence_radius_meters > 0
      ? site.geofence_radius_meters
      : 150;
  if (distance !== null && distance > radius) {
    return Response.json(
      {
        error: `אתה מחוץ לטווח המותר. המרחק מהאתר: ${Math.round(distance)} מטר (טווח מותר: ${radius} מטר).`,
        distance_meters: Math.round(distance),
        radius_meters: radius,
      },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  const update =
    action === 'checkin'
      ? {
          actual_start_at: now,
          actual_start: now,
          checkin_latitude: lat,
          checkin_longitude: lng,
          checkin_distance_meters: Math.round(distance),
        }
      : {
          actual_end_at: now,
          actual_end: now,
          checkout_lat: lat,
          checkout_lng: lng,
          checkout_latitude: lat,
          checkout_longitude: lng,
          checkout_distance_meters: Math.round(distance),
          handover_note: handover_note?.trim() || null,
        };
  let updatedId: string | null = null;
  let updateError: { message: string } | null = null;
  if (action === 'checkin') {
    const result = await supabaseAdmin
      .from('assignments')
      .update(update)
      .eq('checkin_token', token)
      .eq('organization_id', assignment.organization_id)
      .not('employee_id', 'is', null)
      .is('actual_start_at', null)
      .is('actual_start', null)
      .select('id')
      .maybeSingle();
    updatedId = result.data?.id ?? null;
    updateError = result.error;
  } else {
    const result = await supabaseAdmin
      .from('assignments')
      .update(update)
      .eq('checkin_token', token)
      .eq('organization_id', assignment.organization_id)
      .not('employee_id', 'is', null)
      .or('actual_start_at.not.is.null,actual_start.not.is.null')
      .is('actual_end_at', null)
      .is('actual_end', null)
      .select('id')
      .maybeSingle();
    updatedId = result.data?.id ?? null;
    updateError = result.error;
  }
  if (updateError) {
    console.error('Failed to save GPS check-in:', updateError);
    return Response.json({ error: 'שמירת ההחתמה נכשלה.' }, { status: 500 });
  }
  if (!updatedId) {
    return Response.json({ error: 'המשמרת כבר עודכנה. רענן את העמוד ובדוק את הסטטוס.' }, { status: 409 });
  }

  return Response.json({
    success: true,
    action,
    timestamp: now,
    distance_meters: Math.round(distance),
  });
}
