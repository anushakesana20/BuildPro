"""
BuildPro cost-prediction service (Flask). Called ONLY by the Supabase Edge Function `predict-cost`, never by the browser.

Environment:
    MODEL_PATH          path to the model bundle written by train.py   (default: construction_cost_model.pkl)
    ML_SERVICE_TOKEN    shared secret the Edge Function sends as  Authorization: Bearer <token>   (REQUIRED)

If no model file exists the service starts but answers 503 on /predict: it never invents a prediction.
"""
from __future__ import annotations

import hmac
import math
import os
from typing import Any

import joblib
import numpy as np
import pandas as pd
from flask import Flask, jsonify, request

# Used ONLY when the training data had no material/labour columns. Mirrors the app's planning proportions (1800 : 600 : 150 per sq ft).
PLANNING_SPLIT = {"material": 1800 / 2550, "labour": 600 / 2550}
MAX_BODY = 4096


class ModelFormatError(Exception):
    pass


def load_bundle(path: str) -> dict[str, Any]:
    obj = joblib.load(path)
    if not isinstance(obj, dict) or obj.get("format_version") != 1 or "pipeline" not in obj:
        raise ModelFormatError(
            "The file is not a BuildPro model bundle. A bare scikit-learn estimator carries no information about how house_type was "
            "encoded, so predictions would be guesses. Re-create the file with:  python train.py --csv <your dataset> --out construction_cost_model.pkl"
        )
    for key in ("numeric_features", "categorical_features", "targets", "model_version"):
        if key not in obj:
            raise ModelFormatError(f"Model bundle is missing '{key}'.")
    return obj


def validate(payload: Any) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Body must be a JSON object."]

    def num(key: str, lo: float, hi: float, label: str, integer: bool = False) -> float | None:
        v = payload.get(key)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            errors.append(f"{label} must be a finite number.")
            return None
        if v < lo or v > hi:
            errors.append(f"{label} must be between {lo} and {hi}.")
            return None
        if integer and int(v) != v:
            errors.append(f"{label} must be a whole number.")
            return None
        return float(v)

    length = num("plot_length_ft", 5, 2000, "plot_length_ft")
    width = num("plot_width_ft", 5, 2000, "plot_width_ft")
    floors = num("floors", 1, 5, "floors", integer=True)
    builtup = num("builtup_area_sqft", 50, 200000, "builtup_area_sqft")
    ht = payload.get("house_type")
    if not isinstance(ht, str) or not ht.strip() or len(ht) > 80:
        errors.append("house_type must be a non-empty string (max 80 characters).")
    if errors:
        return None, errors
    return {"plot_length_ft": length, "plot_width_ft": width, "floors": floors, "builtup_area_sqft": builtup, "house_type": ht.strip()}, []


def predict(bundle: dict[str, Any], row: dict[str, Any]) -> dict[str, Any]:
    cols = list(bundle["numeric_features"]) + list(bundle["categorical_features"])
    frame = pd.DataFrame([{c: row[c] for c in cols}])
    raw = np.asarray(bundle["pipeline"].predict(frame))
    targets: list[str] = bundle["targets"]
    vals = raw.reshape(1, -1)[0]
    by_name = {t: max(0.0, float(v)) for t, v in zip(targets, vals)}
    total = by_name["total_cost"]
    if "material_cost" in by_name and "labour_cost" in by_name:
        material, labour = by_name["material_cost"], by_name["labour_cost"]
        method = "model-predicted material and labour targets"
        if material + labour > total:                      # keep the parts consistent with the total
            scale = total / (material + labour) if (material + labour) else 0
            material, labour = material * scale, labour * scale
            method += " (scaled to fit the predicted total)"
    else:
        material, labour = total * PLANNING_SPLIT["material"], total * PLANNING_SPLIT["labour"]
        method = "planning-proportion split of the predicted total (the training data had no material/labour columns)"
    unknown = row["house_type"] not in bundle.get("known_house_types", [row["house_type"]])
    return {
        "total_cost": round(total),
        "material_cost": round(material),
        "labour_cost": round(labour),
        "model_version": bundle["model_version"],
        "model_name": bundle.get("model_name", "RandomForestRegressor"),
        "breakdown_method": method,
        "note": "Prediction from the trained model." + (" The house type was not present in the training data, so its effect is not learned." if unknown else ""),
        "metadata": {
            "trained_at": bundle.get("trained_at"),
            "training_rows": bundle.get("training_rows"),
            "source_dataset": bundle.get("source_dataset"),
            "holdout_metrics": bundle.get("metrics"),
            "house_type_seen_in_training": not unknown,
            "top_feature_importances": bundle.get("top_feature_importances"),
        },
    }


def create_app(model_path: str | None = None, token: str | None = None) -> Flask:
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = MAX_BODY
    path = model_path if model_path is not None else os.environ.get("MODEL_PATH", "construction_cost_model.pkl")
    secret = token if token is not None else os.environ.get("ML_SERVICE_TOKEN", "")
    state: dict[str, Any] = {"bundle": None, "error": None}
    if not os.path.exists(path):
        state["error"] = f"Model file not found at '{path}'. Run train.py with your dataset and mount the resulting file."
    else:
        try:
            state["bundle"] = load_bundle(path)
        except ModelFormatError as e:
            state["error"] = str(e)
        except Exception as e:  # corrupt / incompatible pickle
            state["error"] = f"Model file could not be loaded: {type(e).__name__}"

    @app.get("/health")
    def health():
        b = state["bundle"]
        return jsonify({"status": "ok" if b else "model_not_loaded", "model_loaded": bool(b), "model_version": b["model_version"] if b else None,
                        "token_configured": bool(secret), "problem": state["error"]}), (200 if b else 503)

    @app.post("/predict")
    def predict_route():
        if not secret:
            return jsonify({"error": "Service token is not configured (ML_SERVICE_TOKEN)."}), 503
        supplied = request.headers.get("Authorization", "")
        expected = f"Bearer {secret}"
        if not hmac.compare_digest(supplied.encode(), expected.encode()):
            return jsonify({"error": "Unauthorized."}), 401
        if state["bundle"] is None:
            return jsonify({"error": "Model not loaded.", "problem": state["error"]}), 503
        data = request.get_json(silent=True)
        row, errors = validate(data)
        if errors:
            return jsonify({"error": "Invalid input.", "details": errors}), 400
        try:
            return jsonify(predict(state["bundle"], row))  # type: ignore[arg-type]
        except Exception:
            return jsonify({"error": "Prediction failed."}), 500

    return app


app = create_app() if os.environ.get("ML_SERVICE_TOKEN") else None  # gunicorn app:app
