# Testing report (honest)

Environment: no network access (npm registry, Supabase and image hosts unreachable), no Postgres server, no browser. Python 3.12 with
Flask/scikit-learn was available. Therefore the real application, the real database and the real Edge runtime were **never run**.

## A. Tests that actually ran, and passed
TypeScript tests were executed with Node + `tsx` and a small vitest-compatible shim (the real `vitest` is not installed).

| Group | Tests | Result |
|---|---|---|
| Floor-plan engine (`engine.test.ts`) | 137 | pass |
| Scenarios, building types, worker client (simulated worker) | 39 | pass |
| Regression (Cases A/B), UI→engine contract, generated views + image assets | 27 | pass |
| Migration static safety (`migrationSafety.test.ts`) | 7 | pass |
| Edge Function logic: validation, CORS, ML-response gatekeeper, heuristic labelling (`predictCore.test.ts`) | 13 | pass |
| Persistence: transactional save, ownership, atomic failure, fallback; error mapping (`persistence.test.ts`) | 11 | pass |
| Backend layer: validators, rates→estimate, labour rules, admin calls fail loudly (`backendLayer.test.ts`) | 18 | pass |
| **TypeScript total** | **252** | **pass** |
| ML service: **real** training + Flask test client (`ml-service/tests`, `python -m unittest`) | 14 | pass |

The ML tests train a real RandomForest on a CSV generated inside the test (test-only; not a model of real costs) and exercise
loading, auth, validation, missing/corrupt/bare model files and the disclosed material/labour split.

## B. Simulated (logic verified, real system not involved)
* Supabase calls use an in-memory fake (`src/test/fakeSupabase.ts`). Its `rpc('save_project_bundle')` mirrors the SQL function's
  semantics (all-or-nothing, ownership), but **the SQL itself has not been executed**.
* The Web Worker client was tested with an in-process fake worker (progress, cancel, stale ids, fallback). Not run in Vite/a browser.
* Whole-app TypeScript check against permissive stubs for third-party packages (React, Router, Supabase, three.js): reports 1 message
  (`FloorPlanCanvas.tsx` line 141) that the untouched original also produces — a stub artefact. This does **not** validate use of the real
  library APIs, the new `Viewer3D` hip roof/trees (react-three-fiber), or JSX typing.

## C. Could NOT be run
`npm ci` · `npm run typecheck` · `npm run lint` · `npm test` (real vitest, incl. the React/DOM flow tests) · `npm run build` ·
any browser test · Supabase migrations (SQL never executed; only statically checked) · Edge Function under Deno · RLS behaviour ·
authentication flows against a real Auth server · Docker build of the ML service.

### The 14 browser scenarios you listed — status
1 registration/login · 2 create project · 3 plot dimensions · 4 building type/rooms · 5 2D plan · 6 3D model · 7 cost estimate ·
8 save to Supabase · 9 logout/login · 10 reopen · 11 update · 12 delete · 13 second-account access test · 14 mobile layout —
**all NOT RUN.** Steps 3–5 are covered at the engine level only (plan generation and persistence logic via tests above).
How to run them yourself: `docs/SUPABASE_SETUP.md` §7 and `supabase/tests/manual_rls_checks.sql`.

## D. Static migration review
`migrationSafety.test.ts` confirms: new migrations contain no `DROP TABLE/TRUNCATE`, no unconditional `DELETE/UPDATE`, every `CREATE`
is guarded, every new table enables RLS, `SECURITY DEFINER` functions pin `search_path`, `$$` blocks balance. It also **reports** the
unconditional `DELETE FROM labour` in the two legacy migrations (not modified). This is pattern checking, not execution: a SQL syntax or
logic error could still exist. One such defect (history inserts blocked by RLS inside `save_project_bundle`) was found by review and fixed.

## E. Defects found and fixed during this work
RLS-blocked history inserts in `save_project_bundle` (SQL, found by review) · `Layout.tsx` used `location` before declaration and a
duplicate object key in `LabourAdmin.tsx` (found by the stub type-check) · project delete reported success when 0 rows were deleted ·
public exposure of sample labour phone numbers · unauthenticated wildcard-CORS prediction endpoint.
