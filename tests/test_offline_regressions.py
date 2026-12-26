"""Exercise the actual JS planner and browser calculation against FastAPI/SQLite."""
import json
from pathlib import Path
import shutil
import subprocess
import unittest
from fastapi.testclient import TestClient
from server import app
from intelligence import compile_sql, execute_dataset, retrieve

HERE = Path(__file__).resolve().parent
CASES=json.loads((HERE/"offline_cases.json").read_text(encoding="utf-8"))

class OfflineParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which("node"):
            raise unittest.SkipTest("Node 22.18+ or 24 is required for browser/Python parity tests")
        result=subprocess.run(["node",str(HERE/"browser_fixture.mjs")],capture_output=True,text=True,encoding="utf-8",check=True)
        cls.browser=json.loads(result.stdout)
        cls.client=TestClient(app)

    def assert_parity(self, data, plan, result, expected):
        response=self.client.post("/api/sql",json={"plan":plan,**{k:data[k] for k in ("numeric","categorical","dates","rows")}})
        self.assertEqual(response.status_code,200,response.text)
        sql=response.json()
        self.assertEqual(sql["rows"],expected)
        self.assertEqual(sql["rows"],result["rows"])
        self.assertEqual(sql["columns"],result["columns"])
        self.assertEqual(sql["sql"],result["sql"])
        self.assertEqual(sql["record_count"],result["record_count"])

    def test_all_question_plans_match_sqlite(self):
        for case,actual in zip(CASES["questions"],self.browser["questions"],strict=True):
            with self.subTest(case=case["name"]):
                self.assertEqual(actual["plan"],case["plan"])
                if case["expected"] is None:
                    self.assertIsNone(actual["result"])
                else:
                    self.assert_parity(self.browser["dataset"],actual["plan"],actual["result"],case["expected"])

    def test_both_imports_match_sqlite(self):
        for case,actual in zip(CASES["imports"],self.browser["imports"],strict=True):
            with self.subTest(case=case["name"]):
                self.assertEqual(actual["data"]["numeric"],["Revenue"])
                self.assert_parity(actual["data"],actual["plan"],actual["result"],case["expected"])

    def test_return_period_matches_browser(self):
        doc=CASES["document"]
        r=self.client.post("/api/document/ask",json={"text":doc["text"],"question":doc["question"],"use_llm":False})
        self.assertEqual(r.status_code,200)
        result=r.json()
        self.assertFalse(result["insufficient"])
        self.assertEqual(result["sources"],self.browser["document"]["sources"])
        self.assertIn(doc["expected"],result["sources"][0]["text"])

class BackendRegressionTests(unittest.TestCase):
    def test_filter_injection_cannot_change_sql(self):
        value="O'Brien' OR 1=1 --"
        plan={"op":"total","metric":"Revenue","filter":{"column":"Region","op":"eq","value":value}}
        result=execute_dataset(plan,["Revenue"],["Region"],[],[{"Revenue":7,"Region":value},{"Revenue":99,"Region":"other"}])
        self.assertEqual(result["rows"],[[7]])
        self.assertIn("O''Brien",result["sql"])
    def test_unknown_fields_rejected(self):
        for plan in [{"op":"total","metric":"Salary"},{"op":"total","metric":"Revenue","filter":{"column":"Other","op":"eq","value":"North"}},{"op":"group_top","metric":"Revenue","group":"Region","limit":0},{"op":"group_summary","metric":"Revenue","group":"Region","aggregate":"median"}]:
            with self.subTest(plan=plan):
                with self.assertRaises(ValueError):
                    compile_sql(plan,["Revenue"],["Region"],[])
    def test_return_plural_retrieval(self):
        self.assertIn("14 days",retrieve("Returns are accepted within 14 days.","What is the return period?")[0]["text"])
