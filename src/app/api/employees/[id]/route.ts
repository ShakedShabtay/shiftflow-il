import { createClient } from '@supabase/supabase-js';
import { getOrganizationForUser } from '@/lib/organization';
import { supabaseAdmin } from '@/lib/supabase-admin';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HISTORY_ERROR = 'לא ניתן למחוק עובד עם היסטוריית משמרות שבוצעו';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const authorization = request.headers.get('authorization');
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length).trim()
      : '';
    if (!token) {
      return Response.json({ error: 'יש להתחבר למערכת.' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!supabaseUrl || !anonKey) {
      return Response.json({ error: 'שירות האימות אינו מוגדר.' }, { status: 503 });
    }

    const authClient = createClient(supabaseUrl, anonKey);
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(token);
    if (authError || !user) {
      return Response.json({ error: 'ההתחברות אינה תקפה.' }, { status: 401 });
    }

    const { id: employeeId } = await params;
    if (!UUID_PATTERN.test(employeeId)) {
      return Response.json({ error: 'מזהה העובד אינו תקין.' }, { status: 400 });
    }

    const organization = await getOrganizationForUser(user.id);
    if (!organization.success) {
      return Response.json(
        { error: 'לא ניתן לאמת את הארגון של המשתמש.' },
        { status: organization.reason === 'query_failed' ? 500 : 403 }
      );
    }

    const { data, error } = await supabaseAdmin.rpc(
      'delete_employee_with_unstarted_assignments',
      {
        p_employee_id: employeeId,
        p_organization_id: organization.organizationId,
      }
    );
    if (error) {
      if (error.message.includes(HISTORY_ERROR)) {
        return Response.json({ error: HISTORY_ERROR }, { status: 409 });
      }
      if (error.code === 'P0002') {
        return Response.json({ error: 'העובד לא נמצא בארגון שלך.' }, { status: 404 });
      }
      console.error('Failed to delete organization employee:', error);
      return Response.json({ error: 'מחיקת העובד נכשלה. נסו שוב.' }, { status: 500 });
    }
    if (data !== true) {
      console.error('Employee deletion RPC returned an unexpected result:', data);
      return Response.json({ error: 'מחיקת העובד לא אושרה במסד הנתונים.' }, { status: 500 });
    }

    return Response.json({ success: true });
  } catch (cause) {
    console.error('Unexpected error while deleting organization employee:', cause);
    return Response.json({ error: 'אירעה שגיאה לא צפויה בעת מחיקת העובד.' }, { status: 500 });
  }
}
