/**
 * Architectural style of each building type for the generated views. It mirrors the features the 3D viewer builds
 * (Viewer3D.tsx): roof shape, colours, portico/veranda columns. Pure data, no rendering.
 */
export type RoofKind = 'flat' | 'gable' | 'hip';

export interface StyleSpec {
  id: string;
  roof: RoofKind;
  wall: string;
  trim: string;
  roofColor: string;
  accent: string;
  /** Columns on the front facade: count and height (ft). 0 = none. */
  frontColumns: number;
  columnColor: string;
  /** Wide deck/beam above the columns (veranda or portico roof). */
  frontBeam: boolean;
  /** Large glazing (modern / luxury / contemporary). */
  bigGlass: boolean;
  /** Flat roofs: parapet height in ft. */
  parapet: number;
}

const base: StyleSpec = {
  id: 'default', roof: 'flat', wall: '#e9e4da', trim: '#7c6f64', roofColor: '#9ca3af', accent: '#b45309',
  frontColumns: 0, columnColor: '#d6d3d1', frontBeam: false, bigGlass: false, parapet: 1.5,
};

export function styleSpecFor(houseType: string): StyleSpec {
  const t = (houseType || '').toLowerCase();
  if (t.includes('courtyard')) return { ...base, id: 'courtyard', wall: '#f1e4cf', trim: '#8a5a2b', roofColor: '#b0714a', accent: '#166534', parapet: 1.2 };
  if (t.includes('kerala')) return { ...base, id: 'kerala', roof: 'gable', wall: '#f3ead6', trim: '#7a4a2b', roofColor: '#9a3b1e', accent: '#7a4a2b', frontColumns: 5, columnColor: '#7a4a2b', frontBeam: true };
  if (t.includes('farm')) return { ...base, id: 'farmhouse', roof: 'gable', wall: '#e8dcc6', trim: '#6b4f3a', roofColor: '#6b4f3a', accent: '#8b6b4a', frontColumns: 3, columnColor: '#8b6b4a', frontBeam: true };
  if (t.includes('luxury')) return { ...base, id: 'luxury', wall: '#f4f1ea', trim: '#a8a29e', roofColor: '#78716c', accent: '#a16207', frontColumns: 2, columnColor: '#fafaf9', frontBeam: true, bigGlass: true, parapet: 2 };
  if (t.includes('villa')) return { ...base, id: 'villa', roof: 'hip', wall: '#efe6d8', trim: '#92400e', roofColor: '#b45309', accent: '#92400e' };
  if (t.includes('traditional')) return { ...base, id: 'traditional', roof: 'hip', wall: '#f0e0c0', trim: '#7c2d12', roofColor: '#b45f3c', accent: '#7c2d12', frontColumns: 2, columnColor: '#e7d3a8', frontBeam: true };
  if (t.includes('contemporary')) return { ...base, id: 'contemporary', wall: '#e5e7eb', trim: '#334155', roofColor: '#475569', accent: '#0f766e', bigGlass: true, parapet: 2 };
  if (t.includes('duplex')) return { ...base, id: 'duplex', wall: '#e7e5e4', trim: '#57534e', roofColor: '#78716c', accent: '#b45309', parapet: 1.8 };
  if (t.includes('compact')) return { ...base, id: 'compact', wall: '#ecebe4', trim: '#78716c', roofColor: '#a8a29e', accent: '#0369a1', parapet: 1 };
  if (t.includes('modern')) return { ...base, id: 'modern', wall: '#f5f5f4', trim: '#1c1917', roofColor: '#57534e', accent: '#0f172a', bigGlass: true, parapet: 2.2 };
  return base;
}
