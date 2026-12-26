import csv
from pathlib import Path
import unittest
from unittest.mock import AsyncMock,patch
from fastapi.testclient import TestClient
from server import app

class RealRetailTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        file=Path(__file__).resolve().parents[1]/"examples"/"InsightFlow_Real_Retail_Sales.csv"
        with file.open(encoding="utf-8",newline="") as f:
            cls.rows=list(csv.DictReader(f))
        for row in cls.rows:
            for field in ("Units","Revenue","Sales Lines"):
                row[field]=float(row[field])
        cls.schema={"numeric":["Units","Revenue","Sales Lines"],"categorical":["Country","Product"],"dates":["Date"]}
        cls.client=TestClient(app)

    def test_real_retail_sql_matches_browser(self):
        cases=[
            ({"op":"total","metric":"Revenue"},[[703890.73]]),
            ({"op":"total","metric":"Revenue","filter":{"column":"Country","op":"eq","value":"France"}},[[177954.08]]),
            ({"op":"group_top","metric":"Revenue","group":"Country"},[["Netherlands",272161.32]]),
            ({"op":"group_top","metric":"Revenue","group":"Date","period":"month"},[["2011-10",100750.44]]),
            ({"op":"count_distinct","group":"Country"},[[4]])
        ]
        for plan,expected in cases:
            with self.subTest(plan=plan):
                r=self.client.post("/api/sql",json={**self.schema,"plan":plan,"rows":self.rows})
                self.assertEqual(r.status_code,200,r.text)
                self.assertEqual(r.json()["rows"],expected)

    def test_real_categorical_values_block_unfiltered_model(self):
        body={**self.schema,"question":"Please describe France revenue",
              "categorical_rows":[{h:r[h] for h in self.schema["categorical"]} for r in self.rows]}
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})) as model:
            response=self.client.post("/api/plan",json=body)
        self.assertEqual(response.status_code,422)
        self.assertEqual(model.await_count,0)

    def test_monthly_summary_chronology_and_rankings_match_browser(self):
        from subprocess import check_output
        import json
        root=Path(__file__).resolve().parents[1]
        script="""
import {readFileSync} from 'node:fs';
import {clean,parseCSV} from './src/engine.js';
import {previewQuery} from './src/query.ts';
const data=clean(parseCSV(readFileSync('examples/InsightFlow_Real_Retail_Sales.csv','utf8')));
const base={metric:'Revenue',group:'Date',period:'month'};
const plans=[{...base,op:'group_summary'}, {...base,op:'group_top',limit:3}, {...base,op:'group_bottom',limit:3},
 {metric:'Revenue',group:'Date',op:'group_summary'}, {metric:'Revenue',group:'Country',op:'group_summary'}];
console.log(JSON.stringify(plans.map(plan=>({plan,...previewQuery(plan,data,data.rows)}))));
"""
        browser=json.loads(check_output(["node","--input-type=module","-e",script],cwd=root,text=True))
        rounded=lambda rows:[[round(value,2) if isinstance(value,(float,int)) else value for value in row] for row in rows]
        for case in browser:
            with self.subTest(plan=case["plan"]):
                response=self.client.post("/api/sql",json={**self.schema,"plan":case["plan"],"rows":self.rows})
                self.assertEqual(response.status_code,200,response.text)
                actual=response.json()
                self.assertEqual(actual["sql"],case["sql"])
                self.assertEqual(actual["rows"],rounded(case["rows"]))
        monthly=browser[0]["rows"]
        self.assertEqual([row[0] for row in monthly],["2010-12"]+[f"2011-{m:02d}" for m in range(1,12)])
        self.assertAlmostEqual(sum(row[1] for row in monthly),703890.73,places=2)
        self.assertEqual(browser[1]["rows"][0][0],"2011-10")
        self.assertEqual([row[1] for row in browser[2]["rows"]],sorted(row[1] for row in browser[2]["rows"]))
