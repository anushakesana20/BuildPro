import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error } = await requestPasswordReset(email);
    setLoading(false);
    if (error) setError(error); else setSent(true);
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white rounded-xl border border-stone-200 shadow-sm p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-stone-900">Reset your password</h1>
        <p className="text-sm text-stone-600 mt-1">Enter the email you registered with and we will send you a link to choose a new password.</p>
        {sent ? (
          <div className="mt-6 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">
            If an account exists for <strong>{email}</strong>, a reset link is on its way. The link opens this site so you can set a new password.
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            <div>
              <label htmlFor="fp-email" className="block text-sm font-medium text-stone-700 mb-1">Email</label>
              <div className="relative">
                <Mail className="w-5 h-5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input id="fp-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required
                  className="w-full pl-10 pr-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none" placeholder="you@example.com" />
              </div>
            </div>
            <button type="submit" disabled={loading} className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-medium py-2.5 rounded-lg">
              {loading ? 'Sending…' : 'Send reset link'}
            </button>
          </form>
        )}
        <Link to="/login" className="mt-6 inline-flex items-center gap-1 text-sm text-amber-600 hover:text-amber-700"><ArrowLeft className="w-4 h-4" /> Back to sign in</Link>
      </div>
    </div>
  );
}
