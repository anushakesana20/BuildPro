export interface PlotDetails {
  length_ft: number;
  width_ft: number;
  floors: number;
  roadDirection: string;
  plotFacing: string;
  location: string;
  frontSetback: number;
  rearSetback: number;
  leftSetback: number;
  rightSetback: number;
  /** Unit the user prefers for entering dimensions. Geometry is always stored in feet. */
  unit?: 'ft' | 'm';
}

export interface RoomRequirement {
  type: string;
  label: string;
  selected: boolean;
  preferredWidth?: number;
  preferredLength?: number;
}

export interface ProjectRequirements {
  bedrooms: number;
  bathrooms: number;
  rooms: RoomRequirement[];
  vastu: boolean;
  /** Persisted alongside the requirements so a reopened project restores the exact plot inputs. */
  plotDetails?: Partial<PlotDetails>;
}

/**
 * COORDINATE SYSTEM (floor plan version 2)
 * ----------------------------------------
 * All geometry stored in FloorPlanData (rooms, doors, windows, furniture,
 * walls, footprint, stairRect) is expressed in PLOT coordinates, in feet:
 *   origin = north-west corner of the plot, +x = east, +y = south,
 *   north is "up" on screen (northAngle = 0).
 * `buildable*` describes the permitted building rectangle (plot minus setbacks)
 * in the same plot coordinates. Conversions between plot, buildable-local and
 * road-aligned solver coordinates live ONLY in utils/floorplan/frame.ts.
 * Legacy (version-less) plans stored room geometry relative to the buildable
 * origin and are regenerated on load.
 */
export interface Room {
  id: string;
  name: string;
  type: string;
  floor: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  zone?: string;
  /** Open-to-sky space (central courtyard): no roof slab, drawn as a garden court, not counted as a room. */
  openToSky?: boolean;
}

export interface Door {
  id: string;
  /** Room that owns the wall the door is cut into. */
  roomId: string;
  wall: 'north' | 'south' | 'east' | 'west';
  /** Fraction (0..1) along the owning room's wall, measured from its west/north end. */
  position: number;
  swing: 'in-left' | 'in-right' | 'out-left' | 'out-right';
  kind?: 'main' | 'internal' | 'parking' | 'balcony' | 'opening';
  /** Clear opening width in feet. */
  width?: number;
  /** Room on the other side of the door, or 'outside'. */
  connectsTo?: string;
  /** Room the door leaf swings into. */
  opensInto?: string;
  /** Which end of the opening carries the hinge: the west/north end ('start') or the east/south end ('end'). */
  hinge?: 'start' | 'end';
}

export interface Window {
  id: string;
  roomId: string;
  wall: 'north' | 'south' | 'east' | 'west';
  position: number;
  width: number;
  sill?: number;
  height?: number;
}

export interface Wall {
  id: string;
  /** Axis-aligned centre line in plot coordinates. */
  x1: number; y1: number; x2: number; y2: number;
  thickness: number;
  kind: 'exterior' | 'interior' | 'railing';
}

export interface PlanRect { x: number; y: number; width: number; height: number }

export interface PlanMetrics {
  /** Gross floor area of this floor (sum of room rectangles, incl. circulation/stair/balcony). */
  grossArea: number;
  /** Area of the rectangle enclosing this floor's rooms. */
  footprintArea: number;
  roomAreaExCirculation: number;
  circulationArea: number;
  exteriorWallLength: number;
  interiorWallLength: number;
  /** Fraction of the footprint taken by rooms (1 = no wasted space). */
  efficiency: number;
  coverageOfBuildable: number;
  /** Area of open-to-sky courtyard on this floor (not roofed, not counted in gross area). */
  openToSkyArea?: number;
  score: number;
}

export interface FurnitureItem {
  id: string;
  roomId: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloorPlanData {
  rooms: Room[];
  doors: Door[];
  windows: Window[];
  furniture: FurnitureItem[];
  plotLength: number;
  plotWidth: number;
  buildableX: number;
  buildableY: number;
  buildableWidth: number;
  buildableHeight: number;
  northAngle: number;
  roadDirection?: string;
  /** 2 = plot-coordinate geometry produced by the constraint-based engine. */
  version?: number;
  floor?: number;
  /** Rectangle enclosing the rooms of this floor (plot coordinates). */
  footprint?: PlanRect;
  /** Plot side that faces the road. */
  frontWall?: 'north' | 'south' | 'east' | 'west';
  walls?: Wall[];
  stairRect?: PlanRect;
  metrics?: PlanMetrics;
  /** Items the generator could not place (e.g. furniture that does not fit). */
  notes?: string[];
  /** Signature of the inputs this plan was generated from (see utils/floorplan/signature.ts). */
  inputSignature?: string;
  /** Number of floors in the building this plan belongs to. */
  floorCount?: number;
}

export interface FloorPlan {
  id?: string;
  project_id?: string;
  floor_number: number;
  layout_data: FloorPlanData;
}

export interface Project {
  id?: string;
  name: string;
  plot_length_ft: number;
  plot_width_ft: number;
  plot_area_sqft: number;
  buildable_area_sqft: number;
  floors: number;
  house_type: string;
  builtup_area_sqft: number;
  requirements: ProjectRequirements;
  vastu_enabled: boolean;
  style_preferences: StylePreferences;
  status: string;
  created_at?: string;
  updated_at?: string;
  floor_plans?: FloorPlan[];
  cost_estimate?: CostEstimate;
}

export interface StylePreferences {
  exteriorStyle: string;
  wallFinish: string;
  roofStyle: string;
  windowStyle: string;
  wallColor: string;
}

/** Where a rate used in an estimate came from. Government schedule rates, admin-recorded market rates and BuildPro planning defaults are never mixed up. */
export interface RateInfo {
  kind: 'government_reference' | 'market_verified' | 'planning_default';
  source: string;
  unit: string;
  location: string;
  effectiveDate: string | null;
  /** id/code of the row in materials / gov_reference_rates */
  ref: string;
}

export interface MaterialItem {
  name: string;
  unit: string;
  quantity: number;
  /** null when no usable stored rate exists: the cost is then unknown (never a made-up number) */
  rate: number | null;
  cost: number | null;
  rateInfo?: RateInfo;
  rateProblem?: string;
}

export interface LabourItem {
  name: string;
  category: string;
  days: number;
  workers: number;
  rate: number | null;
  cost: number | null;
  rateInfo?: RateInfo;
  rateProblem?: string;
}

export interface CostEstimate {
  id?: string;
  project_id?: string;
  material_cost: number;
  labour_cost: number;
  other_cost: number;
  total_cost: number;
  material_breakdown: MaterialItem[];
  labour_breakdown: LabourItem[];
}

export interface LabourWorker {
  id?: string;
  name: string;
  category: string;
  trade?: string;
  location: string;
  experience: number;
  rating: number;
  contact: string;
  is_demo: boolean;
  profile_photo?: string;
  completed_jobs?: number;
  availability?: string;
  description?: string;
  verification_status?: string;
}

export interface HouseType {
  id: string;
  name: string;
  description: string;
  image: string;
  bedrooms: number;
  floors: number;
  minPlotSize: string;
  approxArea: string;
  features: string[];
}

// ---- backend entities (see supabase/migrations) -------------------------------------------------------------------
export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  city: string | null;
  role: 'user' | 'admin';
  created_at?: string;
  updated_at?: string;
}

/** A row of the `materials` table: an editable planning rate, NOT a live market quote unless is_market_verified is true. */
export interface MaterialRate {
  id: string;
  name: string;
  category: string;
  unit: string;
  current_rate: number;
  location: string;
  rate_source: string;
  is_market_verified: boolean;
  rate_updated_at: string;
  is_active: boolean;
  updated_at?: string;
}

/** A row of the `labour_public` view. `contact` is only present for admin-verified, non-demo records. */
export interface LabourPublic {
  id: string;
  name: string;
  category: string;
  trade: string | null;
  location: string;
  experience: number;
  rating: number;
  completed_jobs: number;
  availability: 'Available' | 'Busy' | 'Unavailable' | string;
  description: string;
  profile_photo: string | null;
  is_demo: boolean;
  verification_status: 'sample' | 'verified' | string;
  is_verified: boolean;
  contact: string | null;
  verified_at: string | null;
}

export interface ProjectUpdate { id: string; project_id: string; kind: string; message: string; metadata: Record<string, unknown>; created_at: string }

export interface PlatformStats {
  users: number; admins: number; projects_total: number; projects_last_30_days: number;
  projects_by_status: Record<string, number>; estimates_total: number; materials_active: number; materials_market_verified: number;
  labour_by_status: Record<string, number>; contact_messages_new: number; generated_at: string;
}

/** Response of the predict-cost Edge Function. `is_ml_prediction` is false for the temporary heuristic. */
export interface CostPrediction {
  estimated_material_cost: number;
  estimated_labour_cost: number;
  estimated_other_cost: number;
  estimated_total_cost: number;
  source: 'ml-random-forest' | 'temporary-heuristic';
  is_ml_prediction: boolean;
  model_version: string;
  model_name?: string;
  breakdown_method?: string;
  note: string;
  ml_unavailable_reason?: string | null;
  metadata: Record<string, unknown>;
  request_id?: string;
  generated_at?: string;
}

/**
 * A government SCHEDULE rate from the A.P. Common Schedule of Rates (row of `gov_reference_rates`).
 * It is NOT a live market price, NOT a daily market benchmark and NOT a supplier quotation.
 */
export interface GovReferenceRate {
  id: string;
  kind: 'material' | 'labour';
  code: string;
  serial: string | null;
  name: string;
  category: string;
  unit: string;
  /** null when the document gives no figure to use (sand: the district DLSC rate applies) */
  rate: number | null;
  /** the rate as printed when it is not a plain number, e.g. "0 + 128 (...)" */
  rate_text: string | null;
  rate_year: string;
  effective_from: string | null;
  price_basis: 'sor_basic_rate' | 'govt_fixed' | 'district_dlsc' | 'dated_may_2025';
  price_basis_date: string | null;
  source_document: string;
  source_file: string;
  source_section: string | null;
  pdf_page: number;
  notes: string[];
}

/** Private worker messaging (see supabase/migrations/20261123000001_worker_messaging.sql). */
export type MessageStatus = 'submitted' | 'delivered' | 'read';
export interface WorkerConversation {
  conversation_id: string;
  my_role: 'customer' | 'worker';
  other_name: string;
  labour_id: string;
  trade: string | null;
  last_message: string | null;
  last_message_at: string;
  last_sender_is_me: boolean | null;
  unread_count: number;
}
export interface WorkerMessage { id: string; conversation_id: string; sender_id: string; recipient_id: string; body: string; status: MessageStatus; created_at: string; delivered_at: string | null; read_at: string | null }
