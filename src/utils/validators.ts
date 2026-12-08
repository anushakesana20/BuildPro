/** Input validation for admin forms and the contact form. Mirrors the CHECK constraints in the database (the DB remains the authority). */
import type { LabourPublic } from '@/types';

export type Check<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string> };

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface MaterialInput { id?: string; name: string; category: string; unit: string; current_rate: number; location: string; rate_source: string; is_market_verified: boolean; is_active: boolean }

export function validateMaterial(raw: Record<string, unknown>): Check<MaterialInput> {
  const e: Record<string, string> = {};
  const name = str(raw.name), unit = str(raw.unit), category = str(raw.category) || 'general';
  const location = str(raw.location) || 'Default (not location-specific)';
  const source = str(raw.rate_source);
  const rate = typeof raw.current_rate === 'number' ? raw.current_rate : Number(str(String(raw.current_rate ?? '')));
  if (!name || name.length > 80) e.name = 'Name is required (max 80 characters).';
  if (!unit || unit.length > 40) e.unit = 'Unit is required (max 40 characters).';
  if (category.length > 40) e.category = 'Category is too long (max 40).';
  if (location.length > 80) e.location = 'Location is too long (max 80).';
  if (!Number.isFinite(rate) || rate < 0 || rate > 100000000) e.current_rate = 'Rate must be a number of 0 or more.';
  if (!source || source.length > 200) e.rate_source = 'State where this rate comes from (max 200 characters).';
  const verified = raw.is_market_verified === true;
  // a rate cannot be called market-verified without naming a real source other than the built-in default
  if (verified && /planning default|unspecified/i.test(source)) e.rate_source = 'A market-verified rate needs a real source (shop, supplier, published index).';
  if (Object.keys(e).length) return { ok: false, errors: e };
  return { ok: true, value: { ...(typeof raw.id === 'string' ? { id: raw.id } : {}), name, category, unit, current_rate: Math.round(rate * 100) / 100, location, rate_source: source, is_market_verified: verified, is_active: raw.is_active !== false } };
}

export interface LabourInput { id?: string; name: string; category: string; trade: string; location: string; experience: number; rating: number; completed_jobs: number; availability: string; description: string; contact: string }

export function validateLabour(raw: Record<string, unknown>): Check<LabourInput> {
  const e: Record<string, string> = {};
  const name = str(raw.name), category = str(raw.category), location = str(raw.location), contact = str(raw.contact);
  const exp = Number(raw.experience), rating = raw.rating === undefined || raw.rating === '' ? 0 : Number(raw.rating);
  const jobs = raw.completed_jobs === undefined || raw.completed_jobs === '' ? 0 : Number(raw.completed_jobs);
  const availability = str(raw.availability) || 'Available';
  if (!name || name.length > 120) e.name = 'Name is required (max 120 characters).';
  if (!category) e.category = 'Choose a trade / category.';
  if (!location) e.location = 'Location is required.';
  if (!Number.isFinite(exp) || exp < 0 || exp > 70) e.experience = 'Experience must be between 0 and 70 years.';
  if (!Number.isFinite(rating) || rating < 0 || rating > 5) e.rating = 'Rating must be between 0 and 5.';
  if (!Number.isInteger(jobs) || jobs < 0) e.completed_jobs = 'Completed jobs must be a whole number.';
  if (!['Available', 'Busy', 'Unavailable'].includes(availability)) e.availability = 'Availability must be Available, Busy or Unavailable.';
  if (!/^[0-9+() -]{6,20}$/.test(contact)) e.contact = 'Enter a contact number (digits, +, spaces, brackets or dashes).';
  if (Object.keys(e).length) return { ok: false, errors: e };
  return { ok: true, value: { ...(typeof raw.id === 'string' ? { id: raw.id } : {}), name, category, trade: str(raw.trade) || category, location, experience: exp, rating, completed_jobs: jobs, availability, description: str(raw.description).slice(0, 1000), contact } };
}

export interface ContactInput { name: string; email: string; subject: string; message: string }
export function validateContact(raw: Record<string, unknown>): Check<ContactInput> {
  const e: Record<string, string> = {};
  const name = str(raw.name), email = str(raw.email), subject = str(raw.subject), message = str(raw.message);
  if (!name || name.length > 120) e.name = 'Please enter your name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) e.email = 'Please enter a valid email address.';
  if (subject.length > 160) e.subject = 'Subject is too long (max 160).';
  if (message.length < 5) e.message = 'Please write a message (at least 5 characters).';
  if (message.length > 4000) e.message = 'Message is too long (max 4000 characters).';
  if (Object.keys(e).length) return { ok: false, errors: e };
  return { ok: true, value: { name, email, subject, message } };
}

export interface LabourFilters { query: string; category: string; location: string; minExperience: number; availability: string; verifiedOnly: boolean }
export const NO_LABOUR_FILTERS: LabourFilters = { query: '', category: 'All', location: '', minExperience: 0, availability: 'All', verifiedOnly: false };

/** Pure filtering for the labour directory (the list is small, so it is filtered in the browser). */
export function filterLabour(rows: LabourPublic[], f: LabourFilters): LabourPublic[] {
  const q = f.query.trim().toLowerCase(), loc = f.location.trim().toLowerCase();
  return rows.filter(r =>
    (f.category === 'All' || r.category === f.category || r.trade === f.category) &&
    (!loc || r.location.toLowerCase().includes(loc)) &&
    r.experience >= f.minExperience &&
    (f.availability === 'All' || r.availability === f.availability) &&
    (!f.verifiedOnly || r.is_verified) &&
    (!q || `${r.name} ${r.category} ${r.trade ?? ''} ${r.location} ${r.description}`.toLowerCase().includes(q)));
}

/** Verified real records first, then by rating. Sample/demo records always sort after real ones. */
export function sortLabour(rows: LabourPublic[]): LabourPublic[] {
  return [...rows].sort((a, b) => Number(b.is_verified) - Number(a.is_verified) || Number(a.is_demo) - Number(b.is_demo) || b.rating - a.rating || a.name.localeCompare(b.name));
}
