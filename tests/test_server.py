import unittest
from fastapi.testclient import TestClient
from server import app, Plan, Query, validate_plan
from unittest.mock import patch

class BackendTests(unittest.TestCase):
    def setUp(self):
        self.c = TestClient(app)
        self.q = Query(question="Total revenue?", numeric=["Revenue"], categorical=["Region"], dates=[], categorical_rows=[{"Region":"North"}])
    def test_status(self):
        self.assertEqual(self.c.get("/api/status").status_code, 200)
    def test_frontend(self):
        self.assertIn("InsightFlow AI", self.c.get("/").text)
    def test_missing_model(self):
        with patch("server.MODEL", ""):
            self.assertEqual(self.c.post("/api/plan", json=self.q.model_dump()).status_code, 503)
    def test_validation(self):
        self.assertEqual(validate_plan(Plan(op="total", metric="Revenue"), self.q).metric, "Revenue")
        with self.assertRaises(ValueError):
            validate_plan(Plan(op="group_top", metric="Revenue", group="Fake"), self.q)
    def test_invalid_metric(self):
        with self.assertRaises(ValueError):
            validate_plan(Plan(op="total", metric="Fake"), self.q)
if __name__ == "__main__":
    unittest.main()
