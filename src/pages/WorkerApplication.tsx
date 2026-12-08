import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, Loader2, MessageSquare, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import WorkerFields from '@/components/WorkerFields';
import { APPLICATIONS_MIGRATION, EMPTY_WORKER_FORM, draftFromMetadata, isApplicationsSetupError, submitWorkerApplication, validateWorkerForm, type WorkerFormValues } from '@/lib/workerApplications';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

function Shell({ children }: { children: React.ReactNode }) { return <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10"><h1 className="text-3xl font-bold text-stone-900 mb-6">Worker Application</h1>{children}</div>; }

/** The signed-in person's worker application: status (pending / approved / rejected), or the form to apply (or apply again). */
export default function WorkerApplication() {
  const { user, isAdmin, workerApplication: app, refreshWorkerApplication } = useAuth();
  const location = useLocation();
  const st = (location.state ?? {}) as { justSubmitted?: boolean; submitError?: string };
  const [loaded, setLoaded] = useState(false);
  const [setupMissing, setSetupMissing] = useState(false);
  const [values, setValues] = useState<WorkerFormValues>(() => ({ ...EMPTY_WORKER_FORM, ...(draftFromMetadata(user?.user_metadata) ?? { full_name: String(user?.user_metadata?.name ?? '') }) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState(st.submitError ?? '');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(st.justSubmitted === true);
  const [reapply, setReapply] = useState(false);

  useEffect(() => { (async () => { await refreshWorkerApplication(); setLoaded(true); })(); }, [refreshWorkerApplication]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(''); setErrors({});
    const v = validateWorkerForm(values);
    if (!v.ok) { setErrors(v.errors); setError('Please correct the highlighted fields.'); return; }
    setBusy(true);
    try { await submitWorkerApplication(supabase, values); setDone(true); setReapply(false); await refreshWorkerApplication(); }   // success only after the server confirmed the saved application
    catch (err) { if (isApplicationsSetupError(err)) setSetupMissing(true); setError(err instanceof Error ? err.message : 'Your application could not be submitted.'); }
    finally { setBusy(false); }
  };

  if (isAdmin) return <Shell><p className="rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-700">Administrator accounts review worker applications (Admin → Labour → Worker applications) and cannot register as workers.</p></Shell>;
  if (!loaded) return <Shell><p role="status" className="text-sm text-stone-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading your application…</p></Shell>;

  const showForm = !app || (app.status === 'rejected' && reapply);
  return (
    <Shell>
      {setupMissing && <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><p className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" />Worker registration is not set up on this server yet</p><p className="mt-1">An administrator must apply <code>{APPLICATIONS_MIGRATION}</code> (docs/WORKER_REGISTRATION_SETUP.md). Your account is fine and your details are not lost.</p></div>}
      {done && app?.status === 'pending' && <div role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />Application submitted. It was saved with status Pending.</div>}

      {app?.status === 'pending' && (
        <div className="bg-white rounded-xl border border-amber-200 p-6" data-testid="status-pending">
          <p className="flex items-center gap-2 text-lg font-semibold text-amber-800"><Clock className="w-5 h-5" />Awaiting administrator approval</p>
          <p className="text-sm text-stone-600 mt-2">Thank you, {app.full_name}. Your application was submitted on {when(app.created_at)}. An administrator will review your details. Until it is approved you are <strong>not listed</strong> in the Labour Directory and your phone number is <strong>not shown</strong> to anyone. You can sign in again at any time to see the decision.</p>
          <Details a={app} />
        </div>
      )}
      {app?.status === 'approved' && (
        <div className="bg-white rounded-xl border border-green-200 p-6" data-testid="status-approved">
          <p className="flex items-center gap-2 text-lg font-semibold text-green-800"><CheckCircle2 className="w-5 h-5" />Approved: you are a verified BuildPro worker</p>
          <p className="text-sm text-stone-600 mt-2">Approved on {when(app.reviewed_at)}. Customers can now find you in the Labour Directory, call you and send you private messages.</p>
          <div className="flex flex-wrap gap-3 mt-4">
            {app.labour_id && <Link to={`/labour/${app.labour_id}`} className="px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700">View my public profile</Link>}
            <Link to="/messages" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-stone-300 text-stone-700 hover:bg-stone-50"><MessageSquare className="w-4 h-4" />Open my messages</Link>
          </div>
          <Details a={app} />
        </div>
      )}
      {app?.status === 'rejected' && !reapply && (
        <div className="bg-white rounded-xl border border-red-200 p-6" data-testid="status-rejected">
          <p className="flex items-center gap-2 text-lg font-semibold text-red-800"><XCircle className="w-5 h-5" />Application not approved</p>
          <p className="text-sm text-stone-600 mt-2">Reviewed on {when(app.reviewed_at)}.</p>
          <p className="text-sm mt-2"><strong>Reason given by the administrator:</strong> {app.rejection_reason}</p>
          <button type="button" onClick={() => { setValues(v => ({ ...v, full_name: app.full_name, phone: app.phone, city: app.city, trade: app.trade, experience_years: String(app.experience_years), availability: app.availability, description: app.description })); setReapply(true); }}
            className="mt-4 px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700">Correct my details and apply again</button>
        </div>
      )}

      {showForm && !setupMissing && (
        <form onSubmit={submit} noValidate className="bg-white rounded-xl border border-stone-200 p-6 space-y-4" aria-label="Worker application form">
          <p className="text-sm text-stone-600">{reapply ? 'Update your details and submit a new application.' : 'Apply to be listed as a worker. An administrator reviews every application before it becomes public.'}</p>
          {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{error}</div>}
          <WorkerFields values={values} errors={errors} onChange={(k, v) => setValues(x => ({ ...x, [k]: v }))} showName idPrefix="app" />
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-medium px-5 py-2.5 rounded-lg text-sm">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Submitting…' : 'Submit application'}</button>
        </form>
      )}
      {!showForm && error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    </Shell>
  );
}

function Details({ a }: { a: { full_name: string; email: string; phone: string; city: string; trade: string; experience_years: number; availability: string; description: string } }) {
  return (
    <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 mt-5 text-sm border-t border-stone-100 pt-4">
      {([['Name', a.full_name], ['E-mail', a.email], ['Phone', a.phone], ['City', a.city], ['Trade', a.trade], ['Experience', `${a.experience_years} year${a.experience_years === 1 ? '' : 's'}`], ['Availability', a.availability]] as const).map(([k, v]) => <div key={k}><dt className="text-stone-500">{k}</dt><dd className="text-stone-800">{v}</dd></div>)}
      <div className="sm:col-span-2"><dt className="text-stone-500">Description / skills</dt><dd className="text-stone-800 whitespace-pre-wrap">{a.description}</dd></div>
    </dl>
  );
}
