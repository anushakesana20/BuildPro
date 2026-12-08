import { it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlotDetails, ProjectRequirements } from '@/types';
import FloorPlanCanvas from '../../../components/FloorPlanCanvas';
import { generateBuildingPlans } from '../../floorPlanEngine';
const ALL = ['living','dining','kitchen','utility','pooja','study','store','balcony','parking','family','guest'];
const rooms = (sel: string[]) => ALL.map(t => ({ type: t, label: t[0].toUpperCase()+t.slice(1)+' Room', selected: sel.includes(t) }));
type Case = [string, number, number, number, string, number, number, string[], string];
const cases: Case[] = [
  ['A_compact_30x50_1f_2bed_1bath', 30, 50, 1, 'Compact House', 2, 1, ['living', 'kitchen'], 'South'],
  ['B_modern_30x50_1f_3bed_2bath_pooja', 30, 50, 1, 'Modern Villa', 3, 2, ['living', 'kitchen', 'pooja'], 'South'],
  ['C_duplex_30x50_2f_3bed_3bath', 30, 50, 2, 'Duplex', 3, 3, ['living', 'kitchen'], 'South'],
];
// Opt-in dev tool: PREVIEW_DIR=/some/dir npx vitest run render-preview  ->  writes SVGs of the real <FloorPlanCanvas/>
const DIR = process.env.PREVIEW_DIR;
(DIR ? it : it.skip)('render previews', () => {
  fs.mkdirSync(DIR!, { recursive: true });
  for (const [name,L,W,fl,ht,bed,bath,sel,road] of cases) {
    const plot = { length_ft: L, width_ft: W, floors: fl, roadDirection: road, frontSetback: 5, rearSetback: 3, leftSetback: 3, rightSetback: 3 } as unknown as PlotDetails;
    const r = generateBuildingPlans({ plot, requirements: { bedrooms: bed, bathrooms: bath, vastu: false, rooms: rooms(sel) } as unknown as ProjectRequirements, houseType: ht, totalFloors: fl });
    if (!r.plans) { console.log(name, 'FAILED', r.warnings[0].message); continue; }
    r.plans.forEach((p, f) => {
      const svg = renderToStaticMarkup(createElement(FloorPlanCanvas, { data: p, belowFootprint: f > 0 ? r.plans![f-1].footprint : null }));
      const full = svg.match(/<svg[\s\S]*<\/svg>/)![0];
      const vb = full.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!;
      const inner = full.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      const out = `<svg xmlns="http://www.w3.org/2000/svg" width="${vb[1]}" height="${vb[2]}" viewBox="0 0 ${vb[1]} ${vb[2]}"><rect width="100%" height="100%" fill="#fafaf9"/>${inner}</svg>`;
      fs.writeFileSync(path.join(DIR!, `${name}_f${f+1}.svg`), out);
    });
    console.log(name, 'ok', r.plans.length, 'floors');
  }
});
