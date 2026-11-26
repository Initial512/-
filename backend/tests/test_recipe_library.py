import json

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.provider import BUNDLE


def test_library_list_filter_detail_and_immutable_cover(tmp_path):
    cover = "a" * 24
    a = {
        "id": "r0b90403d",
        "name": "啤酒鸭",
        "category": "meat_dish",
        "cover_revision": cover,
        "tutorial": "## 用料\n鸭肉 450g",
    }
    b = {
        "id": "r01010101",
        "name": "水煮豆腐",
        "category": "vegetable_dish",
        "cover_revision": None,
        "tutorial": "## 用料\n豆腐",
    }
    (tmp_path / "catalog.json").write_text(
        json.dumps(
            {
                "catalog_version": BUNDLE["catalog_version"],
                "recipes": [a, b],
            }
        )
    )
    (tmp_path / "covers").mkdir()
    (tmp_path / "covers" / (a["id"] + ".webp")).write_bytes(b"cover-fixture")
    client = TestClient(
        create_app(
            Settings(
                recipe_catalog_dir=str(tmp_path),
                environment="test",
                mock_access_token="synthetic-test-token-at-least-24",
                auth_pepper="synthetic-test-auth-pepper-at-least-32",
                database_url=f"sqlite:///{tmp_path}/test.sqlite",
            )
        )
    )
    result = client.get("/v1/recipes", params={"q": "啤 酒", "category": "meat_dish"})
    assert result.status_code == 200
    same = client.get(
        "/v1/recipes",
        params={"q": "啤 酒", "category": "meat_dish"},
        headers={"If-None-Match": result.headers["ETag"]},
    )
    assert same.status_code == 304 and same.content == b""
    summary = result.json()["recipes"][0]
    revision = summary.pop("detail_revision")
    assert len(revision) == 24
    assert summary == {k: v for k, v in a.items() if k != "tutorial"}
    assert (
        client.get("/v1/recipes", params={"category": "not-a-category"}).status_code
        == 422
    )
    assert client.get("/v1/recipes/" + a["id"]).json() == {
        **a,
        "detail_revision": revision,
    }
    assert client.get("/v1/recipes/unknown").status_code == 404
    match = client.get(f"/v1/recipes/{a['id']}/cover/{cover}")
    assert (
        match.content == b"cover-fixture"
        and "immutable" in match.headers["cache-control"]
    )
    assert client.get(f"/v1/recipes/{a['id']}/cover/{'b' * 24}").status_code == 404
