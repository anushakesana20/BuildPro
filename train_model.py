"""
Train the BuildPro construction-cost model (scikit-learn RandomForestRegressor) for EVERY house type in house_types.json.

    python train_model.py

* Reads construction_data_synthetic.csv (500 synthetic rows). If real_construction_data.csv exists (your own real project costs, see
  real_construction_data_TEMPLATE.csv) those rows are added and marked data_source = real.
* House types are normalised ("Contemporary House" and "contemporary-house" are the same type). Rows with an unknown type are dropped AND reported.
* 80 % / 20 % split, stratified by house type so every type is also tested. MAE and R2 are measured on the unseen 20 % (never hard-coded).
* The model predicts material_cost, labour_cost and other_cost; the TOTAL is their sum, so the parts always add up to the total.
* Saves model/construction_cost_model.pkl and model/metrics.json.

EXPERIMENTAL: with synthetic data the metrics only describe how well the model learned the synthetic rule. They are not real-world accuracy.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

import house_types
from ml_common import CATEGORICAL, COMPONENTS, NUMERIC, RAW_NUMERIC, add_features

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CSV = os.path.join(HERE, "construction_data_synthetic.csv")
REAL_CSV = os.path.join(HERE, "real_construction_data.csv")
DEFAULT_MODEL = os.path.join(HERE, "model", "construction_cost_model.pkl")
MIN_ROWS_PER_TYPE = 20
FORMAT_VERSION = 3
REAL_ROWS_FOR_NON_EXPERIMENTAL = 100


def load_data(csv_path: str, real_path: str | None = None) -> tuple[pd.DataFrame, dict]:
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"Dataset not found: {csv_path}. Run  python generate_dataset.py  first, or put your CSV there.")
    frames = [pd.read_csv(csv_path)]
    if real_path and os.path.exists(real_path):
        real = pd.read_csv(real_path)
        real["data_source"] = "real"
        frames.append(real)
    df = pd.concat(frames, ignore_index=True)
    need = RAW_NUMERIC + CATEGORICAL + ["material_cost", "labour_cost"]
    missing = [c for c in need if c not in df.columns]
    if missing:
        raise ValueError(f"The CSV is missing required column(s): {missing}. Found: {list(df.columns)}")
    if "data_source" not in df.columns:
        df["data_source"] = "unspecified"
    df["data_source"] = df["data_source"].fillna("unspecified").astype(str).str.strip().str.lower()
    for c in RAW_NUMERIC + ["material_cost", "labour_cost"] + (["other_cost"] if "other_cost" in df.columns else []) + (["total_cost"] if "total_cost" in df.columns else []):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    if "other_cost" not in df.columns:
        if "total_cost" not in df.columns:
            raise ValueError("The CSV needs either other_cost or total_cost.")
        df["other_cost"] = df["total_cost"] - df["material_cost"] - df["labour_cost"]
    raw_rows = len(df)
    df["house_type_raw"] = df["house_type"]
    df["house_type"] = df["house_type"].map(house_types.normalize)
    unknown = sorted(df.loc[df["house_type"].isna(), "house_type_raw"].astype(str).unique().tolist())
    df = df.dropna(subset=RAW_NUMERIC + CATEGORICAL + COMPONENTS)
    df = df[(df["builtup_area_sqft"] > 0) & (df["plot_length_ft"] > 0) & (df["plot_width_ft"] > 0) & (df["floors"] >= 1)
            & (df[COMPONENTS] >= 0).all(axis=1) & (df["material_cost"] + df["labour_cost"] + df["other_cost"] > 0)]
    df = add_features(df)
    df["total_cost"] = df[COMPONENTS].sum(axis=1)
    return df.reset_index(drop=True), {"rows_in_files": int(raw_rows), "rows_dropped": int(raw_rows - len(df)), "unknown_house_type_values": unknown}


def _mape(y, p):
    y = np.asarray(y, float)
    return float(np.mean(np.abs(p - y) / y) * 100)


def train(csv_path: str = DEFAULT_CSV, model_path: str = DEFAULT_MODEL, seed: int = 42, trees: int = 300, test_size: float = 0.2, real_path: str | None = REAL_CSV) -> dict:
    df, load_info = load_data(csv_path, real_path)
    counts = df["house_type"].value_counts()
    short = {t: int(counts.get(t, 0)) for t in house_types.IDS if counts.get(t, 0) < MIN_ROWS_PER_TYPE}
    if short:
        raise ValueError(f"Not enough rows for these house types (need at least {MIN_ROWS_PER_TYPE} each, found): {short}. Add rows or run generate_dataset.py.")

    X, y = df[NUMERIC + CATEGORICAL], df[COMPONENTS]
    y_rate = y.div(df["builtup_area_sqft"], axis=0)      # the forest learns rupees PER SQ FT (stable across plot sizes); prediction = rate x built-up area
    strat = df["house_type"]
    X_tr, X_te, y_tr, y_te, d_tr, d_te, r_tr, _ = train_test_split(X, y, df, y_rate, test_size=test_size, random_state=seed, stratify=strat)

    def make_pipeline() -> Pipeline:
        pre = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="error"), CATEGORICAL)], remainder="passthrough")
        return Pipeline([("pre", pre), ("rf", RandomForestRegressor(n_estimators=trees, min_samples_leaf=2, random_state=seed, n_jobs=-1))])

    pred = make_pipeline().fit(X_tr, r_tr).predict(X_te) * d_te["builtup_area_sqft"].to_numpy()[:, None]
    total_true, total_pred = y_te.sum(axis=1).to_numpy(), pred.sum(axis=1)
    # a deliberately simple baseline: built-up area x the training set's average rupees per sq ft (no house type, no floors, ...)
    base_rate = float((d_tr["total_cost"] / d_tr["builtup_area_sqft"]).mean())
    base_pred = d_te["builtup_area_sqft"].to_numpy() * base_rate
    metrics = {"train_rows": int(len(X_tr)), "test_rows": int(len(X_te)), "test_size": test_size, "random_state": seed, "split": "stratified by house_type",
               "mae": float(mean_absolute_error(total_true, total_pred)), "r2": float(r2_score(total_true, total_pred)),
               "mape_percent": _mape(total_true, total_pred),
               "baseline_area_times_average_rate_mae": float(mean_absolute_error(total_true, base_pred)),
               "baseline_area_times_average_rate_r2": float(r2_score(total_true, base_pred))}
    for i, c in enumerate(COMPONENTS):
        metrics[f"{c}_mae"] = float(mean_absolute_error(y_te[c], pred[:, i]))
        metrics[f"{c}_r2"] = float(r2_score(y_te[c], pred[:, i]))
    per_type = {}
    for t in house_types.IDS:
        m = (d_te["house_type"] == t).to_numpy()
        per_type[t] = {"test_rows": int(m.sum()), "train_rows": int((d_tr["house_type"] == t).sum()),
                       "mae": float(mean_absolute_error(total_true[m], total_pred[m])), "mape_percent": _mape(total_true[m], total_pred[m])}
    metrics["per_house_type"] = per_type
    real_mask = (d_te["data_source"] == "real").to_numpy()
    real_total = int((df["data_source"] == "real").sum())
    metrics["real_test_rows"] = int(real_mask.sum())
    if real_mask.sum() >= 20:
        metrics["real_rows_mae"], metrics["real_rows_r2"] = float(mean_absolute_error(total_true[real_mask], total_pred[real_mask])), float(r2_score(total_true[real_mask], total_pred[real_mask]))
    else:
        metrics["real_rows_note"] = "Fewer than 20 real rows were held out, so no real-world accuracy can be reported."

    final = make_pipeline().fit(X, y_rate)
    rf = final.named_steps["rf"]
    names = list(final.named_steps["pre"].get_feature_names_out())
    top = sorted(zip(names, rf.feature_importances_), key=lambda t: -t[1])[:8]
    digest = hashlib.sha256(pd.util.hash_pandas_object(df[NUMERIC + CATEGORICAL + COMPONENTS], index=False).values.tobytes()).hexdigest()[:8]
    ranges = {c: [float(df[c].min()), float(df[c].max())] for c in RAW_NUMERIC + ["plot_area_sqft", "coverage_ratio"]}
    bundle = {
        "format_version": FORMAT_VERSION, "pipeline": final, "numeric_features": NUMERIC, "categorical_features": CATEGORICAL, "targets": COMPONENTS,
        "total_is_sum_of_targets": True, "targets_are_per_sqft": True, "supported_house_types": list(house_types.IDS), "feature_ranges": ranges,
        "model_name": "RandomForestRegressor", "model_version": f"rf-{datetime.now(timezone.utc):%Y%m%d%H%M}-{digest}", "trained_at": datetime.now(timezone.utc).isoformat(),
        "training_rows": int(len(df)), "real_rows": real_total, "synthetic_or_unverified_rows": int(len(df) - real_total),
        "data_is_synthetic": real_total == 0, "experimental": real_total < REAL_ROWS_FOR_NON_EXPERIMENTAL,
        "source_dataset": os.path.basename(csv_path), "load_info": load_info, "metrics": metrics,
        "top_feature_importances": [{"feature": n, "importance": round(float(i), 4)} for n, i in top],
    }
    os.makedirs(os.path.dirname(model_path), exist_ok=True)
    joblib.dump(bundle, model_path)
    with open(os.path.join(os.path.dirname(model_path), "metrics.json"), "w", encoding="utf-8") as f:
        json.dump({k: v for k, v in bundle.items() if k != "pipeline"}, f, indent=2)
    return {k: v for k, v in bundle.items() if k != "pipeline"}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Train the BuildPro RandomForest cost model.")
    ap.add_argument("--csv", default=DEFAULT_CSV)
    ap.add_argument("--real", default=REAL_CSV, help="optional CSV of REAL project costs (default real_construction_data.csv)")
    ap.add_argument("--out", default=DEFAULT_MODEL)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--trees", type=int, default=300)
    a = ap.parse_args(argv)
    try:
        info = train(a.csv, a.out, a.seed, a.trees, real_path=a.real)
    except (FileNotFoundError, ValueError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    m = info["metrics"]
    print(f"Trained on {info['training_rows']} rows ({info['real_rows']} real, {info['synthetic_or_unverified_rows']} synthetic/unverified), all {len(info['supported_house_types'])} house types.")
    if info["load_info"]["unknown_house_type_values"]:
        print(f"WARNING: dropped rows with unknown house type values: {info['load_info']['unknown_house_type_values']}")
    print(f"Tested on {m['test_rows']} unseen rows (80/20 split, stratified by house type).")
    print(f"  Total cost (sum of the 3 parts)  MAE = Rs {m['mae']:,.0f}   R2 = {m['r2']:.4f}   MAPE = {m['mape_percent']:.1f}%")
    print(f"  Baseline (area x average Rs/sq ft) MAE = Rs {m['baseline_area_times_average_rate_mae']:,.0f}")
    for c in COMPONENTS:
        print(f"  {c:<14} MAE = Rs {m[c + '_mae']:,.0f}   R2 = {m[c + '_r2']:.4f}")
    print("  Per house type (test MAPE): " + ", ".join(f"{t} {v['mape_percent']:.0f}%" for t, v in m["per_house_type"].items()))
    print(f"Model saved to {a.out}")
    print("NOTE: EXPERIMENTAL - " + ("the dataset is synthetic; these numbers are NOT real-world accuracy." if info["data_is_synthetic"] else "see the real/synthetic row counts above."))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
