import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

/** Opened from the email link. Supabase signs the user in with a recovery session; this page lets them set a new password. */
export default function ResetPassword() {
  const { session, loading: authLoading, passwordRecovery, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    const { error } = await updatePassword(password);
    setBusy(false);
    if (error) { setError(error); return; }
    setDone(true);
    setTimeout(() => navigate('/dashboard', { replace: true }), 1500);
  };

  if (authLoading) return <div className="min-h-[60vh] flex items-center justify-center text-stone-500">Loading…</div>;

  // Without a recovery/active session the link was invalid, expired or already used.
  if (!session && !passwordRecovery) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="max-w-md bg-white rounded-xl border border-stone-200 p-6 text-center">
          <h1 className="text-xl font-bold text-stone-900">This reset link is not valid</h1>
          <p className="text-sm text-stone-600 mt-2">It may have expired or been used already. Request a new link and try again.</p>
          <Link to="/forgot-password" className="inline-block mt-4 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-sm font-medium">Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white rounded-xl border border-stone-200 shadow-sm p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-stone-900">Choose a new password</h1>
        {done ? (
          <div className="mt-6 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">Your password has been updated. Redirecting…</div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            {[['New password', password, setPassword, 'rp-new'], ['Confirm new password', confirm, setConfirm, 'rp-confirm']].map(([label, value, setter, id]) => (
              <div key={id as string}>
                <label htmlFor={id as string} className="block text-sm font-medium text-stone-700 mb-1">{label as string}</label>
                <div className="relative">
                  <Lock className="w-5 h-5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input id={id as string} type="password" autoComplete="new-password" value={value as string} onChange={e => (setter as (v: string) => void)(e.target.value)} required
                    className="w-full pl-10 pr-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none" placeholder="At least 8 characters, letters and numbers" />
                </div>
              </div>
            ))}
            <button type="submit" disabled={busy} className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-medium py-2.5 rounded-lg">{busy ? 'Saving…' : 'Update password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
