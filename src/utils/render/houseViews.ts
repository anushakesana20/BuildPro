/**
 * Renders architectural views (front, right, rear, left, top, perspective) of a generated building as SVG strings.
 *
 * Everything is derived from the SAME plan geometry that drives the 2D canvas, the 3D viewer and the quantity take-off:
 * room rectangles per floor, the footprint, the exterior doors and windows, and open-to-sky courtyards. Nothing is a stock
 * drawing: change the plan and the views change. These are generated illustrations, not photographs.
 *
 * Plans are first rotated so that the road side (frontWall) is the bottom/south side; "front" is therefore always the facade
 * facing the road, "right" is the side on the viewer's right when looking at the front, and so on.
 */
import type { FloorPlanData, Room } from '@/types';
import { styleSpecFor, type StyleSpec } from './houseStyle';

export type ViewId = 'front' | 'right' | 'rear' | 'left' | 'top' | 'perspective';
export interface HouseView { id: ViewId; label: string; svg: string }

const FLOOR_H = 10;       // ft per storey
type Side = 'north' | 'south' | 'east' | 'west';

interface Rect { x: number; y: number; w: number; h: number }
interface Opening { side: Side; floor: number; c: number; w: number; kind: 'window' | 'door' | 'main' | 'parking'; sill: number; height: number }
interface Model {
  W: number; H: number;                       // rotated extents of the whole plot-space bounding box of the building
  rooms: (Rect & { floor: number; type: string; open: boolean })[];
  floors: number;
  footprint: Rect[];                          // per floor
  openings: Opening[];
  north: [number, number];                    // direction of north in the rotated drawing
  plot: Rect; buildable: Rect;
}

const esc = (s: string) => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return hex;
  const v = parseInt(m[1], 16); const c = (s: number) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * f)));
  return `#${[16, 8, 0].map(s => c(s).toString(16).padStart(2, '0')).join('')}`;
}

/** Builds the rotated model (road at the bottom) from the generated plans. */
export function buildModel(plans: FloorPlanData[]): Model | null {
  if (!plans.length || !plans[0].rooms.length) return null;
  const front = ((plans[0].roadDirection || (plans[0] as unknown as { frontWall?: string }).frontWall || 'south') as string).toLowerCase() as Side;
  const fw: Side = (['north', 'south', 'east', 'west'] as const).includes(front) ? front : 'south';
  const allRooms = plans.flatMap(p => p.rooms);
  const x0 = Math.min(...allRooms.map(r => r.x)), x1 = Math.max(...allRooms.map(r => r.x + r.width));
  const y0 = Math.min(...allRooms.map(r => r.y)), y1 = Math.max(...allRooms.map(r => r.y + r.height));
  // work in building-local coordinates (origin at the building's north-west corner)
  const bw = x1 - x0, bh = y1 - y0;
  const tp = (x: number, y: number): [number, number] => {
    const lx = x - x0, ly = y - y0;
    switch (fw) {
      case 'south': return [lx, ly];
      case 'north': return [bw - lx, bh - ly];
      case 'east': return [bh - ly, lx];
      default: return [ly, bw - lx]; // west
    }
  };
  const rotSide = (s: Side): Side => {
    const table: Record<Side, Record<Side, Side>> = {
      south: { north: 'north', south: 'south', east: 'east', west: 'west' },
      north: { north: 'south', south: 'north', east: 'west', west: 'east' },
      east: { east: 'south', south: 'west', west: 'north', north: 'east' },
      west: { west: 'south', north: 'west', east: 'north', south: 'east' },
    };
    return table[fw][s];
  };
  const rect = (x: number, y: number, w: number, h: number): Rect => {
    const a = tp(x, y), b = tp(x + w, y + h);
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
  };
  const rooms = plans.flatMap((p, f) => p.rooms.map(r => ({ ...rect(r.x, r.y, r.width, r.height), floor: r.floor ?? f, type: r.type, open: !!r.openToSky })));
  const footprint = plans.map(p => {
    const ps = p.rooms.filter(r => !r.openToSky); const src = ps.length ? ps : p.rooms;
    const ax = Math.min(...src.map(r => r.x)), ay = Math.min(...src.map(r => r.y));
    const bx = Math.max(...src.map(r => r.x + r.width)), by = Math.max(...src.map(r => r.y + r.height));
    return rect(ax, ay, bx - ax, by - ay);
  });
  const openings: Opening[] = [];
  const edgeTol = 0.9;
  plans.forEach((p, f) => {
    const byId = new Map<string, Room>(p.rooms.map(r => [r.id, r]));
    const fp = p.rooms.filter(r => !r.openToSky);
    const fx0 = Math.min(...fp.map(r => r.x)), fy0 = Math.min(...fp.map(r => r.y));
    const fx1 = Math.max(...fp.map(r => r.x + r.width)), fy1 = Math.max(...fp.map(r => r.y + r.height));
    const centre = (r: Room, side: Side, pos: number): [number, number, boolean] => {
      if (side === 'north') return [r.x + pos * r.width, r.y, Math.abs(r.y - fy0) < edgeTol];
      if (side === 'south') return [r.x + pos * r.width, r.y + r.height, Math.abs(r.y + r.height - fy1) < edgeTol];
      if (side === 'west') return [r.x, r.y + pos * r.height, Math.abs(r.x - fx0) < edgeTol];
      return [r.x + r.width, r.y + pos * r.height, Math.abs(r.x + r.width - fx1) < edgeTol];
    };
    for (const wdw of p.windows) {
      const r = byId.get(wdw.roomId); if (!r || r.openToSky) continue;
      const [cx, cy, ext] = centre(r, wdw.wall, wdw.position); if (!ext) continue;
      const [rx, ry] = tp(cx, cy);
      openings.push({ side: rotSide(wdw.wall), floor: f, c: rotSide(wdw.wall) === 'south' || rotSide(wdw.wall) === 'north' ? rx : ry, w: wdw.width, kind: 'window', sill: wdw.sill ?? 3, height: wdw.height ?? 4 });
    }
    for (const d of p.doors) {
      const kind = d.kind;
      if (kind !== 'main' && kind !== 'parking' && kind !== 'balcony') continue;
      const r = byId.get(d.roomId); if (!r) continue;
      const [cx, cy, ext] = centre(r, d.wall, d.position); if (!ext) continue;
      const [rx, ry] = tp(cx, cy);
      const s = rotSide(d.wall);
      openings.push({ side: s, floor: f, c: s === 'south' || s === 'north' ? rx : ry, w: d.width ?? 3.5, kind: kind === 'main' ? 'main' : kind === 'parking' ? 'parking' : 'door', sill: 0, height: kind === 'parking' ? 7 : 7 });
    }
  });
  const nv: Record<Side, [number, number]> = { south: [0, -1], north: [0, 1], east: [1, 0], west: [-1, 0] };
  const p0 = plans[0];
  const bxr = rect(p0.buildableX ?? 0, p0.buildableY ?? 0, p0.buildableWidth ?? bw, p0.buildableHeight ?? bh);
  const plotR = rect(0, 0, p0.plotLength ?? bw, p0.plotWidth ?? bh);
  return { W: bw, H: bh, rooms, floors: plans.length, footprint, openings, north: nv[fw], plot: plotR, buildable: bxr };
}

// ---------------------------------------------------------------------------------------------------------------------
// shared drawing helpers

function skyDefs(id: string): string {
  return `<defs><linearGradient id="sky${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfdcf2"/><stop offset="1" stop-color="#eef6fb"/></linearGradient></defs>`;
}
function tree(cx: number, gy: number, s: number): string {
  return `<rect x="${n1(cx - s * 0.05)}" y="${n1(gy - s * 0.45)}" width="${n1(s * 0.1)}" height="${n1(s * 0.45)}" fill="#6b4f3a"/><circle cx="${n1(cx)}" cy="${n1(gy - s * 0.7)}" r="${n1(s * 0.32)}" fill="#4d7c3a"/><circle cx="${n1(cx - s * 0.18)}" cy="${n1(gy - s * 0.58)}" r="${n1(s * 0.22)}" fill="#5c8f45"/>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// elevations

function elevation(m: Model, side: Side, st: StyleSpec, label: string, houseName: string): string {
  const horiz = (x: number, y: number) => side === 'south' ? x : side === 'north' ? m.W - x : side === 'east' ? y : m.H - y;
  const extent = side === 'south' || side === 'north' ? m.W : m.H;
  const depthExtent = side === 'south' || side === 'north' ? m.H : m.W;
  const s = Math.min(14, 760 / (extent + 24));   // px per ft
  const pad = 12 * s, ground = 40 + (m.floors * FLOOR_H + 14) * s;
  const Wpx = extent * s + 2 * pad, Hpx = ground + 36;
  const X = (h: number) => pad + h * s;
  const Y = (z: number) => ground - z * s;
  const out: string[] = [];
  out.push(`<rect width="${n1(Wpx)}" height="${n1(Hpx)}" fill="url(#skyE)"/>`);
  out.push(`<rect x="0" y="${n1(ground)}" width="${n1(Wpx)}" height="${n1(Hpx - ground)}" fill="#9db98a"/><rect x="0" y="${n1(ground)}" width="${n1(Wpx)}" height="${n1(3)}" fill="#7b9a68"/>`);
  out.push(tree(X(-5), ground, 16 * s / 1.4), tree(X(extent + 5), ground, 13 * s / 1.4));

  const spans = m.footprint.map(fp => {
    const hs = [horiz(fp.x, fp.y), horiz(fp.x + fp.w, fp.y), horiz(fp.x, fp.y + fp.h), horiz(fp.x + fp.w, fp.y + fp.h)];
    return [Math.min(...hs), Math.max(...hs)] as [number, number];
  });
  const wall = st.wall;
  for (let f = 0; f < m.floors; f++) {
    const [a, b] = spans[f];
    out.push(`<rect x="${n1(X(a))}" y="${n1(Y((f + 1) * FLOOR_H))}" width="${n1((b - a) * s)}" height="${n1(FLOOR_H * s)}" fill="${wall}" stroke="${shade(wall, 0.7)}" stroke-width="1"/>`);
    out.push(`<rect x="${n1(X(a))}" y="${n1(Y(f * FLOOR_H + 0.5))}" width="${n1((b - a) * s)}" height="${n1(0.5 * s)}" fill="${st.trim}" opacity="0.55"/>`);
  }
  // plinth
  out.push(`<rect x="${n1(X(spans[0][0] - 0.3))}" y="${n1(Y(1))}" width="${n1((spans[0][1] - spans[0][0] + 0.6) * s)}" height="${n1(1 * s)}" fill="${shade(wall, 0.78)}"/>`);
  // openings of this side
  for (const o of m.openings.filter(q => q.side === side)) {
    const x = X(o.c - o.w / 2), w = o.w * s, z0 = o.floor * FLOOR_H + (o.kind === 'window' ? o.sill : 0.5), hgt = o.kind === 'window' ? o.height : o.height;
    if (o.kind === 'window') {
      const ww = st.bigGlass ? w * 1.05 : w;
      out.push(`<rect x="${n1(x - (ww - w) / 2)}" y="${n1(Y(z0 + hgt))}" width="${n1(ww)}" height="${n1(hgt * s)}" fill="#7fb4d6" stroke="${st.trim}" stroke-width="${st.bigGlass ? 1.6 : 1.2}"/><line x1="${n1(x + w / 2)}" y1="${n1(Y(z0 + hgt))}" x2="${n1(x + w / 2)}" y2="${n1(Y(z0))}" stroke="${st.trim}" stroke-width="0.8"/>`);
      out.push(`<rect x="${n1(x - 2)}" y="${n1(Y(z0) )}" width="${n1(w + 4)}" height="${n1(2)}" fill="${shade(wall, 0.72)}"/>`);
    } else if (o.kind === 'parking') {
      out.push(`<rect x="${n1(x)}" y="${n1(Y(z0 + 7))}" width="${n1(w)}" height="${n1(7 * s)}" fill="#a8a29e" stroke="${st.trim}" stroke-width="1.2"/>`);
      for (let i = 1; i < 6; i++) out.push(`<line x1="${n1(x)}" y1="${n1(Y(z0 + i * 7 / 6))}" x2="${n1(x + w)}" y2="${n1(Y(z0 + i * 7 / 6))}" stroke="#78716c" stroke-width="0.6"/>`);
    } else {
      out.push(`<rect x="${n1(x)}" y="${n1(Y(z0 + 7))}" width="${n1(w)}" height="${n1(7 * s)}" fill="${o.kind === 'main' ? '#7a4a2b' : '#8fb7c9'}" stroke="${st.trim}" stroke-width="1.3"/><circle cx="${n1(x + w * 0.82)}" cy="${n1(Y(z0 + 3.5))}" r="${n1(0.18 * s)}" fill="#fbbf24"/>`);
    }
  }
  // roof
  const topF = m.floors - 1; const [ta, tb] = spans[topF]; const ext = tb - ta;
  const ridgeAlongView = ext >= depthExtent; // ridge parallel to the viewing plane: we see the long slope
  const eaveZ = m.floors * FLOOR_H; const ov = 0.9;
  if (st.roof === 'flat') {
    const ph = st.parapet;
    out.push(`<rect x="${n1(X(ta - 0.5))}" y="${n1(Y(eaveZ + 0.5))}" width="${n1((ext + 1) * s)}" height="${n1(0.5 * s)}" fill="${shade(st.roofColor, 1.15)}"/>`);
    out.push(`<rect x="${n1(X(ta))}" y="${n1(Y(eaveZ + ph))}" width="${n1(ext * s)}" height="${n1((ph - 0.5) * s)}" fill="${shade(wall, 0.92)}" stroke="${shade(wall, 0.7)}" stroke-width="0.8"/>`);
    if (st.id === 'modern' || st.id === 'contemporary' || st.id === 'luxury') out.push(`<rect x="${n1(X(ta + ext * 0.12))}" y="${n1(Y(eaveZ + ph + 1.6))}" width="${n1(ext * 0.32 * s)}" height="${n1(1.6 * s)}" fill="${st.accent}" opacity="0.9"/>`);
  } else if (st.roof === 'gable') {
    const rise = (ridgeAlongView ? depthExtent / 2 : ext / 2) * Math.tan((24 * Math.PI) / 180);
    if (ridgeAlongView) {
      out.push(`<polygon points="${n1(X(ta - ov))},${n1(Y(eaveZ))} ${n1(X(tb + ov))},${n1(Y(eaveZ))} ${n1(X(tb + ov - 0.6))},${n1(Y(eaveZ + rise))} ${n1(X(ta - ov + 0.6))},${n1(Y(eaveZ + rise))}" fill="${st.roofColor}" stroke="${shade(st.roofColor, 0.7)}" stroke-width="1"/>`);
      for (let i = 1; i < 6; i++) out.push(`<line x1="${n1(X(ta - ov))}" y1="${n1(Y(eaveZ + rise * i / 6))}" x2="${n1(X(tb + ov))}" y2="${n1(Y(eaveZ + rise * i / 6))}" stroke="${shade(st.roofColor, 0.78)}" stroke-width="0.7"/>`);
    } else {
      out.push(`<polygon points="${n1(X(ta))},${n1(Y(eaveZ))} ${n1(X(tb))},${n1(Y(eaveZ))} ${n1(X((ta + tb) / 2))},${n1(Y(eaveZ + rise))}" fill="${shade(wall, 0.96)}" stroke="${shade(wall, 0.7)}" stroke-width="1"/>`);
      out.push(`<polygon points="${n1(X(ta - ov))},${n1(Y(eaveZ - 0.2))} ${n1(X((ta + tb) / 2))},${n1(Y(eaveZ + rise + 0.5))} ${n1(X((ta + tb) / 2))},${n1(Y(eaveZ + rise - 0.2))} ${n1(X(ta - ov + 0.9))},${n1(Y(eaveZ - 0.6))}" fill="${st.roofColor}"/><polygon points="${n1(X(tb + ov))},${n1(Y(eaveZ - 0.2))} ${n1(X((ta + tb) / 2))},${n1(Y(eaveZ + rise + 0.5))} ${n1(X((ta + tb) / 2))},${n1(Y(eaveZ + rise - 0.2))} ${n1(X(tb + ov - 0.9))},${n1(Y(eaveZ - 0.6))}" fill="${shade(st.roofColor, 0.85)}"/>`);
    }
  } else { // hip
    const rise = Math.min(ext, depthExtent) / 2 * Math.tan((22 * Math.PI) / 180);
    const inset = Math.min(depthExtent, ext) / 2;
    const topA = ridgeAlongView ? ta + inset : (ta + tb) / 2 - 0.4, topB = ridgeAlongView ? tb - inset : (ta + tb) / 2 + 0.4;
    out.push(`<polygon points="${n1(X(ta - ov))},${n1(Y(eaveZ))} ${n1(X(tb + ov))},${n1(Y(eaveZ))} ${n1(X(topB))},${n1(Y(eaveZ + rise))} ${n1(X(topA))},${n1(Y(eaveZ + rise))}" fill="${st.roofColor}" stroke="${shade(st.roofColor, 0.7)}" stroke-width="1"/>`);
    for (let i = 1; i < 5; i++) out.push(`<line x1="${n1(X(ta - ov + (topA - ta + ov) * i / 5))}" y1="${n1(Y(eaveZ + rise * i / 5))}" x2="${n1(X(tb + ov - (tb + ov - topB) * i / 5))}" y2="${n1(Y(eaveZ + rise * i / 5))}" stroke="${shade(st.roofColor, 0.78)}" stroke-width="0.7"/>`);
  }
  // front columns / beam (front elevation only: they stand on the road-facing facade)
  if (side === 'south' && st.frontColumns > 0) {
    const [a0, b0] = spans[0]; const L = b0 - a0;
    const span = Math.min(L * (st.frontColumns >= 4 ? 0.9 : 0.55), 34); const start = a0 + (L - span) / 2;
    for (let i = 0; i < st.frontColumns; i++) {
      const h = st.frontColumns === 1 ? start : start + (span * i) / (st.frontColumns - 1);
      out.push(`<rect x="${n1(X(h) - 0.45 * s)}" y="${n1(Y(9.6))}" width="${n1(0.9 * s)}" height="${n1(9.6 * s)}" fill="${st.columnColor}" stroke="${shade(st.columnColor, 0.6)}" stroke-width="0.8"/>`);
    }
    if (st.frontBeam) out.push(`<rect x="${n1(X(start) - 1.2 * s)}" y="${n1(Y(10.3))}" width="${n1((span + 2.4) * s)}" height="${n1(0.7 * s)}" fill="${st.trim}"/>`);
  }
  const title = `${esc(label)} — ${esc(houseName)}`;
  out.push(`<text x="14" y="26" font-family="sans-serif" font-size="15" font-weight="700" fill="#292524">${title}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n1(Wpx)} ${n1(Hpx)}" width="${n1(Wpx)}" height="${n1(Hpx)}" role="img" aria-label="${title}">${skyDefs('E').replace(/sky E/g, 'skyE')}${out.join('')}</svg>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// perspective (isometric) — each room is extruded individually so courtyards and stepped floors are real geometry

const COS = Math.cos(Math.PI / 6), SIN = 0.5;

function perspective(m: Model, st: StyleSpec, houseName: string): string {
  const P = (x: number, y: number, z: number): [number, number] => [(x - y) * COS, (x + y) * SIN - z];
  const margin = 16, boundsPts: [number, number][] = [];
  const pts = (x: number, y: number, z: number) => { const p = P(x, y, z); boundsPts.push(p); return p; };
  const poly = (ps: [number, number][], fill: string, stroke?: string) => `<polygon points="${ps.map(p => `${n1(p[0])},${n1(p[1])}`).join(' ')}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="0.8" stroke-linejoin="round"` : ''}/>`;
  type Item = { depth: number; floor: number; z: number; svg: string };
  const items: Item[] = [];
  const solid = m.rooms.filter(r => !r.open);
  const bbox = (r: Rect) => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
  const covered = (a0: number, a1: number, f: number, side: 'south' | 'east', edge: number, r: Rect): [number, number][] => {
    // intervals along the edge that are shared with another solid room on the same floor
    const iv: [number, number][] = [];
    for (const o of solid) {
      if (o.floor !== f || o === (r as unknown)) continue;
      const b = bbox(o);
      if (side === 'south' && Math.abs(b.y0 - edge) < 0.05) { const lo = Math.max(a0, b.x0), hi = Math.min(a1, b.x1); if (hi > lo + 0.01) iv.push([lo, hi]); }
      if (side === 'east' && Math.abs(b.x0 - edge) < 0.05) { const lo = Math.max(a0, b.y0), hi = Math.min(a1, b.y1); if (hi > lo + 0.01) iv.push([lo, hi]); }
    }
    return iv;
  };
  const free = (a0: number, a1: number, cov: [number, number][]): [number, number][] => {
    const segs: [number, number][] = [[a0, a1]];
    for (const [c0, c1] of cov.sort((p, q) => p[0] - q[0])) {
      for (let i = segs.length - 1; i >= 0; i--) {
        const [s0, s1] = segs[i]; if (c1 <= s0 || c0 >= s1) continue;
        segs.splice(i, 1); if (c0 > s0) segs.push([s0, c0]); if (c1 < s1) segs.push([c1, s1]);
      }
    }
    return segs.filter(q => q[1] - q[0] > 0.05);
  };
  for (const r of solid) {
    const z0 = r.floor * FLOOR_H, z1 = z0 + FLOOR_H, b = bbox(r);
    for (const [s0, s1] of free(b.x0, b.x1, covered(b.x0, b.x1, r.floor, 'south', b.y1, r))) {
      items.push({ depth: (s0 + s1) / 2 + b.y1, floor: r.floor, z: 1, svg: poly([pts(s0, b.y1, z0), pts(s1, b.y1, z0), pts(s1, b.y1, z1), pts(s0, b.y1, z1)], st.wall) });
    }
    for (const [s0, s1] of free(b.y0, b.y1, covered(b.y0, b.y1, r.floor, 'east', b.x1, r))) {
      items.push({ depth: b.x1 + (s0 + s1) / 2, floor: r.floor, z: 1, svg: poly([pts(b.x1, s0, z0), pts(b.x1, s1, z0), pts(b.x1, s1, z1), pts(b.x1, s0, z1)], shade(st.wall, 0.82)) });
    }
    const hasAbove = solid.some(o => o.floor === r.floor + 1 && o.x < b.x1 - 0.05 && o.x + o.w > b.x0 + 0.05 && o.y < b.y1 - 0.05 && o.y + o.h > b.y0 + 0.05);
    const top = r.floor === m.floors - 1;
    if (top && st.roof !== 'flat') continue; // pitched roof is drawn once over the top floor
    const roofC = st.roof === 'flat' ? st.roofColor : shade(st.wall, 0.95);
    items.push({ depth: b.x0 + b.y0 + (b.x1 - b.x0 + b.y1 - b.y0) / 2, floor: r.floor, z: 2, svg: poly([pts(b.x0, b.y0, z1), pts(b.x1, b.y0, z1), pts(b.x1, b.y1, z1), pts(b.x0, b.y1, z1)], hasAbove ? shade(roofC, 0.9) : roofC, shade(roofC, 0.6)) });
  }
  // doors and windows from the plan on the two visible facades (south = front, east = right)
  for (const o of m.openings) {
    if (o.side !== 'south' && o.side !== 'east') continue;
    const fp = m.footprint[o.floor]; if (!fp) continue;
    const z0 = o.floor * FLOOR_H + (o.kind === 'window' ? o.sill : 0.5), z1 = z0 + (o.kind === 'window' ? o.height : 7);
    const fill = o.kind === 'window' ? '#7fb4d6' : o.kind === 'main' ? '#7a4a2b' : o.kind === 'parking' ? '#a8a29e' : '#8fb7c9';
    const a = o.c - o.w / 2, b2 = o.c + o.w / 2;
    const quad = o.side === 'south'
      ? [pts(a, fp.y + fp.h, z0), pts(b2, fp.y + fp.h, z0), pts(b2, fp.y + fp.h, z1), pts(a, fp.y + fp.h, z1)]
      : [pts(fp.x + fp.w, a, z0), pts(fp.x + fp.w, b2, z0), pts(fp.x + fp.w, b2, z1), pts(fp.x + fp.w, a, z1)];
    items.push({ depth: (o.side === 'south' ? o.c + fp.y + fp.h : fp.x + fp.w + o.c) + 0.01, floor: o.floor, z: 1.5, svg: poly(quad as [number, number][], o.side === 'east' ? shade(fill, 0.88) : fill, st.trim) });
  }
  // courtyard floor (open to sky): drawn at ground level, painted before the walls around it
  const courts = m.rooms.filter(r => r.open).map(r => { const b = bbox(r); return poly([pts(b.x0, b.y0, 0), pts(b.x1, b.y0, 0), pts(b.x1, b.y1, 0), pts(b.x0, b.y1, 0)], '#86a873', '#5c7f4a'); });
  // exterior courtyard-side facade faces: courtyard edges adjoin solid rooms, those faces are produced above (no neighbour solid on the open side)
  items.sort((a, b) => a.floor - b.floor || a.depth - b.depth || a.z - b.z);

  // pitched roof over the top floor
  let roofSvg = '';
  if (st.roof !== 'flat') {
    const topRooms = solid.filter(r => r.floor === m.floors - 1);
    const fp = { x0: Math.min(...topRooms.map(r => r.x)), x1: Math.max(...topRooms.map(r => r.x + r.w)), y0: Math.min(...topRooms.map(r => r.y)), y1: Math.max(...topRooms.map(r => r.y + r.h)) };
    const ov = 0.9, ez = m.floors * FLOOR_H; const x0 = fp.x0 - ov, x1 = fp.x1 + ov, y0 = fp.y0 - ov, y1 = fp.y1 + ov;
    const alongX = fp.x1 - fp.x0 >= fp.y1 - fp.y0;
    const half = (alongX ? y1 - y0 : x1 - x0) / 2; const rise = half * Math.tan(((st.roof === 'gable' ? 24 : 22) * Math.PI) / 180);
    const ym = (y0 + y1) / 2, xm = (x0 + x1) / 2, zR = ez + rise;
    const rc = st.roofColor; const parts: string[] = [];
    if (st.roof === 'gable') {
      if (alongX) {
        parts.push(poly([pts(fp.x1, fp.y0, ez), pts(fp.x1, fp.y1, ez), pts(fp.x1, ym, zR)], shade(st.wall, 0.8), shade(st.wall, 0.6)));
        parts.push(poly([pts(x0, ym, zR), pts(x1, ym, zR), pts(x1, y0, ez), pts(x0, y0, ez)], shade(rc, 0.8)));
        parts.push(poly([pts(x0, y1, ez), pts(x1, y1, ez), pts(x1, ym, zR), pts(x0, ym, zR)], rc, shade(rc, 0.6)));
      } else {
        parts.push(poly([pts(fp.x0, fp.y1, ez), pts(fp.x1, fp.y1, ez), pts(xm, fp.y1, zR)], shade(st.wall, 0.95), shade(st.wall, 0.6)));
        parts.push(poly([pts(xm, y0, zR), pts(xm, y1, zR), pts(x0, y1, ez), pts(x0, y0, ez)], shade(rc, 0.8)));
        parts.push(poly([pts(x1, y0, ez), pts(x1, y1, ez), pts(xm, y1, zR), pts(xm, y0, zR)], rc, shade(rc, 0.6)));
      }
    } else {
      // hip roof: four planes meeting at a short ridge. Hidden planes first, then the two planes visible from the south-east.
      const d = half;
      if (alongX) {
        parts.push(poly([pts(x0, y0, ez), pts(x0 + d, ym, zR), pts(x0, y1, ez)], shade(rc, 0.7)));                                  // west hip (hidden)
        parts.push(poly([pts(x0, y0, ez), pts(x1, y0, ez), pts(x1 - d, ym, zR), pts(x0 + d, ym, zR)], shade(rc, 0.72)));            // north slope (hidden)
        parts.push(poly([pts(x0, y1, ez), pts(x1, y1, ez), pts(x1 - d, ym, zR), pts(x0 + d, ym, zR)], rc, shade(rc, 0.6)));         // south slope
        parts.push(poly([pts(x1, y1, ez), pts(x1, y0, ez), pts(x1 - d, ym, zR)], shade(rc, 0.88), shade(rc, 0.6)));                 // east hip
      } else {
        parts.push(poly([pts(x0, y0, ez), pts(x1, y0, ez), pts(xm, y0 + d, zR)], shade(rc, 0.7)));                                  // north hip (hidden)
        parts.push(poly([pts(x0, y0, ez), pts(x0, y1, ez), pts(xm, y1 - d, zR), pts(xm, y0 + d, zR)], shade(rc, 0.72)));            // west slope (hidden)
        parts.push(poly([pts(x0, y1, ez), pts(x1, y1, ez), pts(xm, y1 - d, zR)], shade(rc, 0.88), shade(rc, 0.6)));                 // south hip
        parts.push(poly([pts(x1, y1, ez), pts(x1, y0, ez), pts(xm, y0 + d, zR), pts(xm, y1 - d, zR)], rc, shade(rc, 0.6)));         // east slope
      }
    }
    roofSvg = parts.join('');
  }
  // ground, plot boundary, road
  const g: string[] = [];
  const pad = 8;
  const gx0 = Math.min(m.plot.x, 0) - pad, gy0 = Math.min(m.plot.y, 0) - pad, gx1 = Math.max(m.plot.x + m.plot.w, m.W) + pad, gy1 = Math.max(m.plot.y + m.plot.h, m.H) + pad;
  g.push(poly([pts(gx0, gy0, -0.01), pts(gx1, gy0, -0.01), pts(gx1, gy1, -0.01), pts(gx0, gy1, -0.01)], '#a7c48f', '#7b9a68'));
  g.push(poly([pts(gx0, gy1, 0), pts(gx1, gy1, 0), pts(gx1, gy1 + 8, 0), pts(gx0, gy1 + 8, 0)], '#78716c'));
  g.push(poly([pts(-2, -2, 0), pts(m.W + 2, -2, 0), pts(m.W + 2, m.H + 2, 0), pts(-2, m.H + 2, 0)], '#d6d3d1'));
  const trees: string[] = [];
  const tr = (x: number, y: number, r: number) => { const base = pts(x, y, 0), top = P(x, y, r * 2); boundsPts.push([top[0], top[1] - r]); trees.push(`<rect x="${n1(base[0] - 0.4)}" y="${n1(top[1] + r)}" width="0.8" height="${n1(base[1] - top[1] - r)}" fill="#6b4f3a"/><circle cx="${n1(top[0])}" cy="${n1(top[1])}" r="${n1(r)}" fill="#4d7c3a"/><circle cx="${n1(top[0] - r * 0.4)}" cy="${n1(top[1] + r * 0.25)}" r="${n1(r * 0.6)}" fill="#5c8f45"/>`); };
  tr(gx0 + 3, gy1 - 3, 3.2); tr(gx1 - 3, gy1 - 3, 2.8); tr(gx1 - 3, gy0 + 4, 3);
  const minX = Math.min(...boundsPts.map(p => p[0])) - margin, maxX = Math.max(...boundsPts.map(p => p[0])) + margin;
  const minY = Math.min(...boundsPts.map(p => p[1])) - margin - 14, maxY = Math.max(...boundsPts.map(p => p[1])) + margin;
  const sc = Math.min(760 / (maxX - minX), 520 / (maxY - minY));
  const title = `Perspective — ${esc(houseName)}`;
  const body = `${g.join('')}${courts.join('')}${items.map(i => i.svg).join('')}${roofSvg}${trees.join('')}`;
  const vw = (maxX - minX) * sc, vh = (maxY - minY) * sc;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n1(vw)} ${n1(vh)}" width="${n1(vw)}" height="${n1(vh)}" role="img" aria-label="${title}"><defs><linearGradient id="skyP" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfdcf2"/><stop offset="1" stop-color="#eef6fb"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#skyP)"/><g transform="scale(${n1(sc)}) translate(${n1(-minX)} ${n1(-minY)})">${body}</g><text x="14" y="26" font-family="sans-serif" font-size="15" font-weight="700" fill="#292524">${title}</text></svg>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// top (roof plan)

function top(m: Model, st: StyleSpec, houseName: string): string {
  const pad = 26;
  const s = Math.min(14, 700 / Math.max(m.plot.w, 1), 560 / Math.max(m.plot.h, 1));
  const Wpx = m.plot.w * s + 2 * pad + 20, Hpx = m.plot.h * s + 2 * pad + 40;
  const X = (x: number) => pad + (x - m.plot.x) * s, Y = (y: number) => pad + 18 + (y - m.plot.y) * s;
  const out: string[] = [];
  const title = `Top view — ${esc(houseName)}`;
  out.push(`<rect width="${n1(Wpx)}" height="${n1(Hpx)}" fill="#f5f5f4"/>`);
  out.push(`<rect x="${n1(X(m.plot.x))}" y="${n1(Y(m.plot.y))}" width="${n1(m.plot.w * s)}" height="${n1(m.plot.h * s)}" fill="#b9d3a2" stroke="#78716c" stroke-width="1.5" stroke-dasharray="6 4"/>`);
  out.push(`<rect x="${n1(X(m.buildable.x))}" y="${n1(Y(m.buildable.y))}" width="${n1(m.buildable.w * s)}" height="${n1(m.buildable.h * s)}" fill="none" stroke="#b45309" stroke-width="1" stroke-dasharray="4 3"/>`);
  out.push(`<rect x="${n1(X(m.plot.x))}" y="${n1(Y(m.plot.y + m.plot.h))}" width="${n1(m.plot.w * s)}" height="14" fill="#78716c"/><text x="${n1(X(m.plot.x + m.plot.w / 2))}" y="${n1(Y(m.plot.y + m.plot.h) + 10.5)}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#fff">ROAD</text>`);
  const solid = m.rooms.filter(r => !r.open);
  const rectSvg = (r: Rect, fill: string, stroke: string, sw = 1) => `<rect x="${n1(X(r.x))}" y="${n1(Y(r.y))}" width="${n1(r.w * s)}" height="${n1(r.h * s)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  // roof of the ground floor first, then each higher storey on top of it
  for (let f = 0; f < m.floors; f++) {
    const isTop = f === m.floors - 1;
    for (const r of solid.filter(q => q.floor === f)) {
      const fill = st.roof === 'flat' || !isTop ? shade(st.roofColor, 1.1 - f * 0.08) : shade(st.roofColor, 1.0);
      out.push(rectSvg(r, fill, shade(st.wall, 0.8), 0.8));
    }
    if (isTop && st.roof !== 'flat') {
      const tr = solid.filter(q => q.floor === f);
      const x0 = Math.min(...tr.map(r => r.x)), x1 = Math.max(...tr.map(r => r.x + r.w)), y0 = Math.min(...tr.map(r => r.y)), y1 = Math.max(...tr.map(r => r.y + r.h));
      const alongX = x1 - x0 >= y1 - y0;
      const fp = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      out.push(rectSvg(fp, st.roofColor, shade(st.roofColor, 0.6), 1.2));
      if (alongX) {
        out.push(`<rect x="${n1(X(x0))}" y="${n1(Y((y0 + y1) / 2))}" width="${n1(fp.w * s)}" height="${n1(fp.h * s / 2)}" fill="${shade(st.roofColor, 0.82)}"/><line x1="${n1(X(x0))}" y1="${n1(Y((y0 + y1) / 2))}" x2="${n1(X(x1))}" y2="${n1(Y((y0 + y1) / 2))}" stroke="${shade(st.roofColor, 0.5)}" stroke-width="2"/>`);
        if (st.roof === 'hip') { const d = Math.min(fp.h / 2, fp.w / 2); out.push(`<polyline points="${n1(X(x0))},${n1(Y(y0))} ${n1(X(x0 + d))},${n1(Y((y0 + y1) / 2))} ${n1(X(x0))},${n1(Y(y1))}" fill="none" stroke="${shade(st.roofColor, 0.5)}"/><polyline points="${n1(X(x1))},${n1(Y(y0))} ${n1(X(x1 - d))},${n1(Y((y0 + y1) / 2))} ${n1(X(x1))},${n1(Y(y1))}" fill="none" stroke="${shade(st.roofColor, 0.5)}"/>`); }
      } else {
        out.push(`<rect x="${n1(X((x0 + x1) / 2))}" y="${n1(Y(y0))}" width="${n1(fp.w * s / 2)}" height="${n1(fp.h * s)}" fill="${shade(st.roofColor, 0.82)}"/><line x1="${n1(X((x0 + x1) / 2))}" y1="${n1(Y(y0))}" x2="${n1(X((x0 + x1) / 2))}" y2="${n1(Y(y1))}" stroke="${shade(st.roofColor, 0.5)}" stroke-width="2"/>`);
        if (st.roof === 'hip') { const d = Math.min(fp.h / 2, fp.w / 2); out.push(`<polyline points="${n1(X(x0))},${n1(Y(y0))} ${n1(X((x0 + x1) / 2))},${n1(Y(y0 + d))} ${n1(X(x1))},${n1(Y(y0))}" fill="none" stroke="${shade(st.roofColor, 0.5)}"/><polyline points="${n1(X(x0))},${n1(Y(y1))} ${n1(X((x0 + x1) / 2))},${n1(Y(y1 - d))} ${n1(X(x1))},${n1(Y(y1))}" fill="none" stroke="${shade(st.roofColor, 0.5)}"/>`); }
      }
    }
  }
  // open-to-sky courtyard (a real hole in the roof, from the plan geometry)
  for (const r of m.rooms.filter(q => q.open)) {
    out.push(rectSvg(r, '#86a873', '#3f6b2f', 1.6));
    out.push(`<text x="${n1(X(r.x + r.w / 2))}" y="${n1(Y(r.y + r.h / 2))}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#14532d">Courtyard</text>`);
  }
  // north arrow (the drawing is rotated so the road is at the bottom)
  const nx = Wpx - 28, ny = 46, [dx, dy] = m.north;
  out.push(`<g><circle cx="${nx}" cy="${ny}" r="15" fill="#fff" stroke="#a8a29e"/><line x1="${n1(nx - dx * 9)}" y1="${n1(ny - dy * 9)}" x2="${n1(nx + dx * 10)}" y2="${n1(ny + dy * 10)}" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round"/><text x="${n1(nx + dx * 19)}" y="${n1(ny + dy * 19 + 4)}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#292524">N</text></g>`);
  out.push(`<text x="14" y="22" font-family="sans-serif" font-size="15" font-weight="700" fill="#292524">${title}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n1(Wpx)} ${n1(Hpx)}" width="${n1(Wpx)}" height="${n1(Hpx)}" role="img" aria-label="${title}">${out.join('')}</svg>`;
}

/** All views for the generated building. Views that cannot be produced are simply omitted. */
export function renderHouseViews(plans: FloorPlanData[], houseType: string): HouseView[] {
  const m = buildModel(plans);
  if (!m) return [];
  const st = styleSpecFor(houseType);
  const name = houseType || 'House';
  const views: HouseView[] = [];
  const add = (id: ViewId, label: string, fn: () => string) => { try { views.push({ id, label, svg: fn() }); } catch { /* omit a view that cannot be drawn; never fake it */ } };
  add('perspective', 'Perspective', () => perspective(m, st, name));
  add('front', 'Front', () => elevation(m, 'south', st, 'Front elevation', name));
  add('right', 'Right', () => elevation(m, 'east', st, 'Right elevation', name));
  add('rear', 'Rear', () => elevation(m, 'north', st, 'Rear elevation', name));
  add('left', 'Left', () => elevation(m, 'west', st, 'Left elevation', name));
  add('top', 'Top', () => top(m, st, name));
  return views;
}
