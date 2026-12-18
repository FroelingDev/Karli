import * as React from "react";
import {
  createKarliSupabaseClient,
  type KarliSupabaseClient,
  type KarliSupabaseSession,
  type KarliSupabaseUser,
} from "@karli/client-runtime";

const STORAGE_URL_KEY = "karli_supabase_url";
const STORAGE_KEY_KEY = "karli_supabase_anon_key";

export function deriveUserProfile(user: KarliSupabaseUser | null): {
  displayName: string;
  initials: string;
  email: string;
} {
  if (!user) {
    return { displayName: "Karli User", initials: "KU", email: "" };
  }
  const email = user.email ?? "";
  const rawName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name.trim()) ||
    "";

  let displayName = rawName;
  if (!displayName && email) {
    const localPart = email.split("@")[0] ?? "User";
    displayName = localPart
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (ch: string) => ch.toUpperCase())
      .trim();
  }
  if (!displayName) {
    displayName = "Karli User";
  }

  const parts = displayName.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase()
      : displayName.slice(0, 2).toUpperCase();

  return {
    displayName,
    initials: initials || "KU",
    email,
  };
}

function resolveInitialConfig(): { url: string; anonKey: string } {
  const runtimeCfg =
    typeof window !== "undefined"
      ? (window as Window & {
          __KARLI_RUNTIME_CONFIG__?: {
            supabaseUrl?: string | null;
            supabaseAnonKey?: string | null;
          };
        }).__KARLI_RUNTIME_CONFIG__
      : undefined;

  const envUrl =
    import.meta.env.VITE_SUPABASE_URL?.trim() ||
    runtimeCfg?.supabaseUrl?.trim() ||
    "";
  const envKey =
    import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    runtimeCfg?.supabaseAnonKey?.trim() ||
    "";

  try {
    const storedUrl = localStorage.getItem(STORAGE_URL_KEY)?.trim() ?? "";
    const storedKey = localStorage.getItem(STORAGE_KEY_KEY)?.trim() ?? "";

    const url =
      envUrl ||
      (storedUrl && storedUrl !== "http://127.0.0.1:54321" ? storedUrl : "") ||
      storedUrl;
    const anonKey = envKey || storedKey;
    return { url, anonKey };
  } catch {
    return { url: envUrl, anonKey: envKey };
  }
}

export interface SupabaseAuthState {
  loading: boolean;
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabase: KarliSupabaseClient | null;
  session: KarliSupabaseSession | null;
  user: KarliSupabaseUser | null;
  displayName: string;
  initials: string;
  email: string;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<{ needsEmailConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateConfig: (url: string, anonKey: string) => void;
}

export function useSupabaseAuth(): SupabaseAuthState {
  const [config, setConfig] = React.useState<{ url: string; anonKey: string }>(() =>
    resolveInitialConfig(),
  );
  const [session, setSession] = React.useState<KarliSupabaseSession | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);

  const configured = Boolean(config.url && config.anonKey);

  const supabase = React.useMemo<KarliSupabaseClient | null>(() => {
    if (!config.url || !config.anonKey) return null;
    return createKarliSupabaseClient({
      supabaseUrl: config.url,
      supabaseAnonKey: config.anonKey,
      detectSessionInUrl: true,
    });
  }, [config.url, config.anonKey]);

  React.useEffect(() => {
    if (!supabase) {
      setSession(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) {
          setSession(data.session ?? null);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSession(null);
          setLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!cancelled) {
        setSession(nextSession ?? null);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabase]);

  const updateConfig = React.useCallback((url: string, anonKey: string) => {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    try {
      localStorage.setItem(STORAGE_URL_KEY, cleanUrl);
      localStorage.setItem(STORAGE_KEY_KEY, cleanKey);
    } catch {
      // Ignore storage errors
    }
    setConfig({ url: cleanUrl, anonKey: cleanKey });
  }, []);

  const signIn = React.useCallback(
    async (email: string, password: string) => {
      if (!supabase) throw new Error("Supabase is not configured");
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        throw new Error(error.message);
      }
    },
    [supabase],
  );

  const signUp = React.useCallback(
    async (input: { fullName: string; email: string; password: string }) => {
      if (!supabase) throw new Error("Supabase is not configured");
      const { data, error } = await supabase.auth.signUp({
        email: input.email.trim(),
        password: input.password,
        options: {
          data: {
            full_name: input.fullName.trim(),
          },
        },
      });
      if (error) {
        throw new Error(error.message);
      }
      return { needsEmailConfirmation: !data.session };
    },
    [supabase],
  );

  const resetPassword = React.useCallback(
    async (email: string) => {
      if (!supabase) throw new Error("Supabase is not configured");
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (error) {
        throw new Error(error.message);
      }
    },
    [supabase],
  );

  const resendConfirmation = React.useCallback(
    async (email: string) => {
      if (!supabase) throw new Error("Supabase is not configured");
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
      });
      if (error) {
        throw new Error(error.message);
      }
    },
    [supabase],
  );

  const signOut = React.useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
  }, [supabase]);

  const user = session?.user ?? null;
  const profile = React.useMemo(() => deriveUserProfile(user), [user]);

  return {
    loading,
    configured,
    supabaseUrl: config.url,
    supabaseAnonKey: config.anonKey,
    supabase,
    session,
    user,
    displayName: profile.displayName,
    initials: profile.initials,
    email: profile.email,
    signIn,
    signUp,
    resetPassword,
    resendConfirmation,
    signOut,
    updateConfig,
  };
}
