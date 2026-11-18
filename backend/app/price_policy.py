"""Official-document candidate, never an authorization or synthetic fallback."""

import hashlib
import json
from pathlib import Path
from decimal import Decimal
from app.db import ProviderPrice
from app.deepseek_provider import verified_usage

POLICY = json.loads(
    (Path(__file__).parents[1] / "contracts/deepseek-20261118.json").read_text()
)
CNY_POLICY = {
    **POLICY,
    "currency": "CNY",
    "unit": "nanoyuan_per_token",
    "candidate_peak_rates": {"input_hit": 40, "input_miss": 2000, "output": 8000},
    "candidate_off_peak_rates": {"input_hit": 20, "input_miss": 1000, "output": 4000},
    "price_version_candidate": "dsflash-doc-20261118-cny-nano-peak-v1",
    "sources": {
        **POLICY["sources"],
        "pricing": "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",
    },
}


def add_candidate(db, *, currency="USD"):
    policy = {"USD": POLICY, "CNY": CNY_POLICY}[currency]
    version = policy["price_version_candidate"]
    if db.get(ProviderPrice, version):
        return
    rate = policy["candidate_peak_rates"]
    db.add(
        ProviderPrice(
            version=version,
            provider="deepseek",
            model=policy["model_id"],
            currency=currency,
            synthetic=False,
            input_hit=Decimal(rate["input_hit"]),
            input_miss=Decimal(rate["input_miss"]),
            output=Decimal(rate["output"]),
            input_cap=None,
            unit={"USD": "USD_nanodollar", "CNY": "CNY_nanoyuan"}[currency],
            source={
                "accessed_on": policy["accessed_on"],
                "documented_version": policy["documented_serving_version"],
                "dispatch_approved": False,
                "sources": policy["sources"],
                "policy_sha256": hashlib.sha256(
                    json.dumps(policy, sort_keys=True).encode()
                ).hexdigest(),
            },
        )
    )


def cny_usage_amount(usage, price_band):
    """Return a documented-rate estimate in nanoyuan, pending invoice evidence."""
    if price_band not in ("peak", "off_peak") or not verified_usage(usage):
        raise ValueError("valid usage and pricing band required")
    rates = CNY_POLICY[f"candidate_{price_band}_rates"]
    return (
        usage["prompt_cache_hit_tokens"] * rates["input_hit"]
        + usage["prompt_cache_miss_tokens"] * rates["input_miss"]
        + usage["completion_tokens"] * rates["output"]
    )


def reserve_candidate(text_token_bound=None, images=1, max_output=2048):
    # No proven text/chat-template tokenizer bound => no reserve => no real dispatch.
    if text_token_bound is None:
        return None
    if (
        type(text_token_bound) is not int
        or text_token_bound < 0
        or type(images) is not int
        or images not in (0, 1)
        or max_output not in (700, 2048)
    ):
        raise ValueError("reviewed server bounds required")
    price = POLICY["candidate_peak_rates"]
    return (
        text_token_bound + images * POLICY["vision_documented_max_tokens_per_image"]
    ) * price["input_miss"] + max_output * price["output"]
