import { supabaseAdmin } from '@/lib/supabase-admin';

interface OnboardingEmployee {
  full_name: string;
  phone: string;
  hourly_rate: number;
}

interface OnboardingInput {
  companyName: string;
  site: {
    name: string;
    address: string;
    geofenceRadiusMeters: number;
    latitude: number | null;
    longitude: number | null;
  };
  employees: OnboardingEmployee[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('972') ? `0${digits.slice(3)}` : digits;
}

function readInput(value: unknown): OnboardingInput | string {
  if (!isRecord(value) || !isRecord(value.site) || !Array.isArray(value.employees)) {
    return 'יש לשלוח פרטי עסק, אתר ורשימת עובדים תקינים.';
  }

  const { companyName } = value;
  const { name, address, geofenceRadiusMeters, latitude, longitude } = value.site;
  if (
    typeof companyName !== 'string' ||
    !companyName.trim() ||
    companyName.trim().length > 200 ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 200 ||
    typeof address !== 'string' ||
    !address.trim() ||
    address.trim().length > 500 ||
    typeof geofenceRadiusMeters !== 'number' ||
    !Number.isInteger(geofenceRadiusMeters) ||
    geofenceRadiusMeters < 1 ||
    geofenceRadiusMeters > 50_000
  ) {
    return 'יש להזין שם עסק, שם אתר, כתובת ורדיוס GPS תקינים.';
  }
  if (
    (latitude === null) !== (longitude === null) ||
    (latitude !== null &&
      (typeof latitude !== 'number' ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90)) ||
    (longitude !== null &&
      (typeof longitude !== 'number' ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180))
  ) {
    return 'יש להזין קווי רוחב ואורך תקינים, או להשאיר את שניהם ריקים.';
  }
  if (value.employees.length < 1 || value.employees.length > 200) {
    return 'יש לייבא בין עובד אחד ל-200 עובדים.';
  }

  const employees: OnboardingEmployee[] = [];
  const phoneKeys = new Set<string>();
  for (const employee of value.employees) {
    if (
      !isRecord(employee) ||
      typeof employee.full_name !== 'string' ||
      !employee.full_name.trim() ||
      employee.full_name.trim().length > 200 ||
      typeof employee.phone !== 'string' ||
      employee.phone.trim().length > 40 ||
      normalizePhone(employee.phone).length < 9 ||
      normalizePhone(employee.phone).length > 15 ||
      typeof employee.hourly_rate !== 'number' ||
      !Number.isFinite(employee.hourly_rate) ||
      employee.hourly_rate < 0 ||
      employee.hourly_rate > 100_000
    ) {
      return 'נמצאו פרטי עובד לא תקינים. בדקו שם, טלפון ושכר שעתי.';
    }

    const phoneKey = normalizePhone(employee.phone);
    if (phoneKeys.has(phoneKey)) return 'נמצאו מספרי טלפון כפולים ברשימת העובדים.';
    phoneKeys.add(phoneKey);
    employees.push({
      full_name: employee.full_name.trim(),
      phone: employee.phone.trim(),
      hourly_rate: employee.hourly_rate,
    });
  }

  return {
    companyName: companyName.trim(),
    site: {
      name: name.trim(),
      address: address.trim(),
      geofenceRadiusMeters,
      latitude: latitude === null ? null : Number(latitude),
      longitude: longitude === null ? null : Number(longitude),
    },
    employees,
  };
}

export async function POST(request: Request) {
  const accessToken = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return Response.json({ success: false, error: 'נדרשת התחברות להשלמת ההקמה.' }, { status: 401 });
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
    return Response.json({ success: false, error: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }
  const input = readInput(body);
  if (typeof input === 'string') {
    return Response.json({ success: false, error: input }, { status: 400 });
  }

  const webhookUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return Response.json(
      { success: false, error: 'שירות שליחת WhatsApp אינו מוגדר. ההקמה לא נשמרה.' },
      { status: 503 }
    );
  }

  const { data: organizationId, error: organizationError } = await supabaseAdmin.rpc(
    'get_or_create_organization',
    { p_user_id: authData.user.id, p_name: input.companyName }
  );
  if (organizationError || typeof organizationId !== 'string') {
    console.error('Failed to create or load onboarding organization:', organizationError);
    return Response.json({ success: false, error: 'יצירת הארגון נכשלה.' }, { status: 500 });
  }

  const { error: profileError } = await supabaseAdmin.from('organization_profiles').upsert({
    user_id: authData.user.id,
    company_name: input.companyName,
  });
  if (profileError) {
    console.error('Failed to save onboarding organization profile:', profileError);
    return Response.json({ success: false, error: 'שמירת פרטי העסק נכשלה.' }, { status: 500 });
  }

  const { data: site, error: siteError } = await supabaseAdmin
    .from('sites')
    .insert({
      organization_id: organizationId,
      name: input.site.name,
      client_name: input.companyName,
      address: input.site.address,
      latitude: input.site.latitude,
      longitude: input.site.longitude,
      geofence_radius_meters: input.site.geofenceRadiusMeters,
      required_certifications: [],
      required_certs: [],
      is_active: true,
    })
    .select('id')
    .single();
  if (siteError || !site) {
    console.error('Failed to create onboarding site:', siteError);
    return Response.json({ success: false, error: 'שמירת האתר הראשון נכשלה.' }, { status: 500 });
  }

  const { data: employees, error: employeesError } = await supabaseAdmin
    .from('employees')
    .insert(
      input.employees.map((employee) => ({
        organization_id: organizationId,
        full_name: employee.full_name,
        phone: employee.phone,
        hourly_rate: employee.hourly_rate,
        max_weekly_hours: 45,
        certifications: [],
        cert_expiry_date: null,
        blocked_site_ids: [],
        certified_site_ids: [],
        is_veteran: false,
        is_active: true,
      }))
    )
    .select('id, full_name, phone');
  if (employeesError || !employees) {
    console.error('Failed to import onboarding employees:', employeesError);
    const { error: rollbackError } = await supabaseAdmin
      .from('sites')
      .delete()
      .eq('id', site.id)
      .eq('organization_id', organizationId);
    if (rollbackError) {
      console.error('Failed to remove onboarding site after employee import failed:', rollbackError);
    }
    return Response.json(
      {
        success: false,
        error: rollbackError
          ? 'שמירת העובדים נכשלה והאתר נוצר חלקית. פנו לתמיכה לפני ניסיון נוסף.'
          : 'שמירת העובדים נכשלה; האתר החדש הוסר, וניתן לנסות שוב.',
      },
      { status: 500 }
    );
  }

  const messages = employees.map((employee) => ({
    phone: employee.phone,
    full_name: employee.full_name,
    message: `היי ${employee.full_name}, ברוך הבא ל-ShiftFlow של ${input.companyName}! מעכשיו שולחים כאן אילוצי משמרות ומקבלים את הסידור השבועי. שלח לי כאן כבר עכשיו מתי לא נוח לך לעבוד השבוע.`,
  }));
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
  } catch (error) {
    console.error('Onboarding data was saved but WhatsApp invitations failed:', error);
    return Response.json(
      {
        success: false,
        saved: true,
        siteId: site.id,
        employeeCount: employees.length,
        error: 'ההקמה נשמרה, אך שליחת הודעות הפתיחה ב-WhatsApp נכשלה.',
      },
      { status: 502 }
    );
  }

  return Response.json({
    success: true,
    saved: true,
    siteId: site.id,
    employeeCount: employees.length,
    invited: messages.length,
  });
}
