import { cameraPose } from '@/utils/render/cameraViews';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Grid, Text } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import type { FloorPlanData, StylePreferences, FurnitureItem } from '@/types';
import { wallPieces } from '@/utils/floorplan/wallPieces';
import { openingGeom, doorWidth } from '@/utils/floorplan/openings';
import type { Side } from '@/utils/floorplan/frame';
import { STOREY_HEIGHT } from '@/utils/floorplan/quantities';

/**
 * 3D renderer. World axes: x = plot x (east), z = plot y (south), y = up, feet.
 * Every wall, opening, floor slab and furniture item is taken from the SAME
 * plan data the 2D canvas draws — this component invents no geometry.
 */
interface Props {
  floorPlans: FloorPlanData[];
  currentFloor: number;
  style: StylePreferences;
  mode: 'exterior' | 'interior';
  houseType: string;
  cameraView?: string;
  showGrid?: boolean;
  interactive?: boolean;
}

const H = STOREY_HEIGHT;
const SLAB = 0.4;
const PARAPET = 3;

function Box({ pos, size, color, roughness = 0.8, opacity = 1, metalness = 0 }: {
  pos: [number, number, number]; size: [number, number, number]; color: string; roughness?: number; opacity?: number; metalness?: number;
}) {
  return (
    <mesh position={pos} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

/** Walls of one floor with real gaps for doors/windows, lintels and sills. */
function Walls({ plan, y0, color, innerColor }: { plan: FloorPlanData; y0: number; color: string; innerColor: string }) {
  const pieces = useMemo(() => wallPieces(plan), [plan]);
  const boxes: JSX.Element[] = [];
  const mk = (key: string, axis: 'x' | 'y', c: number, a: number, b: number, z0: number, z1: number, t: number, col: string, op = 1) => {
    if (b - a < 1e-3 || z1 - z0 < 1e-3) return;
    const mid = (a + b) / 2, len = b - a, hh = z1 - z0;
    boxes.push(
      axis === 'x'
        ? <Box key={key} pos={[mid, y0 + z0 + hh / 2, c]} size={[len, hh, t]} color={col} opacity={op} />
        : <Box key={key} pos={[c, y0 + z0 + hh / 2, mid]} size={[t, hh, len]} color={col} opacity={op} />,
    );
  };
  for (const p of pieces) {
    const t = p.wall.thickness;
    if (p.wall.kind === 'railing') { mk(`${p.wall.id}-r`, p.axis, p.c, p.a, p.b, 0, 3.2, t, '#78716c'); continue; }
    const col = p.wall.kind === 'exterior' ? color : innerColor;
    p.solid.forEach(([a, b], i) => mk(`${p.wall.id}-s${i}`, p.axis, p.c, a, b, 0, H, t, col));
    p.gaps.forEach(g => {
      mk(`${g.id}-hd`, p.axis, p.c, g.a, g.b, g.head, H, t, col);
      if (g.sill > 0) mk(`${g.id}-sl`, p.axis, p.c, g.a, g.b, 0, g.sill, t, col);
      if (g.kind === 'window') mk(`${g.id}-gl`, p.axis, p.c, g.a + 0.08, g.b - 0.08, g.sill, g.head, 0.08, '#93c5fd', 0.45);
    });
  }
  return <group>{boxes}</group>;
}

function MainDoorLeaf({ plan, y0 }: { plan: FloorPlanData; y0: number }) {
  const d = plan.doors.find(x => x.kind === 'main');
  const room = d && plan.rooms.find(r => r.id === d.roomId);
  if (!d || !room) return null;
  const w = doorWidth(d);
  const g = openingGeom(room, d.wall, d.position, w);
  const size: [number, number, number] = g.axis === 'x' ? [w - 0.2, 6.8, 0.15] : [0.15, 6.8, w - 0.2];
  return <Box pos={[g.cx, y0 + 3.4, g.cy]} size={size} color="#6b4423" roughness={0.6} />;
}

function Slab({ plan, y, color }: { plan: FloorPlanData; y: number; color: string }) {
  const fp = plan.footprint;
  if (!fp) return null;
  const O = 0.45; // eave overhang
  const open = plan.rooms.filter(r => r.openToSky);
  if (!open.length) return <Box pos={[fp.x + fp.width / 2, y, fp.y + fp.height / 2]} size={[fp.width + 2 * O, SLAB, fp.height + 2 * O]} color={color} roughness={0.9} />;
  // roof the footprint except the open-to-sky rooms (a courtyard band spans the footprint in x or y)
  const c = open[0];
  const parts: [number, number, number, number][] = []; // x0, z0, x1, z1
  const spansX = c.x <= fp.x + 0.01 && c.x + c.width >= fp.x + fp.width - 0.01;
  if (spansX) {
    parts.push([fp.x - O, fp.y - O, fp.x + fp.width + O, c.y], [fp.x - O, c.y + c.height, fp.x + fp.width + O, fp.y + fp.height + O]);
  } else {
    parts.push([fp.x - O, fp.y - O, c.x, fp.y + fp.height + O], [c.x + c.width, fp.y - O, fp.x + fp.width + O, fp.y + fp.height + O]);
  }
  return (
    <group>
      {parts.filter(([x0, z0, x1, z1]) => x1 - x0 > 0.1 && z1 - z0 > 0.1).map(([x0, z0, x1, z1], i) => (
        <Box key={i} pos={[(x0 + x1) / 2, y, (z0 + z1) / 2]} size={[x1 - x0, SLAB, z1 - z0]} color={color} roughness={0.9} />
      ))}
    </group>
  );
}

/** Sloped (gable) roof for Kerala-style and farmhouse buildings; ridge runs along the longer side. */
function PitchedRoof({ plan, y, color }: { plan: FloorPlanData; y: number; color: string }) {
  const fp = plan.footprint;
  if (!fp) return null;
  const O = 0.45;
  const alongX = fp.width >= fp.height;
  const L = (alongX ? fp.width : fp.height) + 2 * O;
  const span = (alongX ? fp.height : fp.width) + 2 * O;
  const half = span / 2;
  const rise = half * Math.tan((24 * Math.PI) / 180);
  const ang = Math.atan2(rise, half);
  const plane = half / Math.cos(ang);
  const cx = fp.x + fp.width / 2, cz = fp.y + fp.height / 2;
  const T = 0.35;
  const mk = (sign: 1 | -1) => {
    const off = (sign * half) / 2;
    const pos: [number, number, number] = alongX ? [cx, y + rise / 2, cz + off] : [cx + off, y + rise / 2, cz];
    const rot: [number, number, number] = alongX ? [sign * ang, 0, 0] : [0, 0, -sign * ang];
    const size: [number, number, number] = alongX ? [L, T, plane] : [plane, T, L];
    return (
      <mesh key={sign} position={pos} rotation={rot} castShadow receiveShadow>
        <boxGeometry args={size} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
    );
  };
  // gable-end fill: a stack of thin boxes approximating the triangle (keeps the roof closed without extra geometry code)
  const fill: JSX.Element[] = [];
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const frac = (i + 0.5) / steps, h = rise / steps, w = span * (1 - frac) - O;
    if (w <= 0.2) continue;
    const yy = y + frac * rise - h / 2 + 0.2;
    for (const end of [-1, 1]) {
      const pos: [number, number, number] = alongX ? [cx + (end * (fp.width / 2)), yy, cz] : [cx, yy, cz + (end * (fp.height / 2))];
      const size: [number, number, number] = alongX ? [0.5, h, w] : [w, h, 0.5];
      fill.push(<Box key={`g${i}${end}`} pos={pos} size={size} color="#efe7da" />);
    }
  }
  return <group>{mk(1)}{mk(-1)}{fill}</group>;
}

const FURN_COLOR: Record<string, string> = {
  sofa: '#6b7280', 'tv-unit': '#1f2937', 'coffee-table': '#92400e', bed: '#a78bfa', wardrobe: '#78350f', desk: '#92400e', bookshelf: '#78350f',
  counter: '#9ca3af', sink: '#d1d5db', stove: '#374151', fridge: '#e5e7eb', wc: '#f3f4f6', 'wash-basin': '#f3f4f6', shower: '#bfdbfe',
  'dining-table': '#92400e', car: '#475569', altar: '#d4a017', shelf: '#a8a29e', 'washing-machine': '#e5e7eb', 'wash-sink': '#d1d5db',
};
const FURN_H: Record<string, number> = {
  sofa: 2.5, 'tv-unit': 2, 'coffee-table': 1.4, bed: 1.8, wardrobe: 7, desk: 2.5, bookshelf: 6, counter: 3, sink: 3.1, stove: 3.1, fridge: 6,
  wc: 1.4, 'wash-basin': 2.8, shower: 0.2, 'dining-table': 2.5, car: 4.5, altar: 3, shelf: 6, 'washing-machine': 3, 'wash-sink': 3,
};

function Furniture3D({ item, y0 }: { item: FurnitureItem; y0: number }) {
  if (item.type === 'steps') {
    const vertical = item.height >= item.width;
    const n = 10, len = vertical ? item.height : item.width;
    return (
      <group>
        {Array.from({ length: n }, (_, i) => {
          const h = ((i + 1) / n) * (H - 1);
          const cl = (len / n);
          const off = -len / 2 + cl * i + cl / 2;
          const cx = item.x + item.width / 2 + (vertical ? 0 : off), cz = item.y + item.height / 2 + (vertical ? off : 0);
          return <Box key={i} pos={[cx, y0 + h / 2, cz]} size={vertical ? [item.width, h, cl] : [cl, h, item.height]} color="#d6d3d1" />;
        })}
      </group>
    );
  }
  const h = FURN_H[item.type] ?? 2;
  return <Box pos={[item.x + item.width / 2, y0 + h / 2, item.y + item.height / 2]} size={[item.width, h, item.height]} color={FURN_COLOR[item.type] ?? '#9ca3af'} roughness={0.6} />;
}

function RoomFloors({ plan, y0, showLabels }: { plan: FloorPlanData; y0: number; showLabels: boolean }) {
  return (
    <group>
      {plan.rooms.map(r => (
        <group key={r.id}>
          <Box pos={[r.x + r.width / 2, y0 + 0.05, r.y + r.height / 2]} size={[r.width, 0.1, r.height]} color={r.openToSky ? '#86a873' : r.type === 'parking' ? '#a8a29e' : r.type === 'bathroom' || r.type === 'kitchen' ? '#cbd5e1' : '#d4c5a9'} roughness={0.9} />
          {showLabels && r.type !== 'corridor' && (
            <Text position={[r.x + r.width / 2, y0 + 0.15, r.y + r.height / 2]} rotation={[-Math.PI / 2, 0, 0]} fontSize={Math.min(1.3, r.width / 6)} color="#44403c" anchorX="center" anchorY="middle">
              {r.name}
            </Text>
          )}
        </group>
      ))}
    </group>
  );
}

function Boundary({ plan }: { plan: FloorPlanData }) {
  const L = plan.plotLength, W = plan.plotWidth;
  const road = plan.frontWall ?? 'south';
  const col = '#a8a29e';
  const gate = 10;
  const side = (key: string, x1: number, z1: number, x2: number, z2: number, isRoad: boolean) => {
    const horiz = Math.abs(z2 - z1) < 1e-9;
    const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    if (!isRoad) return <Box key={key} pos={[cx, 2.5, cz]} size={horiz ? [len, 5, 0.5] : [0.5, 5, len]} color={col} roughness={0.9} />;
    const seg = (len - gate) / 2;
    const o = (len - seg) / 2 + gate / 2;
    return (
      <group key={key}>
        <Box pos={horiz ? [cx - o, 2.5, cz] : [cx, 2.5, cz - o]} size={horiz ? [seg, 5, 0.5] : [0.5, 5, seg]} color={col} roughness={0.9} />
        <Box pos={horiz ? [cx + o, 2.5, cz] : [cx, 2.5, cz + o]} size={horiz ? [seg, 5, 0.5] : [0.5, 5, seg]} color={col} roughness={0.9} />
        <Box pos={[cx, 5.2, cz]} size={horiz ? [gate + 1, 0.3, 0.6] : [0.6, 0.3, gate + 1]} color="#5a4a3a" metalness={0.3} />
      </group>
    );
  };
  return (
    <group>
      {side('n', 0, 0, L, 0, road === 'north')}
      {side('s', 0, W, L, W, road === 'south')}
      {side('w', 0, 0, 0, W, road === 'west')}
      {side('e', L, 0, L, W, road === 'east')}
    </group>
  );
}

function Path({ plan }: { plan: FloorPlanData }) {
  const d = plan.doors.find(x => x.kind === 'main');
  const room = d && plan.rooms.find(r => r.id === d.roomId);
  if (!d || !room) return null;
  const g = openingGeom(room, d.wall, d.position, 3.5);
  const L = plan.plotLength, W = plan.plotWidth;
  const road = plan.frontWall ?? 'south';
  // straight path from the main door outward to the road-side boundary, then along it to the gate
  const out: [number, number] = d.wall === 'north' ? [0, -1] : d.wall === 'south' ? [0, 1] : d.wall === 'east' ? [1, 0] : [-1, 0];
  const edgeX = out[0] === 0 ? g.cx : out[0] > 0 ? L : 0;
  const edgeZ = out[1] === 0 ? g.cy : out[1] > 0 ? W : 0;
  const lenX = Math.abs(edgeX - g.cx), lenZ = Math.abs(edgeZ - g.cy);
  const gx = road === 'north' || road === 'south' ? L / 2 : road === 'east' ? L : 0;
  const gz = road === 'north' || road === 'south' ? (road === 'south' ? W : 0) : W / 2;
  return (
    <group>
      {(lenX > 0.2 || lenZ > 0.2) && <Box pos={[(edgeX + g.cx) / 2, 0.03, (edgeZ + g.cy) / 2]} size={[Math.max(4, lenX), 0.06, Math.max(4, lenZ)]} color="#d4c5a9" roughness={0.9} />}
      <Box pos={[(gx + edgeX) / 2, 0.025, (gz + edgeZ) / 2]} size={[Math.max(4, Math.abs(gx - edgeX)), 0.05, Math.max(4, Math.abs(gz - edgeZ))]} color="#9ca3af" roughness={0.95} />
    </group>
  );
}

/** Type-specific look (carried over from the previous viewer): palette + front-elevation accents. */
function typeStyle(houseType: string) {
  const type = houseType.toLowerCase();
  const isVilla = type.includes('villa') || type.includes('4 bhk') || type.includes('luxury');
  const isTraditional = type.includes('traditional') || type.includes('heritage');
  const isCompact = type.includes('1 bhk') || type.includes('2 bhk') || type.includes('compact') || type.includes('small');
  const isRental = type.includes('rental') || type.includes('investment');
  const isContemporary = type.includes('3 bhk') || type.includes('contemporary') || type.includes('modern');
  const isKerala = type.includes('kerala');
  const isFarm = type.includes('farm');
  const isCourtyard = type.includes('courtyard');
  const isLuxury = type.includes('luxury');
  const pitched = isKerala || isFarm;
  const hip = isTraditional || (type.includes('villa') && !type.includes('luxury'));
  const roofColor = isKerala ? '#9a3b1e' : isFarm ? '#6b4f3a' : isTraditional ? '#b45f3c' : (type.includes('villa') && !type.includes('luxury')) ? '#b45309' : isVilla ? '#262a2e' : isRental ? '#374151' : isCompact ? '#5b6470' : '#3e4247';
  const accentColor = isTraditional ? '#c9a96e' : isVilla ? '#d4c5a9' : isContemporary ? '#b9c0c7' : isRental ? '#d7dce2' : isCompact ? '#e1d7c8' : '#d1d1d1';
  const trimColor = isTraditional ? '#6f3f20' : isVilla ? '#f0e6d4' : isRental ? '#9ca3af' : isCompact ? '#6b7280' : '#e5ded3';
  return { isVilla, isTraditional, isRental, isContemporary, isKerala, isFarm, isCourtyard, isLuxury, pitched, hip, roofColor, accentColor, trimColor };
}

/**
 * Hip roof (four sloping planes) for Traditional and Villa buildings, built from explicit triangles so the planes meet exactly.
 * The ridge runs along the longer side of the top-floor footprint. Same rule as the generated views (utils/render/houseViews.ts).
 */
function HipRoof({ plan, y, color }: { plan: FloorPlanData; y: number; color: string }) {
  const fp = plan.footprint;
  if (!fp) return null;
  const O = 0.45;
  const x0 = fp.x - O, x1 = fp.x + fp.width + O, z0 = fp.y - O, z1 = fp.y + fp.height + O;
  const alongX = fp.width >= fp.height;
  const half = (alongX ? z1 - z0 : x1 - x0) / 2;
  const rise = half * Math.tan((22 * Math.PI) / 180);
  const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, yr = y + rise;
  const tri: number[][] = alongX
    ? [
        [x0, y, z0, x0 + half, yr, zm, x0, y, z1],                                   // west hip
        [x1, y, z1, x1 - half, yr, zm, x1, y, z0],                                   // east hip
        [x0, y, z0, x1, y, z0, x1 - half, yr, zm], [x0, y, z0, x1 - half, yr, zm, x0 + half, yr, zm],   // north slope
        [x0, y, z1, x0 + half, yr, zm, x1 - half, yr, zm], [x0, y, z1, x1 - half, yr, zm, x1, y, z1],   // south slope
      ]
    : [
        [x0, y, z0, xm, yr, z0 + half, x1, y, z0],                                   // north hip
        [x1, y, z1, xm, yr, z1 - half, x0, y, z1],                                   // south hip
        [x0, y, z1, x0, y, z0, xm, yr, z0 + half], [x0, y, z1, xm, yr, z0 + half, xm, yr, z1 - half],   // west slope
        [x1, y, z0, x1, y, z1, xm, yr, z1 - half], [x1, y, z0, xm, yr, z1 - half, xm, yr, z0 + half],   // east slope
      ];
  const positions = new Float32Array(tri.flat());
  return (
    <mesh castShadow receiveShadow>
      <bufferGeometry onUpdate={(self: { computeVertexNormals: () => void }) => self.computeVertexNormals()}>
        <bufferAttribute attach="attributes-position" array={positions} count={positions.length / 3} itemSize={3} />
      </bufferGeometry>
      <meshStandardMaterial color={color} roughness={0.85} side={2} />
    </mesh>
  );
}

/** A few trees in the garden, placed outside the permitted building area (never on the house). */
function Trees({ plan }: { plan: FloorPlanData }) {
  const bx = plan.buildableX ?? 0, by = plan.buildableY ?? 0, bw = plan.buildableWidth ?? plan.plotLength, bh = plan.buildableHeight ?? plan.plotWidth;
  const spots: [number, number, number][] = [
    [Math.max(1.5, bx / 2), by + bh * 0.25, 1.1], [Math.max(1.5, bx / 2), by + bh * 0.75, 0.9],
    [plan.plotLength - Math.max(1.5, (plan.plotLength - bx - bw) / 2), by + bh * 0.5, 1.0],
  ];
  return (
    <group>
      {spots.filter(([x, z]) => x > 0.5 && x < plan.plotLength - 0.5 && z > 0.5 && z < plan.plotWidth - 0.5).map(([x, z, s], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 2.2 * s, 0]} castShadow><cylinderGeometry args={[0.18 * s, 0.25 * s, 4.4 * s, 8]} /><meshStandardMaterial color="#6b4f3a" roughness={1} /></mesh>
          <mesh position={[0, 5.4 * s, 0]} castShadow><sphereGeometry args={[2.2 * s, 12, 10]} /><meshStandardMaterial color="#4d7c3a" roughness={1} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** Accent boxes on the REAL front face of the footprint (road side), skipping the door and windows. */
function FrontAccents({ plan, houseType }: { plan: FloorPlanData; houseType: string }) {
  const fp = plan.footprint;
  const front = (plan.frontWall ?? 'south') as Side;
  if (!fp) return null;
  const st = typeStyle(houseType);
  const alongX = front === 'south' || front === 'north';
  const L = alongX ? fp.width : fp.height;
  const lo0 = alongX ? fp.x : fp.y;
  const faceC = front === 'south' ? fp.y + fp.height : front === 'north' ? fp.y : front === 'east' ? fp.x + fp.width : fp.x;
  const normal = front === 'south' || front === 'east' ? 1 : -1;
  // occupied intervals along the front face (world coordinates along the face)
  const taken: [number, number][] = [];
  const byId = new Map(plan.rooms.map(r => [r.id, r] as const));
  for (const d of plan.doors) {
    const r = byId.get(d.roomId); if (!r || d.wall !== front) continue;
    const g = openingGeom(r, d.wall, d.position, doorWidth(d)); taken.push([g.lo - 0.4, g.hi + 0.4]);
  }
  for (const w of plan.windows) {
    const r = byId.get(w.roomId); if (!r || w.wall !== front) continue;
    const g = openingGeom(r, w.wall, w.position, w.width); taken.push([g.lo - 0.3, g.hi + 0.3]);
  }
  const accent = (key: string, t: number, along: number, y: number, h: number, th: number, color: string) => {
    const c = lo0 + L * t;
    if (taken.some(([a, b]) => c - along / 2 < b && c + along / 2 > a)) return null;
    const off = normal * (th / 2 + 0.375);
    const pos: [number, number, number] = alongX ? [c, y, faceC + off] : [faceC + off, y, c];
    const size: [number, number, number] = alongX ? [along, h, th] : [th, h, along];
    return <Box key={key} pos={pos} size={size} color={color} roughness={0.65} />;
  };
  return (
    <group>
      {st.isVilla && accent('v1', 0.5, Math.min(9, L * 0.34), 5.3, 8.8, 0.28, st.trimColor)}
      {st.isTraditional && accent('t1', 0.5, Math.min(12, L * 0.48), 7.1, 0.45, 0.35, st.trimColor)}
      {st.isTraditional && accent('t2', 0.5, Math.min(10, L * 0.4), 2.2, 0.35, 0.3, st.accentColor)}
      {st.isContemporary && accent('c1', 0.78, Math.min(5, L * 0.18), 5.2, 8.4, 0.35, st.accentColor)}
      {st.isContemporary && accent('c2', 0.24, Math.min(8, L * 0.3), 8.8, 0.35, 0.35, st.trimColor)}
      {st.isLuxury && accent('l1', 0.3, 1.2, 4.8, 9.6, 0.9, st.trimColor)}
      {st.isLuxury && accent('l2', 0.7, 1.2, 4.8, 9.6, 0.9, st.trimColor)}
      {st.isLuxury && accent('l3', 0.5, Math.min(14, L * 0.5), 9.7, 0.5, 1.2, st.accentColor)}
      {st.isKerala && [0.12, 0.3, 0.5, 0.7, 0.88].map((t, i) => accent(`k${i}`, t, 0.7, 4.5, 9, 0.7, '#7a4a2b'))}
      {st.isKerala && accent('kb', 0.5, Math.min(L * 0.9, 30), 9.6, 0.5, 0.8, '#7a4a2b')}
      {st.isFarm && [0.2, 0.5, 0.8].map((t, i) => accent(`f${i}`, t, 0.6, 4.2, 8.4, 0.6, '#8b6b4a'))}
      {st.isRental && accent('r1', 0.18, Math.min(3.5, L * 0.12), 5.2, 8.4, 0.3, st.trimColor)}
      {st.isRental && accent('r2', 0.82, Math.min(3.5, L * 0.12), 5.2, 8.4, 0.3, st.trimColor)}
    </group>
  );
}

function ExteriorBuilding({ floorPlans, style, houseType }: { floorPlans: FloorPlanData[]; style: StylePreferences; houseType: string }) {
  const g = floorPlans[0];
  const wallColor = style.wallColor || '#e8e8e8';
  const ts = typeStyle(houseType);
  const top = floorPlans[floorPlans.length - 1];
  return (
    <group>
      <mesh position={[g.plotLength / 2, -0.05, g.plotWidth / 2]} receiveShadow>
        <boxGeometry args={[g.plotLength, 0.1, g.plotWidth]} />
        <meshStandardMaterial color="#86efac" roughness={1} />
      </mesh>
      <Boundary plan={g} />
      <Path plan={g} />
      <Trees plan={g} />
      {floorPlans.map((plan, f) => (
        <group key={f}>
          <RoomFloors plan={plan} y0={f * H} showLabels={false} />
          <Walls plan={plan} y0={f * H} color={wallColor} innerColor="#f5f5f4" />
          {f === 0 && <MainDoorLeaf plan={plan} y0={0} />}
          {f === 0 && <FrontAccents plan={plan} houseType={houseType} />}
          {/* roof / terrace slab of this floor (upper floors stand on it) */}
          {ts.pitched && f === floorPlans.length - 1
            ? <PitchedRoof plan={plan} y={(f + 1) * H + 0.1} color={ts.roofColor} />
            : ts.hip && f === floorPlans.length - 1
              ? <><Slab plan={plan} y={(f + 1) * H + SLAB / 2 - 0.05} color="#d6d3d1" /><HipRoof plan={plan} y={(f + 1) * H + SLAB} color={ts.roofColor} /></>
              : <Slab plan={plan} y={(f + 1) * H + SLAB / 2 - 0.05} color={ts.roofColor} />}
          {plan.furniture.filter(i => i.type === 'car').map(i => <Furniture3D key={i.id} item={i} y0={f * H} />)}
        </group>
      ))}
      {/* parapet on the topmost roof */}
      {top.footprint && !ts.pitched && !ts.hip && (() => {
        const fp = top.footprint, y = floorPlans.length * H + SLAB;
        const t = 0.5;
        return (
          <group>
            <Box pos={[fp.x + fp.width / 2, y + PARAPET / 2, fp.y]} size={[fp.width + 0.9, PARAPET, t]} color={wallColor} />
            <Box pos={[fp.x + fp.width / 2, y + PARAPET / 2, fp.y + fp.height]} size={[fp.width + 0.9, PARAPET, t]} color={wallColor} />
            <Box pos={[fp.x, y + PARAPET / 2, fp.y + fp.height / 2]} size={[t, PARAPET, fp.height]} color={wallColor} />
            <Box pos={[fp.x + fp.width, y + PARAPET / 2, fp.y + fp.height / 2]} size={[t, PARAPET, fp.height]} color={wallColor} />
          </group>
        );
      })()}
    </group>
  );
}

function InteriorScene({ plan, style }: { plan: FloorPlanData; style: StylePreferences }) {
  const f = plan.floor ?? 0;
  return (
    <group>
      <mesh position={[plan.plotLength / 2, -0.05, plan.plotWidth / 2]} receiveShadow>
        <boxGeometry args={[plan.plotLength, 0.1, plan.plotWidth]} />
        <meshStandardMaterial color="#e7e5e4" roughness={1} />
      </mesh>
      <RoomFloors plan={plan} y0={0} showLabels />
      <Walls plan={plan} y0={0} color={style.wallColor || '#e8e8e8'} innerColor={style.wallColor || '#e8e8e8'} />
      {plan.furniture.map(item => <Furniture3D key={item.id} item={item} y0={0} />)}
      <MainDoorLeaf plan={plan} y0={0} />
      {f >= 0 && null}
    </group>
  );
}

function CameraController({ view, target, maxDim, road }: { view: string; target: [number, number, number]; maxDim: number; road?: string }) {
  const { camera } = useThree();
  useEffect(() => {
    // only the camera moves; the model stays the same (see utils/render/cameraViews.ts)
    const pose = cameraPose(view, target, maxDim, road);
    camera.position.set(...pose.position);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
  }, [view, target, maxDim, road, camera]);
  return null;
}

export default function Viewer3D({ floorPlans, currentFloor, style, mode, houseType, cameraView = 'perspective', showGrid = true, interactive = true }: Props) {
  const plan = floorPlans[currentFloor] || floorPlans[0];
  const totalFloors = floorPlans.length;
  const plotL = plan?.plotLength ?? 0, plotW = plan?.plotWidth ?? 0;
  const maxDim = Math.max(plotL, plotW);
  const buildingHeight = H * totalFloors;
  const target = useMemo<[number, number, number]>(
    () => [plotL / 2, mode === 'exterior' ? buildingHeight * 0.35 : H * 0.5, plotW / 2],
    [plotL, plotW, mode, buildingHeight],
  );
  if (!plan) return <div className="flex items-center justify-center h-96 text-stone-500">No floor plan data available.</div>;

  return (
    <Canvas shadows camera={{ position: [maxDim * 1.5, maxDim * 0.8, maxDim * 1.5], fov: 50 }} className="bg-gradient-to-b from-sky-100 to-stone-100">
      <ambientLight intensity={0.65} />
      <directionalLight position={[maxDim, maxDim, maxDim]} intensity={0.8} castShadow />
      <directionalLight position={[-maxDim, maxDim * 0.5, -maxDim]} intensity={0.25} />
      <hemisphereLight args={['#bfe3ff', '#e7e5e4', 0.3]} />

      {mode === 'exterior'
        ? <ExteriorBuilding floorPlans={floorPlans} style={style} houseType={houseType} />
        : <InteriorScene plan={plan} style={style} />}

      {showGrid && (
        <Grid position={[plotL / 2, 0, plotW / 2]} args={[plotL + 30, plotW + 30]} cellSize={5} cellColor="#d6d3d1" sectionSize={20} sectionColor="#a8a29e" fadeDistance={maxDim * 3} />
      )}

      <CameraController view={cameraView} target={target} maxDim={maxDim} road={plan.frontWall} />
      {interactive && (
        <OrbitControls target={target} minDistance={5} maxDistance={maxDim * 3} maxPolarAngle={mode === 'exterior' ? Math.PI / 2.05 : Math.PI / 1.8} enablePan enableZoom enableRotate />
      )}
    </Canvas>
  );
}
