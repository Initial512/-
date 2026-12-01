from collections import Counter
import json
from pathlib import Path

root = Path("docs/performance/evidence-photo-upload-capacity/results")
counts = Counter()
for path in root.glob("run-*/resume-*.json"):
    raw = json.loads(path.read_text())["raw"]
    kind_index = raw["request_fields"].index("kind")
    status_index = raw["request_fields"].index("status")
    for request in raw["requests"]:
        kind = request[kind_index]
        if kind in ("x:lost_reply", "x:lost_final"):
            counts[kind, request[status_index]] += 1
assert counts == {("x:lost_reply", 200): 135, ("x:lost_final", 200): 108}
print("Archived original request status: lost_reply=135 HTTP 200, lost_final=108 HTTP 200")
