/**
 * Static safety checks for SQL migrations (no database needed). Enforces the project's migration rules:
 * never drop/reset data, never delete without a WHERE, guard every CREATE, enable RLS on every table, balanced $$ blocks.
 *
 * Migrations that were already applied before these rules existed are listed in LEGACY. They are NOT modified; the checker only
 * REPORTS what they contain so the risk stays visible.
 */
export const LEGACY = new Set([
  '20260920030144_create_buildpro_schema.sql',
  '20260921050535_expand_labour_directory.sql',
  '20260922011832_fix_labour_phones_locations.sql',
]);

export interface Finding { file: string; rule: string; detail: string }

/** Removes comments and string literals' content so keywords inside them are not mistaken for statements. */
export function stripSql(sql: string): string {
  let out = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  out = out.replace(/'(?:[^']|'')*'/g, "''");
  return out;
}

export function splitStatements(sql: string): string[] {
  // split on ';' that are outside $$ ... $$ blocks
  const parts: string[] = []; let cur = ''; let inDollar = false;
  for (let i = 0; i < sql.length; i++) {
    if (sql.startsWith('$$', i)) { inDollar = !inDollar; cur += '$$'; i++; continue; }
    if (sql[i] === ';' && !inDollar) { parts.push(cur.trim()); cur = ''; continue; }
    cur += sql[i];
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.filter(Boolean);
}

export function checkMigration(file: string, rawSql: string): Finding[] {
  const f: Finding[] = [];
  const add = (rule: string, detail: string) => f.push({ file, rule, detail: detail.replace(/\s+/g, ' ').slice(0, 140) });
  const sql = stripSql(rawSql);
  if ((sql.match(/\$\$/g) ?? []).length % 2 !== 0) add('unbalanced-dollar-quote', 'odd number of $$ delimiters');
  // statements outside function bodies
  const stripped = sql.replace(/\$\$[\s\S]*?\$\$/g, ' $$BODY$$ ');
  for (const st of splitStatements(stripped)) {
    const s = st.replace(/\s+/g, ' ').trim();
    if (/^DROP\s+(TABLE|SCHEMA|DATABASE|VIEW|FUNCTION|TYPE|EXTENSION)\b/i.test(s) && !/^DROP\s+(VIEW|FUNCTION)\s+IF\s+EXISTS/i.test(s)) add('destructive-drop', s);
    if (/^TRUNCATE\b/i.test(s)) add('truncate', s);
    if (/^DELETE\s+FROM\b/i.test(s) && !/\bWHERE\b/i.test(s)) add('unconditional-delete', s);
    if (/^ALTER\s+TABLE\b.*\bDROP\s+(COLUMN|CONSTRAINT)\b/i.test(s)) add('drop-column-or-constraint', s);
    if (/^UPDATE\b/i.test(s) && !/\bWHERE\b/i.test(s)) add('unconditional-update', s);
    if (/^CREATE\s+TABLE\b/i.test(s) && !/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(s)) add('unguarded-create-table', s);
    if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(s) && !/\bIF\s+NOT\s+EXISTS\b/i.test(s)) add('unguarded-create-index', s);
    if (/^CREATE\s+POLICY\b/i.test(s)) add('policy-without-drop-if-exists', s); // must be preceded by DROP POLICY IF EXISTS (checked below)
  }
  // every CREATE POLICY needs a matching DROP POLICY IF EXISTS first (idempotent re-runs)
  for (const m of sql.matchAll(/CREATE\s+POLICY\s+"?([A-Za-z0-9_]+)"?\s+ON\s+([A-Za-z0-9_.]+)/gi)) {
    const re = new RegExp(`DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+"?${m[1]}"?\\s+ON\\s+${m[2].replace('.', '\\.')}`, 'i');
    if (re.test(sql)) { const i = f.findIndex(x => x.rule === 'policy-without-drop-if-exists'); if (i >= 0) f.splice(i, 1); }
  }
  // RLS on every created table
  for (const m of sql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_.]+)/gi)) {
    const t = m[1];
    const re = new RegExp(`ALTER\\s+TABLE\\s+${t.replace('.', '\\.')}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i');
    if (!re.test(sql)) add('rls-not-enabled', `table ${t}`);
  }
  // SECURITY DEFINER functions must pin search_path
  for (const m of rawSql.matchAll(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+([A-Za-z0-9_.]+)\s*\([\s\S]*?\$\$/gi)) {
    const head = m[0];
    if (/SECURITY\s+DEFINER/i.test(head) && !/SET\s+search_path/i.test(head)) add('definer-without-search-path', m[1]);
  }
  return f;
}
