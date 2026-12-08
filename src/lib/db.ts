/**
 * Typed data access for the backend features (materials, labour, admin, history, contact).
 * Every function checks the Supabase result and THROWS an Error with a person-readable message on failure, so a UI can never
 * show "saved" after a failed operation. Authorization is enforced by Row Level Security / the database functions, not here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GovReferenceRate, LabourPublic, MaterialRate, PlatformStats, ProjectUpdate, Profile } from '@/types';
import { describeDbError } from '@/lib/errors';
import type { ContactInput, LabourInput, MaterialInput } from '@/utils/validators';

type Sb = SupabaseClient;
const must = <T>(res: { data: T | null; error: { message?: string; code?: string } | null }, action: string): T => {
  if (res.error) throw new Error(describeDbError(res.error, action));
  return res.data as T;
};

// ---- materials ------------------------------------------------------------------------------------------------------
export async function fetchMaterials(sb: Sb): Promise<MaterialRate[]> {
  const res = await sb.from('materials').select('*').order('name', { ascending: true });
  return (must(res, 'load material rates') ?? []) as MaterialRate[];
}

export async function saveMaterial(sb: Sb, m: MaterialInput): Promise<MaterialRate> {
  const { id, ...fields } = m;
  const res = id
    ? await sb.from('materials').update(fields).eq('id', id).select().single()
    : await sb.from('materials').insert(fields).select().single();
  const row = must(res, 'save the material rate') as MaterialRate | null;
  if (!row) throw new Error('The rate was not saved (no confirmation from the server). You may not have permission.');
  return row;
}

export async function deleteMaterial(sb: Sb, id: string): Promise<void> {
  const res = await sb.from('materials').delete().eq('id', id).select();
  const rows = must(res, 'delete the material') as unknown[] | null;
  if (!rows || rows.length === 0) throw new Error('Nothing was deleted. You may not have permission, or it no longer exists.');
}

// ---- labour ---------------------------------------------------------------------------------------------------------
export async function fetchLabourPublic(sb: Sb): Promise<LabourPublic[]> {
  const res = await sb.from('labour_public').select('*').limit(1000);
  return (must(res, 'load the labour directory') ?? []) as LabourPublic[];
}

export async function fetchLabourPublicById(sb: Sb, id: string): Promise<LabourPublic | null> {
  const res = await sb.from('labour_public').select('*').eq('id', id).maybeSingle();
  return (must(res, 'load the worker profile') ?? null) as LabourPublic | null;
}

export interface LabourAdminRow extends LabourInput { id: string; is_demo: boolean; verification_status: string; verified_at: string | null; verification_notes: string | null }
export async function fetchLabourAdmin(sb: Sb): Promise<LabourAdminRow[]> {
  const res = await sb.from('labour').select('*').order('name', { ascending: true }).limit(2000);
  return (must(res, 'load labour records') ?? []) as LabourAdminRow[];
}

/** New records are always real-worker candidates: is_demo=false, verification_status='pending'. Verification is a separate admin action. */
export async function saveLabour(sb: Sb, l: LabourInput): Promise<LabourAdminRow> {
  const { id, ...fields } = l;
  const res = id
    ? await sb.from('labour').update(fields).eq('id', id).select().single()
    : await sb.from('labour').insert({ ...fields, is_demo: false, verification_status: 'pending' }).select().single();
  const row = must(res, 'save the labour record') as LabourAdminRow | null;
  if (!row) throw new Error('The record was not saved (no confirmation from the server). You may not have permission.');
  return row;
}

export async function deleteLabour(sb: Sb, id: string): Promise<void> {
  const res = await sb.from('labour').delete().eq('id', id).select();
  const rows = must(res, 'delete the labour record') as unknown[] | null;
  if (!rows || rows.length === 0) throw new Error('Nothing was deleted. You may not have permission, or it no longer exists.');
}

export async function setLabourVerification(sb: Sb, id: string, status: 'pending' | 'verified' | 'rejected', notes?: string): Promise<void> {
  const { error } = await sb.rpc('admin_set_labour_verification', { p_id: id, p_status: status, p_notes: notes ?? null });
  if (error) throw new Error(describeDbError(error, 'change the verification status'));
}

// ---- admin / history / contact / profile ----------------------------------------------------------------------------
export async function fetchPlatformStats(sb: Sb): Promise<PlatformStats> {
  const { data, error } = await sb.rpc('admin_platform_stats');
  if (error) throw new Error(describeDbError(error, 'load platform statistics'));
  return data as PlatformStats;
}

export async function fetchProjectUpdates(sb: Sb, projectId: string, limit = 20): Promise<ProjectUpdate[]> {
  const res = await sb.from('project_updates').select('*').eq('project_id', projectId).order('created_at', { ascending: false }).limit(limit);
  return (must(res, 'load the project history') ?? []) as ProjectUpdate[];
}

export async function addProjectNote(sb: Sb, projectId: string, note: string): Promise<void> {
  const text = note.trim();
  if (text.length < 1 || text.length > 500) throw new Error('A note must be between 1 and 500 characters.');
  const { error } = await sb.rpc('add_project_update', { p_project_id: projectId, p_kind: 'note', p_message: text, p_metadata: {} });
  if (error) throw new Error(describeDbError(error, 'add the note'));
}

export async function submitContactMessage(sb: Sb, c: ContactInput): Promise<void> {
  const { error } = await sb.from('contact_messages').insert({ name: c.name, email: c.email, subject: c.subject, message: c.message });
  if (error) throw new Error(describeDbError(error, 'send your message'));
}

export async function fetchProfile(sb: Sb, userId: string): Promise<Profile | null> {
  const res = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (res.error) throw new Error(describeDbError(res.error, 'load your profile'));
  return (res.data as Profile | null) ?? null;
}

export async function saveProfile(sb: Sb, userId: string, p: { full_name: string; phone: string | null; city: string | null }): Promise<Profile> {
  const res = await sb.from('profiles').update({ full_name: p.full_name, phone: p.phone, city: p.city }).eq('id', userId).select().single();
  const row = must(res, 'save your profile') as Profile | null;
  if (!row) throw new Error('Your profile was not saved.');
  return row;
}

// ---- government reference rates (A.P. Common SoR) - read-only ------------------------------------------------------------
export async function fetchGovReferenceRates(sb: Sb): Promise<GovReferenceRate[]> {
  const res = await sb.from('gov_reference_rates').select('*').order('kind', { ascending: true }).order('code', { ascending: true });
  const rows = (must(res, 'load government reference rates') ?? []) as GovReferenceRate[];
  return rows.map(r => ({ ...r, rate: r.rate === null || r.rate === undefined ? null : Number(r.rate), notes: Array.isArray(r.notes) ? r.notes : [] }));
}
