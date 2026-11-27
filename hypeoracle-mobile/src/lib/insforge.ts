import { createClient } from '@supabase/supabase-js';

// Supabase Configuration
export const SUPABASE_URL = 'https://aknoetevdsntxwpkdfuh.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_XJVHzMm9-auNPh_DqeCn-w_C4siXtLq';

// Backwards compatibility for existing imports
export const FUNCTIONS_BASE_URL = 'https://hypeoracle.vercel.app/api/functions';

export const INSFORGE_CONFIG = {
  baseUrl: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
  functionsUrl: FUNCTIONS_BASE_URL,
};

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

// Drop-in compatibility wrapper:
// Maps both client.database.from(...) and client.from(...) directly to Supabase PostgREST
export const client: any = new Proxy(supabase, {
  get(target: any, prop: string | symbol, receiver: any) {
    if (prop === 'database') {
      return target;
    }
    return Reflect.get(target, prop, receiver);
  },
});
