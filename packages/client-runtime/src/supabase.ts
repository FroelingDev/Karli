import {
  createClient,
  type Session,
  type SupabaseClient,
  type SupportedStorage,
  type User,
} from "@supabase/supabase-js";

export type {
  Session as KarliSupabaseSession,
  SupabaseClient as KarliSupabaseClient,
  User as KarliSupabaseUser,
};

export interface KarliSupabaseOptions {
  supabaseUrl: string;
  supabaseAnonKey: string;
  storage?: SupportedStorage;
  detectSessionInUrl?: boolean;
}

/**
 * Creates a Karli Supabase client configured for Desktop (Electron), Mobile (Expo), or Daemon.
 */
export function createKarliSupabaseClient(options: KarliSupabaseOptions): SupabaseClient {
  return createClient(options.supabaseUrl, options.supabaseAnonKey, {
    auth: {
      storage: options.storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: options.detectSessionInUrl ?? false,
    },
    realtime: {
      params: {
        eventsPerSecond: 40,
      },
    },
  });
}
