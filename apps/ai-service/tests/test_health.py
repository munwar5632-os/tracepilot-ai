from fastapi.testclient import TestClient

from app.api.routes import health as health_module
from app.api.routes.health import OptionalDependencyStatus
from app.main import app


def test_liveness_returns_ok() -> None:
    client = TestClient(app)
    response = client.get("/healthz")
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "tracepilot-ai-service"
    assert body["status"] == "ok"
    assert "timestamp" in body
    assert body["uptimeSeconds"] >= 0
    assert "x-request-id" in response.headers


def test_readiness_ok_when_ollama_unavailable(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    async def fake_ollama(_settings):  # type: ignore[no-untyped-def]
        return OptionalDependencyStatus(
            status="unavailable",
            required=False,
            latencyMs=12,
            model="qwen3:4b",
            message="Ollama unreachable (optional in Phase 1)",
        )

    monkeypatch.setattr(health_module, "check_ollama", fake_ollama)

    client = TestClient(app)
    response = client.get("/readyz")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["dependencies"]["runtime"] == "up"
    assert body["dependencies"]["ollama"]["status"] == "unavailable"
    assert body["dependencies"]["ollama"]["required"] is False


def test_openapi_docs_available() -> None:
    client = TestClient(app)
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_loopback_proxy_bypass_helper() -> None:
    assert health_module._is_loopback_url("http://127.0.0.1:11434/api/tags") is True
    assert health_module._is_loopback_url("http://localhost:11434/api/tags") is True
    assert health_module._is_loopback_url("http://[::1]:11434/api/tags") is True
    assert health_module._is_loopback_url("https://ollama.internal:11434/api/tags") is False
