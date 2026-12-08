# BuildPro ML model — Windows CMD guide (beginner friendly)

The model is a scikit-learn **Random Forest Regressor** that supports **all 15 BuildPro house types** (list: `house_types.json`). It predicts material, labour and
other cost per sq ft and multiplies by built-up area; the **total is the sum of the three parts**. Out of the box it is trained on a **synthetic** 500-record
dataset (33-34 rows per house type), so every prediction is **EXPERIMENTAL**. It is shown *separately* from the real estimate (quantity × rate) and never replaces it.
No real project-cost data exists in this project; see "Using real data" below.

## One-time setup
1. Install Python 3.10 or newer from https://www.python.org/downloads/ . Tick **"Add python.exe to PATH"** in the installer.
2. Open **Command Prompt** (press the Windows key, type `cmd`, press Enter).
3. Go to the project folder (the one that contains `train_model.py`):
   ```
   cd C:\path\to\BuildPro\project
   ```
4. Create a private Python environment and install the packages:
   ```
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   ```
   (Next time you only need `.venv\Scripts\activate`.)

## Train the model
```
python train_model.py
```
You will see the real MAE and R² measured on the 20 % of rows the model never saw. The model is saved to
`model\construction_cost_model.pkl` and the numbers to `model\metrics.json`. A trained model is already included; train again whenever you
change `construction_data_synthetic.csv` (or just click **Retrain model** in the app).

Want a fresh synthetic dataset? `python generate_dataset.py` (same 500 rows every time, fixed seed).
## Using real data (the only way to make the model reflect real costs)
Copy `real_construction_data_TEMPLATE.csv` to `real_construction_data.csv` and add **your own real, completed-project costs** (one row per project; `house_type` may be the app's name, e.g. `Duplex`, or the id).
Columns: `plot_length_ft, plot_width_ft, floors, house_type, bedrooms, bathrooms, builtup_area_sqft, material_cost, labour_cost, other_cost, total_cost`. Then run `python train_model.py`
(or click **Retrain model**). Rows from that file are marked *real*; the screen shows how many real rows the model has seen. Until you have at least 100 real rows the model stays labelled experimental,
and real-world accuracy is only reported when 20+ real rows are held back for testing. Never put estimates or guesses in that file.

## Predict from the command line
```
python predict_cost.py --length 40 --width 60 --floors 2 --house-type duplex --bedrooms 3 --bathrooms 3 --builtup 3000
```
House types (name or id both work): `1bhk 2bhk 3bhk 4bhk duplex villa traditional compact rental modern-house luxury-house farmhouse contemporary-house kerala-house courtyard-house`. A type outside this list is rejected with an error, never silently guessed.

## Connect it to the web app
Open **two** Command Prompt windows.

Window 1 – the ML server (leave it open):
```
cd C:\path\to\BuildPro\project
.venv\Scripts\activate
python ml_api.py
```
It listens on http://127.0.0.1:5000 . Check it: open http://127.0.0.1:5000/api/health in a browser.

Window 2 – the website:
```
cd C:\path\to\BuildPro\project
npm.cmd install
npm.cmd run dev
```
Open the printed address (normally http://localhost:5173), build a plan, go to **Cost Estimator** and click **Run ML Prediction**.
**Retrain model** there re-runs the training on the CSV and reloads the model.
If your ML server uses another address, create `.env.local` with `VITE_ML_API_URL=http://127.0.0.1:5000` (change the address) — do not edit `.env`.

## Test it, and compare with the rate-based estimate
```
python -m unittest discover -s tests_py -v
npx.cmd tsx --tsconfig tsconfig.app.json scripts/ml/export_rate_based_estimates.ts
python scripts\ml\make_comparison_report.py
```
The last two commands rebuild `docs\ML_COMPARISON_REPORT.md` (every house type, several configurations: rate-based vs ML, absolute and % difference, components).

## Troubleshooting
* *"The ML server is not running"* in the app → start Window 1 (`python ml_api.py`).
* *"The ML model is not available"* → run `python train_model.py`, then restart `python ml_api.py`.
* A scikit-learn version warning when loading the model → run `python train_model.py` once to re-create it for your version.
* `'python' is not recognized` → reinstall Python with "Add to PATH" ticked, then open a new Command Prompt.
* Retraining is accepted only from the same computer (127.0.0.1). Set `ML_API_RETRAIN=off` to disable it.
