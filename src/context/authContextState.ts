import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { SetupPlan, SetupTheme } from '../lib/setupPlan';

export interface AuthProfile {
  id: string;
  full_name: string | null;
  phone: string | null;
  role: 'couple' | 'admin';
}

export interface AuthResult {
  error: string | null;
  needsEmailConfirmation?: boolean;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: AuthProfile | null;
  isPasswordRecovery: boolean;
  loading: boolean;
  profileLoading: boolean;
  profileError: string;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (fullName: string, email: string, password: string, setup?: { plan: SetupPlan | null; theme: SetupTheme | null }) => Promise<AuthResult>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  updatePassword: (password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return context;
}
