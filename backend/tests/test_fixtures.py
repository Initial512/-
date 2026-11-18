import json
from pathlib import Path
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from app.config import Settings
from app.db import Base
from app.main import create_app
from app.provider import MockProvider

CASES = json.loads((Path(__file__).parent / "fixtures.json").read_text())
TOKEN = "synthetic-fixture-token-only"


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_fixture_http_preserves_content(case, tmp_path):
    class FixedProvider(MockProvider):
        def complete(self, kind):
            return {
                "content": case["content"],
                "model": "mock-offline-v1",
                "finish_reason": case["finish_reason"],
                "usage": None,
            }

    app = create_app(
        Settings(
            mock_access_token=TOKEN,
            auth_mode="legacy_mock",
            environment="test",
            database_url=f"sqlite:///{tmp_path}/fixture.sqlite",
        ),
        FixedProvider(),
    )
    Base.metadata.create_all(app.state.engine)
    from test_api import payload

    body = payload()
    body["operation_id"] = str(uuid4())
    with TestClient(app) as client:
        response = client.post(
            "/v1/ai/recognitions",
            json=body,
            headers={
                "Authorization": f"Bearer {TOKEN}",
                "Idempotency-Key": body["operation_id"],
            },
        )
        assert response.status_code == 202
        result = response.json()["result"]
        assert result["content"] == case["content"]
        assert result["finish_reason"] == case["finish_reason"]
    app.state.engine.dispose()
