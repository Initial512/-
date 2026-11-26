"""Read-only catalog. Releases are exported from the existing recipe source."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from app.provider import BUNDLE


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
        raise HTTPException(503) from None


def recipe_routes(root):
    directory = Path(root)
    router = APIRouter(prefix="/v1/recipes")

    def require_recipe(recipe_id):
        row = catalog(directory).get(recipe_id)
        if row is None:
            raise HTTPException(404)
        return row

    @router.get("")
    def list_recipes(
        q: Annotated[str, Query(max_length=120)] = "",
        category: Annotated[str | None, Query(max_length=32)] = None,
    ):
        rows = catalog(directory).values()
        needle = "".join(q.split()).lower()
        if category and category not in {row["category"] for row in rows}:
            raise HTTPException(422)
        return {
            "catalog_version": BUNDLE["catalog_version"],
            "recipes": [
                {k: v for k, v in row.items() if k != "tutorial"}
                for row in rows
                if (not category or row["category"] == category)
                and needle in "".join(row["name"].split()).lower()
            ],
        }

    @router.get("/{recipe_id}")
    def detail(recipe_id: str):
        return require_recipe(recipe_id)

    @router.get("/{recipe_id}/cover/{revision}")
    def cover(recipe_id: str, revision: str):
        row = require_recipe(recipe_id)
        if len(revision) != 24 or revision != row["cover_revision"]:
            raise HTTPException(404)
        path = directory / "covers" / (row["id"] + ".webp")
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(
            path,
            media_type="image/webp",
            headers={"Cache-Control": "public, max-age=31536000, immutable"},
        )

    return router
