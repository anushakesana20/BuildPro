# Features: completed vs. needing external setup

Legend: **Code complete** = implemented and covered by the tests listed in TESTING_REPORT.md that could run offline.
**Needs setup** = requires your Supabase project / credentials / a deployment; **not run by me**.

## Code complete (verified only as far as stated in TESTING_REPORT.md)
* Floor-plan engine (exact rooms, setbacks, ten building types, multi-floor), 2D/3D from the same geometry, generated architectural views, worker generation, regression tests (earlier work, preserved).
* Transactional project save (`save_project_bundle`), RLS-scoped CRUD, delete that confirms a row was deleted, project history.
* Auth: sign-up (with “confirm your email” state), login with return-to-page, logout, session persistence, forgot/reset password, profile page.
* Protected routes (`/dashboard`, `/profile`, `/projects`, `/admin`), UI role gate + database-enforced admin.
* Materials: database-backed rates with location, source, verified flag and last-updated date; estimate quantities from the plan × stored rates.
* Labour: public directory from the masked view; sample vs verified clearly separated; filters (trade, location, experience, availability, verified-only); admin add/edit/delete/verify.
* Admin: statistics, materials & rates, labour verification, contact messages.
* Cost prediction API: authenticated, validated, rate-limited, CORS allow-list; clear labelling of ML vs heuristic.
* Python ML service + training script (works with your dataset; tested here with a generated test-only CSV).
* Contact page storing messages for admins. Dashboard with projects and activity.
* Responsive navigation with a plan-tools bar.

## Needs your credentials / manual setup
* Applying the three new migrations to your Supabase project and creating the first admin (SUPABASE_SETUP.md).
* Auth URL configuration, e-mail confirmation choice, SMTP.
* Deploying the `predict-cost` Edge Function and its secrets.
* **ML model**: needs your dataset/model and a deployed ML service. Until then predictions are the labelled heuristic.
* Real labour records (none are invented) and real material-rate sources.
* Hosting the frontend.

## Not implemented
* `saved_house_designs` table exists with RLS, but there is **no UI** for it yet.
* Live market-rate API: none exists; rates are admin-edited.
* Email notifications for contact messages (messages are stored for admins to read).
* L-shaped rooms in the floor-plan engine (rooms are rectangles).
* Per-IP rate limiting for the public contact form (only validation); consider a CAPTCHA/edge rule in production.
