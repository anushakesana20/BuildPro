import { useRef, useState } from 'react';
import type { FloorPlanData, Room, FurnitureItem, Door } from '@/types';
import { wallPieces } from '@/utils/floorplan/wallPieces';
import { openingGeom, doorWidth } from '@/utils/floorplan/openings';

/**
 * 2D renderer. ALL geometry comes from the plan (plot coordinates, feet):
 * rooms, walls (with door/window gaps), doors + swings, windows and furniture.
 * Nothing is positioned here independently, and no coordinate conversion is
 * needed: plan coordinates == plot coordinates.
 */
interface Props {
  data: FloorPlanData;
  selectedRoomId?: string | null;
  onSelectRoom?: (id: string | null) => void;
  editable?: boolean;
  /** Absolute plot coordinates (feet) of the requested new top-left corner. The parent validates it. */
  onRoomMove?: (roomId: string, x: number, y: number) => void;
  onRoomResize?: (roomId: string, width: number, height: number) => void;
  showFurniture?: boolean;
  /** Display unit for dimension labels. Geometry is always in feet. */
  unit?: 'ft' | 'm';
  /** Footprint of the floor below, drawn faintly for orientation. */
  belowFootprint?: { x: number; y: number; width: number; height: number } | null;
}

const feet = (v: number) => {
  const whole = Math.floor(v + 1e-9);
  const inch = Math.round((v - whole) * 12);
  return inch === 0 ? `${whole}'` : inch === 12 ? `${whole + 1}'` : `${whole}'-${inch}"`;
};

const ROOM_FILL: Record<string, string> = {
  living: '#eff6ff', dining: '#fffbeb', kitchen: '#fef2f2', bedroom: '#f0fdf4', bathroom: '#ecfeff', pooja: '#fefce8',
  study: '#f5f3ff', store: '#fafaf9', utility: '#f5f5f7', parking: '#f5f5f4', family: '#ecfdf5', guest: '#f7fee7',
  balcony: '#f0fdfa', staircase: '#f5f5f4', corridor: '#fafaf9',
};

function nearestWall(item: FurnitureItem, room: Room): 'north' | 'south' | 'east' | 'west' {
  const d = {
    north: item.y - room.y, south: room.y + room.height - (item.y + item.height),
    west: item.x - room.x, east: room.x + room.width - (item.x + item.width),
  };
  return (Object.entries(d).sort((a, b) => a[1] - b[1])[0][0]) as 'north';
}

export default function FloorPlanCanvas({
  data, selectedRoomId, onSelectRoom, editable, onRoomMove, onRoomResize, showFurniture = true, belowFootprint, unit = 'ft',
}: Props) {
  const ft = (v: number) => (unit === 'm' ? `${(v * 0.3048).toFixed(2)} m` : feet(v));
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [drag, setDrag] = useState<{ id: string; gx: number; gy: number } | null>(null);
  const [resize, setResize] = useState<{ id: string } | null>(null);

  const padding = 56;
  const maxDim = Math.max(data.plotLength, data.plotWidth);
  const scale = (maxDim > 100 ? 8 : maxDim > 60 ? 12 : 16) * zoom;
  const totalWidth = data.plotLength * scale + padding * 2;
  const totalHeight = data.plotWidth * scale + padding * 2;
  const X = (ft_: number) => padding + ft_ * scale + pan.x;
  const Y = (ft_: number) => padding + ft_ * scale + pan.y;

  /** screen -> plot feet, correct under any viewBox scaling */
  const toPlot = (e: React.MouseEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: (p.x - padding - pan.x) / scale, y: (p.y - padding - pan.y) / scale };
  };

  const onDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && (e.target as Element).getAttribute('data-bg') === '1')) setIsPanning(true);
  };
  const onMove = (e: React.MouseEvent) => {
    if (isPanning) { setPan(p => ({ x: p.x + e.movementX, y: p.y + e.movementY })); return; }
    if (!svgRef.current) return;
    if (drag && onRoomMove) { const p = toPlot(e); onRoomMove(drag.id, p.x - drag.gx, p.y - drag.gy); }
    if (resize && onRoomResize) {
      const room = data.rooms.find(r => r.id === resize.id);
      if (room) { const p = toPlot(e); onRoomResize(resize.id, p.x - room.x, p.y - room.y); }
    }
  };
  const onUp = () => { setIsPanning(false); setDrag(null); setResize(null); };

  const startDrag = (e: React.MouseEvent, room: Room) => {
    e.stopPropagation();
    onSelectRoom?.(room.id);
    if (!editable) return;
    const p = toPlot(e);
    setDrag({ id: room.id, gx: p.x - room.x, gy: p.y - room.y });
  };

  const pieces = wallPieces(data);
  const fp = data.footprint;
  const mainDoor = data.doors.find(d => d.kind === 'main');
  const road = data.frontWall ?? 'south';

  const renderDoor = (d: Door) => {
    const room = data.rooms.find(r => r.id === d.roomId);
    if (!room) return null;
    const w = doorWidth(d);
    const g = openingGeom(room, d.wall, d.position, w);
    if (d.kind === 'opening') return null;
    const horiz = g.axis === 'x';
    const hingeAtStart = d.hinge !== 'end';
    // direction the leaf swings (+1 = towards +y / +x)
    const ownerOnPositive = d.wall === 'north' || d.wall === 'west'; // owner room lies on the + side of the wall line
    const intoOwner = d.opensInto === d.roomId || d.opensInto === undefined;
    const dir = intoOwner === ownerOnPositive ? 1 : -1;
    const hingeAlong = hingeAtStart ? g.lo : g.hi;
    const freeAlong = hingeAtStart ? g.hi : g.lo;
    const hx = horiz ? hingeAlong : g.cx, hy = horiz ? g.cy : hingeAlong;
    const cx_ = horiz ? freeAlong : g.cx, cy_ = horiz ? g.cy : freeAlong; // closed position of the free end
    const tx = horiz ? hingeAlong : g.cx + dir * w, ty = horiz ? g.cy + dir * w : hingeAlong; // open leaf tip
    const P = (x: number, y: number) => `${X(x)} ${Y(y)}`;
    const cross = (cx_ - hx) * (ty - hy) - (cy_ - hy) * (tx - hx);
    return (
      <g key={d.id}>
        <path d={`M ${P(cx_, cy_)} A ${w * scale} ${w * scale} 0 0 ${cross > 0 ? 1 : 0} ${P(tx, ty)}`} fill="none" stroke="#b45309" strokeWidth="0.8" strokeDasharray="2 1.5" opacity="0.8" />
        <line x1={X(hx)} y1={Y(hy)} x2={X(tx)} y2={Y(ty)} stroke="#92400e" strokeWidth="1.6" />
      </g>
    );
  };

  const renderFurniture = (f: FurnitureItem) => {
    const room = data.rooms.find(r => r.id === f.roomId);
    if (!room) return null;
    const x = X(f.x), y = Y(f.y), w = f.width * scale, h = f.height * scale;
    const st = '#78716c', fill = '#fafaf9';
    const base = <rect x={x} y={y} width={w} height={h} fill={fill} stroke={st} strokeWidth="0.8" rx="1.5" />;
    switch (f.type) {
      case 'steps': {
        const vertical = f.height >= f.width; // treads run across the short side
        const n = Math.max(8, Math.round((vertical ? f.height : f.width) / 0.85));
        const lines = [];
        for (let i = 1; i < n; i++) {
          lines.push(vertical
            ? <line key={i} x1={x} x2={x + w} y1={y + (h / n) * i} y2={y + (h / n) * i} stroke={st} strokeWidth="0.5" />
            : <line key={i} y1={y} y2={y + h} x1={x + (w / n) * i} x2={x + (w / n) * i} stroke={st} strokeWidth="0.5" />);
        }
        // Direction of ascent: away from the side where the stair is entered (its door), along the long axis.
        const door = data.doors.find(d => d.roomId === f.roomId || d.connectsTo === f.roomId);
        const owner = door && data.rooms.find(r => r.id === door.roomId);
        let sign = 1;
        if (door && owner) {
          const g = openingGeom(owner, door.wall, door.position, doorWidth(door));
          const cxF = f.x + f.width / 2, cyF = f.y + f.height / 2;
          sign = vertical ? (g.cy < cyF ? 1 : -1) : (g.cx < cxF ? 1 : -1);
        }
        const fi = data.floor ?? 0, total = data.floorCount ?? 1;
        const up = fi < total - 1, down = fi > 0;
        const label = up && down ? 'UP / DN' : up ? 'UP' : 'DN';
        const dirSign = up ? sign : -sign;       // on the top floor the arrow points the way DOWN
        const a = 10;
        const mx = x + w / 2, my = y + h / 2;
        const len = (vertical ? h : w) * 0.32;
        const tipX = vertical ? mx : mx + dirSign * len, tipY = vertical ? my + dirSign * len : my;
        const tailX = vertical ? mx : mx - dirSign * len, tailY = vertical ? my - dirSign * len : my;
        const hx = vertical ? [tipX - a / 2, tipX + a / 2] : [tipX - dirSign * a, tipX - dirSign * a];
        const hy = vertical ? [tipY - dirSign * a, tipY - dirSign * a] : [tipY - a / 2, tipY + a / 2];
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} fill="#fff" stroke={st} strokeWidth="0.8" />{lines}
          <line x1={tailX} y1={tailY} x2={tipX} y2={tipY} stroke="#1c1917" strokeWidth="1.4" />
          <path d={`M ${tipX} ${tipY} L ${hx[0]} ${hy[0]} L ${hx[1]} ${hy[1]} Z`} fill="#1c1917" />
          <text x={mx + (vertical ? 9 : 0)} y={my + (vertical ? 0 : 11)} textAnchor="middle" fontSize={Math.max(6, scale * 0.5)} fill="#1c1917" stroke="#fff" strokeWidth="2.5" paintOrder="stroke" fontWeight="700">{label}</text></g>;
      }
      case 'bed': {
        const head = nearestWall(f, room);
        const hh = head === 'north' ? { x, y, w, h: h * 0.2 } : head === 'south' ? { x, y: y + h * 0.8, w, h: h * 0.2 } : head === 'west' ? { x, y, w: w * 0.2, h } : { x: x + w * 0.8, y, w: w * 0.2, h };
        return <g key={f.id} pointerEvents="none">{base}<rect x={hh.x} y={hh.y} width={hh.w} height={hh.h} fill="#fff" stroke={st} strokeWidth="0.6" /></g>;
      }
      case 'wardrobe': case 'bookshelf': case 'shelf': case 'fridge':
        return <g key={f.id} pointerEvents="none">{base}<line x1={x} y1={y} x2={x + w} y2={y + h} stroke={st} strokeWidth="0.4" /></g>;
      case 'dining-table': {
        const horiz = f.width >= f.height;
        const off = scale * 0.45, r = scale * 0.4;
        const chairs = [0.25, 0.75].flatMap(k => horiz
          ? [{ cx: x + w * k, cy: y - off }, { cx: x + w * k, cy: y + h + off }]
          : [{ cx: x - off, cy: y + h * k }, { cx: x + w + off, cy: y + h * k }]);
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.25} fill={fill} stroke={st} strokeWidth="0.8" />
          {chairs.map((c, i) => <circle key={i} cx={c.cx} cy={c.cy} r={r} fill="#fff" stroke={st} strokeWidth="0.5" />)}</g>;
      }
      case 'sofa':
        return <g key={f.id} pointerEvents="none">{base}<rect x={x + 1} y={y + 1} width={w - 2} height={h - 2} rx="3" fill="none" stroke={st} strokeWidth="0.5" /></g>;
      case 'wc':
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h * 0.3} fill="#fff" stroke={st} strokeWidth="0.6" /><ellipse cx={x + w / 2} cy={y + h * 0.65} rx={w * 0.42} ry={h * 0.33} fill="#fff" stroke={st} strokeWidth="0.7" /></g>;
      case 'wash-basin': case 'wash-sink': case 'sink':
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} fill="#fff" stroke={st} strokeWidth="0.6" rx="2" /><ellipse cx={x + w / 2} cy={y + h / 2} rx={w * 0.3} ry={h * 0.28} fill="#e0f2fe" stroke={st} strokeWidth="0.5" /></g>;
      case 'shower':
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} fill="#ecfeff" stroke={st} strokeWidth="0.7" /><line x1={x} y1={y} x2={x + w} y2={y + h} stroke={st} strokeWidth="0.4" /><line x1={x + w} y1={y} x2={x} y2={y + h} stroke={st} strokeWidth="0.4" /></g>;
      case 'stove':
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} fill="#fff" stroke={st} strokeWidth="0.6" />{[0.28, 0.72].flatMap(a => [0.3, 0.7].map(b => <circle key={`${a}${b}`} cx={x + w * a} cy={y + h * b} r={Math.min(w, h) * 0.14} fill="none" stroke={st} strokeWidth="0.5" />))}</g>;
      case 'car':
        return <g key={f.id} pointerEvents="none"><rect x={x} y={y} width={w} height={h} rx={scale * 1.2} fill="#e7e5e4" stroke={st} strokeWidth="0.9" /><rect x={x + w * 0.12} y={y + h * 0.18} width={w * 0.76} height={h * 0.2} rx="3" fill="#fff" stroke={st} strokeWidth="0.5" /><rect x={x + w * 0.12} y={y + h * 0.62} width={w * 0.76} height={h * 0.16} rx="3" fill="#fff" stroke={st} strokeWidth="0.5" /></g>;
      default: return <g key={f.id} pointerEvents="none">{base}</g>;
    }
  };

  const selected = data.rooms.find(r => r.id === selectedRoomId);
  const dimLine = (x1: number, y1: number, x2: number, y2: number, label: string, off: number, horizontal: boolean) => (
    <g>
      <line x1={X(x1)} y1={Y(y1)} x2={X(x2)} y2={Y(y2)} stroke="#78716c" strokeWidth="0.7" />
      <line x1={X(x1) - (horizontal ? 0 : 4)} y1={Y(y1) - (horizontal ? 4 : 0)} x2={X(x1) + (horizontal ? 0 : 4)} y2={Y(y1) + (horizontal ? 4 : 0)} stroke="#78716c" strokeWidth="0.7" />
      <line x1={X(x2) - (horizontal ? 0 : 4)} y1={Y(y2) - (horizontal ? 4 : 0)} x2={X(x2) + (horizontal ? 0 : 4)} y2={Y(y2) + (horizontal ? 4 : 0)} stroke="#78716c" strokeWidth="0.7" />
      <text x={(X(x1) + X(x2)) / 2} y={(Y(y1) + Y(y2)) / 2 + (horizontal ? -4 : 0)} textAnchor="middle" fontSize="10" fill="#44403c" fontWeight="700"
        transform={horizontal ? undefined : `rotate(-90 ${(X(x1) + X(x2)) / 2 - 4} ${(Y(y1) + Y(y2)) / 2})`}
        dx={horizontal ? 0 : -4}>{label}</text>
      <title>{off}</title>
    </g>
  );

  return (
    <div className="relative bg-stone-50 rounded-lg border border-stone-200 overflow-hidden">
      <div className="absolute top-3 right-3 z-10 flex gap-2 bg-white rounded-lg shadow-sm border border-stone-200 p-1">
        <button onClick={() => setZoom(z => Math.min(3, z * 1.2))} className="w-8 h-8 flex items-center justify-center text-stone-600 hover:bg-stone-100 rounded font-medium">+</button>
        <button onClick={() => setZoom(z => Math.max(0.3, z * 0.8))} className="w-8 h-8 flex items-center justify-center text-stone-600 hover:bg-stone-100 rounded font-medium">−</button>
        <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="px-2 h-8 text-xs text-stone-600 hover:bg-stone-100 rounded">Reset</button>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${totalWidth} ${totalHeight}`}
        className="w-full h-[640px] select-none"
        style={{ cursor: isPanning ? 'grabbing' : 'grab' }}
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
        onWheel={e => { setZoom(z => Math.max(0.3, Math.min(3, z * (e.deltaY > 0 ? 0.92 : 1.08)))); }}
      >
        <defs>
          <pattern id="grid" width={scale * 5} height={scale * 5} patternUnits="userSpaceOnUse">
            <path d={`M ${scale * 5} 0 L 0 0 0 ${scale * 5}`} fill="none" stroke="#ece9e6" strokeWidth="0.6" />
          </pattern>
        </defs>

        {/* background (pan target) */}
        <rect data-bg="1" x={0} y={0} width={totalWidth} height={totalHeight} fill="transparent" />

        {/* plot */}
        <rect x={X(0)} y={Y(0)} width={data.plotLength * scale} height={data.plotWidth * scale} fill="url(#grid)" />
        <rect x={X(0)} y={Y(0)} width={data.plotLength * scale} height={data.plotWidth * scale} fill="none" stroke="#78716c" strokeWidth="2" strokeDasharray="8 4" />
        {/* permitted building area (plot minus setbacks) */}
        <rect x={X(data.buildableX)} y={Y(data.buildableY)} width={data.buildableWidth * scale} height={data.buildableHeight * scale}
          fill="rgba(254,243,199,0.18)" stroke="#d97706" strokeWidth="1" strokeDasharray="4 3" />
        <text x={X(data.buildableX) + 4} y={Y(data.buildableY) + 11} fontSize="9" fill="#b45309">Permitted building area</text>

        {/* road on the correct side */}
        {road === 'south' && <g><rect x={X(0)} y={Y(data.plotWidth) + 10} width={data.plotLength * scale} height="18" fill="#a8a29e" opacity="0.55" /><text x={X(data.plotLength / 2)} y={Y(data.plotWidth) + 23} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700" letterSpacing="3">ROAD</text></g>}
        {road === 'north' && <g><rect x={X(0)} y={Y(0) - 28} width={data.plotLength * scale} height="18" fill="#a8a29e" opacity="0.55" /><text x={X(data.plotLength / 2)} y={Y(0) - 15} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700" letterSpacing="3">ROAD</text></g>}
        {road === 'east' && <g><rect x={X(data.plotLength) + 10} y={Y(0)} width="18" height={data.plotWidth * scale} fill="#a8a29e" opacity="0.55" /><text x={X(data.plotLength) + 22} y={Y(data.plotWidth / 2)} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700" letterSpacing="3" transform={`rotate(90 ${X(data.plotLength) + 22} ${Y(data.plotWidth / 2)})`}>ROAD</text></g>}
        {road === 'west' && <g><rect x={X(0) - 28} y={Y(0)} width="18" height={data.plotWidth * scale} fill="#a8a29e" opacity="0.55" /><text x={X(0) - 15} y={Y(data.plotWidth / 2)} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700" letterSpacing="3" transform={`rotate(-90 ${X(0) - 15} ${Y(data.plotWidth / 2)})`}>ROAD</text></g>}

        {/* floor below */}
        {belowFootprint && (
          <rect x={X(belowFootprint.x)} y={Y(belowFootprint.y)} width={belowFootprint.width * scale} height={belowFootprint.height * scale}
            fill="none" stroke="#a8a29e" strokeWidth="1" strokeDasharray="3 3" />
        )}

        {/* room fills */}
        {data.rooms.map(room => (
          <rect key={room.id} x={X(room.x)} y={Y(room.y)} width={room.width * scale} height={room.height * scale}
            fill={room.openToSky ? '#d9efd0' : ROOM_FILL[room.type] ?? '#fafaf9'} stroke={room.id === selectedRoomId ? '#d97706' : 'none'} strokeWidth={room.id === selectedRoomId ? 2.5 : 0}
            onMouseDown={e => startDrag(e, room)} style={{ cursor: editable ? 'move' : 'pointer' }} />
        ))}

        {/* walls (thickness from the plan; gaps cut at doors/windows) */}
        {pieces.map(p => p.solid.map(([a, b], i) => {
          const t = p.wall.thickness;
          const col = p.wall.kind === 'exterior' ? '#1c1917' : p.wall.kind === 'railing' ? '#78716c' : '#44403c';
          return p.axis === 'x'
            ? <rect key={`${p.wall.id}-${i}`} x={X(a)} y={Y(p.c - t / 2)} width={(b - a) * scale} height={t * scale} fill={col} pointerEvents="none" />
            : <rect key={`${p.wall.id}-${i}`} x={X(p.c - t / 2)} y={Y(a)} width={t * scale} height={(b - a) * scale} fill={col} pointerEvents="none" />;
        }))}
        {/* window glazing in the gaps */}
        {pieces.flatMap(p => p.gaps.filter(g => g.kind === 'window').map(g => {
          const t = p.wall.thickness;
          return p.axis === 'x'
            ? <g key={g.id} pointerEvents="none"><rect x={X(g.a)} y={Y(p.c - t / 2)} width={(g.b - g.a) * scale} height={t * scale} fill="#fff" stroke="#1c1917" strokeWidth="0.6" /><line x1={X(g.a)} x2={X(g.b)} y1={Y(p.c)} y2={Y(p.c)} stroke="#2563eb" strokeWidth="1.4" /></g>
            : <g key={g.id} pointerEvents="none"><rect x={X(p.c - t / 2)} y={Y(g.a)} width={t * scale} height={(g.b - g.a) * scale} fill="#fff" stroke="#1c1917" strokeWidth="0.6" /><line y1={Y(g.a)} y2={Y(g.b)} x1={X(p.c)} x2={X(p.c)} stroke="#2563eb" strokeWidth="1.4" /></g>;
        }))}

        {/* furniture */}
        {showFurniture && data.furniture.map(renderFurniture)}

        {/* doors */}
        {data.doors.map(renderDoor)}

        {/* labels */}
        {data.rooms.map(room => {
          if (room.openToSky) {
            const vx = X(room.x + room.width / 2), vy = Y(room.y + room.height / 2);
            return <g key={`${room.id}-l`} pointerEvents="none" textAnchor="middle">
              <text x={vx} y={vy - 2} fontSize="11" fontWeight="700" fill="#166534">COURTYARD (open to sky)</text>
              <text x={vx} y={vy + 11} fontSize="9" fill="#166534">{ft(room.width)} × {ft(room.height)}</text>
            </g>;
          }
          if (room.type === 'corridor') {
            const vx = X(room.x + room.width / 2), vy = Y(room.y + room.height / 2);
            const vertical = room.height > room.width;
            return <text key={`${room.id}-l`} x={vx} y={vy + 3} textAnchor="middle" fontSize="9" fill="#a8a29e" pointerEvents="none"
              transform={vertical ? `rotate(-90 ${vx} ${vy})` : undefined}>PASSAGE {ft(Math.min(room.width, room.height))}</text>;
          }
          if (room.type === 'staircase') return null;
          const cx = X(room.x + room.width / 2), cy = Y(room.y + room.height / 2);
          const fs = Math.max(7.5, Math.min(12, Math.min(room.width, room.height) * scale / 7.5));
          const small = room.width * scale < 70;
          const nm = small ? room.name.replace(' Room', '') : room.name;
          const dm = `${ft(room.width)} × ${ft(room.height)}`;
          const halo = { stroke: '#fffdf8', strokeWidth: 3, strokeLinejoin: 'round' as const };
          if (room.width * room.height < 60) {
            // small rooms (bathrooms, pooja): one compact line so the label does not cover the fixtures
            const short = nm.replace('Bathroom', 'Bath').replace('Pooja Room', 'Pooja');
            const one = `${short} ${dm}`;
            const f1 = Math.max(6.5, Math.min(9, (room.width * scale) / (one.length * 0.62)));
            return (
              <g key={`${room.id}-l`} pointerEvents="none" textAnchor="middle">
                <text x={cx} y={Y(room.y + room.height) - 3} fontSize={f1} fontWeight="700" fill="none" {...halo}>{one}</text>
                <text x={cx} y={Y(room.y + room.height) - 3} fontSize={f1} fontWeight="700" fill="#1c1917">{one}</text>
              </g>
            );
          }
          return (
            <g key={`${room.id}-l`} pointerEvents="none" textAnchor="middle">
              <text x={cx} y={cy - fs * 0.2} fontSize={fs} fontWeight="700" fill="none" {...halo}>{nm}</text>
              <text x={cx} y={cy - fs * 0.2} fontSize={fs} fontWeight="700" fill="#1c1917">{nm}</text>
              <text x={cx} y={cy + fs * 0.95} fontSize={fs * 0.82} fill="none" {...halo}>{dm}</text>
              <text x={cx} y={cy + fs * 0.95} fontSize={fs * 0.82} fill="#57534e">{dm}</text>
            </g>
          );
        })}
        {data.rooms.filter(r => r.type === 'staircase').map(r => (
          <text key={`${r.id}-sl`} x={X(r.x + r.width / 2)} y={Y(r.y) + 11} textAnchor="middle" fontSize="8" fill="#57534e" fontWeight="700" pointerEvents="none">STAIRCASE</text>
        ))}

        {/* resize handle */}
        {editable && selected && selected.type !== 'staircase' && (
          <rect x={X(selected.x + selected.width) - 5} y={Y(selected.y + selected.height) - 5} width="10" height="10" fill="#d97706" stroke="#fff"
            style={{ cursor: 'nwse-resize' }} onMouseDown={e => { e.stopPropagation(); setResize({ id: selected.id }); }} />
        )}

        {/* entrance marker */}
        {mainDoor && (() => {
          const room = data.rooms.find(r => r.id === mainDoor.roomId); if (!room) return null;
          const g = openingGeom(room, mainDoor.wall, mainDoor.position, 3.5);
          const out = mainDoor.wall === 'north' ? [0, -1] : mainDoor.wall === 'south' ? [0, 1] : mainDoor.wall === 'east' ? [1, 0] : [-1, 0];
          const x = X(g.cx) + out[0] * 14, y = Y(g.cy) + out[1] * 14;
          return (<g pointerEvents="none">
            <path d={`M ${X(g.cx) + out[0] * 24} ${Y(g.cy) + out[1] * 24} L ${X(g.cx) + out[0] * 8} ${Y(g.cy) + out[1] * 8}`} stroke="#b45309" strokeWidth="1.5" markerEnd="url(#arr)" />
            <text x={x + out[0] * 14} y={y + out[1] * 14 + (out[1] > 0 ? 8 : out[1] < 0 ? -2 : 3)} textAnchor="middle" fontSize="8" fill="#b45309" fontWeight="700">ENTRY</text>
          </g>);
        })()}
        <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#b45309" /></marker></defs>

        {/* dimensions: plot + building */}
        <g transform="translate(0,-22)">{dimLine(0, 0, data.plotLength, 0, ft(data.plotLength), 0, true)}</g>
        <g transform="translate(-22,0)">{dimLine(0, 0, 0, data.plotWidth, ft(data.plotWidth), 0, false)}</g>
        {fp && (
          <g>
            <g transform={`translate(0,${-8})`}>{dimLine(fp.x, fp.y, fp.x + fp.width, fp.y, ft(fp.width), 0, true)}</g>
            <g transform={`translate(${-8},0)`}>{dimLine(fp.x, fp.y, fp.x, fp.y + fp.height, ft(fp.height), 0, false)}</g>
          </g>
        )}

        {/* north arrow */}
        <g transform={`translate(${X(data.plotLength) + 30}, ${Y(0) + 6})`}>
          <circle r="16" fill="white" stroke="#78716c" strokeWidth="1" />
          <path d="M 0,-10 L -5,5 L 0,2 L 5,5 Z" fill="#dc2626" />
          <text y="14" textAnchor="middle" fontSize="9" fill="#78716c" fontWeight="700">N</text>
        </g>
      </svg>
      <div className="px-3 py-1.5 text-[11px] text-stone-500 border-t border-stone-200 bg-white">
        Preliminary concept plan — dimensions are centre-line; not construction-ready until reviewed by a qualified architect/engineer.
      </div>
    </div>
  );
}
