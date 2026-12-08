import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { deleteMaterial, fetchMaterials, saveMaterial } from '@/lib/db';
import { validateMaterial } from '@/utils/validators';
import type { MaterialRate } from '@/types';
import { Field, FlashBanner, inputCls, type Flash } from './AdminUi';

const EMPTY = { id: '', name: '', category: 'general', unit: '', current_rate: '', location: 'Default (not location-specific)', rate_source: '', is_market_verified: false, is_active: true };

export default function MaterialsAdmin() {
  const [rows, setRows] = useState<MaterialRate[] | null>(null);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await fetchMaterials(supabase)); } catch (e) { setRows([]); setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not load materials.' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (m: MaterialRate) => { setErrors({}); setFlash(null); setForm({ id: m.id, name: m.name, category: m.category, unit: m.unit, current_rate: String(m.current_rate), location: m.location, rate_source: m.rate_source, is_market_verified: m.is_market_verified, is_active: m.is_active }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const v = validateMaterial({ ...form, id: form.id || undefined });
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors({}); setBusy(true); setFlash(null);
    try {
      const saved = await saveMaterial(supabase, v.value);
      setFlash({ ok: true, text: `Saved “${saved.name}”. Last-updated date is now ${new Date(saved.rate_updated_at).toLocaleDateString('en-IN')}.` });
      setForm(null);
      await load();
    } catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' }); }
    finally { setBusy(false); }
  };

  const remove = async (m: MaterialRate) => {
    if (!confirm(`Delete the rate “${m.name}” (${m.location})? Projects keep their own saved estimates.`)) return;
    setFlash(null);
    try { await deleteMaterial(supabase, m.id); setFlash({ ok: true, text: `Deleted “${m.name}”.` }); await load(); }
    catch (err) { setFlash({ ok: false, text: err instanceof Error ? err.message : 'Could not delete.' }); }
  };

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => (f ? { ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } : f));

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-stone-600 max-w-2xl">Rates are editable. Enter a real source for every change. Tick “market verified” only when the number comes from an actual quote or published index; the default planning values are not market quotes.</p>
        <button onClick={() => { setErrors({}); setFlash(null); setForm({ ...EMPTY }); }} className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-3 py-2 rounded-lg text-sm font-medium shrink-0"><Plus className="w-4 h-4" />Add rate</button>
      </div>
      <FlashBanner flash={flash} />
      {form && (
        <form onSubmit={submit} noValidate className="bg-white border border-stone-200 rounded-xl p-4 mb-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-label="Material rate form">
          <Field label="Material name" htmlFor="m-name" error={errors.name}><input id="m-name" className={inputCls} value={form.name} onChange={set('name')} maxLength={80} /></Field>
          <Field label="Unit (e.g. bag (50 kg), kg)" htmlFor="m-unit" error={errors.unit}><input id="m-unit" className={inputCls} value={form.unit} onChange={set('unit')} maxLength={40} /></Field>
          <Field label="Rate (₹)" htmlFor="m-rate" error={errors.current_rate}><input id="m-rate" inputMode="decimal" className={inputCls} value={form.current_rate} onChange={set('current_rate')} /></Field>
          <Field label="Location" htmlFor="m-loc" error={errors.location}><input id="m-loc" className={inputCls} value={form.location} onChange={set('location')} maxLength={80} /></Field>
          <Field label="Category" htmlFor="m-cat" error={errors.category}><input id="m-cat" className={inputCls} value={form.category} onChange={set('category')} maxLength={40} /></Field>
          <Field label="Rate source (required)" htmlFor="m-src" error={errors.rate_source}><input id="m-src" className={inputCls} value={form.rate_source} onChange={set('rate_source')} maxLength={200} placeholder="e.g. Dealer quote, 3 Nov 2026" /></Field>
          <label className="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={form.is_market_verified} onChange={set('is_market_verified')} />Market verified</label>
          <label className="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} />Active (visible to users)</label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
            <button type="submit" disabled={busy} className="bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg text-sm font-medium">{busy ? 'Saving…' : form.id ? 'Update rate' : 'Create rate'}</button>
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-lg text-sm border border-stone-300 text-stone-700">Cancel</button>
          </div>
        </form>
      )}
      <div className="bg-white rounded-xl border border-stone-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-stone-50 border-b border-stone-200 text-left text-stone-500"><th className="py-2.5 px-3">Material</th><th className="py-2.5 px-3">Rate</th><th className="py-2.5 px-3">Location</th><th className="py-2.5 px-3">Source</th><th className="py-2.5 px-3">Updated</th><th className="py-2.5 px-3">Status</th><th className="py-2.5 px-3" /></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} className="py-6 text-center text-stone-500">Loading…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-stone-500">No rates yet. Add one, or apply the database migrations.</td></tr>}
            {rows?.map(m => (
              <tr key={m.id} className="border-b border-stone-100 align-top">
                <td className="py-2.5 px-3 font-medium text-stone-800">{m.name}<div className="text-xs text-stone-500">{m.unit}</div></td>
                <td className="py-2.5 px-3">₹{Number(m.current_rate).toLocaleString('en-IN')}</td>
                <td className="py-2.5 px-3 text-stone-600">{m.location}</td>
                <td className="py-2.5 px-3 text-stone-600">{m.rate_source}</td>
                <td className="py-2.5 px-3 text-stone-600 whitespace-nowrap">{new Date(m.rate_updated_at).toLocaleDateString('en-IN')}</td>
                <td className="py-2.5 px-3"><span className={`text-[11px] px-2 py-0.5 rounded-full ${m.is_market_verified ? 'bg-green-100 text-green-800' : 'bg-stone-100 text-stone-600'}`}>{m.is_market_verified ? 'Market verified' : 'Planning default'}</span>{!m.is_active && <span className="ml-1 text-[11px] px-2 py-0.5 rounded-full bg-red-50 text-red-700">Hidden</span>}</td>
                <td className="py-2.5 px-3 whitespace-nowrap text-right">
                  <button onClick={() => edit(m)} aria-label={`Edit ${m.name}`} className="p-1.5 text-stone-500 hover:text-amber-700"><Pencil className="w-4 h-4" /></button>
                  <button onClick={() => remove(m)} aria-label={`Delete ${m.name}`} className="p-1.5 text-stone-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
