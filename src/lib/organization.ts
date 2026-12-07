import { supabaseAdmin } from '@/lib/supabase-admin';

export type OrganizationContext =
  | { success: true; organizationId: string }
  | { success: false; reason: 'not_found' | 'query_failed' };

export async function getOrganizationForUser(userId: string): Promise<OrganizationContext> {
  const { data, error } = await supabaseAdmin
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    console.error('Failed to resolve user organization membership:', error);
    return { success: false, reason: 'query_failed' };
  }
  if (!data?.organization_id) return { success: false, reason: 'not_found' };
  return { success: true, organizationId: data.organization_id };
}
