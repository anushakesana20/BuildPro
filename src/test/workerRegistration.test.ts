// Worker registration -> admin approval -> directory -> call / private message -> worker reply.
// The database is an in-memory MODEL of supabase/migrations/20261124000001_worker_applications.sql and 20261123000001_worker_messaging.sql (same rules,
// same error codes). It does NOT execute the SQL: the SQL is only checked statically at the bottom of this file. No Supabase project was contacted.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { approveWorkerApplication, ApplicationsSetupError, EMPTY_WORKER_FORM, fetchMyWorkerApplication, isApplicationsSetupError, listWorkerApplications, rejectWorkerApplication, submitWorkerApplication, validateWorkerForm, draftFromMetadata, DRAFT_KEY, type WorkerFormValues } from '../lib/workerApplications';
import { fetchConversationMessages, fetchMessageableLabourIds, listMyConversations, replyInConversation, sendWorkerMessage } from '../lib/messaging';
import { isRealVerified, telHref } from '../utils/labourProfile';

type Row = Record<string, unknown>; interface Err { code?: string; message: string }
const E = (code: string, message: string) => ({ data: null, error: { code, message } as Err });

function makeDb(opts: { failLink?: boolean; installed?: boolean } = {}) {
  const st = {
    users: new Map<string, { email: string; admin: boolean }>(),
    apps: [] as Row[], labour: [] as Row[], accounts: [] as { labour_id: string; user_id: string }[], convs: [] as Row[], msgs: [] as Row[], n: 0,
  };
  const demo = (i: number) => ({ id: `demo-${i}`, name: `Demo ${i}`, category: 'Mason', trade: 'Mason', location: 'Guntur', experience: 5, rating: 4, contact: '98XXX12345', is_demo: true, verification_status: 'sample', availability: 'Available', description: 'demo' });
  for (let i = 1; i <= 30; i++) st.labour.push(demo(i));
  const addUser = (id: string, email: string, admin = false) => st.users.set(id, { email, admin });
  const clone = () => JSON.parse(JSON.stringify({ apps: st.apps, labour: st.labour, accounts: st.accounts }));
  const restore = (s: ReturnType<typeof clone>) => { st.apps = s.apps; st.labour = s.labour; st.accounts = s.accounts; };
  const isAdmin = (uid: string | null) => !!uid && !!st.users.get(uid)?.admin;
  const genuine = (labourId: string) => { const l = st.labour.find(x => x.id === labourId); return !!l && !l.is_demo && l.verification_status === 'verified'; };

  const as = (uid: string | null) => {
    const rpc = async (name: string, a: Record<string, unknown> = {}): Promise<{ data: unknown; error: Err | null }> => {
      if (opts.installed === false && /application/.test(name)) return E('PGRST202', `Could not find the function public.${name} in the schema cache`);
      if (name === 'submit_worker_application') {
        if (!uid) return E('28000', 'Please sign in first');
        if (isAdmin(uid)) return E('42501', 'Administrator accounts cannot register as workers');
        const phone = String(a.p_phone ?? '').replace(/[\s\-()]/g, ''); const desc = String(a.p_description ?? '').trim();
        if (String(a.p_full_name ?? '').trim().length < 2) return E('22023', 'Enter your full name (2-120 characters)');
        if (!/^\+?[0-9]{10,15}$/.test(phone)) return E('22023', 'Enter a valid phone number (10-15 digits)');
        if (typeof a.p_experience_years !== 'number' || a.p_experience_years < 0 || a.p_experience_years > 70) return E('22023', 'Years of experience must be between 0 and 70');
        if (desc.length < 10) return E('22023', 'Describe your skills in 10-1000 characters');
        if (st.accounts.some(x => x.user_id === uid)) return E('23505', 'This account is already registered as a worker');
        if (st.apps.some(x => x.user_id === uid && x.status === 'pending')) return E('23505', 'You already have an application awaiting approval');
        if (st.apps.some(x => x.user_id === uid && x.status === 'approved')) return E('23505', 'Your application was already approved');
        const row = { id: `app-${++st.n}`, user_id: uid, full_name: String(a.p_full_name).trim(), email: st.users.get(uid)!.email.toLowerCase(), phone, city: a.p_city, trade: a.p_trade, experience_years: a.p_experience_years,
          availability: a.p_availability || 'Available', description: desc, status: 'pending', rejection_reason: null, labour_id: null, reviewed_by: null, reviewed_at: null, review_notes: null, created_at: new Date(2026, 10, 27, 9, st.n).toISOString(), updated_at: '' };
        st.apps.push(row); return { data: row, error: null };
      }
      if (name === 'admin_approve_worker_application') {
        if (!isAdmin(uid)) return E('42501', 'Administrator access required');
        const app = st.apps.find(x => x.id === a.p_application_id); if (!app) return E('P0002', 'Application not found');
        if (app.status !== 'pending') return E('22023', `This application is already ${app.status}`);
        if (String(a.p_notes ?? '').trim().length < 3) return E('22023', 'Add a short note describing how the worker was verified');
        if (st.accounts.some(x => x.user_id === app.user_id)) return E('23505', 'This account is already linked to a worker profile');
        const last10 = (s: string) => s.replace(/[^0-9]/g, '').slice(-10);
        if (st.labour.some(l => !l.is_demo && ['pending', 'verified'].includes(String(l.verification_status)) && last10(String(l.contact)) === last10(String(app.phone)))) return E('23505', 'A real labour profile with this phone number already exists');
        const snap = clone();                                   // one transaction: any failure rolls EVERYTHING back
        try {
          const labour = { id: `lab-${++st.n}`, name: app.full_name, category: app.trade, trade: app.trade, location: app.city, experience: app.experience_years, rating: 0, contact: app.phone, is_demo: false, availability: app.availability, description: app.description, verification_status: 'verified', verified_by: uid };
          st.labour.push(labour);
          if (opts.failLink) throw new Error('injected failure while linking');
          if (!genuine(String(labour.id))) throw new Error('guard');
          st.accounts.push({ labour_id: String(labour.id), user_id: String(app.user_id) });
          Object.assign(app, { status: 'approved', labour_id: labour.id, reviewed_by: uid, review_notes: String(a.p_notes).trim(), rejection_reason: null });
          return { data: { ...app }, error: null };
        } catch { restore(snap); return E('XX000', 'approval failed and was rolled back'); }
      }
      if (name === 'admin_reject_worker_application') {
        if (!isAdmin(uid)) return E('42501', 'Administrator access required');
        if (String(a.p_reason ?? '').trim().length < 5) return E('22023', 'Give a reason of 5-500 characters');
        const app = st.apps.find(x => x.id === a.p_application_id); if (!app) return E('P0002', 'Application not found');
        if (app.status !== 'pending') return E('22023', `This application is already ${app.status}`);
        Object.assign(app, { status: 'rejected', rejection_reason: String(a.p_reason).trim(), reviewed_by: uid }); return { data: { ...app }, error: null };
      }
      // ---- existing messaging functions (model of 20261123000001) ----
      if (!uid) return E('28000', 'Authentication required');
      const store = (conv: Row, to: string, body: string) => { const b = String(body ?? '').trim(); if (!b) return E('22023', 'Message cannot be empty');
        const m = { id: `m${++st.n}`, conversation_id: conv.id, sender_id: uid, recipient_id: to, body: b, status: 'submitted', created_at: new Date(2026, 10, 27, 10, st.n).toISOString() }; st.msgs.push(m); conv.last_message_at = m.created_at;
        return { data: { conversation_id: conv.id, message_id: m.id, status: 'submitted', created_at: m.created_at }, error: null }; };
      if (name === 'send_worker_message') {
        const link = st.accounts.find(x => x.labour_id === a.p_labour_id);
        if (!link || !genuine(String(a.p_labour_id))) return E('22023', 'This worker cannot receive messages through BuildPro');
        if (link.user_id === uid) return E('22023', 'You cannot send a message to yourself');
        let conv = st.convs.find(c => c.customer_id === uid && c.worker_labour_id === a.p_labour_id);
        if (!conv) { conv = { id: `c${st.convs.length + 1}`, customer_id: uid, worker_labour_id: a.p_labour_id, worker_user_id: link.user_id, last_message_at: '' }; st.convs.push(conv); }
        return store(conv, link.user_id, String(a.p_body));
      }
      if (name === 'reply_in_conversation') {
        const conv = st.convs.find(c => c.id === a.p_conversation_id && (c.customer_id === uid || c.worker_user_id === uid)); if (!conv) return E('P0002', 'Conversation not found');
        return store(conv, uid === conv.customer_id ? String(conv.worker_user_id) : String(conv.customer_id), String(a.p_body));
      }
      if (name === 'list_my_conversations') return { data: st.convs.filter(c => c.customer_id === uid || c.worker_user_id === uid).map(c => ({ conversation_id: c.id, my_role: c.customer_id === uid ? 'customer' : 'worker', other_name: 'x', labour_id: c.worker_labour_id, trade: 'Mason', last_message: st.msgs.filter(m => m.conversation_id === c.id).pop()?.body, last_message_at: c.last_message_at, last_sender_is_me: false, unread_count: st.msgs.filter(m => m.conversation_id === c.id && m.recipient_id === uid && m.status !== 'read').length })), error: null };
      if (name === 'mark_messages_delivered') { st.msgs.filter(m => m.recipient_id === uid && m.status === 'submitted').forEach(m => { m.status = 'delivered'; }); return { data: 0, error: null }; }
      if (name === 'mark_conversation_read') { st.msgs.filter(m => m.conversation_id === a.p_conversation_id && m.recipient_id === uid).forEach(m => { m.status = 'read'; }); return { data: 0, error: null }; }
      return E('PGRST202', `Could not find the function public.${name}`);
    };
    const from = (table: string) => {
      const filters: [string, unknown][] = []; let write: string | null = null;
      const run = () => {
        if (write) return { data: null, error: { code: '42501', message: `permission denied for table ${table}` } as Err };       // direct writes are revoked (profiles: role trigger)
        if (opts.installed === false && table === 'worker_applications') return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.worker_applications' in the schema cache" } as Err };
        let rows: Row[] = [];
        if (table === 'worker_applications') rows = uid ? st.apps.filter(x => x.user_id === uid || isAdmin(uid)) : [];                  // RLS: own rows, admin sees all, anon none
        else if (table === 'labour_public') rows = st.labour.filter(l => ['sample', 'verified'].includes(String(l.verification_status))).map(l => ({ ...l, is_verified: l.verification_status === 'verified' && !l.is_demo, contact: l.verification_status === 'verified' && !l.is_demo ? l.contact : null }));
        else if (table === 'labour_messageable') rows = st.accounts.filter(x => genuine(x.labour_id)).map(x => ({ labour_id: x.labour_id }));
        else if (table === 'messages') rows = st.msgs.filter(m => m.sender_id === uid || m.recipient_id === uid);
        for (const [k, v] of filters) rows = rows.filter(r => r[k] === v);
        return { data: rows, error: null };
      };
      const chain: Record<string, unknown> = { select: () => chain, order: () => chain, limit: () => chain, eq: (k: string, v: unknown) => { filters.push([k, v]); return chain; },
        insert: () => { write = 'insert'; return chain; }, update: () => { write = 'update'; return chain; }, delete: () => { write = 'delete'; return chain; }, then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res) };
      return chain;
    };
    return { rpc, from } as unknown as SupabaseClient;
  };
  return { st, as, addUser };
}

const FORM: WorkerFormValues = { full_name: 'Ravi Teja Kodali', phone: '98765 43210', city: 'Guntur', trade: 'Plumber', experience_years: '6', availability: 'Available', description: 'Residential plumbing, bathroom fittings and water-line repairs.' };
function world(opts: Parameters<typeof makeDb>[0] = {}) {
  const db = makeDb(opts); db.addUser('admin-1', 'admin@example.test', true); db.addUser('cust-1', 'asha@example.test'); db.addUser('worker-1', 'Ravi@Example.test'); db.addUser('worker-2', 'other@example.test');
  return { ...db, admin: db.as('admin-1'), customer: db.as('cust-1'), worker: db.as('worker-1'), worker2: db.as('worker-2'), anon: db.as(null) };
}

describe('Test A - customer', () => {
  it('a customer has no worker application and sees nothing of other people', async () => {
    const w = world(); await submitWorkerApplication(w.worker, FORM);
    expect(await fetchMyWorkerApplication(w.customer)).toBeNull(); expect(await listWorkerApplications(w.customer)).toEqual([]);
  });
  it('a customer cannot approve, reject or promote themselves', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    await expect(approveWorkerApplication(w.customer, app.id, 'self')).rejects.toThrow(/permission/i);
    await expect(rejectWorkerApplication(w.customer, app.id, 'nope nope')).rejects.toThrow(/permission/i);
    const r = await (w.customer.from('profiles') as unknown as { update: (v: unknown) => Promise<{ error: Err | null }> }).update({ role: 'admin' }); expect(r.error?.code).toBe('42501');
  });
  it('the Sign Up page keeps the customer path unchanged and adds the worker option (static)', () => {
    const s = fs.readFileSync(path.resolve(__dirname, '../pages/Signup.tsx'), 'utf8');
    expect(s).toContain('Register as Customer'); expect(s).toContain('Register as Worker');
    expect(s).toMatch(/if \(!isWorker\) \{[^]*await signUp\(email, password, name\);[^]*return;\s*\}/);          // customer: same call, no extra data
    for (const f of ['Confirm password', 'WorkerFields']) expect(s).toContain(f);
    const fields = fs.readFileSync(path.resolve(__dirname, '../components/WorkerFields.tsx'), 'utf8');
    for (const f of ['Phone number', 'City / location', 'Trade / category', 'Years of experience', 'Availability', 'Description / skills']) expect(fields).toContain(f);
  });
});

describe('Test B - worker registration', () => {
  it('validation happens before anything is sent', async () => {
    const calls: string[] = []; const fake = { rpc: async (n: string) => { calls.push(n); return { data: null, error: null }; } } as unknown as SupabaseClient;
    for (const bad of [{ ...FORM, phone: '123' }, { ...FORM, trade: '' }, { ...FORM, experience_years: '-1' }, { ...FORM, experience_years: '2.5' }, { ...FORM, description: 'short' }, { ...FORM, full_name: ' ' }, { ...FORM, availability: 'Maybe' }])
      await expect(submitWorkerApplication(fake, bad)).rejects.toThrow();
    expect(calls).toEqual([]); expect(validateWorkerForm(FORM).ok).toBe(true); expect(validateWorkerForm(EMPTY_WORKER_FORM).ok).toBe(false);
  });
  it('is saved as PENDING under the signed-in account, appears for the admin, and is NOT public', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    expect(app.status).toBe('pending'); expect(app.user_id).toBe('worker-1'); expect(app.email).toBe('ravi@example.test'); expect(app.phone).toBe('9876543210'); expect(app.labour_id).toBeNull();
    expect((await listWorkerApplications(w.admin)).map(x => x.id)).toEqual([app.id]);
    expect((await fetchMyWorkerApplication(w.worker))?.status).toBe('pending');
    const pub = (await (w.anon.from('labour_public').select('*') as unknown as Promise<{ data: Row[] }>)).data;
    expect(pub.some(r => r.name === 'Ravi Teja Kodali')).toBe(false); expect(pub).toHaveLength(30);                       // only the 30 demo profiles
    expect([...await fetchMessageableLabourIds(w.customer)]).toEqual([]);
  });
  it('the worker cannot approve themselves or change their own application status', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    await expect(approveWorkerApplication(w.worker, app.id, 'I verified myself')).rejects.toThrow(/permission/i);
    const r = await (w.worker.from('worker_applications') as unknown as { update: (v: unknown) => Promise<{ error: Err | null }> }).update({ status: 'approved' }); expect(r.error?.code).toBe('42501');
    expect(w.st.apps[0].status).toBe('pending');
  });
  it('rejects a second pending application, an admin applicant, and a signed-out applicant', async () => {
    const w = world(); await submitWorkerApplication(w.worker, FORM);
    await expect(submitWorkerApplication(w.worker, FORM)).rejects.toThrow(/already have an application/);
    await expect(submitWorkerApplication(w.admin, FORM)).rejects.toThrow(/Administrator accounts cannot/);
    await expect(submitWorkerApplication(w.anon, FORM)).rejects.toThrow(/session has expired|sign in/i);
  });
  it('the browser sends only form fields: never a user id, role, status or verification flag', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../lib/workerApplications.ts'), 'utf8');
    const keys = [...src.matchAll(/\bp_[a-z_]+/g)].map(m => m[0]);
    expect(new Set(keys)).toEqual(new Set(['p_full_name', 'p_phone', 'p_city', 'p_trade', 'p_experience_years', 'p_availability', 'p_description', 'p_application_id', 'p_notes', 'p_reason']));
    for (const k of keys) expect(k).not.toMatch(/user|role|status|verif|admin|email/);
  });
  it('a missing migration is reported as a setup problem, not as success', async () => {
    const w = world({ installed: false });
    const e = await submitWorkerApplication(w.worker, FORM).then(() => null, x => x); expect(isApplicationsSetupError(e)).toBe(true); expect(e).toBeInstanceOf(ApplicationsSetupError); expect((e as Error).message).toMatch(/20261124000001_worker_applications\.sql/);
    expect(isApplicationsSetupError(await fetchMyWorkerApplication(w.worker).then(() => null, x => x))).toBe(true);
  });
  it('the sign-up draft is only data: it parses to form values and grants nothing', () => {
    expect(draftFromMetadata({ [DRAFT_KEY]: { ...FORM, role: 'admin', status: 'approved' } })).toEqual({ ...FORM }); expect(draftFromMetadata({})).toBeNull();
  });
});

describe('Test C - administrator approval', () => {
  it('creates the verified labour profile, links it to the applicant\'s OWN account in one step, and lists it in the directory', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    const done = await approveWorkerApplication(w.admin, app.id, 'Phone call and Aadhaar seen');
    expect(done.status).toBe('approved'); expect(done.labour_id).toBeTruthy();
    expect(w.st.accounts).toEqual([{ labour_id: done.labour_id, user_id: 'worker-1' }]);                                    // the account that applied - no e-mail copied by the admin
    const row = w.st.labour.find(l => l.id === done.labour_id)!; expect(row).toMatchObject({ is_demo: false, verification_status: 'verified', contact: '9876543210', name: 'Ravi Teja Kodali', trade: 'Plumber', location: 'Guntur', experience: 6 });
    const pub = (await (w.anon.from('labour_public').select('*') as unknown as Promise<{ data: Row[] }>)).data;
    const listed = pub.find(r => r.id === done.labour_id)!; expect(listed).toMatchObject({ is_verified: true, contact: '9876543210', availability: 'Available' }); expect(pub).toHaveLength(31);
    expect([...await fetchMessageableLabourIds(w.anon)]).toEqual([done.labour_id]);
    expect((await fetchMyWorkerApplication(w.worker))?.status).toBe('approved');                                              // the worker signs in with the original account and sees it
  });
  it('is atomic: if linking fails nothing is created and the application stays pending', async () => {
    const w = world({ failLink: true }); const app = await submitWorkerApplication(w.worker, FORM);
    await expect(approveWorkerApplication(w.admin, app.id, 'verified by phone')).rejects.toThrow();
    expect(w.st.labour).toHaveLength(30); expect(w.st.accounts).toEqual([]); expect(w.st.apps[0].status).toBe('pending'); expect(w.st.apps[0].labour_id).toBeNull();
  });
  it('cannot be approved twice, needs a verification note, and refuses a duplicate profile (same phone) or an already linked account', async () => {
    const w = world(); const a1 = await submitWorkerApplication(w.worker, FORM);
    await expect(approveWorkerApplication(w.admin, a1.id, '  ')).rejects.toThrow(/short note/);
    await approveWorkerApplication(w.admin, a1.id, 'verified by phone call');
    await expect(approveWorkerApplication(w.admin, a1.id, 'again please')).rejects.toThrow(/already approved/);
    const a2 = await submitWorkerApplication(w.worker2, { ...FORM, full_name: 'Someone Else', phone: '+91 98765-43210' });       // same number, other account
    await expect(approveWorkerApplication(w.admin, a2.id, 'verified by phone call')).rejects.toThrow(/phone number already exists/);
    expect(w.st.labour.filter(l => !l.is_demo)).toHaveLength(1);
    await expect(submitWorkerApplication(w.worker, FORM)).rejects.toThrow(/already registered|already approved/);
  });
  it('rejection needs a reason, is shown to the applicant, keeps the worker non-public, and allows a corrected re-application', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    await expect(rejectWorkerApplication(w.admin, app.id, 'no')).rejects.toThrow(/at least 5/);
    const r = await rejectWorkerApplication(w.admin, app.id, 'Phone number could not be verified');
    expect(r.status).toBe('rejected'); expect((await fetchMyWorkerApplication(w.worker))?.rejection_reason).toBe('Phone number could not be verified');
    expect(w.st.labour).toHaveLength(30); expect(w.st.accounts).toEqual([]);
    await expect(approveWorkerApplication(w.admin, app.id, 'verified by phone')).rejects.toThrow(/already rejected/);
    const again = await submitWorkerApplication(w.worker, { ...FORM, phone: '9123456789' }); expect(again.status).toBe('pending'); expect(w.st.apps).toHaveLength(2);   // history kept
  });
  it('the admin screen offers approved / rejected / pending views and never asks the admin to type an e-mail (static)', () => {
    const s = fs.readFileSync(path.resolve(__dirname, '../components/admin/WorkerApplicationsAdmin.tsx'), 'utf8');
    for (const t of ["'pending', 'approved', 'rejected'", 'Confirm approval', 'Confirm rejection', 'approveWorkerApplication(supabase, a.id, text)']) expect(s).toContain(t);
    expect(s).not.toMatch(/prompt\(|adminLinkWorkerAccount|enter.*e-?mail/i);
    expect(fs.readFileSync(path.resolve(__dirname, '../components/admin/LabourAdmin.tsx'), 'utf8')).toContain('Worker applications');
  });
});

describe('Test D - contact: Call and private messages', () => {
  async function approved() { const w = world(); const app = await submitWorkerApplication(w.worker, FORM); const done = await approveWorkerApplication(w.admin, app.id, 'verified by phone call'); return { w, labourId: String(done.labour_id) }; }
  it('Call uses the verified worker\'s registered number as a tel: link, and only for a real verified profile', () => {
    expect(telHref('98765 43210')).toBe('tel:9876543210'); expect(telHref('+91 98765-43210')).toBe('tel:+919876543210');
    expect(telHref('98XXX12345')).toBeNull(); expect(telHref('')).toBeNull(); expect(telHref(null)).toBeNull();
    expect(isRealVerified({ is_demo: false, is_verified: true })).toBe(true); expect(isRealVerified({ is_demo: true, is_verified: true })).toBe(false); expect(isRealVerified({ is_demo: false, is_verified: false })).toBe(false);
    const s = fs.readFileSync(path.resolve(__dirname, '../pages/LabourProfile.tsx'), 'utf8');
    expect(s).toMatch(/const call = real \? telHref\(worker\.contact\) : null/); expect(s).toMatch(/\{call && \(\s*<a href=\{call\}/);
  });
  it('customer -> worker -> customer: private conversation, worker reads and replies, customer receives', async () => {
    const { w, labourId } = await approved();
    const sent = await sendWorkerMessage(w.customer, labourId, 'Hello, can you fix a bathroom leak on Monday?'); expect(sent.message_id).toBeTruthy();
    const wl = await listMyConversations(w.worker); expect(wl).toHaveLength(1); expect(wl[0].my_role).toBe('worker'); expect(wl[0].unread_count).toBe(1);
    expect((await fetchConversationMessages(w.worker, sent.conversation_id)).map(m => m.body)).toEqual(['Hello, can you fix a bathroom leak on Monday?']);
    await replyInConversation(w.worker, sent.conversation_id, 'Yes, Monday morning works.');
    expect((await fetchConversationMessages(w.customer, sent.conversation_id)).map(m => m.body)).toEqual(['Hello, can you fix a bathroom leak on Monday?', 'Yes, Monday morning works.']);
    expect((await listMyConversations(w.customer))[0].my_role).toBe('customer');
  });
  it('no real messages for a pending, rejected or demo worker; the worker cannot message themselves', async () => {
    const w = world(); await submitWorkerApplication(w.worker, FORM);
    await expect(sendWorkerMessage(w.customer, 'demo-1', 'hi')).rejects.toThrow(/cannot receive messages/);
    await expect(sendWorkerMessage(w.customer, String(w.st.apps[0].labour_id ?? 'none'), 'hi')).rejects.toThrow(/cannot receive messages/);
    const { w: w2, labourId } = await approved(); await expect(sendWorkerMessage(w2.worker, labourId, 'me')).rejects.toThrow(/yourself/);
  });
  it('the profile sends the customer to the conversation only after the server confirmed the save (static)', () => {
    const s = fs.readFileSync(path.resolve(__dirname, '../components/SendMessageSection.tsx'), 'utf8');
    expect(s.indexOf('await sendWorkerMessage')).toBeLessThan(s.indexOf('navigate(`/messages?c=${r.conversation_id}`'));
    expect(s).toMatch(/catch \(err\)[^]*dialog stays open/);
    const p = fs.readFileSync(path.resolve(__dirname, '../pages/LabourProfile.tsx'), 'utf8');
    expect(p).toMatch(/!real\s*\?\s*<DemoMessageSection workerName=\{worker\.name\} \/>\s*:\s*<SendMessageSection labourId=\{worker\.id\} workerName=\{worker\.name\} canMessage=\{messageable\} \/>/);   // demo popup only for non-real profiles
  });
});

describe('Test E - security', () => {
  it('a customer cannot read another user\'s application; a worker cannot read another worker\'s', async () => {
    const w = world(); await submitWorkerApplication(w.worker, FORM); await submitWorkerApplication(w.worker2, { ...FORM, phone: '9123456789' });
    expect(await listWorkerApplications(w.customer)).toEqual([]); expect((await listWorkerApplications(w.worker)).map(a => a.user_id)).toEqual(['worker-1']);
    expect((await listWorkerApplications(w.anon)).length).toBe(0);
  });
  it('a worker cannot read another worker\'s conversations or reply into them', async () => {
    const w = world(); const a1 = await approveAfterSubmit(w, w.worker, FORM); await approveAfterSubmit(w, w.worker2, { ...FORM, phone: '9123456789', full_name: 'Other Worker' });
    const sent = await sendWorkerMessage(w.customer, a1, 'private');
    expect(await listMyConversations(w.worker2)).toEqual([]); expect(await fetchConversationMessages(w.worker2, sent.conversation_id)).toEqual([]);
    await expect(replyInConversation(w.worker2, sent.conversation_id, 'intrude')).rejects.toThrow();
    expect(await listMyConversations(w.admin)).toEqual([]);                                   // administrators get no access to message text
  });
  it('unauthorised approval / rejection attempts are all refused and change nothing', async () => {
    const w = world(); const app = await submitWorkerApplication(w.worker, FORM);
    for (const who of [w.customer, w.worker, w.worker2, w.anon]) { await expect(approveWorkerApplication(who, app.id, 'let me in')).rejects.toThrow(); await expect(rejectWorkerApplication(who, app.id, 'not allowed')).rejects.toThrow(); }
    expect(w.st.apps[0].status).toBe('pending'); expect(w.st.labour).toHaveLength(30); expect(w.st.accounts).toEqual([]);
  });
  it('direct table writes (insert / update / delete) on applications are refused for every non-server role', async () => {
    const w = world(); await submitWorkerApplication(w.worker, FORM);
    for (const who of [w.customer, w.worker, w.admin]) for (const op of ['insert', 'update', 'delete']) {
      const r = await (who.from('worker_applications') as unknown as Record<string, (v?: unknown) => Promise<{ error: Err | null }>>)[op]({ status: 'approved' }); expect(r.error?.code).toBe('42501');
    }
  });
});

async function approveAfterSubmit(w: ReturnType<typeof world>, who: SupabaseClient, form: WorkerFormValues): Promise<string> {
  const app = await submitWorkerApplication(who, form); return String((await approveWorkerApplication(w.admin, app.id, 'verified by phone call')).labour_id);
}

describe('Test F - regression and migration safety (static)', () => {
  const root = path.resolve(__dirname, '../..'); const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const mig = read('supabase/migrations/20261124000001_worker_applications.sql'); const code = mig.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
  it('the 8 existing migrations are byte-for-byte unchanged', () => {
    const expected: Record<string, string> = {
      '20260920030144_create_buildpro_schema.sql': 'bd16b6ea755d488c249bd1bc99d1b26afb6f61d7359c4f84c8267bbd145aee3a', '20260921050535_expand_labour_directory.sql': '6ba62d8eff67613792b6333d037bd3dc7f37e6ae7f2046b35c8399a12b882bb4',
      '20260922011832_fix_labour_phones_locations.sql': '206ec223c2654483e62c1fa8c1b1a7675bc260e10b7956b9e4a321ac7e31e9fe', '20261101000001_profiles_roles_timestamps_constraints.sql': '88cfda6ec281fd3640410d1158ca7525f3de6a4e09c39369be5ea0a81e502b2f',
      '20261101000002_materials_labour_designs_updates.sql': '0802f3efec91d4f9cb42699f6e44949e1f0dec116ff18be44a267fe39253a2a3', '20261101000003_functions_save_bundle_admin.sql': '84f37c251e7c2668ce31cd9c656c3a6212a1dd519a3e66c5f0a646e9a1dc5354',
      '20261122000001_government_reference_rates.sql': 'affac0cf9c662404ea59586841e3381ade647925033a99e04b606dba6d5c30ad', '20261123000001_worker_messaging.sql': '9d8aa404bd69a645a90a827dd07e9eb8ad3561e08a25fece0ad3dade7511f0c1',
    };
    for (const [f, h] of Object.entries(expected)) expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'supabase/migrations', f))).digest('hex'), f).toBe(h);
    expect(fs.readdirSync(path.join(root, 'supabase/migrations')).sort()).toEqual([...Object.keys(expected), '20261124000001_worker_applications.sql'].sort());
  });
  it('the new migration is additive: no DROP TABLE/COLUMN, TRUNCATE, DELETE, and no change to labour / labour_public / worker_accounts / messaging / existing policies', () => {
    expect(code).not.toMatch(/\bDROP\s+(TABLE|COLUMN|VIEW|FUNCTION|SCHEMA)\b|\bTRUNCATE\b(?!\s*ON)|\bDELETE\s+FROM\b|\bALTER\s+TABLE\s+(public\.)?(labour|worker_accounts|conversations|messages|profiles)\b|\bUPDATE\s+public\.(labour|profiles|worker_accounts)\b|CREATE\s+OR\s+REPLACE\s+VIEW/i);
    expect([...code.matchAll(/DROP POLICY IF EXISTS "(\w+)" ON public\.(\w+)/g)].map(m => `${m[2]}.${m[1]}`)).toEqual(['worker_applications.worker_applications_read']);   // only its own policy
    expect([...code.matchAll(/DROP TRIGGER IF EXISTS (\w+) ON public\.(\w+)/g)].map(m => `${m[2]}.${m[1]}`)).toEqual(['worker_applications.worker_applications_set_updated_at']);
    expect(code).not.toMatch(/CREATE\s+TABLE\s+(IF NOT EXISTS\s+)?public\.(worker_accounts|conversations|messages)\b/);       // reuses, does not duplicate
  });
  it('is idempotent (IF NOT EXISTS / OR REPLACE everywhere)', () => {
    for (const m of code.matchAll(/CREATE (TABLE|UNIQUE INDEX|INDEX)\s+(?!IF NOT EXISTS)/g)) throw new Error('not idempotent: ' + m[0]);
    for (const m of code.matchAll(/CREATE FUNCTION/g)) throw new Error('use CREATE OR REPLACE: ' + m[0]);
    expect(code).toMatch(/CREATE OR REPLACE FUNCTION public\.submit_worker_application/);
  });
  it('RLS is on, direct writes are revoked, anon has no access, and every function checks the caller on the server', () => {
    expect(code).toContain('ALTER TABLE public.worker_applications ENABLE ROW LEVEL SECURITY');
    expect(code).toMatch(/CREATE POLICY "worker_applications_read" ON public\.worker_applications FOR SELECT TO authenticated\s+USING \(user_id = auth\.uid\(\) OR public\.is_admin\(\)\)/);
    expect(code).not.toMatch(/CREATE POLICY[^;]*FOR (INSERT|UPDATE|DELETE|ALL)/);
    expect(code).toMatch(/REVOKE ALL ON public\.worker_applications FROM anon/); expect(code).toMatch(/REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.worker_applications FROM authenticated/);
    const fn = (n: string) => code.slice(code.indexOf(`FUNCTION public.${n}`), code.indexOf('$$;', code.indexOf(`FUNCTION public.${n}`)));
    for (const n of ['admin_approve_worker_application', 'admin_reject_worker_application']) expect(fn(n)).toContain('NOT public.is_admin()');
    const sub = fn('submit_worker_application'); expect(sub).toContain('auth.uid()'); expect(sub).toContain('FROM auth.users WHERE id = v_uid'); expect(sub).not.toMatch(/p_user|p_role|p_status|p_email/);
    for (const n of ['submit_worker_application', 'admin_approve_worker_application', 'admin_reject_worker_application']) expect(fn(n)).toContain('SECURITY DEFINER SET search_path = public, pg_temp');
    expect(code).toMatch(/GRANT EXECUTE ON FUNCTION[^;]*TO authenticated/); expect(code).not.toMatch(/GRANT[^;]*\bTO\b[^;]*\banon\b/i);
  });
  it('approval is ONE function: profile insert + account link + status update, no swallowed exceptions (atomic)', () => {
    const a = code.slice(code.indexOf('FUNCTION public.admin_approve_worker_application'), code.indexOf('$$;', code.indexOf('FUNCTION public.admin_approve_worker_application')));
    const i1 = a.indexOf('INSERT INTO public.labour'), i2 = a.indexOf('INSERT INTO public.worker_accounts'), i3 = a.indexOf('UPDATE public.worker_applications');
    expect(i1).toBeGreaterThan(0); expect(i2).toBeGreaterThan(i1); expect(i3).toBeGreaterThan(i2);
    expect(a).not.toMatch(/EXCEPTION\s+WHEN|COMMIT|ROLLBACK|SAVEPOINT/i); expect(a).toMatch(/false, 0, a\.availability[^]*'verified'/); expect(a).toContain('FOR UPDATE');
  });
  it('the diagnostic SQL lists every object the migration creates and is read-only', () => {
    const diag = read('supabase/diagnostics/worker_registration_check.sql');
    const names = [...[...code.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)], ...[...code.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)], ...[...code.matchAll(/INDEX IF NOT EXISTS (\w+)/g)],
      ...[...code.matchAll(/CREATE TRIGGER (\w+)/g)], ...[...code.matchAll(/CREATE POLICY "(\w+)"/g)], ...[...code.matchAll(/CONSTRAINT (\w+) CHECK/g)]].map(m => m[1]);
    expect(names.length).toBe(15); for (const n of names) expect([`'${n}'`, `.${n}'`].some(t => diag.includes(t)), n).toBe(true);
    expect(diag.replace(/--.*$/gm, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE)\b/i);
  });
  it('every seeded demonstration profile stays a demo/sample row, and nothing in the new work touches them', () => {
    // The seed migrations define the demo rows (the latest one defines 48). The live database may hold a different number (you mentioned 30): this
    // test cannot see the live database. What it proves is that the new migration neither inserts demo rows nor alters existing labour rows.
    const seed = read('supabase/migrations/20260922011832_fix_labour_phones_locations.sql'); const rows = [...seed.matchAll(/^\('[^\n]*', true, NULL, \d+, '[A-Za-z]+', '[^\n]*', 'sample'\)[,;]/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(30); expect(code).not.toMatch(/is_demo\s*=\s*true|'sample'/); expect(code).not.toMatch(/INSERT INTO public\.labour[^;]*true,/s);
    expect(code.match(/INSERT INTO public\.labour/g)).toHaveLength(1);              // one insert, inside the approval function, with is_demo = false
    expect(isRealVerified({ is_demo: true, is_verified: true })).toBe(false);
  });
  it('messaging objects are reused, not recreated; the existing messaging client is still used for real conversations', () => {
    expect(code).toMatch(/public\.worker_accounts/); expect(code).not.toMatch(/CREATE (OR REPLACE )?FUNCTION public\.(send_worker_message|reply_in_conversation|list_my_conversations|admin_link_worker_account)/);
    expect(read('src/components/SendMessageSection.tsx')).toContain("sendWorkerMessage(supabase, labourId, v.value)");
  });
});
