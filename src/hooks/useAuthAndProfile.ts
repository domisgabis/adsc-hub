import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { countries, profiles, UserRole } from '../types/database';

export interface InviteRegistrationInput {
  token: string;
  email: string;
  password: string;
  displayName: string;
  countryId: string;
}

export interface InviteRegistrationResult {
  error: string | null;
  /** Konto utworzone, ale Supabase wymaga potwierdzenia adresu e-mail. */
  needsEmailConfirmation?: boolean;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: profiles | null;
  country: countries | null;
  loading: boolean;
  profileError: string | null;
  /** Trwa rejestracja z zaproszenia (sesja może już istnieć, profil jeszcze nie). */
  registering: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  registerWithInvite: (input: InviteRegistrationInput) => Promise<InviteRegistrationResult>;
  refreshProfile: () => Promise<void>;
  hasRole: (role: UserRole) => boolean;
  hasPanelAccess: boolean;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuthAndProfile(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthAndProfile must be used inside AuthProvider');
  }
  return ctx;
}
