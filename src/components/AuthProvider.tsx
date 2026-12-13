import React, { useCallback, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { AuthContext } from '../hooks/useAuthAndProfile';
import { PANEL_ROLES, type countries, type profiles, type UserRole } from '../types/database';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<profiles | null>(null);
  const [country, setCountry] = useState<countries | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadUserContext = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return;
    const { data: profileData, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) {
      setProfileError(error.message);
      setProfile(null);
      setCountry(null);
      return;
    }
    const loadedProfile = profileData as unknown as profiles;
    setProfile(loadedProfile);
    setProfileError(null);

    if (loadedProfile.country_id) {
      const { data: countryData } = await supabase
        .from('countries')
        .select('*')
        .eq('id', loadedProfile.country_id)
        .maybeSingle();
      setCountry((countryData as unknown as countries | null) ?? null);
    } else {
      setCountry(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user?.id) await loadUserContext(user.id);
  }, [user?.id, loadUserContext]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    async function init() {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) await loadUserContext(data.session.user.id);
      if (active) setLoading(false);
    }
    void init();

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) void loadUserContext(nextSession.user.id);
      else {
        setProfile(null);
        setCountry(null);
        setProfileError(null);
      }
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

  const hasRole = useCallback((role: UserRole) => profile?.role === role, [profile]);
  const hasPanelAccess = profile?.role != null &&
    PANEL_ROLES.some((role) => role === profile.role);

  return (
    <AuthContext.Provider value={{
      session, user, profile, country, loading, profileError,
      signIn, signOut, refreshProfile, hasRole, hasPanelAccess,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
