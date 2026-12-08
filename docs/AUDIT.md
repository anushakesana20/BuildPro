# Project audit (what was found before changes)

Audited: every file of `BuildPro_Final_Improved.zip` (React 18 + TypeScript + Vite, Supabase, one Edge Function, 3 migrations).

## Already good
* RLS enabled on every table; project/floor-plan/estimate policies are owner-scoped.
* Persistence layer checks every Supabase result and never reports success after a failure.
* Floor-plan engine, 2D/3D from one geometry, worker generation, regression tests.

## Problems found (and what was done)
| # | Finding | Severity | Action |
|---|---------|----------|--------|
| 1 | `predict-cost` Edge Function: `verify_jwt = false`, `Access-Control-Allow-Origin: *`, no auth, no rate limit; the browser sent the anon key as the bearer token | High | Rewritten: JWT required (platform + `auth.getUser()`), CORS allow-list, per-user rate limit, strict validation |
| 2 | No ML model or dataset anywhere in the project (no `.pkl`, `.csv`) while the UI said "ML Cost Prediction" | High (honesty) | Python service + training script added; UI now states whether a trained model or a temporary heuristic produced the number; no silent fake fallback |
| 3 | `labour` readable by everyone including the phone numbers of "sample" workers (10-digit numbers that look real) | High (privacy) | Public `labour_public` view returns a contact ONLY for admin-verified, non-demo records; table access restricted |
| 4 | Two **already applied** migrations start with `DELETE FROM labour;` | High if ever replayed | Not edited (history is append-only). `migrationSafety` test reports them and forbids the pattern in new migrations. See SUPABASE_SETUP "Before db push" |
| 5 | Delete project: RLS makes a delete of a foreign row affect 0 rows without an error, and the UI treated it as success | Medium | Delete now requests the deleted row back and shows an error when none was deleted |
| 6 | Saving a project = several client calls (not atomic) | Medium | `save_project_bundle()` database function (one transaction); old path kept only as fallback when the function is not installed |
| 7 | No password reset; `detectSessionInUrl: false` made reset/confirmation links unusable | Medium | Forgot/Reset password pages; `detectSessionInUrl: true` |
| 8 | No profiles, roles, admin area, materials table, saved designs table, project history, contact backend | Missing | Migrations + pages added (see FEATURES.md) |
| 9 | Materials page needed a generated plan just to see rates; rates were hard-coded | Medium | Rates table with source + last-updated date; estimate uses stored rates |
| 10 | Navigation had 9 inline items (overflow) and would have had 12 | Low | Responsive nav + plan-tools bar |

## Not changed on purpose
Applied migrations, `.env` values (URL and anon key preserved), floor-plan solver, existing tests.
