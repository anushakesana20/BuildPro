import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { APPLICATIONS_MIGRATION, approveWorkerApplication, isApplicationsSetupError, listWorkerApplications, rejectWorkerApplication, type ApplicationStatus, type WorkerApplication } from '@/lib/workerApplications';
import { FlashBanner, inputCls, type Flash } from './AdminUi';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const BADGE: Record<ApplicationStatus, string> = { pending: 'bg-amber-100 text-amber-800', approved: 'bg-green-100 text-green-800', rejected: 'bg-red-100 text-red-700' };

/** Admin → Labour → Worker applications. Every action is a database function that checks is_admin(); the buttons are only a convenience. */
export default function WorkerApplicationsAdmin({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<WorkerApplication[] | null>(null);
  const [setupMissing, setSetupMissing] = useState(false);
  const [filter, setFilter] = useState<ApplicationStatus>('pending');
  const [openId, setOpenId] = useState<string | null>(null);
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);

  const load = useCallback(async () => {
    try { setRows(await listWorkerApplications(supabase)); setSetupMissing(false); }
    catch (e) { setRows([]); if (isApplicationsSetupError(e)) setSetupMissing(true); else setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not load applications.' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => ({ pending: (rows ?? []).filter(r => r.status === 'pending').length, approved: (rows ?? []).filter(r => r.status === 'approved').length, rejected: (rows ?? []).filter(r => r.status === 'rejected').length }), [rows]);
  const shown = (rows ?? []).filter(r => r.status === filter);
  const reset = () => { setMode(null); setText(''); setFieldError(''); };

  const act = async (a: WorkerApplication) => {
    if (busy || !mode) return;
    setFieldError(''); setFlash(null);
    if (mode === 'approve' && text.trim().length < 3) { setFieldError('Add a short note describing how you verified this worker (for example: phone call, ID checked).'); return; }
    if (mode === 'reject' && text.trim().length < 5) { setFieldError('Give the applicant a reason (at least 5 characters).'); return; }
    setBusy(true);
    try {
      if (mode === 'approve') { await approveWorkerApplication(supabase, a.id, text); setFlash({ ok: true, text: `${a.full_name} is approved, verified and linked to their own account. They now appear in the Labour Directory.` }); }
      else { await rejectWorkerApplication(supabase, a.id, text); setFlash({ ok: true, text: `Application from ${a.full_name} rejected. The reason is shown to the applicant.` }); }
      reset(); setOpenId(null); await load(); onChanged?.();
    } catch (e) { setFlash({ ok: false, text: e instanceof Error ? e.message : 'The action failed. Nothing was changed.' }); }   // nothing is reported as done unless the server confirmed it
    finally { setBusy(false); }
  };

  if (setupMissing) return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" />Worker registration is not set up yet</p>
      <p className="mt-1">Apply <code>{APPLICATIONS_MIGRATION}</code> in the Supabase SQL editor (steps: docs/WORKER_REGISTRATION_SETUP.md), then <button onClick={load} className="underline">check again</button>.</p>
    </div>
  );

  return (
    <div>
      <p className="text-sm text-stone-600 mb-3 max-w-3xl">People who registered as workers appear here. Approving creates their <strong>verified</strong> labour profile and links it to <strong>their own account</strong> in one step: no e-mail address to copy. Nothing is public until you approve.</p>
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Application status">
        {(['pending', 'approved', 'rejected'] as ApplicationStatus[]).map(f => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => { setFilter(f); setOpenId(null); reset(); }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${filter === f ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'}`}>{f[0].toUpperCase() + f.slice(1)} ({counts[f]})</button>
        ))}
      </div>
      <FlashBanner flash={flash} />
      <div className="space-y-3">
        {rows === null && <p role="status" className="text-sm text-stone-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading applications…</p>}
        {rows !== null && shown.length === 0 && <p className="bg-white border border-stone-200 rounded-xl p-6 text-center text-sm text-stone-500">{filter === 'pending' ? 'No applications are waiting for review.' : `No ${filter} applications.`}</p>}
        {shown.map(a => {
          const open = openId === a.id;
          return (
            <article key={a.id} className="bg-white border border-stone-200 rounded-xl p-4" data-testid="application-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><div className="font-semibold text-stone-900">{a.full_name} <span className={`ml-2 text-[11px] px-2 py-0.5 rounded-full ${BADGE[a.status]}`}>{a.status}</span></div>
                  <div className="text-sm text-stone-600">{a.trade} · {a.city} · {a.experience_years} yr · {a.availability}</div><div className="text-xs text-stone-400">Applied {when(a.created_at)}</div></div>
                <button onClick={() => { setOpenId(open ? null : a.id); reset(); }} aria-expanded={open} className="text-sm px-3 py-1.5 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50">{open ? 'Hide details' : 'Review details'}</button>
              </div>
              {open && (
                <div className="mt-4 border-t border-stone-100 pt-4">
                  <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                    <div><dt className="text-stone-500">E-mail (account)</dt><dd>{a.email}</dd></div><div><dt className="text-stone-500">Phone</dt><dd>{a.phone}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-stone-500">Description / skills</dt><dd className="whitespace-pre-wrap">{a.description}</dd></div>
                    {a.status === 'rejected' && <div className="sm:col-span-2"><dt className="text-stone-500">Rejection reason ({when(a.reviewed_at)})</dt><dd>{a.rejection_reason}</dd></div>}
                    {a.status === 'approved' && <div className="sm:col-span-2"><dt className="text-stone-500">Approved {when(a.reviewed_at)} · verification note</dt><dd>{a.review_notes}</dd></div>}
                  </dl>
                  {a.status === 'pending' && (
                    <div className="mt-4">
                      {!mode ? (
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => { setMode('approve'); setText(''); setFieldError(''); }} className="inline-flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white"><CheckCircle2 className="w-4 h-4" />Approve</button>
                          <button onClick={() => { setMode('reject'); setText(''); setFieldError(''); }} className="inline-flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50"><XCircle className="w-4 h-4" />Reject…</button>
                        </div>
                      ) : (
                        <div>
                          <label htmlFor={`note-${a.id}`} className="block text-sm font-medium text-stone-700 mb-1">{mode === 'approve' ? 'How did you verify this worker? (stored with the profile)' : 'Reason for rejection (shown to the applicant)'}</label>
                          <textarea id={`note-${a.id}`} rows={2} className={inputCls} value={text} maxLength={500} onChange={e => { setText(e.target.value); setFieldError(''); }} />
                          {fieldError && <p role="alert" className="text-sm text-red-600 mt-1">{fieldError}</p>}
                          <div className="flex gap-2 mt-2">
                            <button onClick={() => act(a)} disabled={busy} className={`inline-flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg text-white disabled:opacity-60 ${mode === 'approve' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}`}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{mode === 'approve' ? 'Confirm approval' : 'Confirm rejection'}</button>
                            <button onClick={reset} disabled={busy} className="text-sm px-3 py-2 rounded-lg border border-stone-300 text-stone-700">Cancel</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
