# BuildPro — ML for all house types + Messages migration: report

Date: 27 Nov 2026. Based on `BuildPro_Final_Consolidated.zip`. Supabase `.env`, existing migrations, rate-based cost calculation, Materials & Rates, labour directory, floor plans and 3D were **not changed**.

## Part A — ML for ALL house types

### Problems found (before any change)
1. **House-type mismatch (real bug).** The app stores the house type as its display name (`Contemporary House`, `2 BHK`, `Modern Villa` …). The model had been trained on ids (`contemporary-house`, `2bhk`, `villa` …). Every name was therefore an *unseen category*, silently encoded as "none of the types", so **for all 15 types the house type had no effect on the prediction**. Measured on 71 configurations, ignoring the type moves the ML total by 8.4% on average (up to 26.8%).
2. **Only 1 of 3 cost parts reconciled.** Total, material and labour were three independent predictions, so they did not add up.
3. **Unbalanced coverage.** Types were drawn at random (no guarantee each was represented or tested).
4. **Unsupported types were guessed silently**, and nothing warned about inputs outside the training range.

### What the supported types are
Discovered from `src/data/constants.ts` (`HOUSE_TYPES`, 15 types) and the plan engine's building categories. The database stores `house_type` as free text (no enum/table), so the code list is the only authoritative list; it is mirrored in `house_types.json` and a test fails if the two disagree.
Modern House, Luxury House, Farmhouse, Contemporary House, Kerala-Style House, Courtyard House, 1 BHK, 2 BHK, 3 BHK, 4 BHK, Duplex, Modern Villa, Traditional Indian House, Compact House, Rental / Investment House.

### Changes
* `house_types.json` + `house_types.py`: single list; names, ids and loose spellings map to the id; anything else is **rejected with the list of supported types** (no silent guess). The web client (`mlHouseTypeId`) sends the id.
* Dataset regenerated: 500 synthetic rows, **33-34 per house type**, per-type bedroom/floor/plot ranges, new `other_cost` and `data_source` columns. `train_model.py` refuses to train if any type has fewer than 20 rows.
* Model predicts **material, labour and other cost per sq ft** (× built-up area); **total = their sum**, so the displayed parts always reconcile (asserted in tests for all types, in Python and in the client, which discards a response whose parts do not add up).
* 80/20 split **stratified by house type**; MAE/R²/MAPE measured on the unseen 20% overall, per component and **per house type**; a naive baseline (area × average ₹/sq ft) is reported next to it.
* Inputs: plot length/width, floors, house type, bedrooms, bathrooms, built-up area (+ plot area and coverage derived from them). Built-up area larger than plot × floors is rejected; inputs outside the training range produce a visible warning.
* Real-data path: `real_construction_data_TEMPLATE.csv` (header only) → `real_construction_data.csv`. Rows are marked `real`; the UI and the model file show how many real rows were used; real-world accuracy is reported only with 20+ held-out real rows; the model stays "experimental" below 100 real rows.
* Cost Estimator: the ML panel is a table **Rate-based vs ML per part (materials, labour, other, total) with absolute and % difference**, plus the experimental/synthetic notice and range warnings. The rate-based calculation was not touched. No multiplier, calibration or reference to the rate-based estimate exists in `train_model.py`, `predict_cost.py` or `ml_common.py` (a test checks this).

### Why ML ₹19,42,033 differs from rate-based ₹31,28,294
(ML ≈ 62% of rate-based. I did not have that project's inputs, so I could not reproduce that exact pair; the reasons below were measured on 71 configurations.)
1. **Different information and structure.** Rate-based = drawn quantities × stored rates + government labour rates × the estimator's workers-and-days model. ML = a statistical model of a synthetic table that never sees rates or quantities.
2. **Different cost composition.** Average share rate-based: material 33%, **labour 66%**, other 1%. Synthetic ML data: material 64%, labour 25%, other 11%.
3. **Different level.** Median rate-based ≈ ₹2,500/sq ft for every house type; ML ranges ₹1,500-2,600/sq ft by type. The ML level comes from per-sq-ft assumptions I wrote in `generate_dataset.py`; they are **not** from invoices and were **not** tuned to the estimator.
4. **The encoding bug above** (house type ignored).
Observation for you to review (I did not change it): the rate-based labour share (~66%) is high compared with the ML data and, in my understanding, with typical splits; it follows from the labour days model × SoR day rates. That is a question about the existing estimator, not something the ML work should hide.

### Real data
**None exists in the project or database.** Saved `cost_estimates` rows are outputs of the rate-based estimator, not real project invoices; training on them would make the ML a copy of the estimator, so I did not. The government SoR/material rates are real unit rates but are not whole-project costs. Therefore the model is **synthetic-only** and every prediction is labelled EXPERIMENTAL. Its test accuracy below measures how well it learned *my synthetic generator* and is **not** real-world accuracy.

### Test metrics (synthetic data, held-out 20%)
Total cost: MAE ₹306,039, R² 0.9893, MAPE 5.1% (baseline MAE ₹955,695). Material R² 0.981, labour R² 0.967, other R² 0.762.
The earlier model scored higher on a different, unbalanced dataset; the numbers are not comparable. The jump from the first balanced run (MAPE 10.8%) to 5.1% came from predicting cost per sq ft, which matches how the synthetic data was generated; real data may behave differently.

| House type | Train rows | Test rows | Test MAPE (synthetic) |
|---|---|---|---|
| modern-house | 27 | 7 | 4.8% |
| luxury-house | 27 | 7 | 6.9% |
| farmhouse | 27 | 7 | 6.3% |
| contemporary-house | 27 | 7 | 3.4% |
| kerala-house | 27 | 7 | 2.8% |
| courtyard-house | 27 | 6 | 4.9% |
| 1bhk | 27 | 6 | 6.1% |
| 2bhk | 27 | 6 | 3.8% |
| 3bhk | 26 | 7 | 5.1% |
| 4bhk | 26 | 7 | 5.3% |
| duplex | 26 | 7 | 4.6% |
| villa | 26 | 7 | 5.1% |
| traditional | 27 | 6 | 3.6% |
| compact | 26 | 7 | 6.8% |
| rental | 27 | 6 | 6.7% |

### Rate-based vs ML comparison for every house type
Full tables (every configuration, components, diagnosis): `docs/ML_COMPARISON_REPORT.md` and `ml_report/comparison.csv`. Summary:

| House type | Configs | Median rate-based ₹/sq ft | Median ML ₹/sq ft | Mean abs. difference | Mean abs. % difference | ML vs rate-based (median) |
|---|---|---|---|---|---|---|
| Modern House | 5 | ₹2,490 | ₹1,901 | ₹1,724,345 | 32% | -24% |
| Luxury House | 4 | ₹2,480 | ₹2,616 | ₹1,086,054 | 13% | +5% |
| Farmhouse | 5 | ₹2,495 | ₹1,780 | ₹1,788,043 | 35% | -29% |
| Contemporary House | 5 | ₹2,509 | ₹2,019 | ₹1,428,555 | 29% | -20% |
| Kerala-Style House | 5 | ₹2,498 | ₹2,014 | ₹1,391,287 | 29% | -20% |
| Courtyard House | 5 | ₹2,538 | ₹2,151 | ₹1,256,214 | 26% | -15% |
| 1 BHK | 5 | ₹2,540 | ₹1,529 | ₹1,615,747 | 44% | -40% |
| 2 BHK | 5 | ₹2,526 | ₹1,617 | ₹1,481,382 | 37% | -37% |
| 3 BHK | 5 | ₹2,516 | ₹1,694 | ₹1,875,426 | 39% | -33% |
| 4 BHK | 4 | ₹2,490 | ₹1,934 | ₹1,904,988 | 30% | -24% |
| Duplex | 5 | ₹2,510 | ₹1,985 | ₹1,507,825 | 30% | -21% |
| Modern Villa | 4 | ₹2,488 | ₹2,444 | ₹998,492 | 12% | -3% |
| Traditional Indian House | 5 | ₹2,499 | ₹1,626 | ₹1,953,907 | 41% | -37% |
| Compact House | 5 | ₹2,526 | ₹1,538 | ₹1,763,962 | 44% | -39% |
| Rental / Investment House | 4 | ₹2,497 | ₹1,674 | ₹2,302,970 | 40% | -37% |

**All configurations:** median ML vs rate-based -35%, mean absolute difference ₹1,607,091 (33% on average).

## Part B — Messages

### Diagnosis
* The Messages page calls `mark_messages_delivered()` and `list_my_conversations()`. The text you saw is the app's translation of PostgREST error `PGRST202` ("function not found"). All messaging objects come from **one existing migration, `20261123000001_worker_messaging.sql`, which has not been applied to your Supabase project**. Objects it creates (the "missing" list): tables `worker_accounts`, `conversations`, `messages`; view `labour_messageable`; 10 functions; 3 RLS policies; 5 indexes; 2 triggers; 5 constraints (full list in `docs/MESSAGES_SETUP.md`).
* I **cannot see your live database**, so I cannot prove which of those are absent; `supabase/diagnostics/messaging_check.sql` (read-only) lists every object as OK/MISSING and also checks the prerequisites from earlier migrations.
* Second problem found in the code: since the last round the worker profile showed **only the demo popup**, so a customer could never start a real private conversation even after the migration. Now a verified profile that an administrator linked to a registered account gets the real Send Message section; every other profile (including all demo profiles) keeps the demo popup.
* Smaller gaps fixed: a missing *table/view* (`PGRST205`) was not recognised as a setup problem; the Messages page showed an empty inbox on error, had no thread loading/empty states, no success text for replies, and did not handle a conversation id that is not yours.

### Migration SQL
**No new SQL was written**: the existing migration is exactly what is missing, is additive and re-runnable, and a second file would duplicate it (a test asserts there is exactly one messaging migration and that it contains no DROP TABLE / TRUNCATE / DELETE of existing data and does not alter `labour`). Instructions: `docs/MESSAGES_SETUP.md` (diagnose → apply `supabase/migrations/20261123000001_worker_messaging.sql` in the Supabase SQL editor → `NOTIFY pgrst, 'reload schema';` → re-check → link a worker). **I did not and cannot apply anything to your database; you (or your administrator) must run it.**

### Code changes
`lib/errors.ts` (relation-missing detection), `lib/messaging.ts` (`MessagingSetupError` naming the migration file), `pages/Messages.tsx` (loading / empty / error / setup-needed / access-denied / thread-loading states; "Reply sent." only after the server confirmed the save; polling stops when setup is missing), `pages/LabourProfile.tsx` (real vs demo).
Security model unchanged and relied upon: RLS SELECT for participants only, all writes through SECURITY DEFINER functions that take the sender from `auth.uid()`, only the recipient can mark delivered/read, demo/unverified profiles cannot be linked.

## Verification — what was actually executed
Sandbox has **no network**: npm packages (vitest, jsdom, PGlite, React/three types, eslint, vite) could not be installed, and there is **no PostgreSQL** here.

### Passed
| Check | Result |
|---|---|
| Python tests (`tests_py`): all 15 types × 5 configurations × name and id; reconciliation; stratified split; metrics recomputed independently; unsupported type; real-row handling; no multipliers; house_types.json == constants.ts; API incl. retrain and all 15 types over HTTP test client | **25 passed** |
| Live HTTP server: `/api/house-types`, `/api/predict` for all 15 type names (parts sum to total), unsupported type → 400, `/api/retrain` | passed |
| Legacy `ml-service` tests | 14 passed |
| Rate-based vs ML comparison run for 15 types / 71 configurations (4 combinations legitimately refused by the plan generator) | done |
| TypeScript logic tests (shim runner, not real vitest): ML client incl. name→id for all 15 types and sum check; messaging customer→worker→reply flow, privacy, no-success-on-failure, migration-missing error; app↔migration contract; migration additive/no duplicate; diagnostic SQL covers all 29 migration objects and is read-only; labour popup static; rates integration; floor plan/3D/persistence suites | **319 passed, 0 failed** |
| Typecheck of changed non-React modules (`costEngine`, `mlApi`, `errors`, `constants`, `quantities`) | no errors |
| Syntax check of changed TSX (`Messages`, `LabourProfile`, `CostEstimator`) | OK |

### NOT run (please run on your PC)
* **The migration SQL itself and `messaging_check.sql` were never executed** (no Postgres here). The messaging flow tests use an in-memory *model* of the database rules, not the SQL. The repo's PGlite test (`src/test/messagingDb.test.ts`) runs the real SQL in Postgres but needs `npm install`.
* `npm run typecheck` (whole app), `npm run lint`, `npm test` with real vitest/jsdom (incl. UI tests for Messages and the labour popup), `npm run build`.
* No browser check; the Messages page and the ML comparison table were never rendered. No test against your real Supabase project (customer and worker sign-in, linking, sending).

### Failed
Nothing that was executed failed (shim bugs during development were fixed and re-run).

## Still needs YOU / real data
1. **Apply the messaging migration** to your Supabase project (`docs/MESSAGES_SETUP.md`), then re-run `messaging_check.sql`.
2. **Real workers:** add genuine workers, verify them, and link each to a registered account (Admin → Labour). Demo profiles cannot receive real messages by design.
3. **Real construction-cost data** for the ML model (`real_construction_data.csv`). Until then the ML number is experimental and synthetic-based; do not present it as an accuracy claim.
4. **Review the labour model** (≈66% of the rate-based total) if that does not match your experience.
5. **Run on Windows:** `npm.cmd install`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run build`; report any failure.
6. Material rates in your Materials & Rates table may differ from the seeded planning defaults used in the comparison report.

## Windows commands
```
cd C:\path\to\BuildPro\project
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python train_model.py
python -m unittest discover -s tests_py -v
python ml_api.py
```
Second Command Prompt window:
```
cd C:\path\to\BuildPro\project
npm.cmd install
npm.cmd run dev
```
Then open http://localhost:5173. ML details: `ML_SETUP_WINDOWS.md`. Messages: `docs/MESSAGES_SETUP.md`.
