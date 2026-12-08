"""
Train the BuildPro construction-cost model from YOUR dataset (e.g. construction_data_synthetic.csv).

    python train.py --csv construction_data_synthetic.csv --out construction_cost_model.pkl

Expected columns (aliases are accepted, see COLUMN_ALIASES):
    plot_length_ft, plot_width_ft, floors, house_type, builtup_area_sqft          (features)
    total_cost                                                                    (target; required)
    material_cost, labour_cost                                                    (targets; optional - enable a real breakdown)

The saved file is a self-describing bundle (preprocessing + RandomForestRegressor + metadata) so the service never has to guess how
house_type was encoded. NOTE: .pkl/.joblib files are Python pickles; only load files you created or trust.
"""
from __future__ import annotations

import argparse
import hashlib
import json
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

FORMAT_VERSION = 1
NUMERIC = ["plot_length_ft", "plot_width_ft", "floors", "builtup_area_sqft"]
CATEGORICAL = ["house_type"]
COLUMN_ALIASES = {
    "plot_length_ft": ["plot_length_ft", "plot_length", "length", "length_ft", "plot_length_feet"],
    "plot_width_ft": ["plot_width_ft", "plot_width", "width", "width_ft", "plot_width_feet"],
    "floors": ["floors", "num_floors", "number_of_floors", "storeys", "stories"],
    "house_type": ["house_type", "type", "building_type", "house_style"],
    "builtup_area_sqft": ["builtup_area_sqft", "built_up_area", "builtup_area", "built_up_area_sqft", "area_sqft", "total_area"],
    "total_cost": ["total_cost", "cost", "construction_cost", "estimated_cost", "total_construction_cost"],
    "material_cost": ["material_cost", "materials_cost"],
    "labour_cost": ["labour_cost", "labor_cost"],
}


def resolve_columns(df: pd.DataFrame) -> dict[str, str]:
    lower = {c.lower().strip(): c for c in df.columns}
    found: dict[str, str] = {}
    for canonical, aliases in COLUMN_ALIASES.items():
        for a in aliases:
            if a in lower:
                found[canonical] = lower[a]
                break
    missing = [c for c in NUMERIC + CATEGORICAL + ["total_cost"] if c not in found]
    if missing:
        raise SystemExit(f"Dataset is missing required column(s): {missing}. Columns found: {list(df.columns)}")
    return found


def train(df: pd.DataFrame, seed: int = 42, n_estimators: int = 300, source_name: str = "dataset") -> dict:
    cols = resolve_columns(df)
    work = pd.DataFrame({c: df[cols[c]] for c in NUMERIC + CATEGORICAL})
    work["house_type"] = work["house_type"].astype(str).str.strip()
    target_names = ["total_cost"] + [t for t in ("material_cost", "labour_cost") if t in cols]
    y = pd.DataFrame({t: pd.to_numeric(df[cols[t]], errors="coerce") for t in target_names})
    for c in NUMERIC:
        work[c] = pd.to_numeric(work[c], errors="coerce")
    ok = work.notna().all(axis=1) & y.notna().all(axis=1) & (y["total_cost"] > 0) & (work["builtup_area_sqft"] > 0)
    dropped = int((~ok).sum())
    work, y = work[ok], y[ok]
    if len(work) < 30:
        raise SystemExit(f"Only {len(work)} usable rows after cleaning; need at least 30 to train and evaluate.")

    pre = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL)], remainder="passthrough")
    pipe = Pipeline([("pre", pre), ("rf", RandomForestRegressor(n_estimators=n_estimators, random_state=seed, n_jobs=-1))])
    target = y if len(target_names) > 1 else y["total_cost"]
    Xtr, Xte, ytr, yte = train_test_split(work, target, test_size=0.2, random_state=seed)
    pipe.fit(Xtr, ytr)
    pred = pipe.predict(Xte)
    yte_total = (yte["total_cost"] if isinstance(yte, pd.DataFrame) else yte).to_numpy()
    pred_total = (pred[:, 0] if pred.ndim == 2 else pred)
    metrics = {
        "holdout_rows": int(len(Xte)),
        "total_cost_mae": float(mean_absolute_error(yte_total, pred_total)),
        "total_cost_r2": float(r2_score(yte_total, pred_total)),
    }
    pipe.fit(work, target)  # final model on all usable rows

    ratio = None
    if "material_cost" not in cols or "labour_cost" not in cols:
        ratio = None  # the service falls back to documented planning proportions and says so in every response
    names = list(pipe.named_steps["pre"].get_feature_names_out())
    imp = pipe.named_steps["rf"].feature_importances_
    top = sorted(zip(names, imp), key=lambda t: -t[1])[:8]
    digest = hashlib.sha256(pd.util.hash_pandas_object(work, index=False).values.tobytes()).hexdigest()[:8]
    return {
        "format_version": FORMAT_VERSION,
        "pipeline": pipe,
        "numeric_features": NUMERIC,
        "categorical_features": CATEGORICAL,
        "targets": target_names,
        "known_house_types": sorted(work["house_type"].unique().tolist()),
        "model_name": "RandomForestRegressor",
        "model_version": f"rf-{datetime.now(timezone.utc):%Y%m%d}-{digest}",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "training_rows": int(len(work)),
        "dropped_rows": dropped,
        "source_dataset": source_name,
        "metrics": metrics,
        "top_feature_importances": [{"feature": n, "importance": round(float(i), 4)} for n, i in top],
        "cost_split_ratio": ratio,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", required=True)
    ap.add_argument("--out", default="construction_cost_model.pkl")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--trees", type=int, default=300)
    a = ap.parse_args(argv)
    df = pd.read_csv(a.csv)
    bundle = train(df, seed=a.seed, n_estimators=a.trees, source_name=a.csv.split("/")[-1])
    joblib.dump(bundle, a.out)
    print(json.dumps({k: v for k, v in bundle.items() if k != "pipeline"}, indent=2, default=str))
    print(f"\nSaved {a.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
