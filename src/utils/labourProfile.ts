import type { LabourPublic } from '@/types';

/**
 * Splits a profile description into the details it already contains. Nothing is invented: a section is returned only when the
 * description has it. Descriptions written as "Specialization: … Skills: … Services offered: … Service areas: … Languages: …"
 * are split into those parts; any other description is shown as plain text.
 */
export interface ProfileDetails {
  specialization: string | null;
  about: string;
  skills: string[];
  services: string[];
  serviceAreas: string[];
  languages: string[];
}

const LABELS = ['Skills:', 'Services offered:', 'Service areas:', 'Languages:', 'Indicative daily wage'];
const list = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);

export function parseProfileDetails(description: string | null | undefined): ProfileDetails {
  const text = (description ?? '').replace(/\s+/g, ' ').trim();
  const out: ProfileDetails = { specialization: null, about: text, skills: [], services: [], serviceAreas: [], languages: [] };
  if (!text) return out;

  // text up to the first label is "Specialization: X. <about>"
  const firstIdx = LABELS.map(l => text.indexOf(l)).filter(i => i >= 0).sort((a, b) => a - b)[0];
  let head = firstIdx === undefined ? text : text.slice(0, firstIdx);
  const sec = (label: string): string | null => {
    const start = text.indexOf(label);
    if (start < 0) return null;
    const from = start + label.length;
    const next = LABELS.map(l => text.indexOf(l, from)).filter(i => i >= 0).sort((a, b) => a - b)[0];
    return text.slice(from, next ?? text.length).trim();
  };
  const strip = (s: string) => s.replace(/\.$/, '').trim();
  out.skills = list(strip(sec('Skills:') ?? ''));
  out.services = list(strip(sec('Services offered:') ?? ''));
  out.serviceAreas = list(strip(sec('Service areas:') ?? '').replace(/\s*\([^)]*\)\s*$/, ''));
  out.languages = list(strip(sec('Languages:') ?? ''));

  const m = head.match(/^Specialization:\s*(.+?)\.\s+(.*)$/s) ?? head.match(/^Specialization:\s*(.+?)\.?\s*$/s);
  if (m) { out.specialization = m[1].trim(); head = m[2] ?? ''; }
  out.about = head.trim();
  // a structured description whose sentences were all consumed has nothing left to show as "about"
  return out;
}

/** One-line preview for a directory card. */
export function shortPreview(w: Pick<LabourPublic, 'description'>, max = 130): string {
  const d = parseProfileDetails(w.description);
  const base = d.specialization ? `${d.specialization}.` : d.about;
  return base.length > max ? `${base.slice(0, max - 1).trimEnd()}…` : base;
}

/** Rating / completed jobs are shown only for genuine profiles that actually have a value; fictional demonstration figures are never displayed. */
export function genuineStats(w: LabourPublic): { rating: number | null; completedJobs: number | null } {
  if (w.is_demo || w.verification_status === 'sample') return { rating: null, completedJobs: null };
  return { rating: w.rating > 0 ? w.rating : null, completedJobs: (w.completed_jobs ?? 0) > 0 ? w.completed_jobs : null };
}

export function getInitials(name: string): string { return name.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase(); }
const COLORS = ['bg-amber-100 text-amber-700', 'bg-blue-100 text-blue-700', 'bg-green-100 text-green-700', 'bg-rose-100 text-rose-700', 'bg-purple-100 text-purple-700', 'bg-teal-100 text-teal-700', 'bg-orange-100 text-orange-700', 'bg-indigo-100 text-indigo-700'];
export function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
}

/** A genuine, administrator-verified worker (never a demo/sample profile). Only these get a phone number, a Call button and real messaging. */
export function isRealVerified(w: Pick<LabourPublic, 'is_demo' | 'is_verified'>): boolean { return !w.is_demo && w.is_verified === true; }

/** `tel:` link for a stored phone number, or null when the stored value is not a usable phone number (nothing is invented or guessed). */
export function telHref(contact: string | null | undefined): string | null {
  const c = (contact ?? '').replace(/[\s\-()]/g, '');
  return /^\+?[0-9]{10,15}$/.test(c) ? `tel:${c}` : null;
}
