# BuildPro — Final implementation and testing report

Date: 27 Nov 2026. Starting point: `BuildPro_Combined_Final (4).zip` (inspected in full; nothing was rebuilt or replaced).

## 1. What already existed (not duplicated)
| Requirement | Finding |
|---|---|
| 1 Labour message popup | **Already implemented and kept.** `DemoMessageSection` is rendered on every `/labour/:id` page (demo and real). Frontend-only; shows "Message submitted successfully!" after validation; no Supabase, auth or storage. Real messaging backend (`SendMessageSection`, `lib/messaging.ts`, migration) untouched. |
| 5 Land measurement / floor plans | Already implemented (engine, 15 building types, setbacks, road direction, exact room counts, no overlap). Kept; 137+ engine tests re-run. |
| 6 3D | Already implemented (`Viewer3D`, camera views front/rear/left/right/top, wall colour/finish from style prefs, per-type geometry). Kept. |
| 7 Save / edit / reopen | Already implemented (`save_project_bundle`, ProjectContext). Kept. |
| 8 Supabase | **Not modified.** `supabase/` is byte-identical to your upload, `.env` is identical, **no migration added**. |

## 2. What was missing and is now done
**Materials & Rates → Cost Estimator (critical).**
The old `costEngine` silently fell back to hardcoded rates (cement 400, steel 75 …) when the table was empty or unreachable, and the Estimator let users type their own rates. Now:
* `data/constants.ts` holds **quantity factors only**; no prices anywhere in code.
* Material cost = quantity (plan take-off / built-up area) × the active row of the `materials` table (location-specific row first, then default). The Estimator and the Materials page call the same function with the same hook.
* Each line shows rate type (Market rate admin-recorded / Planning default – not a market quote), source text, unit, location and effective date.
* No usable rate (missing, inactive, bad number, **unit mismatch**) → rate and cost show "Unavailable", totals are flagged **incomplete**, and saving is blocked until fixed. Electrical and Plumbing are now two separate lines priced from their own rows.
* Honest note: the seeded "planning default" rows already in your `materials` table are still what you see until an administrator replaces them with real quotes; they are labelled as such.

**Labour Rates.** Day rates come from the government reference labour rates (`gov_reference_rates`, A.P. SoR 2026-27; the app's bundled copy of the same PDF extraction is used, and labelled, only if the table is unreachable). Cost = workers × days × rate. Trade → SoR code mapping: Mason LAB-00011, Helper LAB-00120, Electrician LAB-00005, Plumber LAB-00036, Painter LAB-00035, Carpenter LAB-00004. Rates are labelled "Government reference rate".
**Limitation:** BuildPro has no table for market wage benchmarks or contractor quotations, so none can be shown; the UI says so. Adding one would need a new table (a migration). I did **not** add one; tell me if you want it and I will provide the SQL separately first.

**ML model.** New at project root: `construction_data_synthetic.csv` (500 rows), `generate_dataset.py`, `train_model.py`, `predict_cost.py`, `ml_api.py` (Flask: `/api/health`, `/api/model-info`, `/api/predict`, `/api/retrain`), `model/construction_cost_model.pkl`, `model/metrics.json`, `requirements.txt`, `ML_SETUP_WINDOWS.md`, `.bat` helpers, `tests_py/`. React: `lib/mlApi.ts`; the Cost Estimator has a separate **EXPERIMENTAL** panel with *Run ML Prediction* and *Retrain model*. The ML number is never added to the rate-based total.
* **Dataset caveat:** "the report's 500-record dataset" was **not in the ZIP**. I generated a reproducible 500-row **synthetic** dataset (fixed seed, documented rule in `generate_dataset.py`). If you have the report's CSV, save it as `construction_data_synthetic.csv` (columns in `ML_SETUP_WINDOWS.md`) and run `python train_model.py`.
* Metrics from the included model, computed on the 100 held-out rows (80/20 split, seed 42), not hardcoded: MAE ₹247,944, R² 0.9744. The high R² only shows the model learned the synthetic rule; it says nothing about real construction costs.
* The old Supabase Edge Function / `ml-service/` path is left in the repo untouched but the Estimator no longer calls it.

## 3. Verification — what was actually executed (sandbox has NO network: npm packages could not be installed)
### Passed (executed)
| Check | Result |
|---|---|
| Python: training, 80/20 split, metrics recomputed independently, prediction, validation, missing/corrupt model | 18 tests in `tests_py` — **18 passed** |
| ML API over Flask test client **and a live HTTP server** (health, predict with CORS origin, retrain → new model version reloaded) | passed (live curl run) |
| Legacy `ml-service` tests | 14 passed |
| Materials & Rates → Estimator integration (qty × rate, rate update, missing/inactive/unit-mismatch, location, no hardcoded prices) | 10 tests passed |
| Labour Rates integration (all 6 trades map to real SoR rows, cost formula, admin change, missing → unpriced) | 6 tests passed |
| ML client (unreachable / 503 / 400 / malformed) | 4 tests passed |
| Labour popup — **static** checks only (exact text, no Supabase/auth/storage imports, rendered on every profile, backend files intact) | 5 tests passed |
| Floor plan + 3D geometry/camera/house-view logic (engine, 15 building types, scenarios, regression, houseViews, cameraViews) | all passed |
| Persistence / backend layer (against in-memory fake Supabase), migration static safety, gov-rate data | all passed |
| **TypeScript tests total** (pure-logic files, run with `tsx` + a vitest-compatible shim I wrote; shim not shipped) | **300 passed, 0 failed** |
| TypeScript typecheck of the changed non-React modules (`costEngine`, `mlApi`, `constants`, `quantities`, types) | no errors |
| Syntax check of the 3 changed TSX files | OK |
| `supabase/` and `.env` unchanged vs. your ZIP | verified by diff |

### NOT run (could not be — please run on your machine)
`npm install` · **`npm run typecheck`** (whole app; React/three types unavailable) · **`npm run lint`** · **`npm test`** with real vitest (including jsdom UI tests: Labour popup UI, flow tests, gallery) · **`npm run build`** · any browser/WebGL check (3D colour change, 5 camera views visually) · Supabase save/edit/reopen against a real project (only the in-memory fake was exercised) · live Materials-table update through the admin screen · RLS · Edge Function.
The new/edited React pages (`CostEstimator.tsx`, `Materials.tsx`, `RateSourceBadge.tsx`) are syntax-checked but **have never been type-checked or rendered**; expect that a typecheck may flag small issues.

### Failed
None of the executed checks failed. (Early shim-only failures were bugs in my test shim, fixed and re-run.)

## 4. Run it
Windows CMD: `ML_SETUP_WINDOWS.md`. Website: `npm.cmd install`, `npm.cmd run dev`. After install, please run `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run build`, and report anything that fails.

## 5. Other limitations
* Plans and 3D are preliminary concepts, not permit drawings. House gallery shows reference images that may be different homes (see `docs/MERGE_NOTES.md`).
* Older saved estimates keep their stored breakdown; a single "Electrical & Plumbing" line in them is historical data and was not rewritten.
