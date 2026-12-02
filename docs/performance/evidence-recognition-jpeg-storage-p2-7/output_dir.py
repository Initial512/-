"""Resolve a new run output directory to one physical path, check it, create it.

  python output_dir.py OUTPUT PROTECTED_DIR...

Prints the created directory's physical path; the caller writes only there.
Exits 2 and creates nothing when OUTPUT resolves to or inside a protected
directory (through symlinks, ``..``, relative paths, /tmp or case aliases),
contains a dangling symlink or a missing directory before ``..``, already
exists, or has no existing parent.
"""

import os
import sys


def refuse(message):
    print("output directory refused: " + message, file=sys.stderr)
    sys.exit(2)


def physical(directory):
    """On-disk spelling of an existing directory (getcwd reads the real names)."""
    before = os.getcwd()
    os.chdir(directory)
    try:
        return os.getcwd()
    finally:
        os.chdir(before)


def identity(path):
    status = os.stat(path)
    return status.st_dev, status.st_ino


def inside(directory, roots):
    """The protected root that ``directory`` (existing) is in, by inode walk."""
    current = directory
    while True:
        here = identity(current)
        for root, root_id in roots.items():
            if here == root_id:
                return root
        parent = os.path.join(current, os.pardir)
        if identity(parent) == here:
            return None
        current = parent


def main():
    if len(sys.argv) < 3 or not sys.argv[1] or "\n" in sys.argv[1]:
        refuse("usage: output_dir.py OUTPUT PROTECTED_DIR...")
    roots = {physical(root): identity(root) for root in sys.argv[2:]}
    raw = sys.argv[1]
    if not os.path.isabs(raw):
        raw = os.path.join(os.getcwd(), raw)
    raw = raw.rstrip(os.sep) or os.sep
    ancestor, missing = raw, []
    while not os.path.isdir(ancestor):
        if os.path.islink(ancestor):
            refuse(f"{ancestor} is a dangling symlink")
        ancestor, name = os.path.split(ancestor)
        missing.insert(0, name)
    if os.pardir in missing:
        refuse(f"a directory before {os.pardir} in {raw} does not exist")
    real = os.path.realpath(sys.argv[1])
    ancestor, missing = real, []
    while not os.path.isdir(ancestor):
        ancestor, name = os.path.split(ancestor)
        missing.insert(0, name)
    resolved = os.path.join(physical(ancestor), *missing)
    root = inside(ancestor, roots)
    if root:
        refuse(f"{resolved} is inside {root}")
    if os.path.lexists(resolved):
        refuse(f"{resolved} already exists")
    if len(missing) != 1:
        refuse(f"the parent of {resolved} does not exist")
    os.mkdir(resolved, 0o755)  # mkdir never follows a symlink at the last name
    if physical(resolved) != resolved or inside(resolved, roots):
        os.rmdir(resolved)
        refuse(f"{resolved} changed while it was created")
    print(resolved)


if __name__ == "__main__":
    main()
