"""Explicit local administrator actions. No public admin endpoint."""

import argparse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import Settings
from app.main import create_app
from app.db import User

parser = argparse.ArgumentParser()
parser.add_argument("action", choices=["disable", "enable", "purge"])
parser.add_argument("--user-id")
args = parser.parse_args()
app = create_app(Settings())
auth = app.state.accounts
if args.action == "purge":
    auth.purge()
else:
    if not args.user_id:
        parser.error("--user-id required")
    with Session(app.state.engine) as db:
        user = db.scalar(select(User).where(User.id == args.user_id).with_for_update())
        if not user or user.status in ("deleting", "deleted"):
            raise SystemExit("user not eligible")
        user.status = "disabled" if args.action == "disable" else "active"
        auth.revoke(db, user.id)
        auth.audit(db, user.id, "admin_" + args.action)
        db.commit()
print("completed")
