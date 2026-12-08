"""
BuildPro ML API (Flask). The React app calls this server to get the EXPERIMENTAL machine-learning prediction.

    python ml_api.py            ->  http://127.0.0.1:5000

Endpoints
    GET  /api/health      is the model loaded?
    GET  /api/model-info  version, training date, rows, real MAE / R2 from the last training
    POST /api/predict     JSON: plot_length_ft, plot_width_ft, floors, house_type (name or id), bedrooms, bathrooms, builtup_area_sqft
    GET  /api/house-types the house types the model supports
    POST /api/retrain     re-run training on construction_data_synthetic.csv, save the model, reload it (only from this computer)

It listens on 127.0.0.1 only. CORS is limited to the origins in ML_API_ALLOWED_ORIGINS (default: the Vite dev server).
Set ML_API_RETRAIN=off to disable /api/retrain.
"""
from __future__ import annotations

import os
import threading

from flask import Flask, jsonify, request

import house_types
import predict_cost as pc
import train_model as tm

DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"


def create_app(model_path: str | None = None, csv_path: str | None = None) -> Flask:
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 8192
    mpath = model_path or os.environ.get("MODEL_PATH", pc.DEFAULT_MODEL)
    cpath = csv_path or os.environ.get("DATASET_PATH", tm.DEFAULT_CSV)
    origins = {o.strip() for o in os.environ.get("ML_API_ALLOWED_ORIGINS", DEFAULT_ORIGINS).split(",") if o.strip()}
    state = {"bundle": None, "error": None}
    lock = threading.Lock()

    def reload() -> None:
        try:
            state["bundle"], state["error"] = pc.load_model(mpath), None
        except pc.PredictionError as e:
            state["bundle"], state["error"] = None, str(e)

    reload()

    @app.after_request
    def cors(resp):
        origin = request.headers.get("Origin")
        if origin and origin in origins:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        return resp

    @app.route("/api/<path:_any>", methods=["OPTIONS"])
    def preflight(_any):
        return ("", 204)

    def info(b):
        return {k: b.get(k) for k in ("model_name", "model_version", "trained_at", "training_rows", "real_rows", "synthetic_or_unverified_rows", "source_dataset",
                                      "data_is_synthetic", "experimental", "supported_house_types", "feature_ranges", "metrics", "top_feature_importances")}

    @app.get("/api/health")
    def health():
        b = state["bundle"]
        return jsonify({"status": "ok" if b else "model_not_loaded", "model_loaded": bool(b), "problem": state["error"],
                        "retrain_enabled": os.environ.get("ML_API_RETRAIN", "on").lower() != "off"}), (200 if b else 503)

    @app.get("/api/model-info")
    def model_info():
        b = state["bundle"]
        if not b:
            return jsonify({"error": "Model not loaded.", "problem": state["error"]}), 503
        return jsonify({**info(b), "experimental": True})

    @app.get("/api/house-types")
    def house_type_list():
        b = state["bundle"]
        sup = b["supported_house_types"] if b else []
        return jsonify({"house_types": [t for t in house_types.HOUSE_TYPES if t["id"] in sup]})

    @app.post("/api/predict")
    def predict_route():
        b = state["bundle"]
        if not b:
            return jsonify({"error": "Model not loaded.", "problem": state["error"]}), 503
        try:
            return jsonify(pc.predict(request.get_json(silent=True), b))
        except pc.PredictionError as e:
            return jsonify({"error": "Invalid input.", "details": str(e)}), 400
        except Exception:
            return jsonify({"error": "Prediction failed."}), 500

    @app.post("/api/retrain")
    def retrain():
        if os.environ.get("ML_API_RETRAIN", "on").lower() == "off":
            return jsonify({"error": "Retraining is disabled on this server."}), 403
        if request.remote_addr not in ("127.0.0.1", "::1"):
            return jsonify({"error": "Retraining is only allowed from the computer running the server."}), 403
        if not lock.acquire(blocking=False):
            return jsonify({"error": "A training run is already in progress."}), 409
        try:
            try:
                result = tm.train(cpath, mpath)
            except (FileNotFoundError, ValueError) as e:
                return jsonify({"error": str(e)}), 422
            reload()
            return jsonify({"retrained": True, **{k: result.get(k) for k in ("model_version", "trained_at", "training_rows", "real_rows", "metrics", "source_dataset", "data_is_synthetic")}})
        finally:
            lock.release()

    return app


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=int(os.environ.get("PORT", "5000")), debug=False)
