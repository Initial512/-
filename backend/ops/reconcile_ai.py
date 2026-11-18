"""Admin supplies a private evidence metadata file, never raw model content."""

import argparse
import json
from pathlib import Path
import stat
from sqlalchemy import create_engine
from app.config import Settings
from app.queue import Queue
from app.reconciliation import reconcile, verify_evidence_artifact

parser = argparse.ArgumentParser()
parser.add_argument("--evidence-file", required=True)
parser.add_argument("--proof-file", required=True)
args = parser.parse_args()
path = Path(args.evidence_file)
if path.is_symlink() or stat.S_IMODE(path.stat().st_mode) & 0o077:
    raise SystemExit("private evidence metadata file required")
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)
try:
    data = json.loads(path.read_text())
    expected = {
        "request_id",
        "operation_id",
        "actual",
        "operator",
        "reason",
        "evidence_kind",
        "evidence_ref",
        "evidence_digest",
    }
    if set(data) != expected:
        raise ValueError("only reconciliation metadata is allowed")
    proof = verify_evidence_artifact(args.proof_file, data["evidence_digest"])
    # CNY supplier statements are normalized from an independently reviewed
    # statement. Keep the supplier's original separately under private custody.
    try:
        statement = json.loads(proof)
    except (ValueError, UnicodeError):
        statement = None
    reconcile(Queue(engine, cfg), **data, billing_statement=statement)
    print("append-only reconciliation completed; no model dispatch")
finally:
    engine.dispose()
