"""List every entry under ROOT with its type and content, sorted, for a
before/after comparison. Skips .git, node_modules and .venv; never follows
symlinks (a link is listed with its target).

  python snapshot.py ROOT > listing.txt
"""

import hashlib
import os
import sys

SKIP = {".git", "node_modules", ".venv"}


def main(root):
    rows = []
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP)
        for name in sorted(dirs + [f for f in files if f not in SKIP]):
            path = os.path.join(folder, name)
            rel = os.path.relpath(path, root)
            if os.path.islink(path):
                rows.append(f"l {os.readlink(path)} {rel}")
            elif os.path.isdir(path):
                rows.append(f"d - {rel}")
            else:
                with open(path, "rb") as handle:
                    digest = hashlib.file_digest(handle, "sha256").hexdigest()
                rows.append(f"f {digest} {rel}")
    sys.stdout.write(
        "\n".join(sorted(rows, key=lambda row: row.split(" ", 2)[2])) + "\n"
    )


if __name__ == "__main__":
    main(sys.argv[1])
