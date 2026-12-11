import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'This app is not configured to reach the backend. Contact your administrator.',
  )
}

/**
 * sessionStorage keeps auth per browser tab so Forest can stay signed in as
 * executive in one tab and admin in another (portal request 1.6).
 */
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
    persistSession: true,
    // AuthCallback consumes hash/query tokens explicitly (session swap).
    detectSessionInUrl: false,
    autoRefreshToken: true,
  },
})
