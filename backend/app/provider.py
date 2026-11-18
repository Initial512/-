import json
from pathlib import Path
from typing import Protocol

BUNDLE = json.loads((Path(__file__).parents[1] / "prompts/bundle.json").read_text())


class Provider(Protocol):
    def complete(self, kind: str) -> dict: ...


class MockProvider:
    def complete(self, kind: str) -> dict:
        content = (
            {
                "food_items": [],
                "shared_plate_or_portion_ambiguous": False,
                "unreliable_image": False,
                "uncertainty_notes": [],
            }
            if kind == "recognition"
            else {"reply": "可以试试搜索家常菜。", "recommendations": []}
        )
        return {
            "content": json.dumps(content, ensure_ascii=False),
            "model": "mock-offline-v1",
            "finish_reason": "stop",
            "usage": None,
        }
