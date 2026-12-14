import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  AuthContext,
  type InviteRegistrationInput,
  type InviteRegistrationResult,
} from '../hooks/useAuthAndProfile';
import type { countries, profiles, UserRole } from '../types/database';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<profiles | null>(null);
  const [country, setCountry] = useState<countries | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  // Podczas rejestracji profil (utworzony przez trigger handle_new_user) jest
  // uzupełniany dopiero przez RPC — nie ładujemy go wcześniej.
  const registeringRef = useRef(false);

  const loadUserContext = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return;
    const { data: profileData, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error || !profileData) {
      setProfileError(error?.message ?? 'Do tego konta nie jest przypisany profil uczestnika. Skontaktuj się z administratorem.');
      setProfile(null);
      setCountry(null);
      return;
    }
    setProfile(profileData);
    setProfileError(null);

    if (profileData.country_id) {
      const { data: countryData } = await supabase
        .from('countries')
        .select('*')
        .eq('id', profileData.country_id)
        .maybeSingle();
      setCountry(countryData ?? null);
    } else {
      setCountry(null);
    }
  }, []);

  const userId = user?.id;
  const refreshProfile = useCallback(async () => {
    if (userId) await loadUserContext(userId);
  }, [userId, loadUserContext]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) await loadUserContext(data.session.user.id);
      if (active) setLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (!nextSession?.user) {
        setProfile(null);
        setCountry(null);
        setProfileError(null);
        return;
      }
      if (registeringRef.current) return;
      if (event !== 'SIGNED_IN' && event !== 'USER_UPDATED') return;
      const userId = nextSession.user.id;
      // supabase-js odradza wywoływanie zapytań bezpośrednio w tym callbacku (ryzyko zakleszczenia).
      window.setTimeout(() => {
        if (active) void loadUserContext(userId);
      }, 0);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [loadUserContext]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const registerWithInvite = useCallback(async (input: InviteRegistrationInput): Promise<InviteRegistrationResult> => {
    registeringRef.current = true;
    setRegistering(true);
    try {
      const signUp = await supabase.auth.signUp({ email: input.email.trim(), password: input.password });
      if (signUp.error) return { error: signUp.error.message };
      const newUser = signUp.data.user;
      if (!newUser) return { error: 'Nie udało się utworzyć konta.' };
      // Supabase zwraca „pustego” użytkownika, gdy adres jest już zarejestrowany.
      if (newUser.identities && newUser.identities.length === 0) {
        return { error: 'Konto z tym adresem e-mail już istnieje. Zaloguj się.' };
      }

      const completion = await supabase.rpc('complete_invited_registration', {
        p_token: input.token,
        p_user_id: newUser.id,
        p_display_name: input.displayName.trim(),
        p_country_id: Number(input.countryId),
      });
      if (completion.error) {
        if (signUp.data.session) await supabase.auth.signOut();
        return {
          error: `Konto zostało utworzone, ale nie udało się dokończyć rejestracji (${completion.error.message}). Przekaż ten komunikat administratorowi.`,
        };
      }

      if (!signUp.data.session) return { error: null, needsEmailConfirmation: true };
      await loadUserContext(newUser.id);
      return { error: null };
    } finally {
      registeringRef.current = false;
      setRegistering(false);
    }
  }, [loadUserContext]);

  const hasRole = useCallback((role: UserRole) => profile?.role === role, [profile]);
  const hasPanelAccess = profile?.role != null;

  return (
    <AuthContext.Provider value={{
      session, user, profile, country, loading, profileError, registering,
      signIn, signOut, registerWithInvite, refreshProfile, hasRole, hasPanelAccess,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
