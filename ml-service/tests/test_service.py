"""
Runs the REAL train.py and app.py. The CSV below is generated inside the test purely to exercise the code; it is not shipped as a model
and says nothing about real construction costs.   Run:  python -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import unittest

import joblib
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as svc  # noqa: E402
import train  # noqa: E402

TOKEN = "test-token-123"
TYPES = ["2 BHK", "3 BHK", "Duplex", "Villa"]


def synthetic_csv(path, with_parts=True, n=400, seed=7):
    rng = np.random.default_rng(seed)
    L = rng.integers(20, 80, n); W = rng.integers(20, 100, n); F = rng.integers(1, 4, n)
    H = rng.choice(TYPES, n); area = (L * W * 0.6 * F).round()
    mult = pd.Series(H).map({"2 BHK": 1.0, "3 BHK": 1.1, "Duplex": 1.25, "Villa": 1.6}).to_numpy()
    total = area * 1500 * mult + rng.normal(0, 20000, n)
    df = pd.DataFrame({"plot_length": L, "plot_width": W, "num_floors": F, "type": H, "built_up_area": area, "cost": total})
    if with_parts:
        df["material_cost"] = total * 0.6
        df["labour_cost"] = total * 0.3
    df.to_csv(path, index=False)
    return df


GOOD = {"plot_length_ft": 40, "plot_width_ft": 60, "floors": 2, "house_type": "Duplex", "builtup_area_sqft": 2900}


class TrainAndServe(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.csv = os.path.join(cls.tmp.name, "data.csv")
        cls.csv2 = os.path.join(cls.tmp.name, "total_only.csv")
        synthetic_csv(cls.csv); synthetic_csv(cls.csv2, with_parts=False)
        cls.model = os.path.join(cls.tmp.name, "model.pkl")
        cls.model2 = os.path.join(cls.tmp.name, "model_total_only.pkl")
        train.main(["--csv", cls.csv, "--out", cls.model, "--trees", "60"])
        train.main(["--csv", cls.csv2, "--out", cls.model2, "--trees", "60"])

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def client(self, model=None, token=TOKEN):
        return svc.create_app(model_path=model or self.model, token=token).test_client()

    def post(self, c, body, auth=f"Bearer {TOKEN}"):
        return c.post("/predict", data=json.dumps(body), content_type="application/json", headers={"Authorization": auth} if auth is not None else {})

    # ---- training
    def test_train_resolves_aliases_and_records_metadata(self):
        b = joblib.load(self.model)
        self.assertEqual(b["format_version"], 1)
        self.assertEqual(b["targets"], ["total_cost", "material_cost", "labour_cost"])
        self.assertIn("Duplex", b["known_house_types"])
        self.assertGreater(b["metrics"]["total_cost_r2"], 0.8)   # sanity: the pipeline really learned the synthetic pattern
        self.assertTrue(b["model_version"].startswith("rf-"))

    def test_train_rejects_a_dataset_without_required_columns(self):
        with self.assertRaises(SystemExit):
            train.train(pd.DataFrame({"foo": range(50), "cost": range(50)}))

    def test_train_refuses_tiny_datasets(self):
        df = pd.read_csv(self.csv).head(10)
        with self.assertRaises(SystemExit):
            train.train(df)

    # ---- auth
    def test_health_reports_loaded_model(self):
        r = self.client().get("/health"); self.assertEqual(r.status_code, 200)
        self.assertTrue(r.get_json()["model_loaded"])

    def test_predict_requires_the_shared_token(self):
        c = self.client()
        self.assertEqual(self.post(c, GOOD, auth=None).status_code, 401)
        self.assertEqual(self.post(c, GOOD, auth="Bearer wrong").status_code, 401)
        self.assertEqual(self.post(c, GOOD, auth="Basic abc").status_code, 401)

    def test_service_refuses_when_no_token_is_configured(self):
        c = svc.create_app(model_path=self.model, token="").test_client()
        self.assertEqual(self.post(c, GOOD, auth="Bearer ").status_code, 503)

    # ---- predictions
    def test_prediction_with_model_predicted_parts(self):
        r = self.post(self.client(), GOOD); self.assertEqual(r.status_code, 200)
        d = r.get_json()
        for k in ("total_cost", "material_cost", "labour_cost", "model_version", "model_name", "breakdown_method", "metadata"):
            self.assertIn(k, d)
        self.assertLessEqual(d["material_cost"] + d["labour_cost"], d["total_cost"] + 1)
        expected = 2900 * 1500 * 1.25                       # the synthetic ground truth for a Duplex
        self.assertLess(abs(d["total_cost"] - expected) / expected, 0.25)
        self.assertIn("model-predicted", d["breakdown_method"])
        self.assertTrue(d["metadata"]["house_type_seen_in_training"])

    def test_total_only_model_uses_and_discloses_the_planning_split(self):
        d = self.post(self.client(self.model2), GOOD).get_json()
        self.assertIn("planning-proportion", d["breakdown_method"])
        self.assertAlmostEqual(d["material_cost"] / d["total_cost"], 1800 / 2550, places=2)

    def test_unknown_house_type_is_flagged_not_hidden(self):
        d = self.post(self.client(), {**GOOD, "house_type": "Castle"}).get_json()
        self.assertFalse(d["metadata"]["house_type_seen_in_training"]); self.assertIn("not present in the training data", d["note"])

    def test_bigger_house_costs_more(self):
        a = self.post(self.client(), {**GOOD, "builtup_area_sqft": 1500}).get_json()["total_cost"]
        b = self.post(self.client(), {**GOOD, "builtup_area_sqft": 4500}).get_json()["total_cost"]
        self.assertGreater(b, a)

    # ---- validation
    def test_validation_rejects_bad_input(self):
        c = self.client()
        for bad in [{}, {**GOOD, "floors": 0}, {**GOOD, "floors": 2.5}, {**GOOD, "plot_length_ft": -1}, {**GOOD, "builtup_area_sqft": "x"},
                    {**GOOD, "house_type": ""}, {**GOOD, "house_type": "x" * 81}, {**GOOD, "floors": True}, {**GOOD, "plot_width_ft": 1e9}]:
            self.assertEqual(self.post(c, bad).status_code, 400, bad)
        self.assertEqual(c.post("/predict", data="not json", content_type="application/json", headers={"Authorization": f"Bearer {TOKEN}"}).status_code, 400)
        self.assertEqual(c.post("/predict", data="x" * 5000, content_type="application/json", headers={"Authorization": f"Bearer {TOKEN}"}).status_code, 413)

    # ---- missing / wrong model files: never invent a prediction
    def test_missing_model_file_gives_503_not_a_fake_number(self):
        c = self.client(model="/nonexistent/model.pkl")
        r = self.post(c, GOOD); self.assertEqual(r.status_code, 503)
        self.assertNotIn("total_cost", r.get_json()); self.assertEqual(c.get("/health").status_code, 503)

    def test_bare_sklearn_estimator_is_refused_with_instructions(self):
        from sklearn.ensemble import RandomForestRegressor
        bare = os.path.join(self.tmp.name, "bare.pkl")
        joblib.dump(RandomForestRegressor(n_estimators=3).fit([[1, 2], [3, 4], [5, 6]], [1, 2, 3]), bare)
        c = self.client(model=bare)
        r = self.post(c, GOOD); self.assertEqual(r.status_code, 503)
        self.assertIn("train.py", json.dumps(r.get_json()))

    def test_corrupt_model_file_is_reported(self):
        junk = os.path.join(self.tmp.name, "junk.pkl")
        with open(junk, "wb") as fh:
            fh.write(b"not a pickle")
        self.assertEqual(self.post(self.client(model=junk), GOOD).status_code, 503)


if __name__ == "__main__":
    unittest.main()
