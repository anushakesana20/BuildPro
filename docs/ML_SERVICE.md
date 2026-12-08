# Cost-prediction (ML) service

## Status
> **Update:** a trained model, dataset, `train_model.py`, `predict_cost.py` and a local API (`ml_api.py`) now ship at the project root; see `ML_SETUP_WINDOWS.md`. The text below describes the older token-protected service/Edge-Function path, which is kept but no longer used by the Cost Estimator.

**No trained model or dataset was found in the project** (`construction_cost_model.pkl` and `construction_data_synthetic.csv` are not
in the ZIP). The ML model is therefore **not connected**. Until you deploy it, the Edge Function answers with a temporary flat
rule-of-thumb estimate that is labelled `source: "temporary-heuristic"`, `is_ml_prediction: false` and says why, in the API response
and in the UI.

## What you need to supply
1. `construction_data_synthetic.csv` (the dataset used for the original RandomForestRegressor).
2. Either re-train with the script below (recommended) or provide your existing `construction_cost_model.pkl`.

A bare scikit-learn `.pkl` does **not** record how `house_type` was encoded, so the service refuses it (503 with instructions) instead of
guessing. Re-create the file with `train.py`, which stores preprocessing + model + metadata together.

## Train
```bash
cd ml-service
pip install -r requirements.txt
python train.py --csv construction_data_synthetic.csv --out construction_cost_model.pkl
```
Required columns (aliases accepted, see `COLUMN_ALIASES`): plot length, plot width, floors, house type, built-up area, **total cost**.
Optional: material cost and labour cost → then material/labour are model outputs. Without them the split uses the app's planning
proportions and the response says so (`breakdown_method`). The script prints hold-out MAE and R² and the top feature importances.

## Run
```bash
export ML_SERVICE_TOKEN="<long random string>"       # required; the Edge Function sends it as a Bearer token
export MODEL_PATH=/models/construction_cost_model.pkl
gunicorn --bind 0.0.0.0:8080 --workers 2 app:app      # or build the Dockerfile and mount the model read-only
curl localhost:8080/health
```
Deploy anywhere that can run a container (Cloud Run, Fly.io, Render, a VM). Put it behind HTTPS. Then set the two secrets on the Edge
Function (see SUPABASE_SETUP §6). The browser never talks to this service and never sees its token.

## Security notes
* `.pkl`/joblib files are Python pickles: **only load files you created or trust**; mount the model read-only; never accept uploads.
* The service requires the shared token (constant-time compare), validates all inputs, limits request size to 4 KB, never returns a
  prediction when no model is loaded.
* Edge Function: signed-in users only, 20 requests/minute/user, CORS allow-list.

## API (service)
`POST /predict`  (`Authorization: Bearer <ML_SERVICE_TOKEN>`)
```json
{"plot_length_ft":40,"plot_width_ft":60,"floors":2,"house_type":"Duplex","builtup_area_sqft":2900}
```
→ `200 {"total_cost":…, "material_cost":…, "labour_cost":…, "model_version":"rf-20261101-ab12cd34", "model_name":"RandomForestRegressor", "breakdown_method":"…", "note":"…", "metadata":{…}}`
→ `400` invalid input · `401` bad token · `503` model/token not available. `GET /health` → loaded model version or the problem.
