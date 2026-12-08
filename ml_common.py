"""Shared feature code for training and prediction (so both always build the model input in exactly the same way)."""
import pandas as pd

RAW_NUMERIC = ["plot_length_ft", "plot_width_ft", "floors", "bedrooms", "bathrooms", "builtup_area_sqft"]
DERIVED = ["plot_area_sqft", "coverage_ratio"]
NUMERIC = RAW_NUMERIC + DERIVED
CATEGORICAL = ["house_type"]
COMPONENTS = ["material_cost", "labour_cost", "other_cost"]     # the model predicts these three; total = their SUM (never a separate guess)


def add_features(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out["plot_area_sqft"] = out["plot_length_ft"] * out["plot_width_ft"]
    out["coverage_ratio"] = out["builtup_area_sqft"] / (out["plot_area_sqft"] * out["floors"])
    return out
