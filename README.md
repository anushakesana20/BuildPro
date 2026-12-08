# BuildPro — Smart Construction Management System

> **Production-readiness status:** backend (migrations, RLS, functions, admin, Edge Function, ML service) is implemented but has **not been
> run against a live Supabase project or in a browser** by its authors. Read `docs/TESTING_REPORT.md` and follow `docs/SUPABASE_SETUP.md`
> before trusting any of it. A Random Forest model (trained on a **synthetic** dataset, experimental) is included: see `ML_SETUP_WINDOWS.md`. Read `FINAL_IMPLEMENTATION_AND_TESTING_REPORT.md` first.

| Document | Content |
|---|---|
| `docs/AUDIT.md` | What the audit found and what changed |
| `docs/SUPABASE_SETUP.md` | Migrations (with the data-safety step), auth settings, first admin, Edge Function |
| `docs/DEPLOYMENT.md` | Build, hosting, production checklist |
| `docs/API.md` | Edge Function, tables, RLS summary, RPC functions |
| `docs/ML_SERVICE.md` | Train and deploy the cost model service |
| `docs/FEATURES.md` | Completed vs. needing credentials vs. not implemented |
| `docs/TESTING_REPORT.md` | What ran, what was simulated, what could not run |

---

# BuildPro — Smart Construction Management System

BuildPro is a full-stack web application that helps homeowners and small contractors plan a house from plot measurements to floor plan, 3D visualization, material estimation, labour estimation, and approximate construction cost.

## Features

- **Plot Planning**: Enter land dimensions, setbacks, and facing direction. Visual plot updates dynamically.
- **House Type Selection**: Choose from 1 BHK, 2 BHK, 3 BHK, 4 BHK, Duplex, Modern Villa, Traditional Indian House, Compact House, and Rental/Investment House.
- **Requirements Customization**: Select bedrooms, bathrooms, additional rooms (living, dining, kitchen, pooja, study, store, balcony, parking, family, guest), and optional Vastu preferences.
- **2D Floor Plan Generation**: Geometry-based engine that divides the buildable area into rooms based on actual plot dimensions, setbacks, house type, and requirements. Includes doors with swing arcs, windows, furniture symbols, dimension lines, and a north arrow.
- **Interactive Floor Plan**: Zoom, pan, select rooms, edit room names, resize and move rooms, add/remove rooms. Export to PNG and SVG.
- **Multi-Floor Plans**: Separate floor plans for ground, first, and second floors with floor-specific room distribution.
- **3D Exterior Visualization**: React Three Fiber 3D model that matches the floor plan — walls, windows, roof, boundary wall, gate, landscaping. Different plots produce different 3D buildings.
- **3D Interior Visualization**: Explore individual rooms with simple 3D furniture (sofa, bed, kitchen counter, etc.).
- **Style Customization**: Exterior style, wall color, wall finish, roof style, window style — all update the 3D model.
- **Material Estimation**: Cement, sand, bricks, steel, paint, tiles, aggregate, electrical & plumbing — calculated from built-up area with editable rates.
- **Labour Estimation**: Mason, helper, electrician, plumber, painter, carpenter — with editable daily rates.
- **Cost Estimation**: Material cost + labour cost + other cost = total. Includes pie chart and bar chart visualizations. Export to JSON.
- **ML Cost Prediction**: POST `/api/predict-cost` edge function with a clean service layer ready for a Python ML model to replace the heuristic.
- **Project Management**: Save, load, edit, and delete projects. Each user sees only their own projects.
- **Authentication**: Email/password signup and login via Supabase Auth.
- **Labour Directory**: Browse demo workers by category, location, and rating.
- **Demo Mode**: Three pre-built demo projects (30×40 2BHK, 40×60 3BHK, 50×80 4BHK Villa) that load instantly.
- **Responsive Design**: Works on desktop, laptop, tablet, and mobile.

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Tailwind CSS |
| 3D | Three.js, React Three Fiber, Drei |
| Charts | Recharts |
| Routing | React Router DOM |
| Icons | Lucide React |
| Backend/Database | Supabase (PostgreSQL) |
| Auth | Supabase Auth (email/password) |
| Edge Functions | Supabase Edge Functions (Deno) |
| Build | Vite |

## Architecture

```
src/
├── components/        # Reusable UI components
│   ├── FloorPlanCanvas.tsx   # Interactive SVG floor plan viewer
│   ├── Layout.tsx            # Navigation + footer wrapper
│   └── Viewer3D.tsx           # Three.js 3D exterior/interior viewer
├── context/           # React context providers
│   ├── AuthContext.tsx       # Supabase auth state
│   └── ProjectContext.tsx    # Current project state across pages
├── data/
│   └── constants.ts          # House types, materials, labour, Vastu guidelines
├── lib/
│   └── supabase.ts           # Supabase client singleton
├── pages/             # Route-level pages
│   ├── Home.tsx              # Landing page
│   ├── Login.tsx / Signup.tsx
│   ├── PlanYourHouse.tsx     # Planning hub
│   ├── PlotDetails.tsx       # Step 1: Plot measurements
│   ├── HouseTypeSelection.tsx # Step 2: House type
│   ├── HouseRequirements.tsx # Step 3: Requirements + Vastu
│   ├── FloorPlanView.tsx     # Step 4: 2D floor plan
│   ├── Visualization3D.tsx   # Step 5: 3D exterior/interior
│   ├── CostEstimator.tsx     # Step 6: Cost estimation
│   ├── Materials.tsx         # Material estimate page
│   ├── Labour.tsx           # Labour directory
│   ├── MyProjects.tsx       # Saved projects dashboard
│   └── About.tsx
├── types/
│   └── index.ts             # TypeScript interfaces
├── utils/
│   ├── floorPlanEngine.ts   # Geometry-based floor plan generator
│   └── costEngine.ts         # Material/labour/cost calculator
└── App.tsx                  # Router + providers

supabase/
├── config.toml              # Edge function config
├── functions/
│   └── predict-cost/        # ML cost prediction endpoint
└── migrations/
    └── *.sql                # Database schema
```

## Database Schema

### Tables

- **projects** — User's construction project (plot dimensions, house type, floors, built-up area, requirements, style preferences)
- **floor_plans** — Generated floor plan layout data per floor (JSONB layout_data with rooms, doors, windows, furniture)
- **cost_estimates** — Material/labour/other cost breakdown (JSONB material_breakdown, labour_breakdown)
- **labour** — Shared demo directory of workers (mason, electrician, plumber, painter, carpenter, general labour)

### Row Level Security

- `projects`, `floor_plans`, `cost_estimates` — Owner-scoped via `auth.uid()` checks
- `labour` — Public read access (shared demo data)

## API Documentation

### REST API (via Supabase)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/projects` | Create a new project |
| GET | `/projects` | List user's projects |
| GET | `/projects/:id` | Get a single project |
| PUT | `/projects/:id` | Update a project |
| DELETE | `/projects/:id` | Delete a project |
| GET | `/labour` | List labour workers |
| POST | `/functions/v1/predict-cost` | ML cost prediction |

### POST /functions/v1/predict-cost

**Request:**
```json
{
  "plot_length_ft": 40,
  "plot_width_ft": 60,
  "plot_area_sqft": 2400,
  "floors": 2,
  "house_type": "3 BHK",
  "builtup_area_sqft": 1800
}
```

**Response:**
```json
{
  "estimated_material_cost": 3240000,
  "estimated_labour_cost": 1080000,
  "estimated_other_cost": 270000,
  "estimated_total_cost": 4590000,
  "source": "heuristic",
  "model_version": "demo-v1",
  "note": "This is a heuristic estimate. Connect a trained Python ML model for accurate predictions."
}
```

## Installation

```bash
# Install dependencies
npm install --legacy-peer-deps

# Start development server
npm run dev

# Build for production
npm run build

# Run type checking
npm run typecheck
```

## Environment Variables

The following are pre-configured in `.env` (Supabase project is provisioned automatically):

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase anon public key

## How to Connect the ML Model

The `predict-cost` edge function (`supabase/functions/predict-cost/index.ts`) currently uses a heuristic formula. To connect a Python ML model:

1. Train a model (e.g., Random Forest) on historical construction cost data with features: `plot_length_ft`, `plot_width_ft`, `plot_area_sqft`, `floors`, `house_type`, `builtup_area_sqft`.
2. Deploy the model as a microservice (e.g., FastAPI) or convert to ONNX format.
3. Update the edge function to call the model's prediction endpoint instead of the heuristic:
   ```typescript
   const response = await fetch("https://your-ml-service/predict", {
     method: "POST",
     headers: { "Content-Type": "application/json" },
     body: JSON.stringify(input),
   });
   const prediction = await response.json();
   ```
4. The frontend already calls the edge function — no frontend changes needed.

## How the Floor Plan Engine Works

The floor plan engine (`src/utils/floorPlanEngine.ts`) uses actual geometry:

1. Calculates buildable area from plot dimensions minus setbacks.
2. Determines room sizes proportional to available area and house type.
3. Places rooms using a non-overlapping placement algorithm with Vastu directional preferences.
4. Distributes bedrooms across floors (ground floor gets common areas, upper floors get bedrooms).
5. Generates doors with swing arcs, windows on external walls, and furniture symbols.
6. Different plot dimensions, house types, and requirements produce different floor plans.

## Demo Projects

Three demo projects are pre-loaded:

| Demo | Plot | House Type | Floors | Built-up Area |
|------|------|-----------|--------|---------------|
| 1 | 30 × 40 ft | 2 BHK | 1 | ~893 sq ft |
| 2 | 40 × 60 ft | 3 BHK | 2 | ~3,768 sq ft |
| 3 | 50 × 80 ft | 4 BHK Villa | 2 | ~6,281 sq ft |

Each demo produces a visibly different floor plan, 3D model, and cost estimate.

## Known Limitations

- Material and labour rates are approximate and based on general Indian market averages. Actual rates vary by location and quality.
- The 3D models are simplified representations, not photorealistic renders.
- The ML cost prediction uses a heuristic formula. A trained model must be connected for accurate predictions.
- Vastu preferences are informational only and not professionally certified.
- Floor plan editing allows room movement and resizing but does not enforce strict overlap prevention in all cases.
- Labour directory contains demo data with masked contact information.

## Future Improvements

- Connect a trained Python ML model for cost prediction
- Add PDF export for floor plans and cost reports
- Implement structural load calculations
- Add solar panel placement and rainwater harvesting planning
- Integrate real contractor/labour verification
- Add collaborative project sharing
- Implement VR/AR viewing for 3D models

## Disclaimer

BuildPro provides preliminary planning and approximate estimates for educational and planning purposes. Final architectural, structural, electrical, plumbing, Vastu, legal, and construction decisions should be verified by qualified professionals and local authorities.

## License

This is a student project for educational demonstration purposes.


## House gallery (merged)
See `docs/MERGE_NOTES.md`. Photographs: Pexels, credited per photo where the source recorded a photographer; regenerate data with `node scripts/extract-house-photos.mjs <bolt constants.ts>`.

## Government reference rates
See `docs/GOVERNMENT_REFERENCE_RATES.md` (A.P. Common SoR 2026-27, additive migration `20261122000001_government_reference_rates.sql`).
