import { createClient } from '@supabase/supabase-js';

const rawUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '')
  .trim()
  .replace(/^["']|["']$/g, '');

const supabaseUrl = /^https?:\/\//i.test(rawUrl)
  ? rawUrl
  : 'https://placeholder.supabase.co';

const supabaseAnonKey =
  (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '') || 'placeholder-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);