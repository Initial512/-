import json
from pathlib import Path
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from app.config import Settings
from app.db import Base
from app.main import create_app
from app.provider import BUNDLE

CASES = json.loads((Path(__file__).parent / "recipe-fixtures.json").read_text())


@pytest.mark.parametrize("case", CASES)
def test_recipe_fixture_http(case, tmp_path):
    class Fixed:
        def complete(self, kind):
            return {
                "content": case["content"],
                "model": "mock-offline-v1",
                "finish_reason": "stop",
                "usage": None,
            }

    token = "synthetic-recipe-fixture-token"
    app = create_app(
        Settings(
            mock_access_token=token,
            auth_mode="legacy_mock",
            environment="test",
            database_url=f"sqlite:///{tmp_path}/recipe.sqlite",
        ),
        Fixed(),
    )
    Base.metadata.create_all(app.state.engine)
    body = {
        "operation_id": str(uuid4()),
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": case["question"],
    }
    with TestClient(app) as client:
        response = client.post(
            "/v1/ai/recipe-recommendations",
            json=body,
            headers={
                "Authorization": f"Bearer {token}",
                "Idempotency-Key": body["operation_id"],
            },
        )
        assert response.status_code == 202
        assert response.json()["result"]["content"] == case["content"]
    app.state.engine.dispose()
