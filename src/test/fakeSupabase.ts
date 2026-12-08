/**
 * Minimal in-memory stand-in for the Supabase client, used ONLY by tests. It implements the
 * query-builder calls the app makes (select/insert/upsert/update/delete/eq/in/order/limit/single)
 * plus failure injection so error handling can be tested. No network, no credentials.
 */
export type Row = Record<string, unknown> & { id?: string };

/**
 * Typed records (interfaces such as MaterialRate or LabourPublic) have no index signature, so they cannot be placed in a fake table directly.
 * This is the explicit, checked conversion: the argument must still be a real object, and the result is a plain copy of its own properties.
 */
export function toRow(record: object): Row { return { ...record }; }
type Filter = { col: string; vals: unknown[] };

export interface FakeDb {
  tables: Record<string, Row[]>;
  failures: Set<string>;           // e.g. 'floor_plans.insert' or 'rpc.save_project_bundle'
  calls: string[];
  /** when false, rpc('save_project_bundle') answers like PostgREST does when the function is not installed */
  rpcEnabled: boolean;
  /** generic rpc stubs for tests: name -> handler */
  rpcHandlers?: Record<string, (args: Record<string, unknown>) => { data: unknown; error: { message: string; code?: string } | null }>;
}

export function newFakeDb(): FakeDb {
  return { tables: { projects: [], floor_plans: [], cost_estimates: [], labour: [], project_updates: [] }, failures: new Set(), calls: [], rpcEnabled: false };
}

export function createFakeSupabase(userId = 'user-1', shared?: FakeDb) {
  const db: FakeDb = shared ?? newFakeDb();
  let counter = 0;
  const session = { user: { id: userId, email: 'tester@example.com' }, access_token: 'test-token' };

  class Query implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
    private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    private payload: Row | Row[] | null = null;
    private filters: Filter[] = [];
    private returning = false;
    private orderCol: string | null = null;
    private asc = true;
    private limitN: number | null = null;
    private wantSingle = false;
    constructor(private table: string) {}
    select() { if (this.op !== 'select') this.returning = true; return this; }
    insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this; }
    upsert(p: Row | Row[]) { this.op = 'upsert'; this.payload = p; return this; }
    update(p: Row) { this.op = 'update'; this.payload = p; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(col: string, v: unknown) { this.filters.push({ col, vals: [v] }); return this; }
    in(col: string, vs: unknown[]) { this.filters.push({ col, vals: vs }); return this; }
    order(col: string, o?: { ascending?: boolean }) { this.orderCol = col; this.asc = o?.ascending !== false; return this; }
    limit(n: number) { this.limitN = n; return this; }
    single() { this.wantSingle = true; return this; }
    maybeSingle() { this.wantSingle = true; return this; }
    private match(r: Row) { return this.filters.every(f => f.vals.includes(r[f.col])); }
    private run(): { data: unknown; error: { message: string } | null } {
      const key = `${this.table}.${this.op}`;
      db.calls.push(key);
      if (db.failures.has(key)) return { data: null, error: { message: `injected failure: ${key}` } };
      const rows = (db.tables[this.table] ??= []);
      const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
      let out: Row[] = [];
      if (this.op === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
        for (const p of list) { const r = { ...clone(p), id: `${this.table}-${++counter}` }; rows.push(r); out.push(r); }
      } else if (this.op === 'upsert') {
        const p = clone(this.payload as Row);
        const ex = p.id ? rows.find(r => r.id === p.id) : undefined;
        if (ex) { Object.assign(ex, p); out = [ex]; } else { const r = { ...p, id: p.id ?? `${this.table}-${++counter}`, created_at: new Date().toISOString() }; rows.push(r); out = [r]; }
      } else if (this.op === 'update') {
        rows.filter(r => this.match(r)).forEach(r => { Object.assign(r, clone(this.payload as Row)); out.push(r); });
      } else if (this.op === 'delete') {
        const keep = rows.filter(r => !this.match(r));
        out = rows.filter(r => this.match(r));
        db.tables[this.table] = keep;
      } else {
        out = rows.filter(r => this.match(r));
        if (this.orderCol) { const c = this.orderCol; out = [...out].sort((a, b) => (((a[c] as number) ?? 0) > ((b[c] as number) ?? 0) ? 1 : -1) * (this.asc ? 1 : -1)); }
        if (this.limitN !== null) out = out.slice(0, this.limitN);
      }
      const isRead = this.op === 'select' || this.returning;
      const data = isRead ? clone(out) : null;
      if (this.wantSingle) return { data: (data as Row[] | null)?.[0] ?? null, error: null };
      return { data, error: null };
    }
    then<R1 = { data: unknown; error: { message: string } | null }, R2 = never>(
      ok?: ((v: { data: unknown; error: { message: string } | null }) => R1 | PromiseLike<R1>) | null,
      bad?: ((e: unknown) => R2 | PromiseLike<R2>) | null,
    ) { return Promise.resolve().then(() => this.run()).then(ok, bad); }
  }

  /** Mirrors supabase/migrations/..._functions_save_bundle_admin.sql: all-or-nothing, ownership enforced like RLS. */
  async function rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string; code?: string } | null }> {
    db.calls.push(`rpc.${name}`);
    if (db.rpcHandlers?.[name]) return db.rpcHandlers[name](args ?? {});
    if (name !== 'save_project_bundle' || !db.rpcEnabled) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
    if (db.failures.has(`rpc.${name}`)) return { data: null, error: { code: 'XX000', message: 'injected failure' } };
    const p = args.p_project as Row; const plans = args.p_floor_plans as unknown[]; const cost = args.p_cost as Row | null;
    if (!Array.isArray(plans) || plans.length < 1 || plans.length > 5) return { data: null, error: { code: '22023', message: 'A project needs between 1 and 5 floor plans' } };
    if (plans.length !== Number(p.floors)) return { data: null, error: { code: '22023', message: 'The number of floor plans does not match the number of floors' } };
    const snapshot = JSON.stringify(db.tables);               // transaction: restore everything on any failure
    try {
      const projects = (db.tables.projects ??= []);
      let id = (p.id as string | undefined) ?? '';
      const existing = id ? projects.find(r => r.id === id) : undefined;
      if (existing && existing.user_id !== userId) throw Object.assign(new Error('Project not found or not owned by you'), { code: '42501' });
      if (existing) Object.assign(existing, JSON.parse(JSON.stringify(p)));
      else { id = id || `projects-${++counter}`; projects.push({ ...JSON.parse(JSON.stringify(p)), id, user_id: userId, created_at: new Date().toISOString() }); }
      db.tables.floor_plans = (db.tables.floor_plans ??= []).filter(r => r.project_id !== id);
      plans.forEach((layout, i) => db.tables.floor_plans.push({ id: `floor_plans-${++counter}`, project_id: id, floor_number: i, layout_data: JSON.parse(JSON.stringify(layout)) }));
      if (cost) {
        const ce = (db.tables.cost_estimates ??= []); const row = ce.find(r => r.project_id === id);
        if (row) Object.assign(row, JSON.parse(JSON.stringify(cost))); else ce.push({ ...JSON.parse(JSON.stringify(cost)), id: `cost_estimates-${++counter}`, project_id: id });
      }
      (db.tables.project_updates ??= []).push({ id: `project_updates-${++counter}`, project_id: id, kind: 'floor_plan_saved' });
      return { data: id, error: null };
    } catch (e) {
      db.tables = JSON.parse(snapshot);
      return { data: null, error: { code: (e as { code?: string }).code ?? 'XX000', message: (e as Error).message } };
    }
  }

  const client = {
    from: (table: string) => new Query(table),
    rpc,
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { /* noop */ } } } }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ error: null }),
      signUp: async () => ({ error: null }),
    },
    functions: { invoke: async () => ({ data: null, error: { message: 'not available in tests' } }) },
  };
  return { client, db, session };
}

export const fake = createFakeSupabase();
export const fakeSupabase = fake.client;
