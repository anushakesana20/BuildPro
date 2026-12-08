import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { validatePassword } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { DRAFT_KEY, EMPTY_WORKER_FORM, submitWorkerApplication, validateWorkerForm, type WorkerFormValues } from '@/lib/workerApplications';
import WorkerFields from '@/components/WorkerFields';
import { Building2, Mail, Lock, User, AlertCircle } from 'lucide-react';

export default function Signup() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);
  const [accountType, setAccountType] = useState<'customer' | 'worker'>('customer');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [worker, setWorker] = useState<WorkerFormValues>(EMPTY_WORKER_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const isWorker = accountType === 'worker';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setFieldErrors({});
    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }
    const pwError = validatePassword(password);
    if (pwError) {
      setError(pwError);
      return;
    }
    if (!isWorker) {
      // customer registration: exactly as before
      setLoading(true);
      const { error, needsEmailConfirmation } = await signUp(email, password, name);
      setLoading(false);
      if (error) setError(error);
      else if (needsEmailConfirmation) setConfirmSent(true);   // do not pretend the user is signed in: they must confirm their email first
      else navigate('/dashboard', { replace: true });
      return;
    }
    // worker registration: validate everything BEFORE an account is created
    if (password !== confirmPassword) { setFieldErrors({ confirm: 'The two passwords do not match.' }); return; }
    const v = validateWorkerForm({ ...worker, full_name: name });
    if (!v.ok) { setFieldErrors(v.errors); setError('Please correct the highlighted fields.'); return; }
    setLoading(true);
    const draft = { ...worker, full_name: name.trim(), phone: v.value.phone };
    const { error, needsEmailConfirmation } = await signUp(email, password, name, { [DRAFT_KEY]: draft });
    if (error) { setLoading(false); setError(error); return; }
    if (needsEmailConfirmation) { setLoading(false); setConfirmSent(true); return; }   // details are kept as a draft; the application is submitted after the first sign-in
    try {
      await submitWorkerApplication(supabase, draft);   // the database takes the account from the session; nothing here can choose a role or status
      navigate('/worker/application', { replace: true, state: { justSubmitted: true } });
    } catch (err) {
      // the account exists; the application page offers the saved draft with a Submit button
      navigate('/worker/application', { replace: true, state: { submitError: err instanceof Error ? err.message : 'Your application could not be submitted.' } });
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-stone-50 py-12 px-4">
      <div className="max-w-md w-full">
        <div className="bg-white rounded-2xl shadow-lg border border-stone-200 p-8">
          <div className="text-center mb-6">
            <div className="w-14 h-14 bg-amber-600 rounded-xl flex items-center justify-center mx-auto mb-3">
              <Building2 className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-stone-900">{isWorker ? 'Register as a worker' : 'Create your account'}</h1>
            <p className="text-sm text-stone-600 mt-1">{isWorker ? 'Create your account and apply to be listed in the Labour Directory' : 'Start planning and saving your construction projects'}</p>
          </div>

          {error && (
            <div className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{error}</p>
            </div>
          )}

          {confirmSent ? (
            <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">
              <p className="font-semibold">Check your email</p>
              <p className="mt-1">We sent a confirmation link to <strong>{email}</strong>. Open it to activate your account, then <Link to="/login" className="underline">sign in</Link>.</p>
              {isWorker && <p className="mt-2">Your worker details are saved with your account. After you sign in, open <strong>Worker Application</strong> and press <strong>Submit application</strong>; an administrator then reviews it.</p>}
            </div>
          ) : (
          <form onSubmit={handleSubmit} noValidate={isWorker} className="space-y-4">
            <fieldset>
              <legend className="block text-sm font-medium text-stone-700 mb-2">I want to</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account type">
                {([['customer', 'Register as Customer'], ['worker', 'Register as Worker']] as const).map(([v, label]) => (
                  <label key={v} className={`cursor-pointer text-center text-sm font-medium px-3 py-2.5 rounded-lg border ${accountType === v ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'}`}>
                    <input type="radio" name="accountType" value={v} checked={accountType === v} onChange={() => { setAccountType(v); setError(''); setFieldErrors({}); }} className="sr-only" />{label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Full Name</label>
              <div className="relative">
                <User className="w-5 h-5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  className="w-full pl-10 pr-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                  placeholder="John Doe"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Email</label>
              <div className="relative">
                <Mail className="w-5 h-5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  className="w-full pl-10 pr-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                  placeholder="you@example.com"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Password</label>
              <div className="relative">
                <Lock className="w-5 h-5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  className="w-full pl-10 pr-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                  placeholder="At least 8 characters, letters and numbers"
                />
              </div>
            </div>
            {isWorker && (
              <>
                <div>
                  <label htmlFor="w-confirm" className="block text-sm font-medium text-stone-700 mb-1">Confirm password</label>
                  <input id="w-confirm" type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password"
                    className="w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none" />
                  {fieldErrors.confirm && <p role="alert" className="text-sm text-red-600 mt-1">{fieldErrors.confirm}</p>}
                </div>
                <WorkerFields values={worker} errors={fieldErrors} onChange={(k, v) => setWorker(w => ({ ...w, [k]: v }))} />
                <p className="text-xs text-stone-500 bg-stone-50 border border-stone-200 rounded-lg p-3">Your application will be reviewed by a BuildPro administrator. Until it is approved you will not appear in the Labour Directory and nobody can see your phone number.</p>
              </>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-amber-600 hover:bg-amber-700 text-white font-medium py-2.5 rounded-lg transition-colors disabled:opacity-50"
            >
              {loading ? (isWorker ? 'Submitting…' : 'Creating account...') : isWorker ? 'Register and submit application' : 'Sign Up'}
            </button>
          </form>
          )}

          <p className="text-center text-sm text-stone-600 mt-6">
            Already have an account?{' '}
            <Link to="/login" className="text-amber-600 font-medium hover:text-amber-700">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
