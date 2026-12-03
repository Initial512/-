import json
from pathlib import Path

PROMPTS = Path(__file__).parents[1] / "prompts"
BUNDLE = json.loads((PROMPTS / "bundle.json").read_text(encoding="utf-8"))
CENTRAL_MEAL_V2 = "central-meal-v2"
CENTRAL_MEAL_V2_SYSTEM = (PROMPTS / "central-meal-v2.txt").read_text(encoding="utf-8")
FROZEN_RECOGNITION_PROMPT = "_recognition_prompt"


def prompt_version(kind):
    return CENTRAL_MEAL_V2 if kind == "recognition" else BUNDLE["recipe_prompt_version"]


def freeze_recognition_prompt():
    return {
        "version": CENTRAL_MEAL_V2,
        "system": CENTRAL_MEAL_V2_SYSTEM,
        "user": BUNDLE["food_user"],
    }


class MockProvider:
    def complete(self, kind: str, *, central_meal_v2=True) -> dict:
        if kind == "recognition" and central_meal_v2:
            content = {
                "format": CENTRAL_MEAL_V2,
                "meal_name": None,
                "unreliable_image": False,
            }
        elif kind == "recognition":
            content = {
                "food_items": [],
                "shared_plate_or_portion_ambiguous": False,
                "unreliable_image": False,
                "uncertainty_notes": [],
            }
        else:
            content = {"reply": "可以试试搜索家常菜。", "recommendations": []}
        return {
            "content": json.dumps(content, ensure_ascii=False),
            "model": "mock-offline-v1",
            "finish_reason": "stop",
            "usage": None,
        }
