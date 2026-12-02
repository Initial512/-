"""Compare per-test outcomes of two folders of JUnit XML files.

  python compare_junit.py ARCHIVED_TESTS_DIR RERUN_TESTS_DIR

Prints passed/failed/skipped per file for both, then every test whose outcome
differs. Exits 1 when any outcome or file differs.
"""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def outcomes(folder):
    result = {}
    for xml in sorted(Path(folder).glob("*.xml")):
        for case in ET.parse(xml).getroot().iter("testcase"):
            if case.find("skipped") is not None:
                state = "skipped"
            elif case.find("failure") is not None or case.find("error") is not None:
                state = "failed"
            else:
                state = "passed"
            result[(xml.stem, case.get("classname"), case.get("name"))] = state
    return result


def counts(result):
    table = {}
    for (stem, _, _), state in result.items():
        row = table.setdefault(stem, {"passed": 0, "failed": 0, "skipped": 0})
        row[state] += 1
    return table


def main(archived, rerun):
    a, b = outcomes(archived), outcomes(rerun)
    for label, result in (("archived", a), ("rerun", b)):
        for stem, row in sorted(counts(result).items()):
            print(
                f"{label}\t{stem}\t{row['passed']}\t{row['failed']}\t{row['skipped']}"
            )
    differ = sorted(key for key in a.keys() | b.keys() if a.get(key) != b.get(key))
    for stem, cls, name in differ:
        print(
            f"DIFF\t{stem}\t{cls}::{name}\t{a.get((stem, cls, name))}\t{b.get((stem, cls, name))}"
        )
    print(f"tests\t{len(a)}\t{len(b)}\tdifferent\t{len(differ)}")
    return 1 if differ else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
