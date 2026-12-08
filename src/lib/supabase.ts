import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  // Fail loudly in the console instead of producing confusing network errors later.
  console.error('BuildPro: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set (see docs/SUPABASE_SETUP.md).');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: window.localStorage,
    // required so that password-reset / email-confirmation links (which carry a token in the URL) sign the user in
    detectSessionInUrl: true,
  },
});
