# BuildPro – floor-plan integration notes

See `FLOORPLAN_ENGINE.md` for the engine, coordinate systems, strategies and persistence design.

## What was wrong
* The generator was a row-packer: rooms clustered, the "building" was drawn as the whole buildable rectangle, the front
  setback was applied on the opposite side to the road, and 3D invented its own shell/walls/windows.
* Workflow bugs: house-type selection generated a plan from stale default requirements; `loadProject()` + `generatePlans()`
  regenerated from stale state; reopening never fetched saved floor plans and hard-coded road/setbacks; re-saving created
  duplicate projects; Supabase errors from floor-plan/cost writes were ignored; nothing invalidated plans when inputs
  changed; cost fell back to a formula without a plan; no measurement-unit input existed.

## Running
```
npm ci && npm run dev
npm run typecheck && npm run build && npm test
```
Plans are preliminary concept layouts, not construction-ready and not code-approved.
