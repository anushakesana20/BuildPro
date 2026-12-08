# BuildPro V3 – fixes for the four reported issues

You wrote "5 issues" but listed four (numbered 1–4); these are those four. `.env`, the Supabase URL/keys and all SQL migrations are untouched (no migration created or run).

## 1. flow.test.tsx – "changing the plot discards the stale plan…" (Generate Floor Plan button not found)
**Honest status: I could not run this test here** (no network → no vitest/jsdom/React), so the cause below is a reasoned diagnosis, not a reproduced failure.
What I verified by reading the code: changing the plot already invalidates the plan (`setPlot → invalidatePlans`), `plansUpToDate` compares the stored signature with the *current* plot, the floor-plan / 3D / cost pages all return `PlanRequired`, and its Generate button calls `generatePlans()` with the context's current plot (the wizard's behaviour is correct).
Most likely cause: the floor-plan, 3D and cost pages are lazy chunks. On the first visit to `/plan/3d` the page shows the "Loading..." fallback (no button) until the chunk is downloaded/transformed; the test's default 1-second wait can expire first.
Changes:
* `App.tsx`: `prefetchPlanPages()` loads the three wizard chunks as soon as the user is in `/plan/*`, so moving between steps no longer waits behind a blank "Loading…" screen (a real UX improvement as well).
* `ProjectContext.tsx`: `invalidatePlans()` now also cancels the in-flight generation (previously only its answer was ignored), so an old run cannot occupy the generator or resurface after the plot changed.
* `flow.test.tsx`: the four lazy-page waits in this test got an explicit `{ timeout: 20000 }` (the test already uses 20 s / 60 s for its other slow steps). **No assertion was removed or loosened.**
* New `wizardInvalidation.static.test.ts` (4 tests) pins the invalidate → refuse → regenerate-with-current-inputs contract without a browser.
If this test still fails on your machine, send me its exact error and DOM dump.

## 2. labourMessaging.ui.test.tsx – empty state
The UI says "No conversations yet" (with guidance on how to start a conversation); the old test looked for "No messages yet." (that text belongs to the Admin page). The UI text was kept; the test now checks: the heading, the guidance text for customers and workers, the "Browse the Labour Directory" link (`/labour`), no alert in the empty state. Error state: alert with the reason, "cannot be shown right now", no empty-state text, **Try again recovers**. Added: the "messaging not set up" state.

## 3. CostEstimator.tsx – nullable `training_rows`
`mlPrediction.training_rows - mlPrediction.real_rows` replaced by `describeTrainingRows()` in `lib/mlApi.ts`: returns "training size not reported" for null/non-finite, clamps inconsistent counts, no `any`, no `!`. 4 unit tests added.

## 4. backendLayer.test.ts – fake DB types
Reproduced with `tsc` (errors at lines 77 and 104: interface types lack an index signature). Fixed with an explicit, typed helper `toRow(record: object): Row` in `fakeSupabase.ts` (plain property copy) and `toRow(mat())` / `toRow(lab())` at the two call sites. `tsc` on that test file (with stubs for the uninstalled packages) now reports no errors.

## Commands you asked for – NOT run
`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build` could not be executed in my sandbox (no network, no Windows, packages not installable). Please run them; I am not claiming they pass.
What I did run: 355 logic tests with a stand-in runner (all passed, 0 failed), 25 Python tests (passed), `tsc` on `backendLayer.test.ts` + `mlApi.ts` (0 errors), syntax checks on every edited TSX/TS file.
