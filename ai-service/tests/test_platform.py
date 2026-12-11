import asyncio
from datetime import date

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from langchain_mcp_adapters.tools import load_mcp_tools

from app import graph
from app.main import app
from app.models import Day, Itinerary, PlanRequest


def test_health_and_private_api(monkeypatch):
    monkeypatch.setenv("AI_INTERNAL_KEY", "unit-test-key")
    monkeypatch.setenv("LLM_MODEL", "mock-model")
    monkeypatch.setenv("OPENAI_API_KEY", "mock-key")
    client = TestClient(app)
    assert client.get("/health").json() == {"status": "ok"}
    assert client.post("/chat", json={"message": "hello"}).status_code == 401
    assert client.post("/plan", headers={"X-Internal-Key": "unit-test-key"}, json={}).status_code == 422


def test_mcp_stdio_exposes_typed_tools_and_runs_budget():
    async def check():
        async with graph.mcp_client().session("tripora") as session:
            tools = await load_mcp_tools(session)
            assert {"search_flights", "search_trains", "search_buses", "search_hotels", "calculate_trip_budget"} <= {tool.name for tool in tools}
            result = await session.call_tool("calculate_trip_budget", {"transport_inr": 200, "lodging_inr": 300, "food_inr": 40, "activities_inr": 60, "budget_inr": 550})
            assert not result.isError
            assert result.structuredContent["remaining_inr"] == -50
            assert (await session.call_tool("calculate_trip_budget", {"transport_inr": -1})).isError
    asyncio.run(check())


def test_graph_routes_budget_through_real_mcp():
    class Model:
        def with_structured_output(self, schema):
            return self

        def bind_tools(self, tools):
            assert [item.name for item in tools] == ["search_destinations", "calculate_trip_budget"]
            return self

        async def ainvoke(self, messages):
            if "Classify" in messages[0].content:
                return graph.Route(intent="budget")
            if isinstance(messages[-1], ToolMessage):
                assert "remaining_inr" in messages[-1].text
                return AIMessage(content="The budget has room.")
            return AIMessage(content="", tool_calls=[{
                "name": "calculate_trip_budget", "id": "call_budget",
                "args": {"transport_inr": 100, "lodging_inr": 200, "food_inr": 100, "activities_inr": 100, "budget_inr": 800},
            }])

    async def check():
        async with graph.mcp_client().session("tripora") as session:
            workflow = graph.build_graph(Model(), await load_mcp_tools(session))
            state = await workflow.ainvoke({"messages": [HumanMessage("Compare my costs")]})
            assert state["intent"] == "budget"
            assert state["messages"][-1].content == "The budget has room."
    asyncio.run(check())


def test_regeneration_changes_only_requested_day():
    class Model:
        def with_structured_output(self, schema):
            assert schema is Day
            return self

        async def ainvoke(self, messages):
            return Day(day=1, title="New day", activities=["Visit a market"], estimate_inr=200)

    prefs = dict(origin="Pune", destination="Goa", days=2, travelers=2, budget="10000 INR",
                 interests=["food"], style="Relaxing", start_date=date(2099, 4, 10))
    days = [Day(day=i, title=f"Old day {i}", activities=["Walk"], estimate_inr=100) for i in (1, 2)]
    previous = Itinerary(days=days, transport="Bus", accommodation="Panaji", notes="Estimate")
    request = PlanRequest(preferences=prefs, existing_plan=previous, regenerate_day=2)
    updated = asyncio.run(graph.plan_trip(request, Model(), {"items": []}))
    assert updated.days[0] == previous.days[0]
    assert updated.days[1].title == "New day"
    assert updated.days[1].day == 2
    assert updated.transport == previous.transport

def test_hybrid_retrieval_preserves_a_relevant_catalog_result():
    from app.retrieval import CatalogRetriever

    class Embeddings:
        async def aembed_documents(self, texts):
            return [[1.0, 0.0] if text.startswith("Goa") else [0.0, 1.0] for text in texts]

        async def aembed_query(self, query):
            assert query == "seaside trip"
            return [1.0, 0.0]

    goa = dict(slug="goa", name="Goa", region="Coast", description="Konkan coast", attractions=["Palolem"], nearby=[])
    manali = dict(slug="manali", name="Manali", region="Mountain", description="Beas valley", attractions=["Solang"], nearby=[])
    index = CatalogRetriever()
    result = asyncio.run(index.search("seaside trip", [goa], [manali, goa], Embeddings()))
    assert result[0]["slug"] == "goa"


def test_booking_status_tool_requires_an_explicit_request_scope():
    async def check():
        from app.models import BookingContext
        reference = "TP-AAAAAAAA-AAAA-4AAA-AAAA-AAAAAAAAAAAA"
        context = BookingContext(reference=reference, status="confirmed")
        async with graph.mcp_client(context).session("tripora") as session:
            result = await session.call_tool("get_booking_status", {"reference": reference})
            assert not result.isError, result.content
            assert result.structuredContent["status"] == "confirmed"
            denied = await session.call_tool("get_booking_status", {"reference": "TP-BBBBBBBB"})
            assert "error" in denied.structuredContent
    asyncio.run(check())

def test_plan_api_grounds_itinerary_in_catalog_over_mcp(monkeypatch):
    import json
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread

    from app import main

    class CatalogHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            assert self.path.startswith("/api/travel/destinations?q=Goa")
            data = json.dumps({"items": [{"name": "Goa", "attractions": ["Fort Aguada"]}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    class Model:
        def with_structured_output(self, schema):
            assert schema is Itinerary
            return self

        async def ainvoke(self, messages):
            assert "Fort Aguada" in messages[-1].content
            day = Day(day=1, title="Goa heritage", activities=["Fort Aguada"], estimate_inr=1000)
            return Itinerary(days=[day], transport="Bus", accommodation="Panaji", notes="Estimate")

    monkeypatch.setenv("AI_INTERNAL_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "mock-model")
    monkeypatch.setenv("OPENAI_API_KEY", "mock-key")
    monkeypatch.delenv("EMBEDDING_MODEL", raising=False)
    monkeypatch.setattr(main, "llm", Model)
    with ThreadingHTTPServer(("127.0.0.1", 0), CatalogHandler) as catalog:
        monkeypatch.setenv("TRIPORA_API_URL", f"http://127.0.0.1:{catalog.server_port}/api")
        thread = Thread(target=catalog.serve_forever, daemon=True)
        thread.start()
        try:
            with TestClient(app) as client:
                response = client.post("/plan", headers={"X-Internal-Key": "test-key"}, json={
                    "preferences": {"origin": "Pune", "destination": "Goa", "days": 1, "travelers": 2,
                                    "budget": "10000 INR", "style": "Heritage", "interests": ["history"]},
                })
            assert response.status_code == 200, response.json()
            assert response.json()["days"][0]["activities"] == ["Fort Aguada"]
        finally:
            catalog.shutdown()
            thread.join()
