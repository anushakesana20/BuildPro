# BuildPro floor-plan engine (v2)

> **Preliminary concept plans only.** Output is not construction-ready and not code-approved.
> It must be reviewed by a qualified architect/engineer before use. Room-size standards
> in `catalog.ts` are conventional planning targets, not a statement of any local code.

## Data flow (single source of truth)

```
PlotDetails + Requirements + houseType + floors
        │  utils/floorplan/frame.ts      (setbacks, road side, coordinate frames)
        │  utils/floorplan/program.ts    (exact rooms per floor)
        ▼
  solver.ts  ──►  rooms (solver frame)  ──►  frame.solverToPlot()  ──►  Room[] in PLOT coordinates
        ▼
  openings.ts: deriveGeometry(rooms)  →  walls, doors (+swing), windows, furniture
        ▼
  FloorPlanData (version 2)  ── drives ──►  FloorPlanCanvas (2D)
                                       ├──►  Viewer3D (3D)
                                       └──►  quantities.ts → costEngine (materials, built-up area)
```
Nothing downstream positions anything on its own. 2D and 3D both cut doors/windows
into walls through `wallPieces.ts`.

## Coordinate systems (all feet)
* **Plot frame** (canonical, stored in `FloorPlanData`): origin = plot NW corner, +x east, +y south, north up.
  `plotLength` = E–W (x), `plotWidth` = N–S (y). `buildableX/Y/Width/Height` = plot minus setbacks, same frame.
* **Buildable-local**: plot − (buildable.x, buildable.y). Not stored; helper functions in `frame.ts`.
* **Solver frame**: road aligned. u across the frontage (left→right seen from the road), v inward from the road.
  The front setback is always on the **road side** (`roadDirection`), rear opposite, left/right as seen from the road.
  `frame.solverToPlot / plotToSolver` are the only conversions.
* Walls are centre lines on room boundaries; rooms are centre-line rectangles. The footprint is inset 0.5 ft from the
  buildable edge so outer wall faces never leave the permitted area.

## Algorithm (utils/floorplan/solver.ts)
A floor is a W×H rectangle tiled *exactly* by strips (bands across the frontage); each strip is filled completely by
rooms (optionally two small rooms stacked in one column) or a passage. No wasted interior space by construction.
Deterministic search over: footprint (W,H) → strip structure/passage → room→strip assignment (DFS with necessary-condition
pruning) → strip thickness and room lengths (bounded water-filling to exact sums on a 0.5 ft grid) → room order (hill
climbing). Work is limited by deterministic evaluation/leaf budgets (never wall-clock time).
**Hard constraints** (sizes/aspect, exterior wall for habitable rooms, parking on the road frontage, door-graph reachability,
no walk-through bedrooms, a common bathroom reachable without crossing a bedroom, valid entrance, same staircase rectangle on
every floor, upper floors inside the ground footprint) are enforced; failures are counted and explained to the user.
**Soft objectives**: size vs ideal, proportion, circulation area, adjacency (living–dining, dining–kitchen, bath–bedroom…),
zoning, entrance on the road side, Vastu (if enabled), pooja/stair near entrance for some building types.
Building types change the strategy (size scale, circulation allowance, passage/privacy weights, Vastu weight), not just labels.

Why not OR-Tools CP-SAT? ≤ ~15 rooms/floor, must run synchronously in the browser; CP-SAT has no maintained browser
build and is many MB. This search needs no new runtime dependency.

## Validation (utils/floorplan/validate.ts)
Independent of the solver, works from stored geometry (so it also checks edited/loaded plans): boundary, overlap, size ranges,
exact room counts, circulation, doors on real walls, windows on exterior walls, furniture inside rooms and off door swings,
stair alignment across floors, nested footprints.

## Editing (utils/floorplan/edit.ts)
Moves/resizes snap to 0.5 ft and are rejected if they leave the permitted area, overlap another room, or violate minimum
sizes; accepted edits re-derive walls/doors/windows/furniture. The staircase of a multi-storey house is locked.

## House types are strategies, not templates (`catalog.ts` -> `strategyFor`)
| Type | What changes in the search |
|---|---|
| Compact (1/2 BHK, Compact) | smaller ideal sizes, tiny circulation allowance, strong penalty for dedicated passages |
| Modern (Modern/Contemporary) | open plan: living–dining joined by a wide opening, kitchen serving the dining/living area, larger glazing, slightly larger public rooms |
| Traditional | hall-centric: bonus for rooms opening off the living hall, pooja next to the entrance, higher Vastu weight |
| Duplex | stair placed near the entrance; ground/upper distribution of bedrooms; shared staircase rectangle |
| Villa/Luxury | larger rooms, dedicated passage, stronger bedroom privacy |
| Rental | self-contained efficient floors, stair near the entrance |
| Independent (other BHK) | balanced default |
The user's selections always win: room counts, plot and setbacks are hard constraints for every type.

## Two solving orientations
Single-storey plans are solved both with strips running across the frontage and with strips running front-to-back
(a side passage serving two rows of rooms); the better-scoring layout is kept. This is what makes 3-bedroom houses
fit on 24 ft-wide buildable areas. Multi-storey plans use the across-frontage model; every upper floor is solved
inside the ground footprint with its staircase pinned to the ground-floor stair rectangle.

## Website integration (state, persistence)
* `ProjectContext` generates asynchronously (`isGenerating`), stamps every plan with an input signature
  (`floorplan/signature.ts`), and **drops plans/estimates whenever an input that affects them changes**.
  Pages that depend on a plan (plan, 3D, cost, materials) render `PlanRequired` unless a plan matching the
  current inputs exists.
* `projectPersistence.ts` saves project + plot details (inside `requirements.plotDetails`) + floor plans (+ cost),
  checks every Supabase result, writes new floor-plan rows before removing old ones, and updates one project row
  (`markSaved`) instead of creating duplicates.
* Reopening fetches the saved floor plans; they are restored only if version, signature and validation all match,
  otherwise the plan is regenerated from the saved inputs and a notice is shown.
* An in-progress project survives a page refresh through a per-user localStorage draft.

## Known limits
* Rooms are rectangles; no L-shaped rooms, courtyards or light wells.
* Upper floors are rectangles inside the ground footprint (uncovered ground area is terrace/roof).
* "Rental/Investment" does not generate separate units (only one kitchen etc. may exist, per "exactly the selected rooms").
* Plans for floors > 2 with very few rooms are rejected with an explanation rather than padded.
* Generation is synchronous; large multi-storey programmes take a few seconds.

## Commands
```
npm ci
npm run dev          # run the app
npm run typecheck
npm run build
npm test             # vitest: engine (geometry, constraints, connectivity, frames, editing, consistency),
                     # scenarios A/B/C, and DOM flow tests of the real pages with an in-memory Supabase double
PREVIEW_DIR=/tmp/plans npx vitest run render-preview   # writes SVGs of the real 2D canvas
```

## v3 additions (building types, courtyard, utilisation)
* 10 building types: Modern House, Traditional Indian House, Duplex, Modern Villa, Compact House, Luxury House, Farmhouse,
  Contemporary House, Kerala-Style House, Courtyard House (plus legacy BHK/Rental types). Each maps to its own `Strategy` in `catalog.ts`.
* Courtyard House: the solver's passage strip is widened to 8-12 ft on the ground floor and flagged `openToSky` (not a room, no roof,
  excluded from built-up area and tiles). If it cannot fit, generation falls back without it and shows a warning; rooms never change.
* `utilisationTarget` grows single-storey footprints toward the buildable area, capped by room maximum sizes.
* 3D: Kerala/Farmhouse pitched roofs; Luxury portico; courtyard left unroofed. Veranda/porch are drawn as pillars/roof only, not rooms.
* Tests: `__tests__/buildingTypes.test.ts`. Engine tests were run through an offline vitest shim; run `npm test` for the real suite.

## v4: robust multi-floor generation
* `planDistribution` / `distributionVariants` (program.ts): one source of truth for which room goes on which floor; fills empty floors,
  moves rooms upward only when the ground floor cannot fit; the generator tries alternative splits before giving up.
* Ground floor without living/dining/family uses the stair as entrance lobby; a single bedroom there may have an attached bathroom.
* Footprint candidates are capacity-aware (rooms cannot exceed their max sizes); upper floors try many (width, depth) pairs.
* Small strips try other room orders when the default leaves a room without a door.
* `feasibility.ts`: explains failures with real numbers and classifies impossible / tight / plausible.
* Validator: totals are exact across the building; per floor it only forbids unselected/duplicated rooms and stair-only floors.
* Tests: `__tests__/regression.test.ts` (Cases A and B), `buildingTypes.test.ts`. Known remaining misses: single-floor plans with ~9
  optional rooms and one bathroom on large plots; 30x50 Luxury/Villa many-room multi-floor plans.

## v4: robust multi-floor generation
* `planDistribution` / `distributionVariants` (program.ts): one source of truth for which room goes on which floor; fills empty floors,
  moves rooms upward only when the ground floor cannot fit; the generator tries alternative splits before giving up.
* Ground floor without living/dining/family uses the stair as entrance lobby; a single bedroom there may have an attached bathroom.
* Footprint candidates are capacity-aware (rooms cannot exceed their max sizes); upper floors try many (width, depth) pairs.
* Small strips try other room orders when the default leaves a room without a door.
* `feasibility.ts`: explains failures with real numbers and classifies impossible / tight / plausible.
* Validator: totals are exact across the building; per floor it only forbids unselected/duplicated rooms and stair-only floors.
* Tests: `__tests__/regression.test.ts` (Cases A and B), `buildingTypes.test.ts`. Known remaining misses: single-floor plans with ~9
  optional rooms and one bathroom on large plots; 30x50 Luxury/Villa many-room multi-floor plans.

## v5
* Passage can be the entrance when there is no living/dining/family room (door 3 ft); such passages are >= 4 ft deep.
* Two-pass search: fast pass first; if nothing is found and the request is not impossible by area, a deep pass (4x budgets) runs,
  but only for usable area <= DEEP_SEARCH_MAX_AREA (2600 sq ft) because generation is synchronous (up to ~40 s). Larger plots report this in the message.
* `__tests__/uiIntegration.test.ts` mirrors the UI's inputs (plotFacing East, UI defaults, every road direction, vastu on/off).
* Known limits: strips must be filled exactly, so some requests fail by a few inches of width (e.g. two 9.5 ft bedrooms + a 4.5 ft
  bathroom need 23.5 ft); see previews/v5/README.md for the 6 suspected misses and 12 tight failures.
* Recommended follow-up: run generation in a Web Worker so the deep pass cannot freeze the UI (not done: could not be verified here).

## v6: worker, generated views, gallery
* **Web Worker generation** (`src/workers/generation.worker.ts`, `utils/floorplan/generationClient.ts`, `generationProtocol.ts`): the engine runs off the main
  thread with progress, cancellation, one worker per request (a late answer can never replace a newer request) and automatic fallback to the
  main-thread engine if the worker cannot start or crashes. The worker lifts the deep-search area limit; the main-thread fallback keeps it.
  `ProjectContext` exposes `generationProgress` and `cancelGeneration`; `PlanRequired` shows the stage text and a Cancel button.
  **Not yet exercised in a real bundler/browser** (no network to install Vite here); the protocol, cancel, stale-id and fallback logic are covered by
  simulated-worker tests (`generationClient.test.ts`).
* **Architectural views** (`utils/render/houseViews.ts`, `houseStyle.ts`): front / right / rear / left elevations, top view and perspective rendered from the
  generated plan (rooms, exterior doors and windows, open-to-sky courtyard). The plan is rotated so the road side is the front. Generated illustrations, not photographs.
* **Gallery** (`public/images/houses/<id>/<view>.svg`, `src/data/houseGallery.generated.ts`, `scripts/generate-house-gallery.ts`): one generated building per type;
  `HouseGallery` shows only views that exist, drops a view whose file fails to load, never stretches images. `HouseViewsPanel` (3D page) draws the views of the CURRENT plan.
* **3D**: hip roof (Traditional, Villa) and trees added to `Viewer3D.tsx`, matching the generated views. Existing front/rear/left/right/top/isometric camera presets are unchanged.
* **Entrance**: the main door now prefers the road side (40/40 sample plans; was 34/40).
* `analyzeBestSplit`: a request is called "impossible" only when no room-to-floor split fits at minimum room sizes.
* Known limits: L-shaped rooms are not supported (rooms are rectangles); courtyard is a full-width open band; very dense programmes on large plots can exhaust the search.
