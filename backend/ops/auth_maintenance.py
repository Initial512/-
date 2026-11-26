"""Explicit local administrator actions. No public admin endpoint."""

import argparse
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from app.config import Settings
from app.auth import Auth
from app.account_maintenance import run_pending, run_storage_cleanup
from app.mail import MockMailer
from threading import Event
from app.db import User

parser = argparse.ArgumentParser()
parser.add_argument("action", choices=["disable", "enable", "purge"])
parser.add_argument("--user-id")
args = parser.parse_args()
cfg = Settings()
engine = create_engine(cfg.database_url, pool_pre_ping=True, hide_parameters=True)
auth = Auth(engine, cfg, MockMailer())
if args.action == "purge":
    run_pending(auth)
    run_storage_cleanup(auth, Event())
else:
    if not args.user_id:
        parser.error("--user-id required")
    with Session(engine) as db:
        user = db.scalar(select(User).where(User.id == args.user_id).with_for_update())
        if not user or user.status in ("deleting", "deleted"):
            raise SystemExit("user not eligible")
        user.status = "disabled" if args.action == "disable" else "active"
        auth.revoke(db, user.id)
        auth.audit(db, user.id, "admin_" + args.action)
        db.commit()
engine.dispose()
print("completed")
