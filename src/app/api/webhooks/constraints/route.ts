import { supabaseAdmin } from '@/lib/supabase-admin';

type ShiftType = 'MORNING' | 'EVENING' | 'NIGHT' | 'ALL_DAY';
type ConstraintStatus = 'UNAVAILABLE' | 'PREFERRED';

interface IncomingConstraint {
  date: string;
  shift_type: ShiftType;
  status: ConstraintStatus;
  notes: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

const shiftLabels: Record<ShiftType, string> = {
  MORNING: 'בוקר',
  EVENING: 'ערב',
  NIGHT: 'לילה',
  ALL_DAY: 'כל היום',
};

export async function POST(request: Request) {
  const webhookSecret = process.env.WEBHOOK_SECRET;
  if (!webhookSecret || request.headers.get('x-webhook-secret') !== webhookSecret) {
    return Response.json({ success: false, reply: 'הבקשה אינה מורשית.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, reply: 'גוף הבקשה חייב להיות JSON תקין.' }, { status: 400 });
  }

  if (!isRecord(body) || typeof body.phone !== 'string') {
    return Response.json(
      { success: false, reply: 'יש לשלוח מספר טלפון תקין.' },
      { status: 400 }
    );
  }

  const phoneDigits = normalizePhone(body.phone);
  if (phoneDigits.length < 9) {
    return Response.json(
      {
        success: false,
        reply: 'מספר הטלפון שלך לא מזוהה במערכת. פנה למנהל האתר.',
      },
      { status: 404 }
    );
  }

  const { data: employees, error: employeeError } = await supabaseAdmin
    .from('employees')
    .select('id, phone, full_name');
  if (employeeError) {
    console.error('Failed to find employee for constraints webhook:', employeeError);
    return Response.json({ success: false, reply: 'לא ניתן לשמור את האילוצים כרגע.' }, { status: 500 });
  }

  const phoneSuffix = phoneDigits.slice(-9);
  const employee = employees?.find(
    (candidate) =>
      typeof candidate.phone === 'string' &&
      normalizePhone(candidate.phone).slice(-9) === phoneSuffix
  );
  if (!employee) {
    return Response.json(
      {
        success: false,
        reply: 'מספר הטלפון שלך לא מזוהה במערכת. פנה למנהל האתר.',
      },
      { status: 404 }
    );
  }

  const incomingText =
    typeof body.text === 'string'
      ? body.text
      : typeof body.message === 'string'
        ? body.message
        : '';
  if (/(אני|לוקח|מאשר|כן)/.test(incomingText)) {
    const { data: openRequests, error: requestsError } = await supabaseAdmin
      .from('sos_requests')
      .select(
        'id, assignment_id, site_id, date, shift_template_id, candidate_employee_ids, candidate_phones'
      )
      .eq('status', 'OPEN')
      .order('created_at', { ascending: true });
    if (requestsError) {
      console.error('Failed to find open SOS requests:', requestsError);
      return Response.json(
        { success: false, reply: 'לא ניתן לבדוק בקשת בלת״ם כרגע.' },
        { status: 500 }
      );
    }

    const matchedRequest = (openRequests ?? []).find((sosRequest) => {
      const candidatePhones: unknown = sosRequest.candidate_phones;
      const candidateIds: unknown = sosRequest.candidate_employee_ids;
      return (
        Array.isArray(candidatePhones) &&
        Array.isArray(candidateIds) &&
        candidatePhones.some(
          (candidatePhone) =>
            typeof candidatePhone === 'string' &&
            normalizePhone(candidatePhone).slice(-9) === phoneSuffix
        ) &&
        candidateIds.includes(employee.id)
      );
    });

    if (matchedRequest) {
      if (
        matchedRequest.assignment_id === null &&
        (typeof matchedRequest.site_id !== 'string' ||
          !isDate(matchedRequest.date) ||
          typeof matchedRequest.shift_template_id !== 'string')
      ) {
        console.error('Open SOS request is missing unassigned-slot details:', matchedRequest.id);
        return Response.json(
          { success: false, reply: 'פרטי המשמרת חסרים. פנה למנהל האתר.' },
          { status: 500 }
        );
      }

      const { data: claimed, error: claimError } = await supabaseAdmin.rpc(
        'claim_sos_request',
        {
          p_request_id: matchedRequest.id,
          p_employee_id: employee.id,
          p_phone_suffix: phoneSuffix,
        }
      );
      if (claimError) {
        console.error('Failed to claim SOS request:', claimError);
        return Response.json(
          { success: false, reply: 'לא ניתן לשבץ אותך למשמרת כרגע. פנה למנהל האתר.' },
          { status: 500 }
        );
      }
      if (claimed !== true) {
        return Response.json(
          { success: false, reply: 'המשמרת כבר נתפסה או שאינך מועמד למשמרת זו.' },
          { status: 409 }
        );
      }

      const candidateIds = Array.isArray(matchedRequest.candidate_employee_ids)
        ? matchedRequest.candidate_employee_ids
        : [];
      const candidatePhones = Array.isArray(matchedRequest.candidate_phones)
        ? matchedRequest.candidate_phones
        : [];
      const outboundUrl = process.env.N8N_OUTBOUND_WEBHOOK_URL?.trim();
      const cancellationMessages = candidatePhones.flatMap((candidatePhone, index) => {
        const candidateId = candidateIds[index];
        if (
          typeof candidatePhone !== 'string' ||
          candidateId === employee.id
        ) {
          return [];
        }
        return [{
          phone: candidatePhone,
          message: 'המשמרת כבר נתפסה, תודה!',
        }];
      });

      if (outboundUrl && cancellationMessages.length > 0) {
        try {
          const response = await fetch(outboundUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cancellationMessages),
            signal: AbortSignal.timeout(15_000),
          });
          if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}`);
        } catch (error) {
          console.error('Failed to send SOS cancellation messages:', error);
        }
      } else if (cancellationMessages.length > 0) {
        console.error('N8N_OUTBOUND_WEBHOOK_URL is not configured; SOS cancellations were not sent.');
      }

      return Response.json({
        success: true,
        reply: `שלום ${employee.full_name}, המשמרת שלך. שובצת אליה בהצלחה.`,
      });
    }
  }

  if (
    !Array.isArray(body.constraints) ||
    !body.constraints.every((item) => {
      if (!isRecord(item)) return false;
      return (
        isDate(item.date) &&
        (item.shift_type === 'MORNING' ||
          item.shift_type === 'EVENING' ||
          item.shift_type === 'NIGHT' ||
          item.shift_type === 'ALL_DAY') &&
        (item.status === undefined ||
          item.status === 'UNAVAILABLE' ||
          item.status === 'PREFERRED') &&
        (item.notes === undefined || typeof item.notes === 'string')
      );
    })
  ) {
    return Response.json(
      { success: false, reply: 'פרטי האילוצים שנשלחו אינם תקינים.' },
      { status: 400 }
    );
  }

  const constraints: IncomingConstraint[] = body.constraints.map((item) => {
    const constraint = item as Record<string, unknown>;
    return {
      date: constraint.date as string,
      shift_type: constraint.shift_type as ShiftType,
      status: (constraint.status as ConstraintStatus | undefined) ?? 'UNAVAILABLE',
      notes: (constraint.notes as string | undefined) ?? null,
    };
  });

  if (constraints.length > 0) {
    const { error } = await supabaseAdmin.from('constraints').insert(
      constraints.map((constraint) => ({
        ...constraint,
        employee_id: employee.id,
        source: 'WHATSAPP',
      }))
    );
    if (error) {
      console.error('Failed to save WhatsApp constraints:', error);
      return Response.json(
        { success: false, reply: 'לא ניתן לשמור את האילוצים כרגע. נסה שוב מאוחר יותר.' },
        { status: 500 }
      );
    }
  }

  const summary =
    constraints.length === 0
      ? 'לא נמסרו אילוצים חדשים.'
      : constraints
          .map((constraint) => {
            const status = constraint.status === 'PREFERRED' ? 'העדפה' : 'לא זמין/ה';
            const note = constraint.notes ? ` (${constraint.notes})` : '';
            return `• ${formatDate(constraint.date)} – ${shiftLabels[constraint.shift_type]}: ${status}${note}`;
          })
          .join('\n');

  return Response.json({
    success: true,
    reply: `שלום ${employee.full_name}, האילוצים שלך נקלטו בהצלחה:\n${summary}`,
  });
}
