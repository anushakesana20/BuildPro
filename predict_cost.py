"""
Predict a construction cost with the saved model (no web server needed).

    python predict_cost.py --length 40 --width 60 --floors 2 --house-type "Duplex" --bedrooms 3 --bathrooms 3 --builtup 3000

--house-type accepts the app's display name ("Contemporary House", "2 BHK") or the id ("contemporary-house", "2bhk").
The total is the SUM of the predicted material, labour and other costs, so the parts always add up exactly.

EXPERIMENTAL: this is a statistical estimate, not a quotation, and it never replaces the quantity x rate estimate.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys

import joblib
import pandas as pd

import house_types
from ml_common import RAW_NUMERIC, add_features

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL = os.path.join(HERE, "model", "construction_cost_model.pkl")
FIELDS = {  # name: (min, max, whole number?)
    "plot_length_ft": (5, 2000, False), "plot_width_ft": (5, 2000, False), "floors": (1, 5, True),
    "bedrooms": (0, 20, True), "bathrooms": (0, 20, True), "builtup_area_sqft": (50, 200000, False),
}


class PredictionError(Exception):
    pass


def load_model(path: str = DEFAULT_MODEL) -> dict:
    if not os.path.exists(path):
        raise PredictionError(f"Model file not found: {path}. Run  python train_model.py  first.")
    try:
        bundle = joblib.load(path)
    except Exception as e:  # corrupt / incompatible scikit-learn version
        raise PredictionError(f"The model file could not be loaded ({type(e).__name__}). Run  python train_model.py  to re-create it.") from e
    if not isinstance(bundle, dict) or "pipeline" not in bundle or bundle.get("format_version", 0) < 3:
        raise PredictionError("The model file is from an older BuildPro version. Run  python train_model.py  to re-create it.")
    return bundle


def validate(payload: dict, supported: list[str] | None = None) -> dict:
    if not isinstance(payload, dict):
        raise PredictionError("Input must be a JSON object.")
    supported = supported or house_types.IDS
    clean, errors = {}, []
    for k, (lo, hi, whole) in FIELDS.items():
        v = payload.get(k)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            errors.append(f"{k} must be a number.")
        elif not lo <= v <= hi:
            errors.append(f"{k} must be between {lo} and {hi}.")
        elif whole and int(v) != v:
            errors.append(f"{k} must be a whole number.")
        else:
            clean[k] = float(v)
    ht = house_types.normalize(payload.get("house_type"))
    if ht is None or ht not in supported:
        errors.append(f"house_type {payload.get('house_type')!r} is not a BuildPro house type this model supports. Supported: {', '.join(supported)}.")
    else:
        clean["house_type"] = ht
    if not errors and clean["builtup_area_sqft"] > clean["plot_length_ft"] * clean["plot_width_ft"] * clean["floors"] * 1.0001:
        errors.append("builtup_area_sqft cannot be larger than plot length x plot width x floors.")
    if errors:
        raise PredictionError(" ".join(errors))
    return clean


def predict(payload: dict, bundle: dict | None = None) -> dict:
    bundle = bundle or load_model()
    row = validate(payload, bundle.get("supported_house_types"))
    frame = add_features(pd.DataFrame([row]))[list(bundle["numeric_features"]) + list(bundle["categorical_features"])]
    per_sqft = bundle["pipeline"].predict(frame)[0]
    parts = {t: max(0, int(round(float(v) * row["builtup_area_sqft"]))) for t, v in zip(bundle["targets"], per_sqft)}
    total = sum(parts.values())            # reconciles by construction: total = material + labour + other
    warnings = []
    for k, (lo, hi) in bundle.get("feature_ranges", {}).items():
        val = frame.iloc[0].get(k)
        if val is not None and not lo * 0.999 <= float(val) <= hi * 1.001:
            warnings.append(f"{k} = {float(val):,.2f} is outside the range the model was trained on ({lo:,.2f} to {hi:,.2f}); the prediction is an extrapolation.")
    real = int(bundle.get("real_rows", 0))
    notice = ("EXPERIMENTAL prediction. " + ("The model was trained only on SYNTHETIC data, so it is not based on real construction costs. " if real == 0 else f"Trained on {real} real and {bundle.get('synthetic_or_unverified_rows', 0)} synthetic/unverified rows. ")
              + "Not a quotation. Your quantity x rate estimate is unchanged.")
    return {
        "predicted_material_cost": parts["material_cost"], "predicted_labour_cost": parts["labour_cost"], "predicted_other_cost": parts["other_cost"],
        "predicted_total_cost": total, "components_sum_to_total": True,
        "house_type_id": row["house_type"], "house_type_supported": True,
        "model_name": bundle.get("model_name", "RandomForestRegressor"), "model_version": bundle.get("model_version"), "trained_at": bundle.get("trained_at"),
        "training_rows": bundle.get("training_rows"), "real_rows": real, "data_is_synthetic": bool(bundle.get("data_is_synthetic", True)),
        "experimental": bool(bundle.get("experimental", True)), "input_warnings": warnings, "metrics": bundle.get("metrics"), "notice": notice,
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Predict construction cost with the saved BuildPro model.")
    ap.add_argument("--length", type=float, required=True, help="plot length in feet")
    ap.add_argument("--width", type=float, required=True, help="plot width in feet")
    ap.add_argument("--floors", type=int, required=True)
    ap.add_argument("--house-type", required=True, help='name or id, e.g. "Duplex", 2bhk, "Contemporary House", villa')
    ap.add_argument("--bedrooms", type=int, required=True)
    ap.add_argument("--bathrooms", type=int, required=True)
    ap.add_argument("--builtup", type=float, required=True, help="built-up area in sq ft (all floors)")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    a = ap.parse_args(argv)
    try:
        out = predict({"plot_length_ft": a.length, "plot_width_ft": a.width, "floors": a.floors, "house_type": a.house_type,
                       "bedrooms": a.bedrooms, "bathrooms": a.bathrooms, "builtup_area_sqft": a.builtup}, load_model(a.model))
    except PredictionError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    out.pop("metrics", None)
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
