"""Container-local admin; no secrets or HTTP admin endpoint."""

import argparse
from sqlalchemy import create_engine
from app.auth import Fault
from app.config import Settings
from app.ai_admin import (
    configure_cny_vision,
    configure_synthetic,
    select_mock,
    stop_dispatch,
)
from app.queue import Queue

parser = argparse.ArgumentParser()
parser.add_argument(
    "action",
    choices=[
        "seed-synthetic",
        "seed-cny-vision",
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
args = parser.parse_args()
if (
    args.funded_global_nanos is not None or args.funded_user_nanos is not None
) and args.action != "seed-cny-vision":
    parser.error("CNY funding is only accepted when reviewing a CNY deployment")
if (
    args.action
    in {"authorize-empty", "resume-reviewed", "seed-cny-vision", "select-mock"}
    and not args.confirm_reviewed
):
    parser.error("explicit review confirmation required")
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)
queue = Queue(engine, cfg)
try:
    if args.action == "seed-synthetic":
        if cfg.environment != "test":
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
