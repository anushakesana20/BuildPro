# BuildPro floor-plan layout patch

## What changed
- Updated `src/utils/floorPlanEngine.ts` so room types omitted by a house-category row template are not automatically appended as isolated one-room rows.
- The fallback now tries to place each remaining requested room beside rooms in the same functional zone (public, service, private, circulation/exterior), creating a separate row only when the available minimum width makes that necessary.
- This targets detached narrow leftover boxes caused by optional rooms such as Guest Room, Utility, Family Room, or Store Room not being included in a category template.

## Validation status
- `npm run typecheck` could not complete because this ZIP's `node_modules` was incomplete and TypeScript reported missing type-definition packages.
- `npm run build` could not run because Vite is not installed in the available `node_modules`.
- Install dependencies with `npm ci`, then run `npm run typecheck` and `npm run build` before relying on this patch.
- This is a layout-engine patch, not an architectural approval. Plans must be reviewed by a qualified professional before construction.
