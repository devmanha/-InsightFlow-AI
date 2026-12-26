import json
import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
from intelligence import compile_sql,execute_dataset,retrieve,validate_grounded_answer
from server import app

class IntelligenceTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)
        self.numeric=["Revenue"]
        self.categories=["Region"]
        self.dates=[]
        self.rows=[{"Region":"North","Revenue":100},{"Region":"South","Revenue":200},{"Region":"South","Revenue":25},{"Region":"North","Revenue":""}]
        self.text="Return policy: customers may request returns within fourteen days of delivery. Refunds take seven business days."
    def test_sql_total_and_null(self):
        r=execute_dataset({"op":"total","metric":"Revenue"},self.numeric,self.categories,self.dates,self.rows)
        self.assertEqual(r["rows"],[[325.0]])
        self.assertIn("SUM",r["sql"])
    def test_sql_group(self):
        r=execute_dataset({"op":"group_top","metric":"Revenue","group":"Region"},self.numeric,self.categories,self.dates,self.rows)
        self.assertEqual(r["rows"],[["South",225.0]])
    def test_sql_count(self):
        self.assertEqual(execute_dataset({"op":"count"},self.numeric,self.categories,self.dates,self.rows)["rows"],[[4]])
    def test_unsafe_operation(self):
        with self.assertRaises(ValueError):compile_sql({"op":"DROP TABLE dataset"},self.numeric,self.categories,self.dates)
    def test_unknown_column(self):
        with self.assertRaises(ValueError):compile_sql({"op":"total","metric":"Revenue; DROP TABLE dataset"},self.numeric,self.categories,self.dates)
    def test_quote_identifier_safely(self):
        col='Sales"Amount'
        r=execute_dataset({"op":"total","metric":col},[col],[],[],[{col:10}])
        self.assertEqual(r["rows"],[[10]])
    def test_sql_endpoint(self):
        r=self.client.post("/api/sql",json={"plan":{"op":"group_top","metric":"Revenue","group":"Region"},"numeric":self.numeric,"categorical":self.categories,"dates":self.dates,"rows":self.rows})
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()["rows"],[["South",225.0]])
    def test_sql_injection_rejected(self):
        r=self.client.post("/api/sql",json={"plan":{"op":"count; DELETE FROM dataset"},"numeric":self.numeric,"categorical":self.categories,"dates":[],"rows":self.rows})
        self.assertEqual(r.status_code,422)
    def test_relevant_document(self):
        s=retrieve(self.text,"How many days for returns?")
        self.assertIn("fourteen days",s[0]["text"])
    def test_irrelevant_document(self):
        self.assertEqual(retrieve(self.text,"quantum reactor astrophysics"),[])
    def test_citation_rejection(self):
        with self.assertRaises(ValueError):validate_grounded_answer({"answer":"14 days","citations":["INVALID"]},retrieve(self.text,"returns"))
    def test_document_retrieval_endpoint(self):
        r=self.client.post("/api/document/ask",json={"text":self.text,"question":"What are the returns rules?"})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()["mode"],"retrieval")
        self.assertTrue(r.json()["sources"])
    def test_document_model_adapter_mocked(self):
        mocked={"answer":"Customers have fourteen days to request a return.","citations":["S1"],"insufficient":False}
        with patch("server.MODEL","local-test-model"),patch("server.model_json",new=AsyncMock(return_value=mocked)):
            r=self.client.post("/api/document/ask",json={"text":self.text,"question":"What are the returns rules?","use_llm":True})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()["mode"],"llm")
        self.assertEqual(r.json()["citations"],["S1"])
    def test_model_plan_mocked(self):
        with patch("server.MODEL","local-test-model"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue","group":None})):
            r=self.client.post("/api/plan",json={"question":"total revenue","numeric":self.numeric,"categorical":self.categories,"dates":[],"categorical_rows":[{h:str(r[h]) if r.get(h) is not None else None for h in self.categories} for r in self.rows]})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()["plan"]["op"],"total")
    def test_model_plan_invalid_mocked(self):
        with patch("server.MODEL","local-test-model"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Unknown"})):
            r=self.client.post("/api/plan",json={"question":"total revenue","numeric":self.numeric,"categorical":self.categories,"dates":[],"categorical_rows":[{h:str(r[h]) if r.get(h) is not None else None for h in self.categories} for r in self.rows]})
        self.assertEqual(r.status_code,422)
    def test_invalid_pdf(self):
        r=self.client.post("/api/document/extract",files={"file":("invalid.pdf",b"not a PDF","application/pdf")})
        self.assertEqual(r.status_code,422)

if __name__=="__main__":unittest.main()
