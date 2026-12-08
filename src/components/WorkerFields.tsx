import { AVAILABILITY_OPTIONS, WORKER_TRADES, type WorkerFormValues } from '@/lib/workerApplications';

const cls = (bad?: string) => `w-full px-3 py-2.5 border rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none ${bad ? 'border-red-400' : 'border-stone-300'}`;

/** The worker-specific form fields (phone, city, trade, experience, availability, skills). Used by Sign Up and by the application page. */
export default function WorkerFields({ values, errors, onChange, idPrefix = 'w', showName = false }:
  { values: WorkerFormValues; errors: Record<string, string>; onChange: (k: keyof WorkerFormValues, v: string) => void; idPrefix?: string; showName?: boolean }) {
  const f = (k: keyof WorkerFormValues) => ({ id: `${idPrefix}-${k}`, value: values[k], 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `${idPrefix}-${k}-err` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange(k, e.target.value) });
  const Err = ({ k }: { k: string }) => (errors[k] ? <p id={`${idPrefix}-${k}-err`} role="alert" className="text-sm text-red-600 mt-1">{errors[k]}</p> : null);
  const L = ({ k, children }: { k: string; children: React.ReactNode }) => <label htmlFor={`${idPrefix}-${k}`} className="block text-sm font-medium text-stone-700 mb-1">{children}</label>;
  return (
    <>
      {showName && <div><L k="full_name">Full name</L><input {...f('full_name')} type="text" maxLength={120} className={cls(errors.full_name)} /><Err k="full_name" /></div>}
      <div><L k="phone">Phone number</L><input {...f('phone')} type="tel" inputMode="tel" maxLength={20} placeholder="9876543210" className={cls(errors.phone)} />
        <p className="text-xs text-stone-500 mt-1">Customers will use this number to call you once an administrator approves your profile.</p><Err k="phone" /></div>
      <div><L k="city">City / location</L><input {...f('city')} type="text" maxLength={80} className={cls(errors.city)} /><Err k="city" /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><L k="trade">Trade / category</L>
          <select {...f('trade')} className={cls(errors.trade)}><option value="">Choose…</option>{WORKER_TRADES.map(t => <option key={t} value={t}>{t}</option>)}</select><Err k="trade" /></div>
        <div><L k="experience_years">Years of experience</L><input {...f('experience_years')} type="number" inputMode="numeric" min={0} max={70} className={cls(errors.experience_years)} /><Err k="experience_years" /></div>
      </div>
      <div><L k="availability">Availability</L>
        <select {...f('availability')} className={cls(errors.availability)}>{AVAILABILITY_OPTIONS.map(a => <option key={a} value={a}>{a}</option>)}</select><Err k="availability" /></div>
      <div><L k="description">Description / skills</L>
        <textarea {...f('description')} rows={4} maxLength={1000} placeholder="What work do you do? Which jobs have you done? Tools, languages, areas you serve…" className={cls(errors.description)} />
        <p className="text-xs text-stone-500 mt-1">{values.description.trim().length}/1000. This text is shown on your public profile after approval.</p><Err k="description" /></div>
    </>
  );
}
