"""
Creates construction_data_synthetic.csv: 500 SYNTHETIC records covering EVERY house type in house_types.json (reproducible: fixed seed).

IMPORTANT - READ THIS:
  * These rows are NOT measured from real buildings and NOT real quotations. They are produced by the simple rule below.
  * The per-sq-ft levels in PROFILES are ILLUSTRATIVE ASSUMPTIONS written by the developer. They were not taken from invoices, and they were
    NOT tuned to match the rate-based estimator (that would make the "ML" a copy of it).
  * A model trained on this file only learns this rule. Its test accuracy says nothing about real-world accuracy. Every prediction is EXPERIMENTAL.
  * To use real data: put your own rows in real_construction_data.csv (see real_construction_data_TEMPLATE.csv) and run train_model.py.

Rule: total = built-up area x (per-sq-ft level of the house type) x (1 + 3 % per extra floor) x random 0.92-1.10;
      material ~ 60-68 %, labour ~ 22-28 %, other = the remainder.
Run:   python generate_dataset.py
"""
import csv
import random

import house_types

SEED = 2026
ROWS = 500
# id: (illustrative rupees per sq ft, bedroom choices, floor choices, minimum plot area in sq ft)
PROFILES = {
    "1bhk": (1450, [1], [1, 2], 600), "2bhk": (1550, [2], [1, 2], 700), "3bhk": (1650, [3], [1, 2, 3], 900), "4bhk": (1800, [4], [1, 2, 3], 1200),
    "duplex": (1900, [3, 4, 5], [2, 3], 1000), "villa": (2400, [4, 5, 6], [1, 2, 3], 2000), "traditional": (1600, [2, 3, 4], [1, 2], 900),
    "compact": (1500, [1, 2, 3], [1, 2], 600), "rental": (1500, [2, 3, 4], [1, 2, 3], 800), "modern-house": (1850, [3, 4], [1, 2, 3], 1200),
    "luxury-house": (2600, [4, 5, 6], [1, 2, 3], 2400), "farmhouse": (1700, [2, 3, 4], [1, 2], 2000),
    "contemporary-house": (2000, [3, 4, 5], [1, 2, 3], 1200), "kerala-house": (1950, [3, 4], [1, 2], 1200), "courtyard-house": (2100, [3, 4], [1, 2], 1500),
}
COLUMNS = ["plot_length_ft", "plot_width_ft", "floors", "house_type", "bedrooms", "bathrooms", "builtup_area_sqft",
           "material_cost", "labour_cost", "other_cost", "total_cost", "data_source"]


def make_rows(n=ROWS, seed=SEED):
    missing = [i for i in house_types.IDS if i not in PROFILES]
    if missing:
        raise SystemExit(f"generate_dataset.py has no profile for: {missing}. Add them to PROFILES.")
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        ht = house_types.IDS[i % len(house_types.IDS)]          # round-robin: every type gets 33-34 rows
        base, beds, floors_ok, min_area = PROFILES[ht]
        while True:
            length, width = rnd.choice(range(30, 91, 5)), rnd.choice(range(20, 61, 5))
            if length * width >= min_area:
                break
        floors = rnd.choice(floors_ok)
        builtup = round(length * width * rnd.uniform(0.45, 0.65) * floors)
        bedrooms = rnd.choice(beds)
        bathrooms = max(1, min(bedrooms + 1, bedrooms + rnd.choice([-1, 0, 0, 1])))
        total = builtup * base * (1 + 0.03 * (floors - 1)) * rnd.uniform(0.92, 1.10)
        material = round(total * rnd.uniform(0.60, 0.68))
        labour = round(total * rnd.uniform(0.22, 0.28))
        total = round(total)
        out.append([length, width, floors, ht, bedrooms, bathrooms, builtup, material, labour, total - material - labour, total, "synthetic"])
    rnd.shuffle(out)
    return out


def main(path="construction_data_synthetic.csv"):
    rows = make_rows()
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(COLUMNS)
        w.writerows(rows)
    print(f"Wrote {len(rows)} synthetic rows ({len(house_types.IDS)} house types) to {path}")


if __name__ == "__main__":
    main()
