import { after } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';

interface OnboardingEmployee {
  full_name: string;
  phone: string;
  hourly_rate: number;
}

interface LegacyEmployee {
  id: string;
  phone: string | null;
  owner_id: string | null;
  full_name: string;
  hourly_rate: number;
  max_weekly_hours: number;
  is_active: boolean;
}

interface StoredEmployee {
  id: string;
  full_name: string;
  phone: string;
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

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return fallback;
}

function isMissingColumn(error: unknown): boolean {
  return (
    isRecord(error) &&
    (error.code === '42703' || error.code === 'PGRST204')
  );
}

function queueWhatsAppInvitations(
  webhookUrl: string,
  organizationId: string,
  companyName: string,
  messages: StoredEmployee[]
) {
  const outboundMessages = messages.map((employee) => ({
    phone: employee.phone,
    full_name: employee.full_name,
    message: `היי ${employee.full_name}, ברוך הבא ל-ShiftFlow של ${companyName}! מעכשיו שולחים כאן אילוצי משמרות ומקבלים את הסידור השבועי. שלח לי כאן כבר עכשיו מתי לא נוח לך לעבוד השבוע.`,
  }));
  const batches = Array.from({ length: Math.ceil(outboundMessages.length / 50) }, (_, index) =>
    outboundMessages.slice(index * 50, (index + 1) * 50)
  );

  after(async () => {
    await Promise.allSettled(
      batches.map(async (batch, index) => {
        try {
          const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(batch),
            signal: AbortSignal.timeout(15_000),
          });
          if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
        } catch (error) {
          console.error('Failed to send onboarding WhatsApp invitations:', {
            organizationId,
            batch: index + 1,
            error,
          });
          throw error;
        }
      })
    );
  });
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
  try {
    const accessToken = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) {
      return Response.json({ error: 'נדרשת התחברות להשלמת ההקמה.' }, { status: 401 });
    }

    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
    if (authError || !authData.user) {
      if (authError) console.error('Failed to authenticate onboarding request:', authError);
      return Response.json(
        { error: authError?.message ?? 'ההתחברות אינה תקפה. התחבר מחדש.' },
        { status: 401 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch (error) {
      return Response.json(
        { error: getErrorMessage(error, 'גוף הבקשה חייב להיות JSON תקין.') },
        { status: 400 }
      );
    }
    const input = readInput(body);
    if (typeof input === 'string') {
      return Response.json({ error: input }, { status: 400 });
    }

    const legacyEmployees: LegacyEmployee[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabaseAdmin
        .from('employees')
        .select('id, phone, owner_id, full_name, hourly_rate, max_weekly_hours, is_active')
        .is('organization_id', null)
        .not('phone', 'is', null)
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) {
        console.error('Failed to load legacy employees for onboarding:', error);
        return Response.json({ error: error.message }, { status: 500 });
      }

      const page = (data ?? []) as LegacyEmployee[];
      legacyEmployees.push(...page);
      if (page.length < pageSize) break;
    }

    const legacyByPhone = new Map<string, LegacyEmployee[]>();
    for (const employee of legacyEmployees) {
      if (!employee.phone) continue;
      const normalizedPhone = normalizePhone(employee.phone);
      const matches = legacyByPhone.get(normalizedPhone) ?? [];
      matches.push(employee);
      legacyByPhone.set(normalizedPhone, matches);
    }

    const legacyAssignments: { input: OnboardingEmployee; existing: LegacyEmployee }[] = [];
    const newEmployees: OnboardingEmployee[] = [];
    for (const employee of input.employees) {
      const matches = legacyByPhone.get(normalizePhone(employee.phone)) ?? [];
      if (matches.length > 1) {
        return Response.json(
          { error: `נמצאו כמה עובדים ישנים עם מספר הטלפון ${employee.phone}. יש למזג אותם לפני ההקמה.` },
          { status: 409 }
        );
      }
      if (matches.length === 1) {
        legacyAssignments.push({ input: employee, existing: matches[0] });
      } else {
        newEmployees.push(employee);
      }
    }

    const { data: organizationId, error: organizationError } = await supabaseAdmin.rpc(
      'get_or_create_organization',
      { p_user_id: authData.user.id, p_name: input.companyName }
    );
    if (organizationError || typeof organizationId !== 'string') {
      console.error('Failed to create or load onboarding organization:', organizationError);
      return Response.json(
        { error: organizationError?.message ?? 'יצירת הארגון לא החזירה מזהה תקין.' },
        { status: 500 }
      );
    }

    let { error: profileError } = await supabaseAdmin
      .from('organization_profiles')
      .upsert(
        { owner_id: authData.user.id, company_name: input.companyName },
        { onConflict: 'owner_id' }
      );
    if (profileError && isMissingColumn(profileError)) {
      const fallbackResult = await supabaseAdmin
        .from('organization_profiles')
        .upsert(
          { user_id: authData.user.id, company_name: input.companyName },
          { onConflict: 'user_id' }
        );
      profileError = fallbackResult.error;
    }
    if (profileError) {
      console.error('Failed to save onboarding organization profile:', profileError);
      return Response.json({ error: profileError.message }, { status: 500 });
    }

    const { data: site, error: siteError } = await supabaseAdmin
      .from('sites')
      .insert({
        owner_id: authData.user.id,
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
      return Response.json(
        { error: siteError?.message ?? 'שמירת האתר לא החזירה רשומה.' },
        { status: 500 }
      );
    }

    const insertedEmployees: StoredEmployee[] = [];
    const updatedLegacyEmployees: LegacyEmployee[] = [];
    const rollbackEmployeeWrites = async () => {
      const rollbackErrors: string[] = [];
      for (const employee of [...updatedLegacyEmployees].reverse()) {
        const { error } = await supabaseAdmin
          .from('employees')
          .update({
            organization_id: null,
            owner_id: employee.owner_id,
            full_name: employee.full_name,
            phone: employee.phone,
            hourly_rate: employee.hourly_rate,
            max_weekly_hours: employee.max_weekly_hours,
            is_active: employee.is_active,
          })
          .eq('id', employee.id)
          .eq('organization_id', organizationId);
        if (error) {
          console.error('Failed to restore legacy employee after onboarding failure:', {
            employeeId: employee.id,
            error,
          });
          rollbackErrors.push(error.message);
        }
      }

      if (insertedEmployees.length > 0) {
        const { error } = await supabaseAdmin
          .from('employees')
          .delete()
          .in('id', insertedEmployees.map((employee) => employee.id))
          .eq('organization_id', organizationId);
        if (error) {
          console.error('Failed to remove partially imported onboarding employees:', error);
          rollbackErrors.push(error.message);
        }
      }

      const { error: rollbackSiteError } = await supabaseAdmin
        .from('sites')
        .delete()
        .eq('id', site.id)
        .eq('organization_id', organizationId);
      if (rollbackSiteError) {
        console.error('Failed to remove onboarding site after employee import failed:', rollbackSiteError);
        rollbackErrors.push(rollbackSiteError.message);
      }
      return rollbackErrors;
    };

    if (newEmployees.length > 0) {
      const { data, error } = await supabaseAdmin
        .from('employees')
        .insert(
          newEmployees.map((employee) => ({
            owner_id: authData.user.id,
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
      if (data) insertedEmployees.push(...(data as StoredEmployee[]));
      if (error || !data || data.length !== newEmployees.length) {
        console.error('Failed to import onboarding employees:', {
          error,
          expected: newEmployees.length,
          inserted: data?.length ?? 0,
        });
        const rollbackErrors = await rollbackEmployeeWrites();
        return Response.json(
          {
            error: [
              error?.message ??
                `נשמרו ${data?.length ?? 0} מתוך ${newEmployees.length} עובדים שנשלחו.`,
              ...rollbackErrors.map((message) => `שגיאת ניקוי: ${message}`),
            ].join(' '),
          },
          { status: 500 }
        );
      }
    }

    const savedEmployees: StoredEmployee[] = [...insertedEmployees];
    for (const { input: employeeInput, existing } of legacyAssignments) {
      const { data, error } = await supabaseAdmin
        .from('employees')
        .update({
          owner_id: authData.user.id,
          organization_id: organizationId,
          full_name: employeeInput.full_name,
          phone: existing.phone ?? employeeInput.phone,
          hourly_rate: employeeInput.hourly_rate,
          max_weekly_hours: 45,
          is_active: true,
        })
        .eq('id', existing.id)
        .is('organization_id', null)
        .select('id, full_name, phone')
        .maybeSingle();
      if (error || !data) {
        console.error('Failed to assign legacy employee to onboarding organization:', {
          employeeId: existing.id,
          error,
        });
        const rollbackErrors = await rollbackEmployeeWrites();
        return Response.json(
          {
            error: [
              error?.message ?? 'העובד הישן עודכן במקביל ולא ניתן לשייך אותו.',
              ...rollbackErrors.map((message) => `שגיאת ניקוי: ${message}`),
            ].join(' '),
          },
          { status: error ? 500 : 409 }
        );
      }
      updatedLegacyEmployees.push(existing);
      savedEmployees.push(data as StoredEmployee);
    }

    const webhookUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
    let warning: string | null = null;
    let invited = 0;
    if (webhookUrl) {
      try {
        queueWhatsAppInvitations(webhookUrl, organizationId, input.companyName, savedEmployees);
        invited = savedEmployees.length;
      } catch (error) {
        console.error('Failed to queue onboarding WhatsApp invitations:', error);
        warning = 'ההקמה נשמרה, אך לא ניתן היה לתזמן את הודעות הפתיחה.';
      }
    } else {
      warning = 'ההקמה נשמרה, אך שירות WhatsApp אינו מוגדר. ניתן להשלים את ההזמנות בהמשך.';
    }

    return Response.json({
      success: true,
      saved: true,
      siteId: site.id,
      employeeCount: savedEmployees.length,
      invited,
      warning,
    });
  } catch (error) {
    console.error('Unexpected error while completing onboarding:', error);
    return Response.json(
      { error: getErrorMessage(error, 'אירעה שגיאת שרת בעת שמירת ההקמה.') },
      { status: 500 }
    );
  }
}
