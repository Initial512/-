"""Run the full server suite in a dedicated PostgreSQL test database."""

import argparse
import os
from pathlib import Path
import subprocess
import sys

from sqlalchemy.engine import make_url

from check_release_config import check_pg_report, require


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", required=True, type=Path)
    report = parser.parse_args().report.resolve()
    raw = os.environ.get("QINGSHI_AUTH_TEST_DATABASE")
    require(bool(raw), "QINGSHI_AUTH_TEST_DATABASE is required")
    try:
        target = make_url(raw)
    except Exception:
        raise SystemExit("FAIL: invalid PostgreSQL test database URL") from None
    host = target.query.get("host", target.host)
    require(
        target.drivername == "postgresql+psycopg"
        and target.database
        and target.database.startswith("qingshi_")
        and isinstance(host, str)
        and (host in {"127.0.0.1", "::1", "localhost"} or host.startswith("/")),
        "expected a dedicated, local qingshi_ PostgreSQL test database",
    )
    root = Path(__file__).resolve().parents[2]
    command = [sys.executable, "-m", "pytest", "-q", "tests", f"--junitxml={report}"]
    subprocess.run(command, cwd=root, check=True)
    check_pg_report(report)


if __name__ == "__main__":
    main()
