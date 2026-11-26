"""Read-only catalog. Releases are exported from the existing recipe source."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import FileResponse

from app.auth import Fault
from app.provider import BUNDLE


def cached_response(request, response, value, revision=None):
    if revision is None:
        revision = hashlib.sha256(
            json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
        ).hexdigest()
    tag = '"' + revision + '"'
    headers = {"ETag": tag, "Cache-Control": "public, max-age=60"}
    matches = {
        item.strip().removeprefix("W/")
        for item in request.headers.get("If-None-Match", "").split(",")
    }
    if "*" in matches or tag in matches:
        return Response(status_code=304, headers=headers)
    response.headers.update(headers)
    return value


@lru_cache(maxsize=4)
def catalog(directory):
    try:
        data = json.loads((directory / "catalog.json").read_text(encoding="utf-8"))
        if data["catalog_version"] != BUNDLE["catalog_version"]:
            raise ValueError
        rows = {
            row["id"]: {
                **row,
                "detail_revision": hashlib.sha256(
                    json.dumps(row, ensure_ascii=False, sort_keys=True).encode()
                ).hexdigest()[:24],
            }
            for row in data["recipes"]
        }
        if not rows or len(rows) != len(data["recipes"]):
            raise ValueError
        return rows
    except (OSError, KeyError, TypeError, ValueError):
        raise Fault(503, "recipes_unavailable") from None


def recipe_routes(root):
    directory = Path(root)
    router = APIRouter(prefix="/v1/recipes")

    def require_recipe(recipe_id):
        row = catalog(directory).get(recipe_id)
        if row is None:
            raise Fault(404, "recipe_not_found")
        return row

    @router.get("")
    def list_recipes(
        request: Request,
        response: Response,
        q: Annotated[str, Query(max_length=120)] = "",
        category: Annotated[str | None, Query(max_length=32)] = None,
    ):
        rows = catalog(directory).values()
        needle = "".join(q.split()).lower()
        if category and category not in {row["category"] for row in rows}:
            raise Fault(422, "invalid_params")
        value = {
            "catalog_version": BUNDLE["catalog_version"],
            "recipes": [
                {k: v for k, v in row.items() if k != "tutorial"}
                for row in rows
                if (not category or row["category"] == category)
                and needle in "".join(row["name"].split()).lower()
            ],
        }
        return cached_response(request, response, value)

    @router.get("/{recipe_id}")
    def detail(recipe_id: str, request: Request, response: Response):
        row = require_recipe(recipe_id)
        return cached_response(request, response, row, row["detail_revision"])

    @router.get("/{recipe_id}/cover/{revision}")
    def cover(recipe_id: str, revision: str):
        row = require_recipe(recipe_id)
        if len(revision) != 24 or revision != row.get("cover_revision"):
            raise Fault(404, "recipe_not_found")
        path = directory / "covers" / (row["id"] + ".webp")
        if not path.is_file():
            raise Fault(404, "recipe_not_found")
        return FileResponse(
            path,
            media_type="image/webp",
            headers={"Cache-Control": "public, max-age=31536000, immutable"},
        )

    return router
