import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';

/** Client anonyme : utilisé uniquement pour signInWithPassword / signOut. */
export const supabaseAnon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});
