import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const missingVars: string[] = [];
if (!supabaseUrl || supabaseUrl.includes('your-project-ref')) {
  missingVars.push('VITE_SUPABASE_URL');
}
if (!supabaseAnonKey || supabaseAnonKey === 'your-anon-key') {
  missingVars.push('VITE_SUPABASE_ANON_KEY');
}

export const isSupabaseConfigured = missingVars.length === 0;

export const supabaseConfigError =
  missingVars.length > 0
    ? `Brak poprawnych zmiennych środowiskowych Supabase: ${missingVars.join(', ')}. Uzupełnij plik .env.local (lub .env) na podstawie .env.example.`
    : null;

if (supabaseConfigError) {
  console.error(`[ADSC Hub / Supabase] ${supabaseConfigError}`);
}

export function assertSupabaseConfigured(): void {
  if (supabaseConfigError) {
    throw new Error(supabaseConfigError);
  }
}

export const supabase = createClient<Database>(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
