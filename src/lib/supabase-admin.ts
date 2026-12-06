import { createClient } from '@supabase/supabase-js';

const rawUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '')
  .trim()
  .replace(/^["']|["']$/g, '');

const supabaseUrl = /^https?:\/\//i.test(rawUrl)
  ? rawUrl
  : 'https://placeholder.supabase.co';

const serviceRoleKey =
  (process.env.SUPABASE_SERVICE_ROLE_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '') || 'placeholder-key';

export const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});
