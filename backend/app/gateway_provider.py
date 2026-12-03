"""Offline providers only. No HTTP client, URL, API key or real dispatch path."""

import json
import re
from app.provider import (
    BUNDLE,
    CENTRAL_MEAL_V2,
    FROZEN_RECOGNITION_PROMPT,
    MockProvider,
)


class PinnedRecognitionBody(dict):
    """Carry the trusted queue prompt alongside the provider's plain wire fields."""

    def __init__(self, body, prompt):
        super().__init__(body)
        self.prompt = prompt


def build_request(kind, payload):
    frozen = None
    if kind == "recognition":
        frozen = payload.get(FROZEN_RECOGNITION_PROMPT)
        text = frozen["user"] if frozen else BUNDLE["food_user"]
        # ECMAScript trim includes BOM and excludes Python-only whitespace.
        description = re.sub(
            r"^[\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$",
            "",
            payload.get("user_description") or "",
        )
        if description:
            text += "\n用户补充线索：" + description
        messages = [
            {
                "role": "system",
                "content": frozen["system"] if frozen else BUNDLE["food_system"],
            },
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": text},
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": "data:image/jpeg;base64,"
                            + payload["image"]["base64"]
                        },
                    },
                ],
            },
        ]
        maximum = 2048
    else:
        messages = [{"role": "system", "content": BUNDLE["recipe_system"]}]
        for entry in payload.get("history", []):
            messages.extend(
                [
                    {"role": "user", "content": entry["question"]},
                    {
                        "role": "assistant",
                        "content": json.dumps(
                            {
                                "reply": entry["answer"]["reply"],
                                "recommendations": entry["answer"]["picks"],
                            },
                            ensure_ascii=False,
                            separators=(",", ":"),
                        ),
                    },
                ]
            )
        messages.append({"role": "user", "content": payload["question"]})
        maximum = 700
    body = {
        "model": "mock-offline-v1",
        "messages": messages,
        "max_tokens": maximum,
        "stream": False,
        "thinking": {"type": "disabled"},
    }
    if kind == "recipe":
        body["response_format"] = {"type": "json_object"}
    return PinnedRecognitionBody(body, frozen) if frozen else body


class ProviderFailure(Exception):
    def __init__(self, code, definitely_unbilled=False, raw_response=None):
        # This flag is allowed only in the offline Fake Provider.
        self.code, self.definitely_unbilled = code, definitely_unbilled
        self.raw_response = raw_response


class FakeProvider:
    MODES = {
        "success",
        "429",
        "5xx",
        "auth",
        "balance",
        "timeout",
        "disconnect",
        "invalid",
        "missing_usage",
    }

    def __init__(self, mode="success", *, recognition_fixture=None):
        if mode not in self.MODES:
            raise ValueError("Unknown offline scenario")
        self.mode, self.calls = mode, 0
        self.recognition_fixture = recognition_fixture

    def execute(self, kind, request):
        self.calls += 1
        if self.mode in {"429", "5xx", "auth", "balance"}:
            raise ProviderFailure(self.mode, definitely_unbilled=True)
        if self.mode in {"timeout", "disconnect"}:
            raise ProviderFailure(self.mode)
        result = MockProvider().complete(
            kind,
            central_meal_v2=isinstance(request, PinnedRecognitionBody)
            and request.prompt["version"] == CENTRAL_MEAL_V2,
        )
        if kind == "recognition" and self.recognition_fixture is not None:
            result["content"] = self.recognition_fixture
        if self.mode == "invalid":
            result["content"] = "{truncated"
        return {
            "model": "mock-offline-v1",
            "choices": [
                {"message": {"content": result["content"]}, "finish_reason": "stop"}
            ],
            "usage": None
            if self.mode == "missing_usage"
            else {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
        }


def reject_nonfinite(_value):
    raise ValueError("nonfinite JSON number")


_JS_WHITESPACE = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)
_CENTRAL_MEAL_NUMBERS = ("grams", "kcal", "carbs_g", "fat_g", "protein_g")


def _valid_central_meal_name(value, *, dish=False):
    if not isinstance(value, str):
        return False
    name = value.strip(_JS_WHITESPACE)
    # Match String.trim() and the client's 200 UTF-16 code unit limit.
    return 0 < len(name.encode("utf-16-le", "surrogatepass")) <= 400 and (
        not dish or ("\0" not in name and not name.startswith("data:image/"))
    )


def _valid_v2_without_format(parsed):
    """Check the v2 client contract before completing the missing discriminator."""
    if parsed.get("meal_name") is None:
        return (
            parsed.keys() == {"meal_name", "unreliable_image"}
            and type(parsed["unreliable_image"]) is bool
        )
    if parsed.keys() - {"analysis"} != {"meal_name", "dishes", *_CENTRAL_MEAL_NUMBERS}:
        return False
    dishes = parsed["dishes"]
    if not (
        _valid_central_meal_name(parsed["meal_name"])
        and isinstance(dishes, list)
        and len(dishes) <= 10
        and all(_valid_central_meal_name(dish, dish=True) for dish in dishes)
    ):
        return False

    numbers = [parsed[field] for field in _CENTRAL_MEAL_NUMBERS]
    if not all(type(value) in (int, float) for value in numbers):
        return False
    grams, kcal, carbs, fat, protein = numbers
    if not (1 <= grams <= 5000 and 0 <= kcal <= grams * 12):
        return False
    if (
        not all(0 <= value <= grams for value in (carbs, fat, protein))
        or carbs + fat + protein > grams
    ):
        return False
    macro_energy = 4 * (protein + carbs) + 9 * fat
    return abs(kcal - macro_energy) <= max(15, max(kcal, macro_energy) * 0.25)


def response_result(raw, *, recognition_format=None):
    """Check the wire contract; the client remains authoritative for nutrition/recipes."""
    result = None
    try:
        choice = raw["choices"][0]
        content = choice["message"]["content"]
        if not isinstance(content, str):
            raise ValueError()
        usage = raw.get("usage")
        flat_keys = {
            "prompt_tokens",
            "completion_tokens",
            "total_tokens",
            "prompt_cache_hit_tokens",
            "prompt_cache_miss_tokens",
        }
        flat_usage = (
            {
                k: v
                for k, v in usage.items()
                if k in flat_keys and (type(v) is int or v is None)
            }
            if isinstance(usage, dict)
            else None
        )
        result = {
            "content": content,
            "model": raw.get("model") if isinstance(raw.get("model"), str) else None,
            "finish_reason": choice.get("finish_reason")
            if isinstance(choice.get("finish_reason"), str)
            else None,
            "usage": flat_usage,
        }
        text = content.strip()
        if text.startswith("```"):
            wrapped = re.fullmatch(
                r"```(?:json)?[ \t]*\r?\n(.*)\r?\n```", text, flags=re.S | re.I
            )
            if not wrapped:
                raise ValueError()
            text = wrapped.group(1)
        parsed = json.loads(text, parse_constant=reject_nonfinite)
        if not isinstance(parsed, dict):
            raise ValueError()
        if recognition_format == CENTRAL_MEAL_V2:
            missing_format = "format" not in parsed
            if missing_format:
                if result["finish_reason"] != "stop" or not _valid_v2_without_format(
                    parsed
                ):
                    return None, "response_parse"
                parsed = {"format": CENTRAL_MEAL_V2, **parsed}
            if (
                parsed.get("format") != CENTRAL_MEAL_V2
                or {"food_items", "ingredients"} & parsed.keys()
            ):
                return None, "response_parse"
            if missing_format or "analysis" in parsed:
                # Normalize the public content only. Queue.finish keeps the raw response.
                parsed.pop("analysis", None)
                result["content"] = json.dumps(
                    parsed,
                    ensure_ascii=missing_format,
                    separators=(",", ":"),
                    allow_nan=False,
                )
        elif recognition_format == "food_items" and (
            not isinstance(parsed.get("food_items"), list)
            or parsed.get("format") in ("central-meal-v1", CENTRAL_MEAL_V2)
        ):
            return None, "response_parse"
        if choice.get("finish_reason") == "length":
            return result, "response_parse"
        return result, "json_valid_client_validation_required"
    except (KeyError, IndexError, TypeError, ValueError):
        if (
            recognition_format is not None
            and result is not None
            and result["finish_reason"] == "length"
        ):
            # A fragment cannot prove which contract it belongs to. Queue.finish
            # still retains the exact provider response for diagnostics and billing.
            return None, "response_parse"
        return result, "response_parse"
