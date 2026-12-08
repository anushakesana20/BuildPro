import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { fetchProfile, saveProfile } from '@/lib/db';
import { fetchMyWorkerApplication, type WorkerApplication } from '@/lib/workerApplications';
import { describeAuthError, validateEmail, validatePassword } from '@/lib/errors';
import type { Profile } from '@/types';

type Result = { error: string | null };

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  /** profile row (null until loaded, or when the profiles migration has not been applied) */
  profile: Profile | null;
  /** UI convenience only. Real authorization is enforced by the database (RLS / admin functions). */
  isAdmin: boolean;
  /** true after the user opened a password-reset link: they must now choose a new password */
  passwordRecovery: boolean;
  /** the signed-in person's most recent worker application (null if none, or if worker registration is not set up yet) */
  workerApplication: WorkerApplication | null;
  refreshWorkerApplication: () => Promise<void>;
  /** `metadata` is stored with the account as a harmless draft (e.g. worker form values); it never grants a role */
  signUp: (email: string, password: string, name: string, metadata?: Record<string, unknown>) => Promise<Result & { needsEmailConfirmation?: boolean }>;
  signIn: (email: string, password: string) => Promise<Result>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<Result>;
  updatePassword: (newPassword: string) => Promise<Result>;
  updateProfile: (p: { full_name: string; phone: string | null; city: string | null }) => Promise<Result>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [workerApplication, setWorkerApplication] = useState<WorkerApplication | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      // keep this callback synchronous: awaiting Supabase calls inside it can deadlock the auth client
      setSession(newSession);
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'SIGNED_OUT') { setPasswordRecovery(false); setProfile(null); setWorkerApplication(null); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id ?? null;
  useEffect(() => {
    let cancelled = false;
    if (!userId) { setProfile(null); return; }
    fetchProfile(supabase, userId)
      .then(p => { if (!cancelled) setProfile(p); })
      .catch(() => { if (!cancelled) setProfile(null); }); // profile is optional for core features
    return () => { cancelled = true; };
  }, [userId]);

  const refreshWorkerApplication = useCallback(async () => {
    try { setWorkerApplication(userId ? await fetchMyWorkerApplication(supabase) : null); } catch { setWorkerApplication(null); }   // optional feature: never blocks sign-in
  }, [userId]);
  useEffect(() => { refreshWorkerApplication(); }, [refreshWorkerApplication]);

  const signUp: AuthContextValue['signUp'] = useCallback(async (email, password, name, metadata) => {
    const eErr = validateEmail(email); if (eErr) return { error: eErr };
    const pErr = validatePassword(password); if (pErr) return { error: pErr };
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { name: name.trim(), ...(metadata ?? {}) } } });
    if (error) return { error: describeAuthError(error) };
    // With "Confirm email" enabled in Supabase there is no session yet: tell the user instead of pretending they are signed in.
    if (!data.session) {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) {
        if (/email not confirmed/i.test(signInError.message)) return { error: null, needsEmailConfirmation: true };
        return { error: describeAuthError(signInError) };
      }
    }
    return { error: null };
  }, []);

  const signIn: AuthContextValue['signIn'] = useCallback(async (email, password) => {
    const eErr = validateEmail(email); if (eErr) return { error: eErr };
    if (!password) return { error: 'Password is required.' };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error ? describeAuthError(error) : null };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const requestPasswordReset: AuthContextValue['requestPasswordReset'] = useCallback(async email => {
    const eErr = validateEmail(email); if (eErr) return { error: eErr };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    return { error: error ? describeAuthError(error) : null };
  }, []);

  const updatePassword: AuthContextValue['updatePassword'] = useCallback(async newPassword => {
    const pErr = validatePassword(newPassword); if (pErr) return { error: pErr };
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { error: describeAuthError(error) };
    setPasswordRecovery(false);
    return { error: null };
  }, []);

  const updateProfile: AuthContextValue['updateProfile'] = useCallback(async p => {
    if (!userId) return { error: 'Please sign in first.' };
    try {
      setProfile(await saveProfile(supabase, userId, p));
      return { error: null };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Could not save your profile.' };
    }
  }, [userId]);

  return (
    <AuthContext.Provider value={{
      session, user: session?.user ?? null, loading, profile, isAdmin: profile?.role === 'admin', passwordRecovery, workerApplication, refreshWorkerApplication,
      signUp, signIn, signOut, requestPasswordReset, updatePassword, updateProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
