/*
# BuildPro — Construction Management System Schema

## Overview
Creates the full database schema for BuildPro, a smart construction planning platform.
Users can save projects (plot details, house type, floor plans, cost estimates) and
browse a shared directory of demo labour workers.

## New Tables
1. `projects` — A user's construction project (plot dimensions, house type, floors, built-up area).
2. `floor_plans` — Generated floor plan layout data per floor, linked to a project.
3. `cost_estimates` — Material/labour/other cost breakdown for a project.
4. `labour` — Shared directory of demo labour workers (mason, electrician, plumber, etc.).

## Security
- RLS enabled on every table.
- `projects`, `floor_plans`, `cost_estimates` are owner-scoped (user_id / project ownership via FK).
- `labour` is intentionally shared demo data — readable by anon + authenticated.

## Notes
- `user_id` columns default to `auth.uid()` so inserts that omit the owner succeed.
- `floor_plans` and `cost_estimates` ownership is derived through the `projects` FK.
*/

-- ===== projects =====
CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Untitled Project',
  plot_length_ft numeric NOT NULL DEFAULT 0,
  plot_width_ft numeric NOT NULL DEFAULT 0,
  plot_area_sqft numeric NOT NULL DEFAULT 0,
  buildable_area_sqft numeric NOT NULL DEFAULT 0,
  floors int NOT NULL DEFAULT 1,
  house_type text NOT NULL DEFAULT '2 BHK',
  builtup_area_sqft numeric NOT NULL DEFAULT 0,
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  vastu_enabled boolean NOT NULL DEFAULT false,
  style_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'planning',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_projects" ON projects;
CREATE POLICY "select_own_projects" ON projects FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_projects" ON projects;
CREATE POLICY "insert_own_projects" ON projects FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_projects" ON projects;
CREATE POLICY "update_own_projects" ON projects FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_projects" ON projects;
CREATE POLICY "delete_own_projects" ON projects FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ===== floor_plans =====
CREATE TABLE IF NOT EXISTS floor_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floor_number int NOT NULL DEFAULT 0,
  layout_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE floor_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_floor_plans" ON floor_plans;
CREATE POLICY "select_own_floor_plans" ON floor_plans FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = floor_plans.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_floor_plans" ON floor_plans;
CREATE POLICY "insert_own_floor_plans" ON floor_plans FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = floor_plans.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_floor_plans" ON floor_plans;
CREATE POLICY "update_own_floor_plans" ON floor_plans FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = floor_plans.project_id AND projects.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = floor_plans.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_floor_plans" ON floor_plans;
CREATE POLICY "delete_own_floor_plans" ON floor_plans FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = floor_plans.project_id AND projects.user_id = auth.uid())
  );

-- ===== cost_estimates =====
CREATE TABLE IF NOT EXISTS cost_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_cost numeric NOT NULL DEFAULT 0,
  labour_cost numeric NOT NULL DEFAULT 0,
  other_cost numeric NOT NULL DEFAULT 0,
  total_cost numeric NOT NULL DEFAULT 0,
  material_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  labour_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE cost_estimates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_cost_estimates" ON cost_estimates;
CREATE POLICY "select_own_cost_estimates" ON cost_estimates FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = cost_estimates.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_cost_estimates" ON cost_estimates;
CREATE POLICY "insert_own_cost_estimates" ON cost_estimates FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = cost_estimates.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_cost_estimates" ON cost_estimates;
CREATE POLICY "update_own_cost_estimates" ON cost_estimates FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = cost_estimates.project_id AND projects.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = cost_estimates.project_id AND projects.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_cost_estimates" ON cost_estimates;
CREATE POLICY "delete_own_cost_estimates" ON cost_estimates FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM projects WHERE projects.id = cost_estimates.project_id AND projects.user_id = auth.uid())
  );

-- ===== labour (shared demo data) =====
CREATE TABLE IF NOT EXISTS labour (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL,
  location text NOT NULL DEFAULT '',
  experience int NOT NULL DEFAULT 0,
  rating numeric NOT NULL DEFAULT 0,
  contact text NOT NULL DEFAULT '',
  is_demo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE labour ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read_labour" ON labour;
CREATE POLICY "read_labour" ON labour FOR SELECT
  TO anon, authenticated USING (true);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_floor_plans_project_id ON floor_plans(project_id);
CREATE INDEX IF NOT EXISTS idx_cost_estimates_project_id ON cost_estimates(project_id);
CREATE INDEX IF NOT EXISTS idx_labour_category ON labour(category);
