import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
from server import app

BASE={"numeric":["Revenue"],"categorical":["Region","Category"],"dates":[],
      "categorical_rows":[{"Region":"North","Category":"Electronics"},{"Region":"South","Category":"Home & Living"}]}

class FilterSafetyTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)

    def check_rejected(self,body):
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})) as call:
            response=self.client.post("/api/plan",json=body)
        self.assertEqual(response.status_code,422,response.text)
        self.assertEqual(call.await_count,0)

    def test_value_question_never_calls_model(self):
        for question in ["Revenue from North","North revenue","Revenue of Electronics","What did we earn from North?","Home and Living revenue","North and South revenue"]:
            with self.subTest(question=question):
                self.check_rejected({**BASE,"question":question})

    def test_required_context_cannot_be_omitted(self):
        body={**BASE,"question":"North revenue"}
        del body["categorical_rows"]
        self.check_rejected(body)
        # Old optional flat values are not accepted as a substitute.
        self.check_rejected({**body,"values":[]})

    def test_empty_or_incomplete_context_rejected(self):
        for rows in ([],[{}],[{"Region":"North"}],[{"Region":"North","Category":"Electronics"},{"Region":"South"}]):
            with self.subTest(rows=rows):
                self.check_rejected({**BASE,"question":"What is total revenue?","categorical_rows":rows})

    def test_unknown_filter_shorthand_refused(self):
        for question in ["Mars revenue","New Zealand revenue","Revenue of Mars","Total revenue of Mars","Total Mars revenue","Revenue from Mars","What is total revenue excluding Mars?"]:
            with self.subTest(question=question):
                self.check_rejected({**BASE,"question":question})

    def test_unfiltered_questions_keep_working_and_data_not_sent_to_model(self):
        for question in ["What is total revenue?","Identify our strongest region by revenue","Which region is performing best in terms of revenue?","What was total revenue?"]:
            with self.subTest(question=question):
                with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})) as call:
                    response=self.client.post("/api/plan",json={**BASE,"question":question})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(call.await_count,1)
                self.assertEqual(set(call.await_args.args[1]),{"question","numeric","categorical","dates"})

    def test_numeric_only_dataset_keeps_working(self):
        body={"question":"What is total revenue?","numeric":["Revenue"],"categorical":[],"dates":[],"categorical_rows":[{},{}]}
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})) as call:
            response=self.client.post("/api/plan",json=body)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(call.await_count,1)

    def test_actual_empty_category_allowed(self):
        body={**BASE,"question":"What is total revenue?","categorical_rows":[{"Region":"","Category":None}]}
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})):
            response=self.client.post("/api/plan",json=body)
        self.assertEqual(response.status_code,200,response.text)
