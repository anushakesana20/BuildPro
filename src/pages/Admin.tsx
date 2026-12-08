import { useEffect, useState } from 'react';
import { Shield, Users, FolderOpen, Package, HardHat, Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchPlatformStats } from '@/lib/db';
import { describeDbError } from '@/lib/errors';
import type { PlatformStats } from '@/types';
import MaterialsAdmin from '@/components/admin/MaterialsAdmin';
import LabourAdmin from '@/components/admin/LabourAdmin';
import { FlashBanner, type Flash } from '@/components/admin/AdminUi';

type Tab = 'overview' | 'materials' | 'labour' | 'messages';
interface Msg { id: string; name: string; email: string; subject: string; message: string; status: string; created_at: string }

function Overview() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { fetchPlatformStats(supabase).then(setStats).catch(e => setError(e instanceof Error ? e.message : 'Could not load statistics.')); }, []);
  if (error) return <FlashBanner flash={{ ok: false, text: error }} />;
  if (!stats) return <p className="text-stone-500">Loading statistics…</p>;
  const tile = (icon: React.ReactNode, label: string, value: number | string, sub?: string) => (
    <div className="bg-white rounded-xl border border-stone-200 p-5"><div className="flex items-center gap-2 text-stone-500 text-sm">{icon}{label}</div><div className="text-3xl font-bold text-stone-900 mt-1">{value}</div>{sub && <div className="text-xs text-stone-500 mt-1">{sub}</div>}</div>
  );
  const lab = stats.labour_by_status ?? {};
  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {tile(<Users className="w-4 h-4" />, 'Registered users', stats.users, `${stats.admins} administrator(s)`)}
        {tile(<FolderOpen className="w-4 h-4" />, 'Projects', stats.projects_total, `${stats.projects_last_30_days} in the last 30 days`)}
        {tile(<Package className="w-4 h-4" />, 'Active material rates', stats.materials_active, `${stats.materials_market_verified} market-verified`)}
        {tile(<Mail className="w-4 h-4" />, 'New messages', stats.contact_messages_new)}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-stone-200 p-5"><h3 className="font-semibold text-stone-900 mb-2">Projects by status</h3>
          {Object.keys(stats.projects_by_status ?? {}).length === 0 ? <p className="text-sm text-stone-500">No projects yet.</p> : <ul className="text-sm text-stone-700 space-y-1">{Object.entries(stats.projects_by_status).map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize">{k.replace('_', ' ')}</span><strong>{v}</strong></li>)}</ul>}</div>
        <div className="bg-white rounded-xl border border-stone-200 p-5"><h3 className="font-semibold text-stone-900 mb-2 flex items-center gap-1"><HardHat className="w-4 h-4" />Labour records</h3>
          <ul className="text-sm text-stone-700 space-y-1">{['verified', 'pending', 'rejected', 'sample'].map(k => <li key={k} className="flex justify-between"><span className="capitalize">{k}</span><strong>{lab[k] ?? 0}</strong></li>)}</ul>
          {(lab.verified ?? 0) === 0 && <p className="text-xs text-amber-700 mt-2">No verified workers yet: the public directory shows sample profiles only.</p>}</div>
      </div>
      <p className="text-xs text-stone-400">Generated {new Date(stats.generated_at).toLocaleString()}</p>
    </div>
  );
}

function Messages() {
  const [rows, setRows] = useState<Msg[] | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const load = async () => {
    const res = await supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200);
    if (res.error) { setFlash({ ok: false, text: describeDbError(res.error, 'load messages') }); setRows([]); } else setRows((res.data ?? []) as Msg[]);
  };
  useEffect(() => { load(); }, []);
  const setStatus = async (id: string, status: string) => {
    setFlash(null);
    const res = await supabase.from('contact_messages').update({ status }).eq('id', id).select('id');
    if (res.error || !res.data?.length) setFlash({ ok: false, text: res.error ? describeDbError(res.error, 'update the message') : 'The message was not updated.' }); else await load();
  };
  return (
    <div>
      <FlashBanner flash={flash} />
      {rows === null ? <p className="text-stone-500">Loading…</p> : rows.length === 0 ? <p className="text-stone-500">No messages yet.</p> : (
        <ul className="space-y-3">{rows.map(m => (
          <li key={m.id} className="bg-white rounded-xl border border-stone-200 p-4">
            <div className="flex flex-wrap justify-between gap-2"><div><strong className="text-stone-900">{m.name}</strong> <a className="text-amber-700 text-sm underline" href={`mailto:${m.email}`}>{m.email}</a></div><span className="text-xs text-stone-500">{new Date(m.created_at).toLocaleString()}</span></div>
            {m.subject && <div className="text-sm font-medium text-stone-800 mt-1">{m.subject}</div>}
            <p className="text-sm text-stone-700 mt-1 whitespace-pre-wrap break-words">{m.message}</p>
            <div className="mt-2 flex items-center gap-2 text-xs"><span className="text-stone-500">Status:</span>
              {['new', 'read', 'resolved'].map(s => <button key={s} onClick={() => setStatus(m.id, s)} disabled={m.status === s} className={`px-2 py-0.5 rounded-full border ${m.status === s ? 'bg-amber-600 text-white border-amber-600' : 'border-stone-300 text-stone-600 hover:bg-stone-50'}`}>{s}</button>)}</div>
          </li>))}</ul>)}
    </div>
  );
}

export default function Admin() {
  const [tab, setTab] = useState<Tab>('overview');
  const tabs: { id: Tab; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'materials', label: 'Materials & rates' }, { id: 'labour', label: 'Labour' }, { id: 'messages', label: 'Messages' }];
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex items-center gap-3 mb-1"><Shield className="w-7 h-7 text-amber-600" /><h1 className="text-3xl font-bold text-stone-900">Administration</h1></div>
      <p className="text-stone-600 mb-6">Access to this area is enforced by the database. Every action below is checked on the server.</p>
      <div className="flex flex-wrap gap-2 mb-6 border-b border-stone-200 pb-3" role="tablist">
        {tabs.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === t.id ? 'bg-amber-600 text-white' : 'bg-white border border-stone-300 text-stone-700 hover:bg-stone-50'}`}>{t.label}</button>)}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'materials' && <MaterialsAdmin />}
      {tab === 'labour' && <LabourAdmin />}
      {tab === 'messages' && <Messages />}
    </div>
  );
}
