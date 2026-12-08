# API reference

All browser access goes through the Supabase client with the user's JWT; **authorization is enforced by Row Level Security and
database functions, never by the frontend**. The service-role key is never used or shipped.

## Edge Function `predict-cost`  (POST `/functions/v1/predict-cost`)
Headers: `Authorization: Bearer <user access token>` (anon key is rejected), `Content-Type: application/json`.
Request:
```json
{"plot_length_ft":40,"plot_width_ft":60,"plot_area_sqft":2400,"floors":2,"house_type":"Duplex","builtup_area_sqft":2900}
```
Validation (HTTP 400 with `details[]`): finite numbers only; length/width 5–2000; floors integer 1–5; built-up 50–200000; area must equal
length×width (±2%); built-up ≤ plot area × floors; house type 1–80 chars, no control or `<>` characters; body ≤ 4 KB.
Responses: `200` prediction · `400` invalid · `401` no/invalid session · `403` origin not allowed · `405` · `413` · `429` rate limit
(20/min/user, `Retry-After`) · `503` rate limiter unavailable (migrations missing).
`200` body: `estimated_material_cost`, `estimated_labour_cost`, `estimated_other_cost`, `estimated_total_cost`,
`source` (`ml-random-forest` | `temporary-heuristic`), `is_ml_prediction`, `model_version`, `model_name?`, `breakdown_method?`, `note`,
`ml_unavailable_reason?` (why the heuristic was used), `metadata`, `request_id`, `generated_at`.

## Tables (RLS enabled on all)
| Table | Who can read | Who can write |
|---|---|---|
| `profiles` | own row; admins all | own row (not `role`); admins |
| `projects`, `floor_plans`, `cost_estimates` | owner only | owner only |
| `project_updates` | owner of the project | trigger/helper write history; owner may add `note` rows |
| `saved_house_designs` | owner only | owner only |
| `materials` | everyone (active rows); admins all | admins |
| `labour` | verified non-demo rows (everyone); admins all | admins |
| `contact_messages` | admins | anyone may insert (validated) |
| `api_rate_limits` | nobody (function only) | nobody |

View `labour_public` (everyone): sample + verified rows; `contact` is NULL unless `verification_status='verified' AND NOT is_demo`.

## RPC functions (all `authenticated` only)
* `save_project_bundle(p_project jsonb, p_floor_plans jsonb, p_cost jsonb) → uuid` — project + all floor plans + estimate in one
  transaction; RLS applies (cannot touch another user's project; error 42501).
* `add_project_update(project_id, kind, message, metadata)` — ownership-checked history entry.
* `check_rate_limit(bucket, limit, window_seconds) → boolean` — used by the Edge Function.
* `admin_platform_stats() → jsonb`, `admin_set_labour_verification(id, status, notes)` — admins only; sample/demo records cannot be verified.
