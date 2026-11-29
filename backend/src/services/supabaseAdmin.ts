import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';

/**
 * Client service_role : contourne RLS, usage UNIQUEMENT côté backend.
 * Jamais sérialisé dans une réponse, jamais envoyé au frontend.
 */
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});
