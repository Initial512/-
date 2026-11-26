"""Admin supplies a private evidence metadata file, never raw model content."""

import argparse
import json
from sqlalchemy import create_engine
from app.config import Settings
from app.private_files import read_regular_file
from app.queue import Queue
from app.reconciliation import reconcile, verify_evidence_artifact

parser = argparse.ArgumentParser()
parser.add_argument("--evidence-file", required=True)
parser.add_argument("--proof-file", required=True)
args = parser.parse_args()
try:
    _, metadata = read_regular_file(args.evidence_file, 16 * 1024)
except (OSError, ValueError):
    raise SystemExit("private evidence metadata file required") from None
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)
try:
    data = json.loads(metadata)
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
