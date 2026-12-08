# BuildPro floor-plan and 3D updates

Changes in this revision:

- The functional floor-plan row sizing now uses more of the buildable depth by enlarging existing selected-room rows within each room specification's maximum height. It does not add room types.
- The exterior 3D partition-wall positions now add the buildable-area origin, matching the plot-coordinate system used by the outer shell. This fixes the mismatch where internal 3D walls could be offset from the actual building footprint.
- Building-type recognition now handles common labels such as Rental / Investment House, Compact House, Modern/Contemporary, Traditional, Villa/Luxury, and Duplex/Two Floor. Type-specific facade accents and palette differences are applied to supported categories.

## Verification status

- Source-level assertions and ZIP integrity should be checked after packaging.
- `npm run typecheck` could not complete in this environment because `node_modules` was incomplete (missing TypeScript and many `@types` packages).
- A production build and browser-based geometry review have **not** been verified here. Install dependencies with `npm.cmd ci`, then run `npm.cmd run typecheck` and `npm.cmd run build` before treating this as production-ready.
- Generated floor plans are planning aids, not construction-ready or structurally approved drawings. Have a qualified architect/engineer review before construction.
