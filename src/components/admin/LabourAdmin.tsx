import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, ShieldCheck, ShieldX, Clock, Link2, Link2Off } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { deleteLabour, fetchLabourAdmin, saveLabour, setLabourVerification, type LabourAdminRow } from '@/lib/db';
import { adminLinkWorkerAccount, adminUnlinkWorkerAccount, fetchLinkedLabourIds } from '@/lib/messaging';
import { validateLabour } from '@/utils/validators';
import { LABOUR_CATEGORIES } from '@/data/constants';
import { Field, FlashBanner, inputCls, type Flash } from './AdminUi';
import WorkerApplicationsAdmin from './WorkerApplicationsAdmin';

const EMPTY = { id: '', name: '', category: LABOUR_CATEGORIES[0] ?? 'Mason', trade: '', location: '', experience: '0', rating: '0', completed_jobs: '0', availability: 'Available', description: '', contact: '' };
type Filter = 'all' | 'pending' | 'verified' | 'rejected' | 'sample';

const statusBadge = (r: LabourAdminRow) => {
  if (r.is_demo || r.verification_status === 'sample') return <span className="text-[11px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-700">Sample (not real)</span>;
  if (r.verification_status === 'verified') return <span className="text-[11px] px-2 py-0.5 rounded-full bg-green-100 text-green-800">Verified</span>;
  if (r.verification_status === 'rejected') return <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-700">Rejected</span>;
  return <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Pending</span>;
};

export default function LabourAdmin() {
  const [view, setView] = useState<'records' | 'applications'>('records');
  const [rows, setRows] = useState<LabourAdminRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>('pending');
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState<Set<string>>(new Set());   // profiles with a registered worker account (messaging on)

  const load = useCallback(async () => {
    fetchLinkedLabourIds(supabase).then(setLinked).catch(() => setLinked(new Set()));
    try { setRows(await fetchLabourAdmin(supabase)); } catch (e) { setRows([]); setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not load labour records.' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows ?? []).filter(r => filter === 'all' || (filter === 'sample' ? r.is_demo || r.verification_status === 'sample' : !r.is_demo && r.verification_status === filter)), [rows, filter]);
  const counts = useMemo(() => {
    const all = rows ?? [];
    const isSample = (r: LabourAdminRow) => r.is_demo || r.verification_status === 'sample';
    const real = (k: string) => all.filter(r => !isSample(r) && r.verification_status === k).length;
    return { pending: real('pending'), verified: real('verified'), rejected: real('rejected'), sample: all.filter(isSample).length };
  }, [rows]);

  const edit = (r: LabourAdminRow) => { setErrors({}); setFlash(null); setForm({ id: r.id, name: r.name, category: r.category, trade: r.trade ?? '', location: r.location, experience: String(r.experience), rating: String(r.rating), completed_jobs: String(r.completed_jobs), availability: r.availability || 'Available', description: r.description ?? '', contact: r.contact ?? '' }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const v = validateLabour({ ...form, id: form.id || undefined, experience: Number(form.experience), rating: Number(form.rating), completed_jobs: Number(form.completed_jobs) });
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors({}); setBusy(true); setFlash(null);
    try {
      const saved = await saveLabour(supabase, v.value);
      setFlash({ ok: true, text: form.id ? `Updated ${saved.name}.` : `Added ${saved.name} as PENDING. It is not public until you verify it.` });
      setForm(null);
      await load();
    } catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' }); }
    finally { setBusy(false); }
  };

  const linkAccount = async (r: LabourAdminRow) => {
    setFlash(null);
    const email = (window.prompt(`E-mail address of the registered BuildPro account that belongs to ${r.name}:`) ?? '').trim();
    if (!email) return;
    try { await adminLinkWorkerAccount(supabase, r.id, email); setFlash({ ok: true, text: `${r.name} can now receive messages at that account.` }); await load(); }
    catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not link the account.' }); }
  };
  const unlinkAccount = async (r: LabourAdminRow) => {
    setFlash(null);
    if (!window.confirm(`Stop ${r.name} from receiving messages? Existing conversations are kept.`)) return;
    try { await adminUnlinkWorkerAccount(supabase, r.id); setFlash({ ok: true, text: `${r.name} no longer receives messages.` }); await load(); }
    catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not unlink the account.' }); }
  };

  const verify = async (r: LabourAdminRow, status: 'verified' | 'rejected' | 'pending') => {
    setFlash(null);
    const notes = status === 'verified' ? (window.prompt('How did you verify this worker? (e.g. ID checked, phone call, site visit)') ?? '') : '';
    if (status === 'verified' && !notes.trim()) { setFlash({ ok: false, text: 'Verification needs a note describing how the worker was verified.' }); return; }
    try { await setLabourVerification(supabase, r.id, status, notes.trim() || undefined); setFlash({ ok: true, text: `${r.name} is now ${status}.` }); await load(); }
    catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not change the status.' }); }
  };

  const remove = async (r: LabourAdminRow) => {
    if (!confirm(`Delete ${r.name}? This cannot be undone.`)) return;
    setFlash(null);
    try { await deleteLabour(supabase, r.id); setFlash({ ok: true, text: `Deleted ${r.name}.` }); await load(); }
    catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not delete.' }); }
  };

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(f => (f ? { ...f, [k]: e.target.value } : f));

  const switcher = (
    <div className="flex gap-2 mb-4" role="tablist" aria-label="Labour section">
      {([['records', 'Labour records'], ['applications', 'Worker applications']] as const).map(([v, label]) => (
        <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-4 py-2 rounded-lg text-sm font-medium ${view === v ? 'bg-stone-800 text-white' : 'bg-white border border-stone-300 text-stone-700 hover:bg-stone-50'}`}>{label}</button>
      ))}
    </div>
  );
  if (view === 'applications') return <div>{switcher}<WorkerApplicationsAdmin onChanged={() => { load(); }} /></div>;

  return (
    <div>
      {switcher}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <p className="text-sm text-stone-600 max-w-2xl">Add real workers here, then verify them after checking identity and contact. Only <strong>verified</strong> records are public and show a phone number. Sample records can never be verified.</p>
        <button onClick={() => { setErrors({}); setFlash(null); setForm({ ...EMPTY }); }} className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-3 py-2 rounded-lg text-sm font-medium"><Plus className="w-4 h-4" />Add worker</button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Labour status filter">
        {(['pending', 'verified', 'rejected', 'sample', 'all'] as Filter[]).map(f => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-full text-xs font-medium border ${filter === f ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-600 border-stone-300'}`}>
            {f[0].toUpperCase() + f.slice(1)}{f !== 'all' && ` (${counts[f]})`}
          </button>
        ))}
      </div>
      <FlashBanner flash={flash} />
      {form && (
        <form onSubmit={submit} noValidate className="bg-white border border-stone-200 rounded-xl p-4 mb-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-label="Labour record form">
          <Field label="Name" htmlFor="l-name" error={errors.name}><input id="l-name" className={inputCls} value={form.name} onChange={set('name')} maxLength={120} /></Field>
          <Field label="Trade / category" htmlFor="l-cat" error={errors.category}><select id="l-cat" className={inputCls} value={form.category} onChange={set('category')}>{LABOUR_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Location (city)" htmlFor="l-loc" error={errors.location}><input id="l-loc" className={inputCls} value={form.location} onChange={set('location')} maxLength={80} /></Field>
          <Field label="Experience (years)" htmlFor="l-exp" error={errors.experience}><input id="l-exp" inputMode="numeric" className={inputCls} value={form.experience} onChange={set('experience')} /></Field>
          <Field label="Contact number" htmlFor="l-contact" error={errors.contact}><input id="l-contact" className={inputCls} value={form.contact} onChange={set('contact')} maxLength={20} /></Field>
          <Field label="Availability" htmlFor="l-av" error={errors.availability}><select id="l-av" className={inputCls} value={form.availability} onChange={set('availability')}><option>Available</option><option>Busy</option><option>Unavailable</option></select></Field>
          <Field label="Rating (0–5, optional)" htmlFor="l-rate" error={errors.rating}><input id="l-rate" inputMode="decimal" className={inputCls} value={form.rating} onChange={set('rating')} /></Field>
          <Field label="Completed jobs (optional)" htmlFor="l-jobs" error={errors.completed_jobs}><input id="l-jobs" inputMode="numeric" className={inputCls} value={form.completed_jobs} onChange={set('completed_jobs')} /></Field>
          <div className="sm:col-span-2 lg:col-span-3"><Field label="Description (optional)" htmlFor="l-desc"><textarea id="l-desc" rows={2} className={inputCls} value={form.description} onChange={set('description')} maxLength={1000} /></Field></div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
            <button type="submit" disabled={busy} className="bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg text-sm font-medium">{busy ? 'Saving…' : form.id ? 'Update record' : 'Add as pending'}</button>
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-lg text-sm border border-stone-300 text-stone-700">Cancel</button>
          </div>
        </form>
      )}
      <div className="bg-white rounded-xl border border-stone-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-stone-50 border-b border-stone-200 text-left text-stone-500"><th className="py-2.5 px-3">Worker</th><th className="py-2.5 px-3">Trade</th><th className="py-2.5 px-3">Location</th><th className="py-2.5 px-3">Status</th><th className="py-2.5 px-3" /></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={5} className="py-6 text-center text-stone-500">Loading…</td></tr>}
            {rows !== null && shown.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-stone-500">No records in this view.</td></tr>}
            {shown.map(r => {
              const isSample = r.is_demo || r.verification_status === 'sample';
              return (
                <tr key={r.id} className="border-b border-stone-100 align-top">
                  <td className="py-2.5 px-3 font-medium text-stone-800">{r.name}<div className="text-xs text-stone-500">{isSample ? 'no contact shown publicly' : r.contact}</div></td>
                  <td className="py-2.5 px-3 text-stone-600">{r.trade || r.category}</td>
                  <td className="py-2.5 px-3 text-stone-600">{r.location}</td>
                  <td className="py-2.5 px-3">{statusBadge(r)}{r.verified_at && <div className="text-[11px] text-stone-500 mt-1">{new Date(r.verified_at).toLocaleDateString('en-IN')}</div>}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-right">
                    {!isSample && r.verification_status !== 'verified' && <button onClick={() => verify(r, 'verified')} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-green-300 text-green-700 hover:bg-green-50 mr-1"><ShieldCheck className="w-3.5 h-3.5" />Verify</button>}
                    {!isSample && r.verification_status !== 'rejected' && <button onClick={() => verify(r, 'rejected')} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-red-300 text-red-700 hover:bg-red-50 mr-1"><ShieldX className="w-3.5 h-3.5" />Reject</button>}
                    {!isSample && r.verification_status === 'verified' && <button onClick={() => verify(r, 'pending')} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-stone-300 text-stone-600 mr-1"><Clock className="w-3.5 h-3.5" />Unverify</button>}
                    {!isSample && r.verification_status === 'verified' && (linked.has(r.id)
                      ? <button onClick={() => unlinkAccount(r)} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-stone-300 text-stone-600 mr-1"><Link2Off className="w-3.5 h-3.5" />Unlink account</button>
                      : <button onClick={() => linkAccount(r)} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-blue-300 text-blue-700 hover:bg-blue-50 mr-1"><Link2 className="w-3.5 h-3.5" />Link account</button>)}
                    <button onClick={() => edit(r)} aria-label={`Edit ${r.name}`} className="p-1.5 text-stone-500 hover:text-amber-700"><Pencil className="w-4 h-4" /></button>
                    <button onClick={() => remove(r)} aria-label={`Delete ${r.name}`} className="p-1.5 text-stone-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
