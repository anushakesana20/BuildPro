// Customer <-> worker messaging: client contract + flow. The database is an in-memory MODEL of supabase/migrations/20261123000001_worker_messaging.sql
// (same rules: sender from the session, only participants see rows, only linked genuine workers receive). It does NOT execute the SQL;
// the SQL itself is covered by messagingDb.test.ts (real Postgres via PGlite) which needs `npm install`, and by the checks at the bottom of this file.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fetchConversationMessages, fetchMessageableLabourIds, isMessagingSetupError, listMyConversations, MessagingSetupError, replyInConversation, sendWorkerMessage, validateMessage } from '../lib/messaging';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
interface Err { code?: string; message: string }
function makeServer(opts: { installed?: boolean; failWrites?: boolean } = {}) {
  const st = { convs: [] as Row[], msgs: [] as Row[], links: new Map<string, string>() /* labour_id -> worker user id */, n: 0, genuine: new Set<string>(['L-real']) };
  st.links.set('L-real', 'worker-1');
  const installed = opts.installed !== false;
  const missingFn = (n: string): { data: null; error: Err } => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${n} in the schema cache` } });
  const client = (uid: string | null) => {
    const rpc = async (name: string, a: Record<string, unknown> = {}): Promise<{ data: unknown; error: Err | null }> => {
      if (!installed) return missingFn(name);
      if (!uid) return { data: null, error: { code: '28000', message: 'Authentication required' } };
      if (opts.failWrites && (name === 'send_worker_message' || name === 'reply_in_conversation')) return { data: null, error: { code: 'XX000', message: 'injected failure' } };
      const body = String(a.p_body ?? '').trim();
      const store = (conv: Row, to: string) => {
        if (!body) return { data: null, error: { code: '22023', message: 'Message cannot be empty' } };
        const m = { id: `m${++st.n}`, conversation_id: conv.id, sender_id: uid, recipient_id: to, body, status: 'submitted', created_at: new Date(2026, 10, 27, 10, st.n).toISOString() };
        st.msgs.push(m); conv.last_message_at = m.created_at;
        return { data: { conversation_id: conv.id, message_id: m.id, status: 'submitted', created_at: m.created_at }, error: null };
      };
      if (name === 'send_worker_message') {
        const worker = st.links.get(String(a.p_labour_id));
        if (!worker || !st.genuine.has(String(a.p_labour_id))) return { data: null, error: { code: '22023', message: 'This worker cannot receive messages through BuildPro' } };
        if (worker === uid) return { data: null, error: { code: '22023', message: 'You cannot send a message to yourself' } };
        let conv = st.convs.find(c => c.customer_id === uid && c.worker_labour_id === a.p_labour_id);
        if (!conv) { conv = { id: `c${st.convs.length + 1}`, customer_id: uid, worker_labour_id: a.p_labour_id, worker_user_id: worker, last_message_at: '' }; st.convs.push(conv); }
        return store(conv, worker);
      }
      if (name === 'reply_in_conversation') {
        const conv = st.convs.find(c => c.id === a.p_conversation_id && (c.customer_id === uid || c.worker_user_id === uid));
        if (!conv) return { data: null, error: { code: 'P0002', message: 'Conversation not found' } };
        return store(conv, uid === conv.customer_id ? String(conv.worker_user_id) : String(conv.customer_id));
      }
      if (name === 'list_my_conversations') {
        return { data: st.convs.filter(c => c.customer_id === uid || c.worker_user_id === uid).map(c => ({ conversation_id: c.id, my_role: c.customer_id === uid ? 'customer' : 'worker', other_name: c.customer_id === uid ? 'Real Worker' : 'A Customer', labour_id: c.worker_labour_id, trade: 'Mason',
          last_message: [...st.msgs].filter(m => m.conversation_id === c.id).pop()?.body, last_message_at: c.last_message_at, last_sender_is_me: false, unread_count: st.msgs.filter(m => m.conversation_id === c.id && m.recipient_id === uid && m.status !== 'read').length })), error: null };
      }
      if (name === 'mark_messages_delivered') { st.msgs.filter(m => m.recipient_id === uid && m.status === 'submitted').forEach(m => { m.status = 'delivered'; }); return { data: 0, error: null }; }
      if (name === 'mark_conversation_read') { st.msgs.filter(m => m.conversation_id === a.p_conversation_id && m.recipient_id === uid).forEach(m => { m.status = 'read'; }); return { data: 0, error: null }; }
      return missingFn(name);
    };
    const from = (table: string) => {
      const q: { filters: [string, unknown][] } = { filters: [] };
      const run = () => {
        if (!installed) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } as Err };
        if (table === 'labour_messageable') return { data: [...st.links.keys()].filter(k => st.genuine.has(k)).map(labour_id => ({ labour_id })), error: null };
        // RLS: participants only
        let rows = (table === 'messages' ? st.msgs : []).filter(m => m.sender_id === uid || m.recipient_id === uid);
        for (const [k, v] of q.filters) rows = rows.filter(r => r[k] === v);
        return { data: rows, error: null };
      };
      const chain: Record<string, unknown> = { select: () => chain, eq: (k: string, v: unknown) => { q.filters.push([k, v]); return chain; }, order: () => chain, limit: () => chain,
        then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res) };
      return chain;
    };
    return { rpc, from } as unknown as SupabaseClient;
  };
  return { st, as: client };
}

describe('customer -> registered worker -> reply', () => {
  it('a customer starts a private conversation; the worker sees it and replies; the customer sees the reply', async () => {
    const s = makeServer(); const customer = s.as('cust-1'); const worker = s.as('worker-1');
    const sent = await sendWorkerMessage(customer, 'L-real', '  Hello, are you free next week?  ');
    expect(sent.message_id).toBeTruthy(); expect(sent.status).toBe('submitted');
    const wl = await listMyConversations(worker); expect(wl).toHaveLength(1); expect(wl[0].my_role).toBe('worker'); expect(wl[0].unread_count).toBe(1);
    const wm = await fetchConversationMessages(worker, wl[0].conversation_id); expect(wm.map(m => m.body)).toEqual(['Hello, are you free next week?']);   // trimmed
    await replyInConversation(worker, wl[0].conversation_id, 'Yes, Monday works.');
    const cm = await fetchConversationMessages(customer, wl[0].conversation_id); expect(cm.map(m => m.body)).toEqual(['Hello, are you free next week?', 'Yes, Monday works.']);
    expect((await listMyConversations(customer))[0].my_role).toBe('customer');
  });
  it('a second message from the same customer continues the same thread', async () => {
    const s = makeServer(); const c = s.as('cust-1');
    await sendWorkerMessage(c, 'L-real', 'one'); await sendWorkerMessage(c, 'L-real', 'two');
    expect(s.st.convs).toHaveLength(1); expect(s.st.msgs).toHaveLength(2);
  });
});

describe('privacy', () => {
  it('another signed-in user can neither list nor read nor reply to a private conversation', async () => {
    const s = makeServer(); const sent = await sendWorkerMessage(s.as('cust-1'), 'L-real', 'private');
    const other = s.as('stranger');
    expect(await listMyConversations(other)).toEqual([]);
    expect(await fetchConversationMessages(other, sent.conversation_id)).toEqual([]);
    await expect(replyInConversation(other, sent.conversation_id, 'let me in')).rejects.toThrow(/no longer exists|not found|exist/i);
    expect(s.st.msgs).toHaveLength(1);
  });
  it('a worker cannot read another worker\'s conversations and a customer cannot message an unlinked or demo profile', async () => {
    const s = makeServer(); await sendWorkerMessage(s.as('cust-1'), 'L-real', 'hi');
    expect(await listMyConversations(s.as('worker-2'))).toEqual([]);
    await expect(sendWorkerMessage(s.as('cust-1'), 'L-demo', 'hi')).rejects.toThrow(/cannot receive messages/);
  });
  it('signed-out users cannot send', async () => { await expect(sendWorkerMessage(makeServer().as(null), 'L-real', 'hi')).rejects.toThrow(/session has expired|sign in/i); });
  it('only genuine linked profiles are messageable', async () => { expect([...(await fetchMessageableLabourIds(makeServer().as('x')))]).toEqual(['L-real']); });
});

describe('a message that was not saved is never reported as sent', () => {
  it('a server failure makes send/reply throw (so no success message is shown)', async () => {
    const s = makeServer({ failWrites: true });
    await expect(sendWorkerMessage(s.as('cust-1'), 'L-real', 'hi')).rejects.toThrow(/Could not send your message/);
    await expect(replyInConversation(s.as('worker-1'), 'c1', 'hi')).rejects.toThrow(/Could not send your reply/);
    expect(s.st.msgs).toHaveLength(0);
  });
  it('a server answer without a message id is treated as a failure', async () => {
    const fake = { rpc: async () => ({ data: { ok: true }, error: null }) } as unknown as SupabaseClient;
    await expect(sendWorkerMessage(fake, 'L-real', 'hi')).rejects.toThrow(/did not confirm/);
    await expect(replyInConversation(fake, 'c1', 'hi')).rejects.toThrow(/did not confirm/);
  });
  it('empty or over-long text is rejected before any request', async () => {
    const calls: string[] = []; const fake = { rpc: async (n: string) => { calls.push(n); return { data: null, error: null }; } } as unknown as SupabaseClient;
    await expect(sendWorkerMessage(fake, 'L-real', '   ')).rejects.toThrow(/write a message/); await expect(replyInConversation(fake, 'c1', 'x'.repeat(2001))).rejects.toThrow(/too long/);
    expect(calls).toEqual([]); expect(validateMessage('ok').ok).toBe(true);
  });
});

describe('migration not applied (the reported problem)', () => {
  it('every messaging call raises MessagingSetupError that names the migration file, instead of a vague message', async () => {
    const c = makeServer({ installed: false }).as('cust-1');
    for (const call of [() => listMyConversations(c), () => sendWorkerMessage(c, 'L-real', 'hi'), () => replyInConversation(c, 'c1', 'hi'), () => fetchConversationMessages(c, 'c1'), () => fetchMessageableLabourIds(c)]) {
      const e = await call().then(() => null, (x: unknown) => x);
      expect(isMessagingSetupError(e)).toBe(true); expect(e).toBeInstanceOf(MessagingSetupError); expect((e as Error).message).toMatch(/20261123000001_worker_messaging\.sql/);
    }
  });
});

describe('the app and the existing migration agree (no missing objects, no duplicates)', () => {
  const root = path.resolve(__dirname, '../..');
  const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const mig = read('supabase/migrations/20261123000001_worker_messaging.sql'); const client = read('src/lib/messaging.ts'); const diag = read('supabase/diagnostics/messaging_check.sql');
  it('every rpc and table/view the client uses is created by the migration', () => {
    for (const m of client.matchAll(/\.rpc\('([a-z_]+)'/g)) expect(mig).toMatch(new RegExp(`FUNCTION public\\.${m[1]}\\(`));
    for (const m of client.matchAll(/\.from\('([a-z_]+)'\)/g)) expect(mig).toMatch(new RegExp(`(TABLE|VIEW)( IF NOT EXISTS)? public\\.${m[1]}\\b`));
  });
  it('the diagnostic SQL lists every table, view, function, policy, index, trigger and constraint the migration creates', () => {
    const names = [
      ...[...mig.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map(m => m[1]), ...[...mig.matchAll(/CREATE OR REPLACE VIEW public\.(\w+)/g)].map(m => m[1]),
      ...[...mig.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)].map(m => m[1]), ...[...mig.matchAll(/CREATE INDEX IF NOT EXISTS (\w+)/g)].map(m => m[1]),
      ...[...mig.matchAll(/CREATE TRIGGER (\w+)/g)].map(m => m[1]), ...[...mig.matchAll(/CREATE POLICY "(\w+)"/g)].map(m => m[1]), ...[...mig.matchAll(/CONSTRAINT (\w+) (?:CHECK|UNIQUE)/g)].map(m => m[1]),
    ];
    expect(names.length).toBe(29);
    for (const n of names) expect([`'${n}'`, `.${n}'`].some(t => diag.includes(t))).toBe(true);
  });
  it('the diagnostic is read-only', () => { expect(diag.replace(/--.*$/gm, '')).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE)\b/i); });
  it('there is exactly one messaging migration (no duplicate) and it never drops, truncates or deletes existing data', () => {
    expect(fs.readdirSync(path.join(root, 'supabase/migrations')).filter(f => /messag/i.test(f))).toEqual(['20261123000001_worker_messaging.sql']);
    expect(mig.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '')).not.toMatch(/DROP TABLE|DROP COLUMN|TRUNCATE\s+(TABLE\s+)?public\.(labour|profiles|projects)|DELETE FROM public\.(labour|profiles|projects|materials)\b|ALTER TABLE public\.labour\b/i);
  });
  it('the Messages page shows success only after the server confirmed the save, and stays usable for loading / empty / error states', () => {
    const p = read('src/pages/Messages.tsx');
    expect(p.indexOf("await replyInConversation")).toBeLessThan(p.indexOf("setNotice('Reply sent.')"));
    expect(p).toMatch(/catch \(err\)[^]*return;[^]*finally/);                 // the failure path returns before the success notice
    for (const s of ['Loading messages', 'No conversations yet', 'not set up', 'not found, or you do not have access', 'Try again']) expect(p).toContain(s);
  });
  it('the worker profile offers real messaging for verified real workers (enabled when linked) and the demo popup only for non-real profiles', () => {
    const p = read('src/pages/LabourProfile.tsx'); expect(p).toMatch(/!real\s*\?\s*<DemoMessageSection[^>]*\/>\s*:\s*<SendMessageSection[^>]*canMessage=\{messageable\}/); expect(p).toMatch(/fetchMessageableLabourIds/);
  });
});
