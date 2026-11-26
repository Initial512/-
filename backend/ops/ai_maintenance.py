"""Container-local admin; no secrets or HTTP admin endpoint."""

import argparse
import json
import time
from sqlalchemy import create_engine
from app.auth import Auth, Fault
from app.config import Settings
from app import budget_policy, send_limits
from app.ai_admin import (
    configure_cny_continuous,
    configure_cny_vision,
    configure_synthetic,
    select_mock,
    stop_dispatch,
)
from app.queue import Queue
from app.mail import MockMailer

parser = argparse.ArgumentParser()
parser.add_argument(
    "action",
    choices=[
        "seed-synthetic",
        "seed-cny-vision",
        "seed-cny-real",
        "grant-budget",
        "grant-sends",
        "real-ai-status",
        "select-mock",
        "stop-dispatch",
        "clean",
        "authorize-empty",
        "quarantine-restored",
        "resume-reviewed",
    ],
)
parser.add_argument("--user-id")
parser.add_argument("--funded-global-nanos", type=int)
parser.add_argument("--funded-user-nanos", type=int)
parser.add_argument("--confirm-reviewed", action="store_true")
parser.add_argument("--operation-id")
parser.add_argument("--scope", choices=["global", "user_daily_default", "user"])
parser.add_argument("--period")
parser.add_argument("--amount-nanos", type=int)
parser.add_argument("--reviewer")
parser.add_argument("--reason")
parser.add_argument("--review-ref")
parser.add_argument("--kind", choices=list(send_limits.KINDS))
parser.add_argument("--sends", type=int)
args = parser.parse_args()
if (
    args.funded_global_nanos is not None or args.funded_user_nanos is not None
) and args.action != "seed-cny-vision":
    parser.error("CNY funding is only accepted when reviewing a CNY deployment")
if (
    args.action
    in {
        "authorize-empty",
        "resume-reviewed",
        "seed-cny-vision",
        "seed-cny-real",
        "grant-budget",
        "grant-sends",
        "select-mock",
    }
    and not args.confirm_reviewed
):
    parser.error("explicit review confirmation required")
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)
queue = Queue(engine, cfg)
try:
    if args.action == "seed-synthetic":
        if cfg.environment != "test" or cfg.provider != "mock":
            raise RuntimeError("Synthetic allowances require isolated test environment")
        configure_synthetic(engine, args.user_id)
    elif args.action == "seed-cny-vision":
        if cfg.provider != "deepseek" or not args.user_id:
            raise RuntimeError(
                "CNY vision requires the isolated provider settings and a user"
            )
        configure_cny_vision(
            engine,
            args.user_id,
            funded_global_nanos=args.funded_global_nanos,
            funded_user_nanos=args.funded_user_nanos,
        )
    elif args.action == "seed-cny-real":
        if cfg.provider != "deepseek":
            raise RuntimeError("CNY real AI requires the reviewed provider settings")
        configure_cny_continuous(engine)
    elif args.action == "grant-budget":
        print(
            "grant:",
            budget_policy.grant_budget(
                engine,
                operation_id=args.operation_id,
                scope=args.scope,
                period=args.period,
                amount_nanos=args.amount_nanos,
                reviewer=args.reviewer,
                reason=args.reason,
                review_ref=args.review_ref,
                user_id=args.user_id,
                now=int(time.time()),
            ),
        )
    elif args.action == "grant-sends":
        print(
            "send grant:",
            send_limits.grant_sends(
                engine,
                operation_id=args.operation_id,
                kind=args.kind,
                sends=args.sends,
                reviewer=args.reviewer,
                reason=args.reason,
                review_ref=args.review_ref,
                user_id=args.user_id,
                now=int(time.time()),
            ),
        )
    elif args.action == "real-ai-status":
        summary = budget_policy.status(engine, int(time.time()))
        summary["send_limits"] = send_limits.status(engine)
        summary.update(Auth(engine, cfg, MockMailer()).metrics())
        print(json.dumps(summary, indent=1))
    elif args.action == "select-mock":
        if cfg.provider != "mock":
            raise RuntimeError("Mock settings are required")
        select_mock(queue)
    elif args.action == "stop-dispatch":
        stop_dispatch(engine)
    elif args.action == "authorize-empty":
        queue.authorize_empty()
    elif args.action == "quarantine-restored":
        print("quarantined requests:", queue.quarantine_restored())
    elif args.action == "resume-reviewed":
        queue.resume_reviewed()
    else:
        queue.recover_and_clean()
    print("local AI maintenance completed")
except Fault as exc:
    raise SystemExit(exc.code) from None
finally:
    engine.dispose()
