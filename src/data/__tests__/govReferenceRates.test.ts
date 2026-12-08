import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GOV_REFERENCE_RATES as ROWS } from '@/data/govReferenceRates.generated';
import { checkMigration, stripSql } from '../../../scripts/migrationSafety';

const by = (code: string) => ROWS.find(r => r.code === code)!;

describe('government reference rates (A.P. Common SoR 2026-27, extracted from SOR_2026-27.pdf)', () => {
  it('has the 105 labour and 105 material rows of the PDF tables, with unique ids', () => {
    expect(ROWS.filter(r => r.kind === 'labour')).toHaveLength(105);
    expect(ROWS.filter(r => r.kind === 'material')).toHaveLength(105);
    expect(new Set(ROWS.map(r => r.id)).size).toBe(ROWS.length);
  });
  it('every entry stores source document, PDF page, unit, rate year and notes; rate present unless it is a district sand rate', () => {
    for (const r of ROWS) {
      expect(r.source_document).toMatch(/Common Schedule of Rates 2026-27/);
      expect(r.source_file).toBe('SOR_2026-27.pdf');
      expect(r.rate_year).toBe('2026-27');
      expect(r.unit.length).toBeGreaterThan(0);
      expect(r.notes.length).toBeGreaterThan(0);
      expect(r.effective_from).toBe('2026-06-01');
      const [lo, hi] = r.kind === 'labour' ? [14, 17] : [19, 24];
      expect(r.pdf_page).toBeGreaterThanOrEqual(lo); expect(r.pdf_page).toBeLessThanOrEqual(hi);
      if (r.rate === null) expect(r.price_basis).toBe('district_dlsc'); else expect(r.rate).toBeGreaterThan(0);
    }
  });
  it('spot-checks against the PDF', () => {
    expect(by('MAT-00005')).toMatchObject({ name: expect.stringMatching(/^Cement/), unit: 'Tonne', rate: 4305, pdf_page: 19, price_basis: 'govt_fixed' });
    expect(by('MAT-00057')).toMatchObject({ name: 'Murrum', unit: 'Cum', rate: 258, pdf_page: 22 });
    expect(by('MAT-00003')).toMatchObject({ unit: 'Kg', rate: 70 });
    expect(by('LAB-00001')).toMatchObject({ name: 'Bar bender', rate: 990, pdf_page: 14, unit: 'Per day' });
    expect(by('LAB-00011')).toMatchObject({ rate: 840 });
    expect(by('LAB-00120')).toMatchObject({ name: 'Man mazdoor', rate: 680, pdf_page: 16 });
    expect(by('LAB-00130')).toMatchObject({ rate: 1625, pdf_page: 17 });
  });
  it('sand has NO invented rate: no number, district DLSC basis, and no Guntur figure anywhere', () => {
    for (const c of ['MAT-00027', 'MAT-00028', 'MAT-00029']) {
      const r = by(c);
      expect(r.rate).toBeNull(); expect(r.price_basis).toBe('district_dlsc');
      expect(r.notes.join(' ')).toMatch(/DLSC/); expect(r.notes.join(' ')).toMatch(/NO district rate/);
    }
    expect(JSON.stringify(ROWS)).not.toMatch(/guntur/i);
  });
  it('steel rows are dated May 2025 and flagged as not current', () => {
    for (const c of ['MAT-00063', 'MAT-13794', 'MAT-00069', 'MAT-00070', 'MAT-13784']) {
      expect(by(c).price_basis).toBe('dated_may_2025'); expect(by(c).price_basis_date).toBe('2025-05');
      expect(by(c).notes.join(' ')).toMatch(/May 2025/); expect(by(c).notes.join(' ')).toMatch(/NOT a current/);
    }
    expect(by('MAT-00063').rate).toBe(55000); expect(by('MAT-13794').rate).toBe(56000);
  });
});

describe('government rate migration', () => {
  const dir = path.resolve(__dirname, '../../../supabase/migrations');
  const file = fs.readdirSync(dir).find(f => f.includes('government_reference_rates'))!;
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  it('passes the project migration safety rules and is purely additive', () => {
    expect(checkMigration(file, sql)).toEqual([]);
    expect(stripSql(sql)).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|UPDATE\s+public\.)/i);
    expect(sql).toMatch(/ON CONFLICT \(id\) DO NOTHING/);
  });
  it('seeds exactly the rows of the bundled data', () => {
    expect((sql.match(/\n {2}\('sor2026-27:/g) ?? []).length).toBe(ROWS.length);
  });
});
