// Runs the real migration (supabase/migrations/20261123000001_worker_messaging.sql) in an in-process Postgres (PGlite) with row-level
// security and role switching, so the access-control rules are tested against actual Postgres behaviour, not mocks.
// What this does NOT cover: Supabase's own auth service / PostgREST / network (see docs/MESSAGING.md).
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../supabase/migrations/20261123000001_worker_messaging.sql'), 'utf8');
const U = { customer: '00000000-0000-0000-0000-0000000000c1', worker: '00000000-0000-0000-0000-0000000000a1', other: '00000000-0000-0000-0000-0000000000b1', admin: '00000000-0000-0000-0000-0000000000d1' };
const L = { genuine: '10000000-0000-0000-0000-000000000001', demo: '10000000-0000-0000-0000-000000000002', unverified: '10000000-0000-0000-0000-000000000003' };

let db: PGlite;
/** run one statement as an authenticated user (or anonymous when uid is null); errors come back as { error } */
async function as(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(uid ? `SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);` : `SET ROLE anon; SELECT set_config('request.jwt.claim.sub', '', false);`);
  try { const r = await db.query(sql, params); return { rows: r.rows as Record<string, unknown>[], error: null as null | { code?: string; message: string } }; }
  catch (e) { const err = e as { code?: string; message: string }; return { rows: [], error: { code: err.code, message: err.message } }; }
  finally { await db.exec('RESET ROLE'); }
}
const send = (uid: string | null, labour: string, body: string) => as(uid, 'select public.send_worker_message($1::uuid, $2) as r', [labour, body]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), full_name text NOT NULL DEFAULT '', role text NOT NULL DEFAULT 'user');
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') $$;
    CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
    CREATE TABLE public.labour (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, category text NOT NULL, trade text, location text NOT NULL DEFAULT '',
      experience int NOT NULL DEFAULT 0, rating numeric NOT NULL DEFAULT 0, contact text NOT NULL DEFAULT '', is_demo boolean NOT NULL DEFAULT true,
      verification_status text NOT NULL DEFAULT 'sample', description text NOT NULL DEFAULT '');
    GRANT SELECT ON public.profiles, public.labour TO authenticated;
    INSERT INTO auth.users VALUES ('${U.customer}','customer@example.test'),('${U.worker}','worker@example.test'),('${U.other}','other@example.test'),('${U.admin}','admin@example.test');
    INSERT INTO public.profiles VALUES ('${U.customer}','Asha Customer','user'),('${U.worker}','Worker Account','user'),('${U.other}','Other User','user'),('${U.admin}','Admin','admin');
    INSERT INTO public.labour (id,name,category,trade,location,is_demo,verification_status) VALUES
      ('${L.genuine}','Genuine Mason','Mason','Mason','Guntur',false,'verified'),
      ('${L.demo}','Demo Mason','Mason','Mason','Guntur',true,'sample'),
      ('${L.unverified}','Pending Welder','Welder','Welder','Tenali',false,'pending');
  `);
  await db.exec(MIGRATION);
});

describe('worker messaging - database rules (real Postgres via PGlite)', () => {
  it('migration is additive: existing labour rows are unchanged and the view/columns of labour are not touched', async () => {
    const r = await db.query(`select id, is_demo, verification_status, contact from public.labour where id = '${L.demo}'`);
    expect(r.rows[0]).toMatchObject({ is_demo: true, verification_status: 'sample', contact: '' });
    expect((await db.query(`select count(*)::int n from public.labour`)).rows[0]).toEqual({ n: 3 });
  });

  it('only an administrator can link an account; demo and unverified profiles can never be linked (RPC and direct SQL)', async () => {
    expect((await as(U.customer, `select public.admin_link_worker_account($1::uuid, 'worker@example.test')`, [L.genuine])).error?.message).toMatch(/Administrator access required/);
    expect((await as(U.admin, `select public.admin_link_worker_account($1::uuid, 'worker@example.test')`, [L.demo])).error?.message).toMatch(/Only genuine/);
    expect((await as(U.admin, `select public.admin_link_worker_account($1::uuid, 'worker@example.test')`, [L.unverified])).error?.message).toMatch(/Only genuine/);
    await expect(db.exec(`insert into public.worker_accounts (labour_id, user_id) values ('${L.demo}', '${U.other}')`)).rejects.toThrow(/Only genuine/);   // even a superuser cannot bypass the trigger
    expect((await as(U.admin, `select public.admin_link_worker_account($1::uuid, 'nobody@example.test')`, [L.genuine])).error?.message).toMatch(/No registered BuildPro account/);
    expect((await db.query(`select count(*)::int n from public.worker_accounts`)).rows[0]).toEqual({ n: 0 });
  });

  it('with no linked account nobody can message a profile - including the genuine one and every demo profile', async () => {
    expect((await send(U.customer, L.genuine, 'Hello')).error?.message).toMatch(/cannot receive messages/);
    expect((await send(U.customer, L.demo, 'Hello')).error?.message).toMatch(/cannot receive messages/);
    expect((await db.query(`select count(*)::int n from public.messages`)).rows[0]).toEqual({ n: 0 });
  });

  it('admin links the genuine worker; the messageable view lists only that profile', async () => {
    expect((await as(U.admin, `select public.admin_link_worker_account($1::uuid, 'WORKER@example.test')`, [L.genuine])).error).toBeNull();
    const v = await as(null, `select labour_id from public.labour_messageable`);
    expect(v.rows.map(r => r.labour_id)).toEqual([L.genuine]);
    expect((await as(null, `select * from public.worker_accounts`)).error).not.toBeNull();            // anonymous cannot read links
    expect((await as(U.other, `select * from public.worker_accounts`)).rows).toHaveLength(0);        // other users cannot see the link
  });

  it('demo profiles still cannot receive messages after a genuine worker is linked, and a demo profile cannot be linked later', async () => {
    expect((await send(U.customer, L.demo, 'Hello')).error?.message).toMatch(/cannot receive messages/);
    expect((await as(U.admin, `select public.admin_link_worker_account($1::uuid, 'other@example.test')`, [L.demo])).error).not.toBeNull();
  });

  it('rejects anonymous senders, empty/blank and over-long messages; trims whitespace', async () => {
    expect((await send(null, L.genuine, 'Hi')).error).not.toBeNull();
    expect((await send(U.customer, L.genuine, '')).error?.message).toMatch(/cannot be empty/);
    expect((await send(U.customer, L.genuine, '   \n\t ')).error?.message).toMatch(/cannot be empty/);
    expect((await send(U.customer, L.genuine, 'x'.repeat(2001))).error?.message).toMatch(/too long/);
    expect((await db.query(`select count(*)::int n from public.messages`)).rows[0]).toEqual({ n: 0 });
  });

  let conv = '';
  it('an authenticated customer can message the linked worker: sender/recipient come from the server, status is "submitted"', async () => {
    const r = await send(U.customer, L.genuine, '   Need two masons for a G+1 house in Guntur.  ');
    expect(r.error).toBeNull();
    const out = r.rows[0].r as { conversation_id: string; status: string };
    expect(out.status).toBe('submitted'); conv = out.conversation_id;
    const m = (await db.query(`select sender_id, recipient_id, body, status, delivered_at, read_at from public.messages`)).rows[0];
    expect(m).toMatchObject({ sender_id: U.customer, recipient_id: U.worker, body: 'Need two masons for a G+1 house in Guntur.', status: 'submitted', delivered_at: null, read_at: null });
  });

  it('a second message reuses the same conversation (no duplicates)', async () => {
    expect((await send(U.customer, L.genuine, 'Also, what are your rates?')).error).toBeNull();
    expect((await db.query(`select count(*)::int n from public.conversations`)).rows[0]).toEqual({ n: 1 });
  });

  it('unauthorised users and anonymous visitors cannot read, reply to or mark any of it', async () => {
    expect((await as(U.other, `select * from public.messages`)).rows).toHaveLength(0);
    expect((await as(U.other, `select * from public.conversations`)).rows).toHaveLength(0);
    expect((await as(null, `select * from public.messages`)).error).not.toBeNull();
    expect((await as(U.other, `select public.reply_in_conversation($1::uuid, 'sneaky')`, [conv])).error?.message).toMatch(/not found/i);
    expect((await as(U.other, `select public.mark_conversation_read($1::uuid)`, [conv])).rows[0]).toMatchObject({ mark_conversation_read: 0 });
    expect((await as(U.other, `select * from public.list_my_conversations()`)).rows).toHaveLength(0);
    expect((await as(U.other, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 0 });
  });

  it('nobody can write directly or impersonate a sender: INSERT/UPDATE/DELETE are denied; internal helper is not callable', async () => {
    const ins = await as(U.other, `insert into public.messages (conversation_id, sender_id, recipient_id, body) values ($1::uuid, $2::uuid, $3::uuid, 'forged')`, [conv, U.customer, U.worker]);
    expect(ins.error?.message).toMatch(/permission denied/i);
    expect((await as(U.worker, `update public.messages set status = 'read'`)).error?.message).toMatch(/permission denied/i);
    expect((await as(U.customer, `delete from public.messages`)).error?.message).toMatch(/permission denied/i);
    expect((await as(U.other, `select public.messaging_store($1::uuid, $2::uuid, $3::uuid, 'forged')`, [conv, U.customer, U.worker])).error?.message).toMatch(/permission denied/i);
    expect((await db.query(`select count(*)::int n from public.messages`)).rows[0]).toEqual({ n: 2 });
  });

  it('the worker sees the unread count and the conversation with the customer\'s name; only the recipient can mark delivered/read', async () => {
    expect((await as(U.worker, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 2 });
    const list = (await as(U.worker, `select * from public.list_my_conversations()`)).rows;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ my_role: 'worker', other_name: 'Asha Customer', unread_count: 2, last_sender_is_me: false });
    expect((await as(U.customer, `select public.mark_messages_delivered() as n`)).rows[0]).toEqual({ n: 0 });   // the sender cannot mark their own messages delivered
    expect((await as(U.customer, `select public.mark_conversation_read($1::uuid) as n`, [conv])).rows[0]).toEqual({ n: 0 });
    expect((await as(U.customer, `select status from public.messages`)).rows.map(r => r.status)).toEqual(['submitted', 'submitted']);
    expect((await as(U.worker, `select public.mark_messages_delivered() as n`)).rows[0]).toEqual({ n: 2 });      // inbox loaded -> genuinely delivered
    expect((await as(U.customer, `select status from public.messages`)).rows.map(r => r.status)).toEqual(['delivered', 'delivered']);
    expect((await as(U.worker, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 2 });          // delivered is not read
    expect((await as(U.worker, `select public.mark_conversation_read($1::uuid) as n`, [conv])).rows[0]).toEqual({ n: 2 });
    expect((await as(U.worker, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 0 });
    expect((await as(U.customer, `select status from public.messages`)).rows.map(r => r.status)).toEqual(['read', 'read']);
  });

  it('the worker can reply and the original customer sees the reply (unread count updates, conversation history is shared)', async () => {
    const r = await as(U.worker, `select public.reply_in_conversation($1::uuid, '  Yes, we can start Monday.  ') as r`, [conv]);
    expect(r.error).toBeNull();
    expect((await as(U.customer, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 1 });
    const msgs = (await as(U.customer, `select sender_id, body from public.messages order by created_at, id`)).rows;
    expect(msgs).toHaveLength(3);
    expect(msgs[2]).toMatchObject({ sender_id: U.worker, body: 'Yes, we can start Monday.' });
    const list = (await as(U.customer, `select * from public.list_my_conversations()`)).rows;
    expect(list[0]).toMatchObject({ my_role: 'customer', other_name: 'Genuine Mason', unread_count: 1, last_sender_is_me: false });
    expect((await as(U.customer, `select public.mark_conversation_read($1::uuid) as n`, [conv])).rows[0]).toEqual({ n: 1 });
    expect((await as(U.customer, `select public.unread_message_count() as n`)).rows[0]).toEqual({ n: 0 });
  });

  it('a user cannot message themselves; messaging stops if the profile stops being genuine', async () => {
    expect((await send(U.worker, L.genuine, 'note to self')).error?.message).toMatch(/yourself/);
    await db.exec(`update public.labour set verification_status = 'rejected' where id = '${L.genuine}'`);
    expect((await send(U.customer, L.genuine, 'Hello again')).error?.message).toMatch(/cannot receive messages/);
    expect((await as(U.worker, `select public.reply_in_conversation($1::uuid, 'hi')`, [conv])).error?.message).toMatch(/no longer receive/);
    expect((await as(null, `select labour_id from public.labour_messageable`)).rows).toHaveLength(0);
    await db.exec(`update public.labour set verification_status = 'verified' where id = '${L.genuine}'`);
  });

  it('send rate limit: at most 30 messages per hour per sender', async () => {
    const before = (await db.query<{ n: number }>(`select count(*)::int n from public.messages where sender_id = '${U.customer}'`)).rows[0].n;
    let failed = '';
    for (let i = before; i < 31; i++) { const r = await send(U.customer, L.genuine, `bulk ${i}`); if (r.error) { failed = r.error.message; break; } }
    expect(failed).toMatch(/too quickly/);
  });
});
