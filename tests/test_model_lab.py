import unittest
from unittest.mock import AsyncMock,patch
from fastapi.testclient import TestClient
from server import app
from intelligence import hybrid_retrieve, chunk_document

class ModelLabTests(unittest.TestCase):
    def setUp(self):
        self.c=TestClient(app)

    def test_catalog_status(self):
        with patch("server.MODEL","demo"),patch("server.EMBED_MODEL","embed"),patch("server.model_catalog",new=AsyncMock(return_value=(True,["demo:latest","embed:latest"]))):
            r=self.c.get("/api/status")
            self.assertTrue(r.json()["llm_ready"])
            self.assertTrue(r.json()["embedding_ready"])

    def test_select_installed_model(self):
        with patch("server.MODEL",""),patch("server.EMBED_MODEL",""),patch("server.model_catalog",new=AsyncMock(return_value=(True,["demo:latest","embed:latest"]))):
            r=self.c.post("/api/model/configure",json={"model":"demo:latest","embedding_model":"embed:latest"})
            self.assertEqual(r.status_code,200)
            self.assertTrue(r.json()["llm_ready"])

    def test_reject_unknown_model(self):
        with patch("server.model_catalog",new=AsyncMock(return_value=(True,["known"]))):
            self.assertEqual(self.c.post("/api/model/configure",json={"model":"unknown"}).status_code,422)

    def test_eval_offline(self):
        r=self.c.post("/api/evaluate",json={"mode":"offline"})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()["passed"],4)
        self.assertEqual(r.json()["mode"],"offline")
        self.assertIsNone(r.json()["model"])

    def test_eval_without_model_rejects_live(self):
        with patch("server.MODEL",""):
            self.assertEqual(self.c.post("/api/evaluate",json={"mode":"live"}).status_code,409)

    def test_live_evaluator_mocked_checks_model_output(self):
        outputs=[{"op":"total","metric":"Revenue","group":None},
                 {"op":"group_top","metric":"Revenue","group":"Region"},
                 {"op":"count","metric":None,"group":None},
                 {"answer":"14 calendar days","citations":["S1"],"insufficient":False}]
        with patch("server.MODEL","mock-model"),patch("server.EMBED_MODEL",""),patch("server.model_json",new=AsyncMock(side_effect=outputs)) as model:
            r=self.c.post("/api/evaluate",json={"mode":"live"})
            self.assertEqual(r.status_code,200)
            self.assertEqual(r.json()["passed"],4)
            self.assertEqual(model.await_count,4)

    def test_live_count_repair_is_checked_against_sql_result(self):
        base=[{"op":"total","metric":"Revenue"},{"op":"group_top","metric":"Revenue","group":"Region"},{"op":"count","metric":"Revenue"}]
        doc={"answer":"14 calendar days","citations":["S1"],"insufficient":False}
        for retry,expected in [({"op":"count"},4),({"op":"count","metric":"Revenue"},3),({"op":"unsupported"},3)]:
            with self.subTest(retry=retry):
                with patch("server.MODEL","mock-model"),patch("server.EMBED_MODEL",""),patch("server.model_json",new=AsyncMock(side_effect=base+[retry,doc])) as model:
                    r=self.c.post("/api/evaluate",json={"mode":"live"})
                self.assertEqual(r.status_code,200,r.text)
                self.assertEqual(r.json()["passed"],expected)
                self.assertEqual(r.json()["checks"][2]["passed"],expected==4)
                self.assertEqual(model.await_count,5)

    def test_live_evaluator_detects_wrong_outputs(self):
        with patch("server.MODEL","mock-model"),patch("server.EMBED_MODEL",""),patch("server.model_json",new=AsyncMock(return_value={"op":"count"})):
            r=self.c.post("/api/evaluate",json={"mode":"live"})
            self.assertEqual(r.json()["passed"],1)
            self.assertEqual(r.json()["checks"][-1]["passed"],False)

    def test_hybrid_semantic_result_without_lexical_overlap(self):
        text=" ".join(["Warehouse inventory"]*61)
        n=len(chunk_document(text))
        sources=hybrid_retrieve(text,"stock",[[1.0,0.0]]+[[1.0,0.0]]*n)
        self.assertTrue(sources)
        self.assertEqual(sources[0]["id"],"S1")

    def test_invalid_embedding_rejected(self):
        with self.assertRaises(ValueError):hybrid_retrieve("some words","query",[[1.0],[1.0,2.0]])

    def test_invalid_embedding_falls_back(self):
        with patch("server.EMBED_MODEL","mock-embed"),patch("server.embedding_vectors",new=AsyncMock(return_value=[])):
            r=self.c.post("/api/document/ask",json={"text":"The return period is 14 calendar days.","question":"return period"})
            self.assertEqual(r.status_code,200)
            self.assertEqual(r.json()["retrieval_method"],"BM25 lexical")

if __name__=="__main__":unittest.main()
