import json
from pathlib import Path

PROMPTS = Path(__file__).parents[1] / "prompts"
BUNDLE = json.loads((PROMPTS / "bundle.json").read_text(encoding="utf-8"))
CENTRAL_MEAL_V2 = "central-meal-v2"
CENTRAL_MEAL_V2_SYSTEM = (PROMPTS / "central-meal-v2.txt").read_text(encoding="utf-8")
FROZEN_RECOGNITION_PROMPT = "_recognition_prompt"


def prompt_version(kind, response_format=None):
    if kind == "recognition" and response_format == CENTRAL_MEAL_V2:
        return CENTRAL_MEAL_V2
    key = "food_prompt_version" if kind == "recognition" else "recipe_prompt_version"
    return BUNDLE[key]


def freeze_recognition_prompt(version):
    return {
        "version": version,
        "system": CENTRAL_MEAL_V2_SYSTEM
        if version == CENTRAL_MEAL_V2
        else BUNDLE["food_system"],
        "user": BUNDLE["food_user"],
    }


class MockProvider:
    def complete(self, kind: str, *, central_meal_v2=False) -> dict:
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
        if kind == "recognition" and central_meal_v2:
            content = {
                "format": CENTRAL_MEAL_V2,
                "meal_name": None,
                "unreliable_image": False,
            }
        return {
            "content": json.dumps(content, ensure_ascii=False),
            "model": "mock-offline-v1",
            "finish_reason": "stop",
            "usage": None,
        }
