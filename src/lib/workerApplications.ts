import type { SupabaseClient } from '@supabase/supabase-js';
import { describeDbError, isFunctionMissing, isRelationMissing, type ErrorLike } from '@/lib/errors';
import { LABOUR_CATEGORIES } from '@/data/constants';

type Sb = Pick<SupabaseClient, 'rpc' | 'from'>;

export const APPLICATIONS_MIGRATION = '20261124000001_worker_applications.sql';
export const APPLICATIONS_SETUP_MESSAGE = `Worker registration is not set up in this database yet: the migration ${APPLICATIONS_MIGRATION} has not been applied to your Supabase project. An administrator must apply it (see docs/WORKER_REGISTRATION_SETUP.md).`;
export class ApplicationsSetupError extends Error { constructor() { super(APPLICATIONS_SETUP_MESSAGE); this.name = 'ApplicationsSetupError'; } }
export const isApplicationsSetupError = (e: unknown): e is ApplicationsSetupError => e instanceof ApplicationsSetupError;

export type ApplicationStatus = 'pending' | 'approved' | 'rejected';
export interface WorkerApplication {
  id: string; user_id: string; full_name: string; email: string; phone: string; city: string; trade: string; experience_years: number;
  availability: string; description: string; status: ApplicationStatus; rejection_reason: string | null; labour_id: string | null;
  reviewed_by: string | null; reviewed_at: string | null; review_notes: string | null; created_at: string; updated_at: string;
}
export interface WorkerFormValues { full_name: string; phone: string; city: string; trade: string; experience_years: string; availability: string; description: string }
export const EMPTY_WORKER_FORM: WorkerFormValues = { full_name: '', phone: '', city: '', trade: '', experience_years: '', availability: 'Available', description: '' };
export const WORKER_TRADES: readonly string[] = LABOUR_CATEGORIES;
export const AVAILABILITY_OPTIONS = ['Available', 'Busy', 'Unavailable'] as const;

/** the server repeats every one of these checks; this only gives instant feedback */
export function normalizePhone(raw: string): string { return raw.replace(/[\s\-()]/g, ''); }
export function validateWorkerForm(f: WorkerFormValues): { ok: true; value: { full_name: string; phone: string; city: string; trade: string; experience_years: number; availability: string; description: string } } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = f.full_name.trim(), city = f.city.trim(), desc = f.description.trim(), phone = normalizePhone(f.phone.trim());
  if (name.length < 2 || name.length > 120) errors.full_name = 'Enter your full name.';
  if (!/^\+?[0-9]{10,15}$/.test(phone)) errors.phone = 'Enter a valid phone number (10 to 15 digits, e.g. 9876543210 or +919876543210).';
  if (city.length < 2 || city.length > 80) errors.city = 'Enter your city or location.';
  if (!WORKER_TRADES.includes(f.trade)) errors.trade = 'Choose your trade.';
  const years = f.experience_years.trim() === '' ? NaN : Number(f.experience_years);
  if (!Number.isInteger(years) || years < 0 || years > 70) errors.experience_years = 'Enter whole years of experience between 0 and 70.';
  if (!(AVAILABILITY_OPTIONS as readonly string[]).includes(f.availability)) errors.availability = 'Choose your availability.';
  if (desc.length < 10 || desc.length > 1000) errors.description = 'Describe your skills in 10 to 1000 characters.';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { full_name: name, phone, city, trade: f.trade, experience_years: years, availability: f.availability, description: desc } };
}

function fail(err: ErrorLike, action: string): never {
  if (isFunctionMissing(err) || isRelationMissing(err)) throw new ApplicationsSetupError();
  const m = err.message ?? '';
  if (err.code === '23505') {
    // our own messages are meant for people; a raw "duplicate key ..." text is not
    throw new Error(/duplicate key|violates unique/i.test(m) ? 'You already have an active worker application.' : m || 'That record already exists.');
  }
  if (err.code === '22023' && m) throw new Error(m);
  if (err.code === '42501' && /administrator accounts cannot register/i.test(m)) throw new Error(m);   // a deliberate, explanatory refusal from our own function
  throw new Error(describeDbError(err, action));
}

/** The browser sends ONLY the form fields. The user id, e-mail, role and status are decided by the database from the signed-in session. */
export async function submitWorkerApplication(sb: Sb, f: WorkerFormValues): Promise<WorkerApplication> {
  const v = validateWorkerForm(f);
  if (!v.ok) throw new Error(Object.values(v.errors)[0]);
  const { data, error } = await sb.rpc('submit_worker_application', {
    p_full_name: v.value.full_name, p_phone: v.value.phone, p_city: v.value.city, p_trade: v.value.trade,
    p_experience_years: v.value.experience_years, p_availability: v.value.availability, p_description: v.value.description,
  });
  if (error) fail(error, 'submit your application');
  if (!data || typeof data !== 'object' || !('id' in data) || (data as { status?: string }).status !== 'pending') throw new Error('The server did not confirm that your application was saved. Please try again.');
  return data as WorkerApplication;
}

/** my most recent application (row-level security returns only my own rows); null when I never applied */
export async function fetchMyWorkerApplication(sb: Sb): Promise<WorkerApplication | null> {
  const { data, error } = await sb.from('worker_applications').select('*').order('created_at', { ascending: false }).limit(1);
  if (error) fail(error, 'load your application');
  return ((data ?? []) as WorkerApplication[])[0] ?? null;
}

/** administrators only (RLS returns every row to an admin, and only own rows to anybody else) */
export async function listWorkerApplications(sb: Sb): Promise<WorkerApplication[]> {
  const { data, error } = await sb.from('worker_applications').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) fail(error, 'load the applications');
  return (data ?? []) as WorkerApplication[];
}

export async function approveWorkerApplication(sb: Sb, id: string, notes: string): Promise<WorkerApplication> {
  if (notes.trim().length < 3) throw new Error('Add a short note describing how the worker was verified.');
  const { data, error } = await sb.rpc('admin_approve_worker_application', { p_application_id: id, p_notes: notes.trim() });
  if (error) fail(error, 'approve the application');
  if (!data || (data as { status?: string }).status !== 'approved') throw new Error('The server did not confirm the approval. Nothing was changed; please check the list and try again.');
  return data as WorkerApplication;
}

export async function rejectWorkerApplication(sb: Sb, id: string, reason: string): Promise<WorkerApplication> {
  if (reason.trim().length < 5) throw new Error('Give a reason of at least 5 characters.');
  const { data, error } = await sb.rpc('admin_reject_worker_application', { p_application_id: id, p_reason: reason.trim() });
  if (error) fail(error, 'reject the application');
  if (!data || (data as { status?: string }).status !== 'rejected') throw new Error('The server did not confirm the rejection. Nothing was changed; please check the list and try again.');
  return data as WorkerApplication;
}

/** Details typed on the sign-up form are kept in the account's metadata ONLY as a draft, so that they are not lost when e-mail confirmation delays the first sign-in.
 * A draft grants nothing: it becomes an application only when the signed-in person submits it through submit_worker_application. */
export const DRAFT_KEY = 'worker_application_draft';
export function draftFromMetadata(meta: Record<string, unknown> | undefined | null): WorkerFormValues | null {
  const d = meta?.[DRAFT_KEY];
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>; const s = (k: string) => (typeof o[k] === 'string' || typeof o[k] === 'number' ? String(o[k]) : '');
  return { full_name: s('full_name'), phone: s('phone'), city: s('city'), trade: s('trade'), experience_years: s('experience_years'), availability: s('availability') || 'Available', description: s('description') };
}
