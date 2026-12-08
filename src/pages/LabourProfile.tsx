import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, CheckCircle2, MapPin, Phone, Star, Wrench } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchLabourPublicById } from '@/lib/db';
import type { LabourPublic } from '@/types';
import DemoMessageSection from '@/components/DemoMessageSection';
import SendMessageSection from '@/components/SendMessageSection';
import { fetchMessageableLabourIds } from '@/lib/messaging';
import { genuineStats, getAvatarColor, getInitials, parseProfileDetails, isRealVerified, telHref } from '@/utils/labourProfile';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Chips({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold text-stone-700 mb-2">{title}</h3>
      <ul className="flex flex-wrap gap-2">{items.map(i => <li key={i} className="text-sm bg-stone-100 text-stone-700 px-3 py-1 rounded-full">{i}</li>)}</ul>
    </div>
  );
}

/** Complete details of ONE worker (looked up by the id in the URL), with the message form at the bottom. */
export default function LabourProfile() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { search } = useLocation();   // the directory's filters travel in the query string, so Back restores the same list
  const [worker, setWorker] = useState<LabourPublic | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [error, setError] = useState('');
  /** true only when this profile has a genuine linked worker account (so real, private messaging is possible) */
  const [messageable, setMessageable] = useState(false);

  const load = async () => {
    setStatus('loading');
    if (!UUID.test(id)) { setStatus('missing'); return; }
    try {
      const w = await fetchLabourPublicById(supabase, id);
      if (!w) { setWorker(null); setStatus('missing'); return; }
      setWorker(w);
      // real private messaging only for a verified real profile that is linked to a registered account; demo profiles keep the demo-only popup
      setMessageable(false);
      if (isRealVerified(w)) { try { setMessageable((await fetchMessageableLabourIds(supabase)).has(w.id)); } catch { setMessageable(false); } }   // demo profiles never trigger a messaging lookup
      setStatus('ready');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load this profile.'); setStatus('error'); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [id]);

  const back = () => navigate(`/labour${search}`);
  const backLink = (
    <button type="button" onClick={back} className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-amber-700 mb-5">
      <ArrowLeft className="w-4 h-4" />Back to Labour Directory
    </button>
  );

  if (status === 'loading') return <div className="max-w-4xl mx-auto px-4 py-16 text-center text-stone-500">Loading profile...</div>;
  if (status === 'error') return (
    <div className="max-w-4xl mx-auto px-4 py-10">{backLink}
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error} <button onClick={load} className="underline">Try again</button></div></div>
  );
  if (status === 'missing' || !worker) return (
    <div className="max-w-4xl mx-auto px-4 py-10">{backLink}
      <div className="text-center py-16"><p className="text-stone-600 mb-3">This worker profile could not be found.</p><Link to="/labour" className="text-amber-600 font-medium text-sm">Go to the Labour Directory</Link></div></div>
  );

  const d = parseProfileDetails(worker.description);
  const { rating, completedJobs } = genuineStats(worker);
  const available = (worker.availability || 'Available') === 'Available';
  const real = isRealVerified(worker);
  const call = real ? telHref(worker.contact) : null;      // only a verified real worker's own registered number; never for demo/pending/rejected

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {backLink}
      <header className="bg-white rounded-xl border border-stone-200 p-6 flex flex-col sm:flex-row gap-5 items-start">
        <div className={`w-24 h-24 shrink-0 rounded-full flex items-center justify-center text-3xl font-bold ${getAvatarColor(worker.name)}`}>{getInitials(worker.name)}</div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-stone-900">{worker.name}</h1>
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${available ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>{worker.availability || 'Available'}</span>
            {real
              ? <span data-testid="badge-verified" className="px-2.5 py-1 rounded-full text-xs font-medium bg-green-600 text-white">Verified worker</span>
              : <span data-testid="badge-sample" className="px-2.5 py-1 rounded-full text-xs font-medium bg-stone-200 text-stone-700">Sample profile: not a real worker</span>}
          </div>
          <p className="text-lg text-amber-700 font-medium mt-1">{worker.trade || worker.category}</p>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 mt-4 text-sm">
            <div className="flex items-center gap-2 text-stone-600"><Wrench className="w-4 h-4 text-stone-400" /><dt className="sr-only">Category</dt><dd>{worker.category}</dd></div>
            {worker.location && <div className="flex items-center gap-2 text-stone-600"><MapPin className="w-4 h-4 text-stone-400" /><dt className="sr-only">Location</dt><dd>{worker.location}</dd></div>}
            <div className="flex items-center gap-2 text-stone-600"><Briefcase className="w-4 h-4 text-stone-400" /><dt className="sr-only">Experience</dt><dd>{worker.experience} year{worker.experience === 1 ? '' : 's'} of experience</dd></div>
            {completedJobs !== null && <div className="flex items-center gap-2 text-stone-600"><CheckCircle2 className="w-4 h-4 text-stone-400" /><dt className="sr-only">Completed jobs</dt><dd>{completedJobs} completed jobs</dd></div>}
            {rating !== null && <div className="flex items-center gap-2 text-stone-600"><Star className="w-4 h-4 text-amber-500 fill-amber-400" /><dt className="sr-only">Rating</dt><dd>{rating.toFixed(1)} rating</dd></div>}
            {call && <div className="flex items-center gap-2 text-stone-700"><Phone className="w-4 h-4 text-stone-400" /><dt className="sr-only">Phone</dt><dd data-testid="worker-phone">{worker.contact}</dd></div>}
          </dl>
          {call && (
            <a href={call} data-testid="call-button" className="inline-flex items-center gap-2 mt-4 bg-green-600 hover:bg-green-700 text-white font-medium px-5 py-2.5 rounded-lg text-sm transition-colors">
              <Phone className="w-4 h-4" />Call {worker.name.split(' ')[0]}
            </a>
          )}
        </div>
      </header>

      <section aria-labelledby="about-h" className="bg-white rounded-xl border border-stone-200 p-6 space-y-5">
        <h2 id="about-h" className="text-xl font-semibold text-stone-900">Profile details</h2>
        {d.specialization && <div><h3 className="text-sm font-semibold text-stone-700 mb-1">Specialization</h3><p className="text-stone-700">{d.specialization}</p></div>}
        {d.about && <div><h3 className="text-sm font-semibold text-stone-700 mb-1">About</h3><p className="text-stone-600 leading-relaxed">{d.about}</p></div>}
        <Chips title="Skills" items={d.skills} />
        <Chips title="Services offered" items={d.services} />
        <Chips title="Service areas" items={d.serviceAreas} />
        <Chips title="Languages" items={d.languages} />
        {!d.specialization && !d.about && d.skills.length + d.services.length === 0 && <p className="text-stone-500 text-sm">No further details have been added to this profile.</p>}
      </section>

      {!real
        ? <DemoMessageSection workerName={worker.name} />
        : <SendMessageSection labourId={worker.id} workerName={worker.name} canMessage={messageable} />}
    </div>
  );
}
