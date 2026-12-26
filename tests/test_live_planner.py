import json
import unittest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
import httpx
from server import app, model_json, planner_schema, Query

QUERY={"question":"What is total revenue?","numeric":["Revenue"],"categorical":["Region"],"dates":[],"categorical_rows":[{"Region":"North"},{"Region":"South"}],"metric":"Revenue","group":"Region"}

class StructuredPlannerTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)

    def test_dynamic_schema_sends_allowed_columns_not_dashboard_defaults(self):
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Revenue"})) as call:
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,200,response.text)
        args,kwargs=call.await_args
        self.assertEqual(kwargs["schema"]["properties"]["metric"]["anyOf"][0]["enum"],["Revenue"])
        self.assertNotIn("metric",args[1])
        self.assertNotIn("group",args[1])
        self.assertIn("unsupported",kwargs["schema"]["properties"]["op"]["enum"])
        self.assertFalse(kwargs["schema"]["additionalProperties"])

    def test_invalid_plan_retries_and_validates_second(self):
        reply=[{"op":"total","metric":"Salary"},{"op":"total"},{"op":"total","metric":"Revenue"}]
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=reply)) as call:
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(call.await_count,3)
        self.assertIn("previous response was invalid",call.await_args_list[1].args[0])
        self.assertEqual(set(call.await_args_list[1].kwargs["schema"]["properties"]),{"op"})
        self.assertEqual(set(call.await_args.kwargs["schema"]["properties"]),{"op","metric"})
        self.assertEqual(response.json()["plan"]["metric"],"Revenue")

    def test_retry_does_not_invent_a_plan(self):
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"total","metric":"Salary"})) as call:
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,422)
        self.assertEqual(call.await_count,2)

    def test_count_recovery_requires_actual_model_classification(self):
        question={**QUERY,"question":"How many records are there?"}
        replies=[{"op":"count","metric":"Revenue"},{"op":"count"}]
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=replies)) as model:
            response=self.client.post("/api/plan",json=question)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(model.await_count,2)
        self.assertEqual(set(model.await_args.kwargs["schema"]["properties"]),{"op"})
        self.assertIn("count_distinct",model.await_args.kwargs["schema"]["properties"]["op"]["enum"])
        plan=response.json()["plan"]
        self.assertEqual(plan["op"],"count")
        self.assertIsNone(plan["metric"])
        self.assertIsNone(plan["group"])
        rows=[{"Revenue":100,"Region":"North"},{"Revenue":200,"Region":"South"},{"Revenue":25,"Region":"South"}]
        result=self.client.post("/api/sql",json={"plan":plan,"numeric":["Revenue"],"categorical":["Region"],"dates":[],"rows":rows})
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(result.json()["rows"],[[3]])

    def test_distinct_count_recovery_keeps_group(self):
        question={**QUERY,"question":"How many regions are there?"}
        replies=[{"op":"count_distinct"},{"op":"count_distinct"},{"op":"count_distinct","group":"Region"}]
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=replies)) as model:
            response=self.client.post("/api/plan",json=question)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()["plan"]["group"],"Region")
        self.assertEqual(set(model.await_args.kwargs["schema"]["properties"]),{"op","group"})

    def test_count_recovery_does_not_discard_invalid_fields(self):
        for second in ({"op":"count","group":"Region"},{"op":"unsupported"},{"op":"unknown"}):
            with self.subTest(second=second):
                with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=[{"op":"count","group":"Region"},second])) as model:
                    response=self.client.post("/api/plan",json={**QUERY,"question":"How many records?"})
                self.assertEqual(response.status_code,422,response.text)
                self.assertEqual(model.await_count,2)

    def test_repair_operation_can_abstain_in_field_stage(self):
        replies=[{"op":"total","metric":"Salary"},{"op":"total"},{"op":"unsupported"}]
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=replies)):
            response=self.client.post("/api/plan",json={**QUERY,"question":"Total salary?"})
        self.assertEqual(response.status_code,422,response.text)

    def test_explicit_unsupported_is_not_retried(self):
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value={"op":"unsupported"})) as call:
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,422)
        self.assertEqual(call.await_count,1)

    def test_model_filter_rejected_without_actual_value_validation(self):
        output={"op":"total","metric":"Revenue","filter":{"column":"Region","op":"eq","value":"South"}}
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(return_value=output)):
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,422)

    def test_model_service_error_reported_without_retry(self):
        with patch("server.MODEL","mock"),patch("server.model_json",new=AsyncMock(side_effect=httpx.ConnectError("offline"))) as call:
            response=self.client.post("/api/plan",json=QUERY)
        self.assertEqual(response.status_code,502)
        self.assertEqual(call.await_count,1)

class ModelTransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_fenced_json_and_schema_use(self):
        schema=planner_schema(Query(**QUERY))
        response=httpx.Response(200,request=httpx.Request("POST","http://127.0.0.1:11434/api/chat"),json={"message":{"content":"```json\n"+json.dumps({"op":"total","metric":"Revenue"})+"\n```"}})
        client=AsyncMock()
        client.__aenter__.return_value=client
        client.post.return_value=response
        with patch("server.MODEL","mock"),patch("server.httpx.AsyncClient",return_value=client):
            plan=await model_json("Return JSON",QUERY,schema=schema)
        self.assertEqual(plan,{"op":"total","metric":"Revenue"})
        self.assertEqual(client.post.await_args.kwargs["json"]["format"],schema)
        self.assertFalse(client.post.await_args.kwargs["json"]["stream"])
