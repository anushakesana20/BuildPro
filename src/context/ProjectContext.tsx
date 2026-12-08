import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project, PlotDetails, ProjectRequirements, StylePreferences, FloorPlanData } from '@/types';
import { calculateBuildableArea, calculateBuiltUpArea, validateBuilding } from '@/utils/floorPlanEngine';
import { startGeneration, type GenerationHandle } from '@/utils/floorplan/generationClient';
import type { GenerationProgress } from '@/utils/floorplan/generationProtocol';
import { builtUpAreaFromPlans } from '@/utils/floorplan/quantities';
import { planSignature } from '@/utils/floorplan/signature';
import { useAuth } from '@/context/AuthContext';
import type { GenerationWarning } from '@/utils/floorPlanEngine';

interface GeneratePlansParams {
  plot?: PlotDetails;
  requirements?: ProjectRequirements;
  houseType?: string;
  floors?: number;
}

export interface GenerateOutcome { ok: boolean; message?: string }
export interface LoadOutcome { restored: boolean; notice?: string }

interface ProjectContextValue {
  project: Project | null;
  plot: PlotDetails;
  requirements: ProjectRequirements;
  stylePrefs: StylePreferences;
  floorPlans: FloorPlanData[];
  generationFailed: boolean;
  generationWarnings: GenerationWarning[];
  /** True while a plan is being generated (generation runs after the UI has painted a loading state). */
  isGenerating: boolean;
  /** Latest stage reported by the generator (null when idle). */
  generationProgress: GenerationProgress | null;
  /** Stops the running generation (the background worker is terminated). */
  cancelGeneration: () => void;
  /** True when plans exist and were generated from exactly the current inputs. */
  plansUpToDate: boolean;
  /** Message explaining why a reopened project's plan was regenerated instead of restored. */
  loadNotice: string | null;
  currentFloor: number;
  houseType: string;
  setPlot: (p: PlotDetails) => void;
  setRequirements: (r: ProjectRequirements) => void;
  setStylePrefs: (s: StylePreferences) => void;
  setHouseType: (ht: string) => void;
  setProjectName: (name: string) => void;
  generatePlans: (params?: GeneratePlansParams) => Promise<GenerateOutcome>;
  updateFloorPlan: (floor: number, data: FloorPlanData) => void;
  setCurrentFloor: (f: number) => void;
  loadProject: (p: Project) => Promise<LoadOutcome>;
  /** Call after a successful save so later saves update the same project instead of creating a new one. */
  markSaved: (id: string) => void;
  resetProject: () => void;
}

export const defaultPlot: PlotDetails = {
  length_ft: 40,
  width_ft: 60,
  floors: 2,
  roadDirection: 'South',
  plotFacing: 'East',
  location: '',
  frontSetback: 5,
  rearSetback: 3,
  leftSetback: 3,
  rightSetback: 3,
  unit: 'ft',
};

export const defaultRequirements: ProjectRequirements = {
  bedrooms: 3,
  bathrooms: 3,
  vastu: false,
  rooms: [
    { type: 'living', label: 'Living Room', selected: true },
    { type: 'dining', label: 'Dining Room', selected: true },
    { type: 'kitchen', label: 'Kitchen', selected: true },
    { type: 'parking', label: 'Parking', selected: true },
    { type: 'utility', label: 'Utility', selected: false },
    { type: 'pooja', label: 'Pooja Room', selected: false },
    { type: 'study', label: 'Study Room', selected: false },
    { type: 'store', label: 'Store Room', selected: false },
    { type: 'balcony', label: 'Balcony', selected: false },
    { type: 'family', label: 'Family Room', selected: false },
    { type: 'guest', label: 'Guest Room', selected: false },
  ],
};

const defaultStyle: StylePreferences = {
  exteriorStyle: 'modern',
  wallFinish: 'paint',
  roofStyle: 'flat',
  windowStyle: 'standard',
  wallColor: '#e8e8e8',
};

const ProjectContext = createContext<ProjectContextValue | undefined>(undefined);

const tick = () => new Promise<void>(r => setTimeout(r, 25));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const draftKey = (uid: string) => `buildpro:draft:v2:${uid}`;

interface Draft {
  plot: PlotDetails; requirements: ProjectRequirements; houseType: string; stylePrefs: StylePreferences;
  projectName: string; projectId?: string; floorPlans: FloorPlanData[];
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [plot, setPlotState] = useState<PlotDetails>(defaultPlot);
  const [requirements, setRequirementsState] = useState<ProjectRequirements>(defaultRequirements);
  const [stylePrefs, setStylePrefsState] = useState<StylePreferences>(defaultStyle);
  const [houseType, setHouseTypeState] = useState<string>('3 BHK');
  const [projectName, setProjectNameState] = useState<string>('Untitled Project');
  const [floorPlans, setFloorPlans] = useState<FloorPlanData[]>([]);
  const [generationFailed, setGenerationFailed] = useState(false);
  const [generationWarnings, setGenerationWarnings] = useState<GenerationWarning[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);
  const generationHandle = useRef<GenerationHandle | null>(null);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [currentFloor, setCurrentFloor] = useState(0);
  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const genCounter = useRef(0);

  /** Drop every derived artefact; used whenever an input that the plan depends on changes. */
  const invalidatePlans = () => {
    genCounter.current++;               // any answer from a generation still in flight is now stale ...
    generationHandle.current?.cancel(); // ... and the work itself is stopped, so it cannot occupy the generator or resurface later
    generationHandle.current = null;
    setFloorPlans([]);
    setGenerationFailed(false);
    setGenerationWarnings([]);
    setIsGenerating(false);
    setLoadNotice(null);
    setCurrentFloor(0);
  };

  const setPlot = (p: PlotDetails) => {
    if (same(p, plot)) return;
    // unit is only a display preference: it must not discard a valid plan
    const onlyUnit = same({ ...p, unit: undefined }, { ...plot, unit: undefined });
    setPlotState(p);
    if (!onlyUnit) invalidatePlans();
  };
  const setRequirements = (r: ProjectRequirements) => {
    if (same(r, requirements)) return;
    setRequirementsState(r);
    invalidatePlans();
  };
  const setHouseType = (ht: string) => {
    if (ht === houseType) return;
    setHouseTypeState(ht);
    invalidatePlans();
  };
  const setStylePrefs = (s: StylePreferences) => setStylePrefsState(s);
  const setProjectName = (name: string) => setProjectNameState(name);

  const runGeneration = async (
    effPlot: PlotDetails, effReqs: ProjectRequirements, effType: string, effFloors: number,
  ): Promise<GenerateOutcome> => {
    const ticket = ++genCounter.current;
    generationHandle.current?.cancel();    // a newer request always replaces an older one
    setIsGenerating(true);
    setGenerationFailed(false);
    setGenerationProgress(null);
    setLoadNotice(null);
    await tick();                       // let the loading state paint before generation starts
    if (ticket !== genCounter.current) return { ok: false, message: 'Superseded by a newer request.' };
    try {
      const handle = startGeneration(
        { plot: effPlot, requirements: effReqs, houseType: effType, totalFloors: effFloors },
        { onProgress: p => { if (ticket === genCounter.current) setGenerationProgress(p); } },
      );
      generationHandle.current = handle;
      const outcome = await handle.promise;
      if (outcome.kind === 'cancelled') return { ok: false, message: 'Generation was cancelled.' };
      if (ticket !== genCounter.current) return { ok: false, message: 'Superseded by a newer request.' };
      const result = outcome.result;
      if (!result.plans) {
        setFloorPlans([]);
        setGenerationFailed(true);
        setGenerationWarnings(result.warnings);
        return { ok: false, message: result.warnings[0]?.message };
      }
      const sig = planSignature({ ...effPlot, floors: effFloors }, effReqs, effType);
      setFloorPlans(result.plans.map(p => ({ ...p, inputSignature: sig, floorCount: result.plans!.length })));
      setGenerationWarnings(result.warnings);
      setCurrentFloor(0);
      return { ok: true };
    } catch (e) {
      if (ticket !== genCounter.current) return { ok: false };
      const msg = e instanceof Error ? e.message : String(e);
      setFloorPlans([]);
      setGenerationFailed(true);
      setGenerationWarnings([{ message: `Floor plan generation failed unexpectedly: ${msg}`, suggestions: ['Try again, or adjust the plot or room selections.'] }]);
      return { ok: false, message: msg };
    } finally {
      if (ticket === genCounter.current) { setIsGenerating(false); setGenerationProgress(null); }
    }
  };

  const cancelGeneration = () => {
    genCounter.current++;               // any answer that still arrives is now stale
    generationHandle.current?.cancel();
    generationHandle.current = null;
    setIsGenerating(false);
    setGenerationProgress(null);
  };

  const generatePlans = (params?: GeneratePlansParams) => {
    const effPlot = params?.plot ?? plot;
    const effReqs = params?.requirements ?? requirements;
    const effType = params?.houseType ?? houseType;
    const effFloors = params?.floors ?? effPlot.floors;
    return runGeneration(effPlot, effReqs, effType, effFloors);
  };

  const updateFloorPlan = (floor: number, data: FloorPlanData) => {
    setFloorPlans(prev => prev.map((fp, i) => (i === floor ? { ...data, inputSignature: fp.inputSignature, floorCount: fp.floorCount } : fp)));
  };

  const loadProject = async (p: Project): Promise<LoadOutcome> => {
    const pd = p.requirements?.plotDetails ?? {};
    const projectPlot: PlotDetails = {
      ...defaultPlot, ...pd,
      length_ft: p.plot_length_ft, width_ft: p.plot_width_ft, floors: p.floors,
    };
    const projectReqs: ProjectRequirements = (() => {
      const { plotDetails: _ignored, ...rest } = p.requirements ?? defaultRequirements;
      void _ignored;
      return rest as ProjectRequirements;
    })();
    genCounter.current++;
    setPlotState(projectPlot);
    setRequirementsState(projectReqs);
    setHouseTypeState(p.house_type);
    setProjectNameState(p.name);
    setProjectId(p.id);
    if (p.style_preferences) setStylePrefsState(p.style_preferences);
    setCurrentFloor(0);
    setGenerationFailed(false);
    setLoadNotice(null);

    const sig = planSignature(projectPlot, projectReqs, p.house_type);
    const saved = (p.floor_plans ?? []).slice().sort((a, b) => (a.floor_number ?? 0) - (b.floor_number ?? 0)).map(fp => fp.layout_data);
    const trustworthy =
      saved.length === p.floors && saved.every(d => d.version === 2 && d.inputSignature === sig) &&
      validateBuilding(saved, projectReqs, p.house_type).valid;
    if (trustworthy) {
      setFloorPlans(saved);
      setGenerationWarnings([]);
      return { restored: true };
    }
    const reason = saved.length === 0
      ? 'This project had no saved floor plan, so one was generated from its saved inputs.'
      : 'The saved floor plan was created by an older version or no longer matches the saved inputs, so it was regenerated from them.';
    const out = await runGeneration(projectPlot, projectReqs, p.house_type, p.floors);
    setLoadNotice(reason);
    return { restored: false, notice: out.ok ? reason : `${reason} Generation failed: ${out.message ?? 'see warnings'}` };
  };

  const resetProject = () => {
    genCounter.current++;
    setPlotState(defaultPlot);
    setRequirementsState(defaultRequirements);
    setStylePrefsState(defaultStyle);
    setHouseTypeState('3 BHK');
    setProjectNameState('Untitled Project');
    setFloorPlans([]);
    setGenerationFailed(false);
    setGenerationWarnings([]);
    setIsGenerating(false);
    setLoadNotice(null);
    setCurrentFloor(0);
    setProjectId(undefined);
    if (user) { try { localStorage.removeItem(draftKey(user.id)); } catch { /* ignore */ } }
  };

  // ---- survive a page refresh: restore the user's in-progress work -----------------------
  const hydratedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!user) {
      if (hydratedFor.current) { hydratedFor.current = null; resetProject(); }   // signed out
      return;
    }
    if (hydratedFor.current === user.id) return;
    hydratedFor.current = user.id;
    try {
      const raw = localStorage.getItem(draftKey(user.id));
      if (!raw) return;
      const d = JSON.parse(raw) as Draft;
      if (!d?.plot || !d?.requirements) return;
      setPlotState({ ...defaultPlot, ...d.plot });
      setRequirementsState(d.requirements);
      setHouseTypeState(d.houseType);
      setStylePrefsState(d.stylePrefs ?? defaultStyle);
      setProjectNameState(d.projectName ?? 'Untitled Project');
      setProjectId(d.projectId);
      const sig = planSignature({ ...defaultPlot, ...d.plot }, d.requirements, d.houseType);
      const plans = (d.floorPlans ?? []).filter(fp => fp.version === 2 && fp.inputSignature === sig);
      if (plans.length && plans.length === d.floorPlans.length && plans.length === d.plot.floors) setFloorPlans(plans);
    } catch { /* a corrupt draft is ignored */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user || hydratedFor.current !== user.id) return;
    try {
      const d: Draft = { plot, requirements, houseType, stylePrefs, projectName, projectId, floorPlans };
      localStorage.setItem(draftKey(user.id), JSON.stringify(d));
    } catch { /* storage full or unavailable: persistence is best-effort */ }
  }, [user, plot, requirements, houseType, stylePrefs, projectName, projectId, floorPlans]);

  const buildableArea = calculateBuildableArea(plot);
  const currentSig = planSignature(plot, requirements, houseType);
  const plansUpToDate = floorPlans.length > 0 && floorPlans.length === plot.floors && floorPlans.every(p => p.inputSignature === currentSig);
  // Real gross area from the generated geometry; before a plan exists this is only a rough estimate.
  const builtUpArea = builtUpAreaFromPlans(floorPlans) ?? calculateBuiltUpArea(plot, plot.floors);

  const project: Project = {
    id: projectId,
    name: projectName,
    plot_length_ft: plot.length_ft,
    plot_width_ft: plot.width_ft,
    plot_area_sqft: plot.length_ft * plot.width_ft,
    buildable_area_sqft: buildableArea,
    floors: plot.floors,
    house_type: houseType,
    builtup_area_sqft: builtUpArea,
    requirements: {
      ...requirements,
      plotDetails: {
        roadDirection: plot.roadDirection, plotFacing: plot.plotFacing, location: plot.location,
        frontSetback: plot.frontSetback, rearSetback: plot.rearSetback, leftSetback: plot.leftSetback, rightSetback: plot.rightSetback,
        unit: plot.unit ?? 'ft',
      },
    },
    vastu_enabled: requirements.vastu,
    style_preferences: stylePrefs,
    status: 'planning',
  };

  return (
    <ProjectContext.Provider value={{
      project, plot, requirements, stylePrefs, floorPlans, generationFailed, generationWarnings, isGenerating, generationProgress, cancelGeneration, plansUpToDate, loadNotice,
      currentFloor, houseType,
      setPlot, setRequirements, setStylePrefs, setHouseType, setProjectName,
      generatePlans, updateFloorPlan, setCurrentFloor, loadProject, markSaved: setProjectId, resetProject,
    }}>
      {children}
    </ProjectContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
