/**
 * Validation works ONLY from the stored plan geometry (plot frame), so it also
 * guards edited plans and plans loaded from the database. It deliberately does
 * not trust the solver.
 */
import type { FloorPlanData, ProjectRequirements, Room } from '@/types';
import { WALL_EXT, type Side } from './frame';
import { overlapArea, aspect, exteriorEdges, sharedWall, rectInside, EPS } from './geom';
import { stdFor, classifyBuilding, strategyFor, HABITABLE } from './catalog';
import { analyzeAccess } from './access';
import { openingGeom, toG, doorWidth } from './openings';

export interface ValidationResult { valid: boolean; errors: string[]; warnings: string[] }

const TOL = 0.011;

export function floorFootprintOf(data: FloorPlanData): { x: number; y: number; w: number; h: number } {
  if (data.footprint) return { x: data.footprint.x, y: data.footprint.y, w: data.footprint.width, h: data.footprint.height };
  const xs = data.rooms.map(r => r.x), ys = data.rooms.map(r => r.y);
  const x2 = data.rooms.map(r => r.x + r.width), y2 = data.rooms.map(r => r.y + r.height);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...x2) - x, h: Math.max(...y2) - y };
}

/** Rectangle rooms must stay inside: the buildable area shrunk by half an exterior wall (outer face stays inside). */
export function permittedRect(data: FloorPlanData) {
  const h = WALL_EXT / 2;
  return { x: data.buildableX + h, y: data.buildableY + h, w: data.buildableWidth - 2 * h, h: data.buildableHeight - 2 * h };
}

export function validateFloorPlan(
  data: FloorPlanData, requirements: ProjectRequirements | null, floorNumber: number, totalFloors: number, houseType: string,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!data.rooms.length) return { valid: false, errors: ['No rooms were generated.'], warnings };

  const permit = permittedRect(data);
  const rooms = data.rooms;
  const frontWall = (data.frontWall ?? 'south') as Side;

  // --- boundaries, dimensions, overlaps -----------------------------------
  for (const r of rooms) {
    if (!(r.width > 0 && r.height > 0)) { errors.push(`"${r.name}" has non-positive dimensions.`); continue; }
    if (!rectInside({ x: r.x, y: r.y, w: r.width, h: r.height }, permit, 1e-6)) errors.push(`"${r.name}" extends outside the permitted buildable area.`);
    if (r.type === 'corridor') { if (Math.min(r.width, r.height) < 3.4) errors.push(`The passage is narrower than 3.5 ft.`); continue; }
    const std = stdFor(r.type, /master/i.test(r.name));
    const area = r.width * r.height;
    if (Math.min(r.width, r.height) < std.minDim - TOL) errors.push(`"${r.name}" is too narrow (${r.width.toFixed(1)}' × ${r.height.toFixed(1)}').`);
    if (area < std.minArea - 0.5) errors.push(`"${r.name}" is smaller than ${std.minArea} sq ft (${area.toFixed(0)} sq ft).`);
    if (area > std.maxArea + 0.5) errors.push(`"${r.name}" is implausibly large (${area.toFixed(0)} sq ft).`);
    if (aspect(r.width, r.height) > std.maxAspect + 0.05) errors.push(`"${r.name}" has an unacceptable proportion (${r.width.toFixed(1)}' × ${r.height.toFixed(1)}').`);
    if (r.type === 'parking' && Math.max(r.width, r.height) < 15.5) errors.push(`Parking is too short for a car.`);
  }
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i], b = rooms[j];
    if (overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height }) > 0.01) errors.push(`"${a.name}" and "${b.name}" overlap.`);
  }

  // --- no gaps: rooms should tile their footprint ---------------------------
  const fp = floorFootprintOf(data);
  const roomArea = rooms.reduce((s, r) => s + r.width * r.height, 0);
  const gap = fp.w * fp.h - roomArea;
  if (gap > 0.5) warnings.push(`${gap.toFixed(0)} sq ft inside the building outline is not assigned to any room.`);

  // --- room counts ----------------------------------------------------------
  if (requirements) {
    // Which floor a room sits on is a layout decision (several distributions are tried); the per-floor rule is only
    // that no unselected room appears and nothing is duplicated. Exact totals are enforced in validateBuilding().
    for (const req of requirements.rooms) {
      const count = rooms.filter(r => r.type === req.type).length;
      if (!req.selected && count > 0) errors.push(`\"${req.label}\" appears on this floor although it is not selected.`);
      if (count > 1) errors.push(`\"${req.label}\" is duplicated on this floor.`);
    }
    const stairs = rooms.filter(r => r.type === 'staircase').length;
    if (totalFloors > 1 && stairs !== 1) errors.push('Each floor of a multi-storey house needs exactly one staircase.');
    if (totalFloors <= 1 && stairs) errors.push('A single-storey house must not contain a staircase.');
  }

  // --- circulation -----------------------------------------------------------
  const strat = strategyFor(classifyBuilding(houseType));
  const access = analyzeAccess(rooms.map(toG), {
    footprint: fp, frontSide: frontWall, floorIndex: floorNumber, entry: floorNumber === 0 ? 'outside' : 'stair', strat,
  });
  if (!access.ok) access.reasons.forEach(m => errors.push(`Circulation: ${m}`));

  // --- doors ------------------------------------------------------------------
  const byId = new Map(rooms.map(r => [r.id, r] as const));
  const used = new Map<string, [number, number][]>();
  let mainDoors = 0;
  for (const d of data.doors) {
    const room = byId.get(d.roomId);
    if (!room) { errors.push(`A door refers to a missing room (${d.roomId}).`); continue; }
    const w = doorWidth(d);
    const g = openingGeom(room, d.wall, d.position, w);
    if (d.kind === 'main') mainDoors++;
    if (d.connectsTo === 'outside') {
      const e = exteriorEdges(toG(room), fp).find(x => x.side === d.wall);
      if (!e || g.lo < e.lo - EPS || g.hi > e.hi + EPS) errors.push(`The exterior door of "${room.name}" is not on an exterior wall.`);
    } else if (d.connectsTo) {
      const other = byId.get(d.connectsTo);
      const s = other ? sharedWall(toG(room), toG(other)) : null;
      if (!other || !s || s.sideA !== d.wall || g.lo < s.lo - EPS || g.hi > s.hi + EPS) errors.push(`The door of "${room.name}" is not on a wall shared with "${other?.name ?? d.connectsTo}".`);
    }
    const key = `${g.axis}:${(g.axis === 'x' ? g.cy : g.cx).toFixed(3)}`;
    const list = used.get(key) ?? [];
    if (list.some(([a, b]) => g.lo < b - EPS && g.hi > a + EPS)) errors.push(`Two doors overlap on the wall of "${room.name}".`);
    list.push([g.lo, g.hi]); used.set(key, list);
  }
  if (floorNumber === 0 && mainDoors < 1) errors.push('The ground floor has no main entrance door.');

  // --- windows -----------------------------------------------------------------
  const winRooms = new Set<string>();
  for (const win of data.windows) {
    const room = byId.get(win.roomId);
    if (!room) { errors.push('A window refers to a missing room.'); continue; }
    winRooms.add(room.id);
    const g = openingGeom(room, win.wall, win.position, win.width);
    const e = exteriorEdges(toG(room), fp).find(x => x.side === win.wall);
    if (!e || g.lo < e.lo - EPS || g.hi > e.hi + EPS) { errors.push(`A window of "${room.name}" is not on an exterior wall.`); continue; }
    for (const d of data.doors) {
      if (d.roomId !== room.id || d.wall !== win.wall) continue;
      const dg = openingGeom(room, d.wall, d.position, doorWidth(d));
      if (g.lo < dg.hi && g.hi > dg.lo) errors.push(`A window collides with a door in "${room.name}".`);
    }
  }
  for (const r of rooms) {
    if (!HABITABLE.has(r.type) || winRooms.has(r.id)) continue;
    (['bedroom', 'living', 'kitchen', 'guest', 'study', 'family'].includes(r.type) ? errors : warnings).push(`"${r.name}" has no window.`);
  }

  // --- furniture -----------------------------------------------------------------
  const perRoom = new Map<string, typeof data.furniture>();
  for (const f of data.furniture) {
    const room = byId.get(f.roomId);
    if (!room) { errors.push('A furniture item refers to a missing room.'); continue; }
    if (!rectInside({ x: f.x, y: f.y, w: f.width, h: f.height }, { x: room.x, y: room.y, w: room.width, h: room.height }, 1e-6)) errors.push(`${f.type} is outside "${room.name}".`);
    (perRoom.get(room.id) ?? perRoom.set(room.id, []).get(room.id)!).push(f);
  }
  for (const [rid, list] of perRoom) {
    const room = byId.get(rid)!;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (['sink', 'stove'].includes(a.type) || ['sink', 'stove'].includes(b.type)) continue; // built into the counter
      if (overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height }) > 0.02) errors.push(`${a.type} overlaps ${b.type} in "${room.name}".`);
    }
    for (const d of data.doors) {
      const owner = byId.get(d.roomId);
      if (!owner || (d.roomId !== rid && d.connectsTo !== rid)) continue;
      const g = openingGeom(owner, d.wall, d.position, doorWidth(d));
      const side: Side = d.roomId === rid ? d.wall : (d.wall === 'north' ? 'south' : d.wall === 'south' ? 'north' : d.wall === 'east' ? 'west' : 'east');
      const dep = 1.2;
      const zone = side === 'north' ? { x: g.lo, y: room.y, w: doorWidth(d), h: dep }
        : side === 'south' ? { x: g.lo, y: room.y + room.height - dep, w: doorWidth(d), h: dep }
        : side === 'west' ? { x: room.x, y: g.lo, w: dep, h: doorWidth(d) }
        : { x: room.x + room.width - dep, y: g.lo, w: dep, h: doorWidth(d) };
      for (const f of list) {
        if (f.type === 'steps' || f.type === 'car') continue;
        if (overlapArea(zone, { x: f.x, y: f.y, w: f.width, h: f.height }) > 0.05) errors.push(`${f.type} blocks a door of "${room.name}".`);
      }
    }
  }
  (data.notes ?? []).forEach(n => warnings.push(n));

  // --- parking on the frontage -----------------------------------------------------
  for (const r of rooms) {
    if (r.type !== 'parking') continue;
    const e = exteriorEdges(toG(r), fp).find(x => x.side === frontWall);
    if (!e || e.len < 9.4) errors.push('Parking must open onto the road frontage.');
  }

  // --- utilisation --------------------------------------------------------------------
  const live = rooms.filter(r => r.type !== 'corridor').reduce((s, r) => s + r.width * r.height, 0);
  if (fp.w * fp.h > 0 && live / (fp.w * fp.h) < 0.8) warnings.push(`Circulation takes ${Math.round((1 - live / (fp.w * fp.h)) * 100)}% of this floor.`);

  return { valid: errors.length === 0, errors, warnings };
}

/** Whole-building checks that need every floor at once. */
export function validateBuilding(
  plans: FloorPlanData[], requirements: ProjectRequirements, houseType: string,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const total = plans.length;
  plans.forEach((p, f) => {
    const v = validateFloorPlan(p, requirements, f, total, houseType);
    v.errors.forEach(e => errors.push(total > 1 ? `Floor ${f + 1}: ${e}` : e));
    v.warnings.forEach(w => warnings.push(total > 1 ? `Floor ${f + 1}: ${w}` : w));
  });
  if (total > 1) {
    const stairs = plans.map(p => p.rooms.find(r => r.type === 'staircase'));
    const s0 = stairs[0];
    stairs.forEach((s, f) => {
      if (!s || !s0) return;
      if (Math.abs(s.x - s0.x) > 1e-6 || Math.abs(s.y - s0.y) > 1e-6 || Math.abs(s.width - s0.width) > 1e-6 || Math.abs(s.height - s0.height) > 1e-6) {
        errors.push(`The staircase on floor ${f + 1} does not line up with the ground-floor staircase.`);
      }
    });
    // upper floors must sit on top of the ground floor footprint
    const g = floorFootprintOf(plans[0]);
    plans.slice(1).forEach((p, i) => {
      const fp = floorFootprintOf(p);
      if (!rectInside(fp, g, 1e-6)) errors.push(`Floor ${i + 2} extends beyond the ground-floor footprint.`);
    });
  }
  plans.forEach((p, f) => {
    if (total > 1 && !p.rooms.some(r => !['staircase', 'corridor', 'bathroom'].includes(r.type))) errors.push(`Floor ${f + 1} holds nothing but a staircase and/or bathrooms.`);
  });
  // selected rooms appear exactly once across the building
  for (const req of requirements.rooms) {
    const n = plans.reduce((s, p) => s + p.rooms.filter(r => r.type === req.type).length, 0);
    const exp = req.selected ? 1 : 0;
    if (n !== exp) errors.push(`"${req.label}" appears ${n} time(s) but ${exp} expected.`);
  }
  const beds = plans.reduce((s, p) => s + p.rooms.filter(r => r.type === 'bedroom').length, 0);
  const baths = plans.reduce((s, p) => s + p.rooms.filter(r => r.type === 'bathroom').length, 0);
  if (beds !== requirements.bedrooms) errors.push(`Expected ${requirements.bedrooms} bedrooms in total but found ${beds}.`);
  if (baths !== requirements.bathrooms) errors.push(`Expected ${requirements.bathrooms} bathrooms in total but found ${baths}.`);
  return { valid: errors.length === 0, errors, warnings };
}

export type { Room };
