import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isPasswordRecoveryCallback, isSupabaseConfigured, supabase } from '../lib/supabaseClient';

export interface AuthProfile {
  id: string;
  full_name: string | null;
  phone: string | null;
  role: 'couple' | 'admin';
}

interface AuthResult {
  error: string | null;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: AuthProfile | null;
  isPasswordRecovery: boolean;
  loading: boolean;
  profileLoading: boolean;
  profileError: string;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (fullName: string, email: string, password: string) => Promise<AuthResult>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  updatePassword: (password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const getFriendlyError = (error: unknown) => {
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const user = session?.user ?? null;
  const userId = user?.id;
  const [profileResult, setProfileResult] = useState<{
    userId: string;
    profile: AuthProfile | null;
    error: string;
  } | null>(null);
  const profileRequest = useRef<AbortController | null>(null);
  const [profileCheck, setProfileCheck] = useState(0);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(isPasswordRecoveryCallback);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const currentProfile = profileResult?.userId === userId ? profileResult : null;
  const profile = currentProfile?.profile ?? null;
  const profileError = currentProfile?.error ?? '';
  const profileLoading = loading || Boolean(userId && !currentProfile);

  const loadProfile = useCallback(async (currentUserId: string) => {
    if (!supabase) return;
    profileRequest.current?.abort();
    const request = new AbortController();
    profileRequest.current = request;
    const { data, error, status } = await supabase
      .from('profiles')
      .select('id, full_name, phone, role')
      .eq('id', currentUserId)
      .abortSignal(request.signal)
      .maybeSingle();

    if (request.signal.aborted) return;
    const result = {
      userId: currentUserId,
      profile: error ? null : data as AuthProfile | null,
      error: error?.message ?? '',
    };
    if (error) console.warn('Unable to load auth profile', error);
    const retryable = Boolean(error && (status === 0 || status === 408 || status === 429 || status >= 500));
    setProfileResult((previous) => retryable && previous?.userId === currentUserId && previous.profile ? previous : result);
  }, []);

  useEffect(() => {
    if (!supabase) return;

    // INITIAL_SESSION provides the startup session. Recheck access in the background
    // when Supabase reannounces or refreshes the same session.
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setProfileCheck((version) => version + 1);
      }
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        profileRequest.current?.abort();
        setProfileResult(null);
        setIsPasswordRecovery(false);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    // Start profile I/O outside the auth callback, after Supabase has released its lock.
    const timer = window.setTimeout(() => void loadProfile(userId), 0);
    return () => {
      window.clearTimeout(timer);
      profileRequest.current?.abort();
    };
  }, [loadProfile, profileCheck, userId]);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    setProfileResult(null);
    await loadProfile(userId);
  }, [loadProfile, userId]);

  const signIn = async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured for this environment.' };

    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return { error: error?.message ?? null };
    } catch (error) {
      return { error: getFriendlyError(error) };
    }
  };

  const signUp = async (fullName: string, email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured for this environment.' };

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
          },
        },
      });
      if (error) return { error: error.message };

      return {
        error: null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      };
    } catch (error) {
      return { error: getFriendlyError(error) };
    }
  };

  const requestPasswordReset = async (email: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured for this environment.' };

    const redirectTo = `${window.location.origin}/reset-password`;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      return { error: error?.message ?? null };
    } catch (error) {
      return { error: getFriendlyError(error) };
    }
  };

  const updatePassword = async (password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured for this environment.' };

    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return { error: error.message };
    } catch (error) {
      return { error: getFriendlyError(error) };
    }
    setIsPasswordRecovery(false);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) console.warn('Password updated; could not sign out.');
    } catch {
      console.warn('Password updated; could not sign out.');
    }
    return { error: null };
  };
  const signOut = async (): Promise<AuthResult> => {
    if (!supabase) return { error: null };
    try {
      const { error } = await supabase.auth.signOut();
      if (!error) {
        setSession(null);
        profileRequest.current?.abort();
        setProfileResult(null);
        setIsPasswordRecovery(false);
      }
      return { error: error?.message ?? null };
    } catch (error) {
      return { error: getFriendlyError(error) };
    }
  };

  const value = useMemo<AuthContextValue>(() => ({
    session,
    user,
    profile,
    isPasswordRecovery,
    profileError,
    loading,
    profileLoading,
    isConfigured: isSupabaseConfigured,
    signIn,
    signUp,
    requestPasswordReset,
    updatePassword,
    signOut,
    refreshProfile,
  }), [isPasswordRecovery, loading, profile, profileError, profileLoading, refreshProfile, session, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return context;
}

export { getFriendlyError };
