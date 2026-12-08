/**
 * Builds the per-floor room programme from the user's selection.
 * Rules: exactly the selected rooms are created — each exactly once across all
 * floors — plus the requested number of bedrooms/bathrooms. The staircase is
 * circulation (not a user-selected room) and is added on every floor of a
 * multi-storey building.
 */
import type { ProjectRequirements } from '@/types';
import { stdFor, type BuildingCategory, type Strategy, type RoomStd } from './catalog';
import type { FloorProgram, RoomItem } from './solver';

export interface Distribution {
  bed: number[];                      // bedrooms per floor
  bath: number[];                     // bathrooms per floor
  opt: Record<string, number>;        // floor index of every selected optional room
  moved: string[];                    // human-readable notes on balancing moves
}

/** Optional rooms that may sit on an upper floor, in the order we prefer to move them up. */
const UPPER_OK = ['study', 'balcony', 'family', 'guest', 'store'];

function baseBedrooms(count: number, floor: number, total: number, cat: BuildingCategory): number {
  if (total <= 1) return floor === 0 ? count : 0;
  if (total === 2) {
    if (cat === 'duplex' || cat === 'villa' || cat === 'traditional' || cat === 'luxury') {
      return floor === 0 ? Math.min(1, count) : Math.max(0, count - Math.min(1, count));
    }
    if (count <= 2) return floor === 0 ? 0 : count;
    const ground = Math.ceil(count / 3);
    return floor === 0 ? ground : count - ground;
  }
  const base = Math.floor(count / total);
  const rem = count % total;
  const counts = new Array(total).fill(base);
  for (let i = 0; i < rem; i++) counts[total - 1 - i]++;
  return Math.max(0, counts[floor]);
}

function baseBathrooms(count: number, floor: number, total: number): number {
  if (total <= 1) return floor === 0 ? count : 0;
  if (count <= 0) return 0;
  const counts = new Array(total).fill(0);
  if (total === 2) {
    if (count === 1) counts[1] = 1; else { counts[0] = 1; counts[1] = count - 1; }
    return counts[floor];
  }
  for (let i = 0; i < count; i++) counts[Math.min(i, total - 1)]++;
  return counts[floor];
}

/**
 * Single source of truth for which room goes on which floor (used by the programme builder AND the validator).
 * Starts from the building-type default, then balances by area: an empty floor is filled (never left with only a
 * staircase) and a ground floor that carries far more area than the upper floors hands rooms upwards.
 * It only MOVES rooms — counts are never changed.
 */
export function planDistribution(req: ProjectRequirements, total: number, cat: BuildingCategory, scale = 1, capacity = Infinity): Distribution {
  const bed: number[] = [], bath: number[] = [], opt: Record<string, number> = {}, moved: string[] = [];
  for (let f = 0; f < total; f++) { bed.push(baseBedrooms(req.bedrooms, f, total, cat)); bath.push(baseBathrooms(req.bathrooms, f, total)); }
  const selected = req.rooms.filter(r => r.selected).map(r => r.type);
  for (const t of selected) opt[t] = floorOfRoom(t, total);
  if (total <= 1) return { bed, bath, opt, moved };

  const ideal = (t: string, master = false) => scaled(stdFor(t, master), scale).idealArea;
  const floorArea = (f: number) => bed[f] * ideal('bedroom') + bath[f] * ideal('bathroom') + selected.filter(t => opt[t] === f).reduce((a, t) => a + ideal(t), 0);
  const real = (f: number) => bed[f] + selected.filter(t => opt[t] === f).length; // bathrooms alone do not make a usable floor
  const moveBedroom = (from: number, to: number) => { bed[from]--; bed[to]++; };
  const moveBath = (from: number, to: number) => { bath[from]--; bath[to]++; };

  // 1. fill any floor that would hold only a staircase / bathrooms
  for (let guard = 0; guard < 20; guard++) {
    const empty = [...Array(total).keys()].find(f => real(f) === 0);
    if (empty === undefined) break;
    const donors = [...Array(total).keys()].filter(f => f !== empty && real(f) >= 2).sort((a, b) => floorArea(b) - floorArea(a));
    const d = donors[0];
    if (d === undefined) break; // fewer usable rooms than floors: reported by emptyFloors()
    const lowerFirst = empty < d; // bedrooms moving down go to the ground floor, otherwise up
    if (bed[d] >= 2 || (bed[d] >= 1 && selected.some(t => opt[t] === d))) { moveBedroom(d, empty); moved.push(`a bedroom moved to floor ${empty + 1} so the floor is not empty`); }
    else {
      const t = selected.filter(x => opt[x] === d && (lowerFirst || UPPER_OK.includes(x))).sort((a, b) => ideal(a) - ideal(b)).pop();
      if (t) { opt[t] = empty; moved.push(`${t} moved to floor ${empty + 1}`); } else break;
    }
    if (bath[d] >= 1 && bath[empty] === 0 && bed[d] === 0) { moveBath(d, empty); }
  }

  // 2. even out the area: the ground floor also carries the plot-level rooms (parking, living, kitchen), so only
  //    move upper-floor-friendly rooms and bedrooms, and only while it clearly improves the balance.
  for (let guard = 0; guard < 12; guard++) {
    const g = floorArea(0), top = Math.max(...Array.from({ length: total - 1 }, (_, i) => floorArea(i + 1)));
    const lowestUp = Array.from({ length: total - 1 }, (_, i) => i + 1).sort((a, b) => floorArea(a) - floorArea(b))[0];
    // the ground floor only hands rooms upwards when it genuinely cannot fit the buildable area (with circulation)
    if (g * 1.15 <= capacity * 0.82 || g <= top * 1.1) break;
    const cand = UPPER_OK.filter(t => opt[t] === 0 && selected.includes(t)).sort((a, b) => ideal(b) - ideal(a))[0];
    if (cand && real(0) > 1) { opt[cand] = lowestUp; moved.push(`${cand} moved to floor ${lowestUp + 1} to balance floor areas`); continue; }
    if (bed[0] >= 1 && real(0) > 1) { moveBedroom(0, lowestUp); moved.push(`a bedroom moved to floor ${lowestUp + 1} to balance floor areas`); continue; }
    break;
  }
  // 3. the opposite: an upper floor far heavier than the ground floor hands a bedroom down
  for (let guard = 0; guard < 12; guard++) {
    const g = floorArea(0);
    const heavy = Array.from({ length: total - 1 }, (_, i) => i + 1).sort((a, b) => floorArea(b) - floorArea(a))[0];
    // an upper floor must nest inside the ground footprint, so it may not be much bigger than the ground floor
    if (floorArea(heavy) <= g * 1.1 + 60 || bed[heavy] < 2) break;
    moveBedroom(heavy, 0); moved.push(`a bedroom moved to floor 1 to balance floor areas`);
  }
  return { bed, bath, opt, moved };
}

/**
 * Alternative room-to-floor splits, best first. The default split is not always buildable inside a rectangular strip
 * layout (e.g. the upper floor needs stair + master + bathroom widths that the small ground floor cannot offer), so the
 * generator tries these in order. Only moves rooms; counts never change; never leaves a floor without a usable room.
 */
export function distributionVariants(req: ProjectRequirements, total: number, cat: BuildingCategory, scale = 1, capacity = Infinity): Distribution[] {
  const base = planDistribution(req, total, cat, scale, capacity);
  const out: Distribution[] = [base];
  if (total <= 1) return out;
  const seen = new Set([JSON.stringify([base.bed, base.bath, base.opt])]);
  const selected = req.rooms.filter(r => r.selected).map(r => r.type);
  const usable = (d: Distribution, f: number) => d.bed[f] + selected.filter(t => d.opt[t] === f).length;
  const push = (d: Distribution) => {
    for (let f = 0; f < total; f++) if (usable(d, f) === 0) return;
    const k = JSON.stringify([d.bed, d.bath, d.opt]); if (seen.has(k)) return; seen.add(k); out.push(d);
  };
  const clone = (d: Distribution): Distribution => ({ bed: [...d.bed], bath: [...d.bath], opt: { ...d.opt }, moved: [...d.moved] });
  for (let from = 0; from < total; from++) for (let to = 0; to < total; to++) {
    if (from === to) continue;
    if (base.bath[from] > 0) { const d = clone(base); d.bath[from]--; d.bath[to]++; push(d); }
  }
  for (let from = 0; from < total; from++) for (let to = 0; to < total; to++) {
    if (from === to || base.bed[from] === 0) continue;
    const d = clone(base); d.bed[from]--; d.bed[to]++; push(d);
    if (base.bath[from] > 0) { const e = clone(d); e.bath[from]--; e.bath[to]++; push(e); }
  }
  for (const t of selected) for (let to = 0; to < total; to++) {
    if (base.opt[t] === to || (to > 0 && !UPPER_OK.includes(t) && t !== 'pooja' && t !== 'utility' && t !== 'dining')) continue;
    if (to > 0 && !UPPER_OK.includes(t)) continue;
    const d = clone(base); d.opt[t] = to; push(d);
  }
  return out.slice(0, 12);
}

export function distributeBedrooms(count: number, floor: number, total: number, cat: BuildingCategory): number {
  return baseBedrooms(count, floor, total, cat);
}
export function distributeBathrooms(count: number, floor: number, total: number): number {
  return baseBathrooms(count, floor, total);
}

/** Default floor for a selected (non-bedroom/bathroom) room before balancing. */
export function floorOfRoom(type: string, total: number): number {
  if (total <= 1) return 0;
  if (type === 'study' || type === 'family' || type === 'balcony') return 1;
  return 0;
}

function scaled(std: RoomStd, scale: number): RoomStd {
  const ideal = Math.min(std.maxArea, Math.max(std.minArea * 1.05, std.idealArea * scale));
  return { ...std, idealArea: ideal };
}

export function buildPrograms(
  req: ProjectRequirements, total: number, cat: BuildingCategory, strat: Strategy, capacity = Infinity, distribution?: Distribution,
): FloorProgram[] {
  const programs: FloorProgram[] = [];
  const sel = (t: string) => req.rooms.find(r => r.type === t && r.selected);
  const scale = strat.sizeScale;

  const dist = distribution ?? planDistribution(req, total, cat, scale, capacity);
  for (let f = 0; f < total; f++) {
    const items: RoomItem[] = [];
    const mk = (type: string, name: string, master = false) => {
      const n = items.filter(i => i.type === type).length + 1;
      items.push({ id: `${type}-${f}-${n}`, type, name, floor: f, std: scaled(stdFor(type, master), scale), master });
    };
    const order = ['parking', 'living', 'dining', 'kitchen', 'utility', 'store', 'pooja', 'guest', 'family', 'study', 'balcony'];
    for (const t of order) {
      const r = sel(t);
      if (r && dist.opt[t] === f) mk(t, r.label);
    }
    if (total > 1) mk('staircase', 'Staircase');

    const nBed = dist.bed[f], nBath = dist.bath[f];
    const bedBefore = dist.bed.slice(0, f).reduce((a, b) => a + b, 0);
    const bathBefore = dist.bath.slice(0, f).reduce((a, b) => a + b, 0);
    // the master bedroom is the first bedroom of the highest floor that has one
    const masterFloor = [...dist.bed.keys()].filter(k => dist.bed[k] > 0).pop() ?? 0;
    for (let i = 0; i < nBed; i++) {
      const isMaster = i === 0 && f === masterFloor && req.bedrooms >= 2;
      mk('bedroom', isMaster ? 'Master Bedroom' : req.bedrooms > 1 ? `Bedroom ${bedBefore + i + 1}` : 'Bedroom', isMaster);
    }
    for (let i = 0; i < nBath; i++) mk('bathroom', req.bathrooms > 1 ? `Bathroom ${bathBefore + i + 1}` : 'Bathroom');

    programs.push({ floorIndex: f, items, entry: f === 0 ? 'outside' : 'stair' });
  }
  return programs;
}

/** Floors that would contain no usable room (only a staircase and/or bathrooms). */
export function emptyFloors(programs: FloorProgram[]): number[] {
  return programs.filter(p => p.items.filter(i => i.type !== 'staircase' && i.type !== 'bathroom').length === 0).map(p => p.floorIndex);
}
