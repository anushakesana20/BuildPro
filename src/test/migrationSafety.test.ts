import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { checkMigration, LEGACY, splitStatements, stripSql } from '../../scripts/migrationSafety';

const DIR = path.join(process.cwd(), 'supabase', 'migrations');
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.sql')).sort();

describe('migration safety (static analysis; the SQL itself was NOT executed against a database)', () => {
  it('the applied legacy migrations are present and unmodified in name', () => {
    for (const l of LEGACY) expect(files, l).toContain(l);
  });
  it('new migrations sort after the legacy ones (history is append-only)', () => {
    const newer = files.filter(f => !LEGACY.has(f));
    expect(newer.length).toBeGreaterThan(0);
    for (const n of newer) expect(n > '20260922011832', n).toBe(true);
  });
  it('NEW migrations contain no destructive or unguarded statements', () => {
    for (const f of files.filter(x => !LEGACY.has(x))) {
      const findings = checkMigration(f, fs.readFileSync(path.join(DIR, f), 'utf8'));
      expect(findings, `${f}: ${JSON.stringify(findings)}`).toEqual([]);
    }
  });
  it('REPORTS (does not hide) the unconditional DELETE in the two legacy labour migrations', () => {
    const risky = [...LEGACY].filter(f => checkMigration(f, fs.readFileSync(path.join(DIR, f), 'utf8')).some(x => x.rule === 'unconditional-delete'));
    expect(risky.sort()).toEqual(['20260921050535_expand_labour_directory.sql', '20260922011832_fix_labour_phones_locations.sql']);
  });
  it('the checker itself catches the dangerous patterns', () => {
    const bad = `DROP TABLE projects; TRUNCATE labour; DELETE FROM labour; CREATE TABLE foo (id int); CREATE INDEX i ON foo(id); UPDATE foo SET id = 1;`;
    const rules = checkMigration('x.sql', bad).map(f => f.rule);
    for (const r of ['destructive-drop', 'truncate', 'unconditional-delete', 'unguarded-create-table', 'unguarded-create-index', 'unconditional-update']) expect(rules, r).toContain(r);
    expect(checkMigration('x.sql', `CREATE TABLE IF NOT EXISTS t (id int); `).map(f => f.rule)).toContain('rls-not-enabled');
    expect(checkMigration('x.sql', `CREATE FUNCTION f() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ select 1 $$;`.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')).map(f => f.rule)).toContain('definer-without-search-path');
  });
  it('does not mistake keywords inside comments, strings or function bodies for statements', () => {
    const ok = `-- DELETE FROM labour;\n/* DROP TABLE x; */ CREATE TABLE IF NOT EXISTS a (id int); ALTER TABLE a ENABLE ROW LEVEL SECURITY; INSERT INTO a VALUES (1); SELECT 'DELETE FROM a;';
      CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE plpgsql SET search_path = public AS $$ BEGIN DELETE FROM a WHERE id = 1; END; $$;`;
    expect(checkMigration('ok.sql', ok)).toEqual([]);
    expect(splitStatements(stripSql(ok)).length).toBeGreaterThan(2);
  });
  it('every table the app needs exists in the migrations with RLS enabled', () => {
    const all = files.map(f => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');
    for (const t of ['profiles', 'projects', 'floor_plans', 'cost_estimates', 'materials', 'labour', 'saved_house_designs', 'project_updates']) {
      expect(new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+(public\\.)?${t}\\b`, 'i').test(all), `table ${t}`).toBe(true);
      expect(new RegExp(`ALTER\\s+TABLE\\s+(public\\.)?${t}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i').test(all), `RLS on ${t}`).toBe(true);
    }
  });
});
