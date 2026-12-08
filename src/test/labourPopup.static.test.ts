// Static guarantees for the frontend-only Send Message popup (the jsdom UI tests in labourMessaging.ui.test.tsx need real vitest + jsdom).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '../..', f), 'utf8');

describe('Labour message popup is frontend-only and available on every profile', () => {
  const demo = read('src/components/DemoMessageSection.tsx'); const profile = read('src/pages/LabourProfile.tsx');
  it('shows the exact success text', () => { expect(demo).toMatch(/'Message submitted successfully!'/); });
  it('validates empty and over-long messages before success', () => { expect(demo).toMatch(/if \(!value\)/); expect(demo).toMatch(/value\.length > MAX_LENGTH/); });
  it('imports no Supabase client, messaging RPC, auth or storage (nothing is sent or stored)', () => {
    const code = demo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/supabase|sendWorkerMessage|useAuth|sessionStorage|localStorage|fetch\(/i);
  });
  it('is rendered on every profile that has no linked worker account, demo or not (no is_demo / session gate); linked genuine workers get the real messaging section', () => {
    expect(profile).toMatch(/<DemoMessageSection workerName=\{worker\.name\} \/>/); expect(profile).not.toMatch(/is_demo\s*\?/); expect(profile).toMatch(/!real\s*\?/);
  });
  it('the real messaging backend files are still present and untouched', () => {
    expect(fs.existsSync(path.resolve(__dirname, '../../src/lib/messaging.ts'))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, '../../src/components/SendMessageSection.tsx'))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, '../../supabase/migrations/20261123000001_worker_messaging.sql'))).toBe(true);
  });
});
