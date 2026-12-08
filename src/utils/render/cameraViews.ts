/**
 * Camera poses for the 3D viewer. Every view is the SAME model seen from a different camera position: only the camera moves,
 * on a sphere/ring around the model's target. "Front" is the facade that faces the road (plan.frontWall), exactly like the
 * generated views (utils/render/houseViews.ts) and the 2D plan, so the road side is correct for every road direction.
 *
 * Plan -> world mapping used by Viewer3D: plan x -> world X (east), plan y -> world Z (south), so south = +Z, north = -Z.
 */
export type Side = 'north' | 'south' | 'east' | 'west';
export type CameraViewId = 'perspective' | 'front' | 'rear' | 'left' | 'right' | 'top' | 'reset';

export const CAMERA_VIEWS: { id: CameraViewId; label: string }[] = [
  { id: 'perspective', label: 'Perspective' },
  { id: 'front', label: 'Front' },
  { id: 'rear', label: 'Rear' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'top', label: 'Top' },
];

/** Accepts the older ids ('back', 'isometric') used by earlier versions of the page. */
export function normalizeCameraView(view: string): CameraViewId {
  switch (view) {
    case 'back': return 'rear';
    case 'isometric': return 'perspective';
    case 'perspective': case 'front': case 'rear': case 'left': case 'right': case 'top': case 'reset': return view;
    default: return 'perspective';
  }
}

const OUT: Record<Side, [number, number]> = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };

export function normalizeSide(road: string | undefined | null): Side {
  const r = (road || 'south').toLowerCase();
  return r === 'north' || r === 'east' || r === 'west' ? r : 'south';
}

/** Horizontal unit vector (x, z) pointing from the model towards the camera for each side-view, given the road side. */
export function horizontalDirection(view: 'front' | 'rear' | 'left' | 'right', road: Side): [number, number] {
  const [fx, fz] = OUT[road];            // towards the road = towards the front camera
  switch (view) {
    case 'front': return [fx, fz];
    case 'rear': return [-fx, -fz];
    // Standing at the front and looking at the house, the viewer's right is (fz, -fx): road south -> east, road east -> north.
    case 'right': return [fz, -fx];
    case 'left': return [-fz, fx];
  }
}

export interface CameraPose { position: [number, number, number]; target: [number, number, number] }

export function cameraPose(viewId: string, target: [number, number, number], maxDim: number, roadDirection?: string | null): CameraPose {
  const view = normalizeCameraView(viewId);
  const road = normalizeSide(roadDirection);
  const dist = Math.max(1, maxDim) * 1.5;
  const [tx, ty, tz] = target;
  if (view === 'front' || view === 'rear' || view === 'left' || view === 'right') {
    const [dx, dz] = horizontalDirection(view, road);
    return { position: [tx + dx * dist, ty, tz + dz * dist], target };
  }
  const [fx, fz] = OUT[road];
  if (view === 'top') return { position: [tx + fx * 0.01, ty + dist * 1.2, tz + fz * 0.01], target };   // road ends up at the bottom of the screen
  // perspective / reset: three-quarter view from the front-right corner, raised
  const [rx, rz] = horizontalDirection('right', road);
  const k = dist * 0.7;
  return { position: [tx + (fx + rx) * k, ty + dist * (view === 'reset' ? 0.6 : 0.5), tz + (fz + rz) * k], target };
}
