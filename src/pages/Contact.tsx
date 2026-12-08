import { useState } from 'react';
import { CheckCircle2, AlertCircle, Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { submitContactMessage } from '@/lib/db';
import { validateContact } from '@/utils/validators';

export default function Contact() {
  const { user, profile } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const prefilled = { name: form.name || profile?.full_name || '', email: form.email || user?.email || '' };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const v = validateContact({ ...form, ...prefilled });
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors({});
    setBusy(true);
    try {
      await submitContactMessage(supabase, v.value);
      setStatus({ ok: true, text: 'Thank you — your message was sent. We will reply to the email address you gave.' });
      setForm({ name: '', email: '', subject: '', message: '' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : 'Could not send your message.' });
    } finally {
      setBusy(false);
    }
  };

  const field = 'w-full px-3 py-2.5 border rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none';
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <h1 className="text-3xl font-bold text-stone-900">Contact us</h1>
      <p className="text-stone-600 mt-1">Questions about BuildPro, a bug to report, or a labour listing to suggest? Send us a message.</p>
      <form onSubmit={submit} noValidate className="mt-6 bg-white rounded-xl border border-stone-200 p-6 space-y-4">
        {status && (
          <div role={status.ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${status.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
            {status.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5" /> : <AlertCircle className="w-4 h-4 mt-0.5" />}{status.text}
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="c-name" className="block text-sm font-medium text-stone-700 mb-1">Your name</label>
            <input id="c-name" className={`${field} ${errors.name ? 'border-red-400' : 'border-stone-300'}`} value={prefilled.name} onChange={set('name')} maxLength={120} />
            {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
          </div>
          <div>
            <label htmlFor="c-email" className="block text-sm font-medium text-stone-700 mb-1">Email</label>
            <input id="c-email" type="email" className={`${field} ${errors.email ? 'border-red-400' : 'border-stone-300'}`} value={prefilled.email} onChange={set('email')} maxLength={254} />
            {errors.email && <p className="text-xs text-red-600 mt-1">{errors.email}</p>}
          </div>
        </div>
        <div>
          <label htmlFor="c-subject" className="block text-sm font-medium text-stone-700 mb-1">Subject (optional)</label>
          <input id="c-subject" className={`${field} border-stone-300`} value={form.subject} onChange={set('subject')} maxLength={160} />
        </div>
        <div>
          <label htmlFor="c-msg" className="block text-sm font-medium text-stone-700 mb-1">Message</label>
          <textarea id="c-msg" rows={6} className={`${field} ${errors.message ? 'border-red-400' : 'border-stone-300'}`} value={form.message} onChange={set('message')} maxLength={4000} />
          {errors.message && <p className="text-xs text-red-600 mt-1">{errors.message}</p>}
        </div>
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-5 py-2.5 rounded-lg font-medium">
          <Mail className="w-4 h-4" />{busy ? 'Sending…' : 'Send message'}
        </button>
      </form>
    </div>
  );
}
