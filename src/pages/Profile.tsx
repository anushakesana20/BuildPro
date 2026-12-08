import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

export default function Profile() {
  const { user, profile, updateProfile, updatePassword, isAdmin } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setFullName(profile?.full_name || (user?.user_metadata?.name as string) || '');
    setPhone(profile?.phone ?? '');
    setCity(profile?.city ?? '');
  }, [profile, user]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!fullName.trim()) { setMsg({ ok: false, text: 'Please enter your name.' }); return; }
    if (phone.trim() && !/^[0-9+() -]{6,20}$/.test(phone.trim())) { setMsg({ ok: false, text: 'Phone may contain digits, +, spaces, brackets and dashes (6–20 characters).' }); return; }
    setBusy(true);
    const { error } = await updateProfile({ full_name: fullName.trim(), phone: phone.trim() || null, city: city.trim() || null });
    setBusy(false);
    setMsg(error ? { ok: false, text: error } : { ok: true, text: 'Profile saved.' });
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (pw !== pw2) { setPwMsg({ ok: false, text: 'The two passwords do not match.' }); return; }
    const { error } = await updatePassword(pw);
    if (error) setPwMsg({ ok: false, text: error }); else { setPwMsg({ ok: true, text: 'Password updated.' }); setPw(''); setPw2(''); }
  };

  const Banner = ({ m }: { m: { ok: boolean; text: string } | null }) => m ? (
    <div role={m.ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${m.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
      {m.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5" /> : <AlertCircle className="w-4 h-4 mt-0.5" />}{m.text}
    </div>
  ) : null;
  const input = 'w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none';

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-stone-900">Your profile</h1>
        <p className="text-stone-600 mt-1">{user?.email} {isAdmin && <span className="ml-2 text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">Administrator</span>}</p>
      </div>
      {!profile && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Your profile record could not be loaded. The latest database migrations may not be applied yet, so changes cannot be saved.</div>}
      <form onSubmit={save} className="bg-white rounded-xl border border-stone-200 p-6 space-y-4" noValidate>
        <h2 className="font-semibold text-stone-900">Personal details</h2>
        <Banner m={msg} />
        <div><label htmlFor="pf-name" className="block text-sm font-medium text-stone-700 mb-1">Full name</label><input id="pf-name" className={input} value={fullName} onChange={e => setFullName(e.target.value)} maxLength={120} /></div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label htmlFor="pf-phone" className="block text-sm font-medium text-stone-700 mb-1">Phone (optional)</label><input id="pf-phone" className={input} value={phone} onChange={e => setPhone(e.target.value)} maxLength={20} /></div>
          <div><label htmlFor="pf-city" className="block text-sm font-medium text-stone-700 mb-1">City (optional)</label><input id="pf-city" className={input} value={city} onChange={e => setCity(e.target.value)} maxLength={80} /></div>
        </div>
        <button type="submit" disabled={busy || !profile} className="bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-5 py-2.5 rounded-lg font-medium">{busy ? 'Saving…' : 'Save profile'}</button>
      </form>
      <form onSubmit={changePassword} className="bg-white rounded-xl border border-stone-200 p-6 space-y-4" noValidate>
        <h2 className="font-semibold text-stone-900">Change password</h2>
        <Banner m={pwMsg} />
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label htmlFor="pf-pw" className="block text-sm font-medium text-stone-700 mb-1">New password</label><input id="pf-pw" type="password" autoComplete="new-password" className={input} value={pw} onChange={e => setPw(e.target.value)} /></div>
          <div><label htmlFor="pf-pw2" className="block text-sm font-medium text-stone-700 mb-1">Confirm</label><input id="pf-pw2" type="password" autoComplete="new-password" className={input} value={pw2} onChange={e => setPw2(e.target.value)} /></div>
        </div>
        <button type="submit" className="bg-stone-800 hover:bg-stone-900 text-white px-5 py-2.5 rounded-lg font-medium">Update password</button>
      </form>
      <p className="text-sm text-stone-500">Looking for your saved projects? <Link to="/projects" className="text-amber-600 hover:text-amber-700">Open My Projects</Link>.</p>
    </div>
  );
}
