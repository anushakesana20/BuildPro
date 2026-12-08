"""Python tests: all house types, training, prediction, reconciliation, API. Run from the project folder:  python -m unittest discover -s tests_py -v"""
import json, os, re, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import pandas as pd
import generate_dataset as gd
import house_types as ht
import predict_cost as pc
import train_model as tm
import ml_api

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GOOD = {"plot_length_ft": 40, "plot_width_ft": 60, "floors": 2, "house_type": "duplex", "bedrooms": 3, "bathrooms": 3, "builtup_area_sqft": 3000}
CONFIGS = [  # (L, W, floors, bedrooms, bathrooms, builtup)
    (30, 40, 1, 2, 2, 700), (40, 60, 1, 3, 2, 1300), (40, 60, 2, 4, 3, 2400), (50, 80, 2, 4, 4, 4200), (50, 80, 3, 5, 4, 5800),
]


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.csv = os.path.join(cls.tmp.name, "d.csv")
        gd.main(cls.csv)
        cls.model = os.path.join(cls.tmp.name, "model", "m.pkl")
        cls.info = tm.train(cls.csv, cls.model, real_path=None)
        cls.bundle = pc.load_model(cls.model)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()


class TestHouseTypeList(unittest.TestCase):
    def test_json_matches_the_app_source(self):
        src = open(os.path.join(ROOT, "src", "data", "constants.ts"), encoding="utf-8").read()
        app = [(m.group(1), m.group(2)) for m in re.finditer(r"id: '([^']+)',\s*name: '([^']+)'", src)]
        self.assertEqual(app, [(t["id"], t["name"]) for t in ht.HOUSE_TYPES])
        self.assertEqual(len(app), 15)

    def test_names_ids_and_loose_spellings_all_map(self):
        for t in ht.HOUSE_TYPES:
            self.assertEqual(ht.normalize(t["name"]), t["id"])
            self.assertEqual(ht.normalize(t["id"]), t["id"])
            self.assertEqual(ht.normalize("  " + t["name"].upper() + " "), t["id"])
        self.assertEqual(ht.normalize("Kerala House"), "kerala-house")
        self.assertIsNone(ht.normalize("castle"))
        self.assertIsNone(ht.normalize(None))


class TestDataset(unittest.TestCase):
    def test_shipped_dataset_covers_every_type_with_500_rows(self):
        df = pd.read_csv(tm.DEFAULT_CSV)
        self.assertEqual(len(df), 500)
        self.assertEqual(set(df["house_type"]), set(ht.IDS))
        self.assertGreaterEqual(df["house_type"].value_counts().min(), 30)
        self.assertTrue((df["data_source"] == "synthetic").all())          # nothing is passed off as real
        self.assertTrue(((df.material_cost + df.labour_cost + df.other_cost) == df.total_cost).all())
        self.assertTrue((df.other_cost > 0).all())
        self.assertTrue((df.builtup_area_sqft <= df.plot_length_ft * df.plot_width_ft * df.floors).all())

    def test_generator_is_reproducible(self):
        self.assertEqual(gd.make_rows(), gd.make_rows())


class TestTraining(Base):
    def test_80_20_stratified_split_and_every_type_is_tested(self):
        m = self.info["metrics"]
        self.assertEqual((m["train_rows"], m["test_rows"]), (400, 100))
        self.assertEqual(set(m["per_house_type"]), set(ht.IDS))
        for t, v in m["per_house_type"].items():
            self.assertGreaterEqual(v["test_rows"], 5, t)
            self.assertGreaterEqual(v["train_rows"], 20, t)

    def test_metrics_are_measured_not_constants(self):
        from sklearn.model_selection import train_test_split
        from sklearn.metrics import mean_absolute_error
        from sklearn.ensemble import RandomForestRegressor
        from sklearn.compose import ColumnTransformer
        from sklearn.preprocessing import OneHotEncoder
        from sklearn.pipeline import Pipeline
        from ml_common import NUMERIC, CATEGORICAL, COMPONENTS
        df, _ = tm.load_data(self.csv)
        X, y, rate = df[NUMERIC + CATEGORICAL], df[COMPONENTS], df[COMPONENTS].div(df.builtup_area_sqft, axis=0)
        Xtr, Xte, ytr, yte, rtr, _ = train_test_split(X, y, rate, test_size=0.2, random_state=42, stratify=df.house_type)
        p = Pipeline([("pre", ColumnTransformer([("c", OneHotEncoder(), CATEGORICAL)], remainder="passthrough")),
                      ("rf", RandomForestRegressor(n_estimators=300, min_samples_leaf=2, random_state=42, n_jobs=-1))]).fit(Xtr, rtr)
        pred = p.predict(Xte) * Xte["builtup_area_sqft"].to_numpy()[:, None]
        self.assertAlmostEqual(mean_absolute_error(yte.sum(axis=1), pred.sum(axis=1)), self.info["metrics"]["mae"], places=2)

    def test_beats_the_naive_area_times_average_baseline(self):
        m = self.info["metrics"]
        self.assertLess(m["mae"], m["baseline_area_times_average_rate_mae"])

    def test_every_type_must_be_present_or_training_refuses(self):
        df = pd.read_csv(self.csv)
        bad = os.path.join(self.tmp.name, "missing_type.csv")
        df[df.house_type != "villa"].to_csv(bad, index=False)
        with self.assertRaises(ValueError) as cm:
            tm.train(bad, os.path.join(self.tmp.name, "x.pkl"), real_path=None)
        self.assertIn("villa", str(cm.exception))

    def test_display_names_in_a_csv_are_normalised_and_unknown_types_are_reported(self):
        df = pd.read_csv(self.csv)
        names = {t["id"]: t["name"] for t in ht.HOUSE_TYPES}
        df["house_type"] = df["house_type"].map(names)
        df.loc[0, "house_type"] = "Castle"
        p = os.path.join(self.tmp.name, "names.csv")
        df.to_csv(p, index=False)
        info = tm.train(p, os.path.join(self.tmp.name, "n.pkl"), real_path=None)
        self.assertEqual(info["load_info"]["unknown_house_type_values"], ["Castle"])
        self.assertEqual(info["training_rows"], 499)

    def test_real_rows_are_counted_and_unverified_data_is_not_called_real(self):
        real = pd.read_csv(self.csv).head(40).drop(columns=["data_source"])      # TEST FIXTURE ONLY (temp dir), not shipped
        rp = os.path.join(self.tmp.name, "real.csv")
        real.to_csv(rp, index=False)
        info = tm.train(self.csv, os.path.join(self.tmp.name, "r.pkl"), real_path=rp)
        self.assertEqual(info["real_rows"], 40)
        self.assertFalse(info["data_is_synthetic"])
        self.assertTrue(info["experimental"])                  # < 100 real rows: still experimental
        self.assertIn("real_rows_note", info["metrics"] if info["metrics"]["real_test_rows"] < 20 else {"real_rows_note": 1})
        unspecified = os.path.join(self.tmp.name, "u.csv")
        pd.read_csv(self.csv).drop(columns=["data_source"]).to_csv(unspecified, index=False)
        self.assertEqual(tm.train(unspecified, os.path.join(self.tmp.name, "u.pkl"), real_path=None)["real_rows"], 0)

    def test_total_is_not_a_separate_model_and_nothing_is_tuned_to_the_rate_estimator(self):
        for f in ("train_model.py", "predict_cost.py", "ml_common.py"):
            code = open(os.path.join(ROOT, f), encoding="utf-8").read()
            code = re.sub(r'"""[\s\S]*?"""', "", code)
            self.assertNotRegex(code.lower(), r"multiplier|scale_to|rate_based|costengine|calibrat")
        self.assertEqual(self.bundle["targets"], ["material_cost", "labour_cost", "other_cost"])


class TestPredictAllTypes(Base):
    def test_every_supported_type_with_several_configurations(self):
        n = 0
        for t in ht.HOUSE_TYPES:
            for (L, W, fl, bed, bath, bu) in CONFIGS:
                for label in (t["name"], t["id"]):
                    out = pc.predict({"plot_length_ft": L, "plot_width_ft": W, "floors": fl, "house_type": label, "bedrooms": bed, "bathrooms": bath, "builtup_area_sqft": bu}, self.bundle)
                    self.assertEqual(out["house_type_id"], t["id"])
                    self.assertEqual(out["predicted_material_cost"] + out["predicted_labour_cost"] + out["predicted_other_cost"], out["predicted_total_cost"])   # reconciles exactly
                    self.assertGreater(out["predicted_total_cost"], 0)
                    self.assertTrue(out["experimental"] and out["data_is_synthetic"])
                    n += 1
        self.assertEqual(n, 15 * 5 * 2)

    def test_house_type_changes_the_prediction(self):
        b = self.bundle
        base = {**GOOD, "builtup_area_sqft": 3000}
        cheap = pc.predict({**base, "house_type": "1bhk"}, b)["predicted_total_cost"]
        dear = pc.predict({**base, "house_type": "luxury-house"}, b)["predicted_total_cost"]
        self.assertGreater(dear, cheap * 1.2)

    def test_bigger_house_costs_more(self):
        small = pc.predict({**GOOD, "builtup_area_sqft": 1200, "floors": 1}, self.bundle)["predicted_total_cost"]
        big = pc.predict({**GOOD, "builtup_area_sqft": 4500, "floors": 3}, self.bundle)["predicted_total_cost"]
        self.assertGreater(big, small)

    def test_unsupported_type_is_rejected_not_silently_guessed(self):
        with self.assertRaises(pc.PredictionError) as cm:
            pc.predict({**GOOD, "house_type": "castle"}, self.bundle)
        self.assertIn("duplex", str(cm.exception))

    def test_invalid_input_rejected(self):
        for bad in ({**GOOD, "floors": 0}, {**GOOD, "builtup_area_sqft": "x"}, {**GOOD, "house_type": ""}, {**GOOD, "plot_length_ft": float("nan")},
                    {**GOOD, "builtup_area_sqft": 9000}, []):
            with self.assertRaises(pc.PredictionError):
                pc.predict(bad, self.bundle)

    def test_out_of_range_inputs_give_a_warning(self):
        out = pc.predict({"plot_length_ft": 120, "plot_width_ft": 100, "floors": 2, "house_type": "villa", "bedrooms": 4, "bathrooms": 4, "builtup_area_sqft": 9000}, self.bundle)
        self.assertTrue(out["input_warnings"])
        self.assertFalse(pc.predict(GOOD, self.bundle)["input_warnings"])

    def test_missing_or_old_model_message(self):
        with self.assertRaises(pc.PredictionError):
            pc.load_model(os.path.join(self.tmp.name, "nope.pkl"))


class TestApi(Base):
    def setUp(self):
        self.c = ml_api.create_app(self.model, self.csv).test_client()

    def test_health_info_and_house_types(self):
        self.assertEqual(self.c.get("/api/health").get_json()["status"], "ok")
        i = self.c.get("/api/model-info").get_json()
        self.assertEqual(i["metrics"]["test_rows"], 100)
        self.assertEqual(set(i["supported_house_types"]), set(ht.IDS))
        self.assertEqual(len(self.c.get("/api/house-types").get_json()["house_types"]), 15)

    def test_predict_every_type_over_http_by_name(self):
        for t in ht.HOUSE_TYPES:
            r = self.c.post("/api/predict", json={**GOOD, "house_type": t["name"]})
            self.assertEqual(r.status_code, 200, t["name"])
            b = r.get_json()
            self.assertEqual(b["predicted_material_cost"] + b["predicted_labour_cost"] + b["predicted_other_cost"], b["predicted_total_cost"])

    def test_predict_bad_input_400_and_unknown_type_400(self):
        self.assertEqual(self.c.post("/api/predict", json={**GOOD, "floors": 9}).status_code, 400)
        r = self.c.post("/api/predict", json={**GOOD, "house_type": "castle"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("Supported", r.get_json()["details"])

    def test_cors_only_for_allowed_origin(self):
        ok = self.c.get("/api/health", headers={"Origin": "http://localhost:5173"})
        self.assertEqual(ok.headers.get("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertIsNone(self.c.get("/api/health", headers={"Origin": "http://evil.example"}).headers.get("Access-Control-Allow-Origin"))

    def test_retrain_reloads_and_still_supports_all_types(self):
        r = self.c.post("/api/retrain", environ_overrides={"REMOTE_ADDR": "127.0.0.1"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(self.c.get("/api/model-info").get_json()["supported_house_types"]), set(ht.IDS))
        self.assertEqual(self.c.post("/api/predict", json=GOOD).status_code, 200)

    def test_retrain_refused_from_other_machine_and_when_disabled(self):
        self.assertEqual(self.c.post("/api/retrain", environ_overrides={"REMOTE_ADDR": "10.0.0.5"}).status_code, 403)
        os.environ["ML_API_RETRAIN"] = "off"
        try:
            self.assertEqual(self.c.post("/api/retrain", environ_overrides={"REMOTE_ADDR": "127.0.0.1"}).status_code, 403)
        finally:
            del os.environ["ML_API_RETRAIN"]

    def test_no_model_gives_503_not_a_made_up_number(self):
        r = ml_api.create_app(os.path.join(self.tmp.name, "missing.pkl"), self.csv).test_client().post("/api/predict", json=GOOD)
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("predicted_total_cost", r.get_json())


if __name__ == "__main__":
    unittest.main()
