"""Host-only deployment marker operations. Use a directory outside DB backups."""

import argparse
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import uuid4


def sync_directory(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def isolate(directory):
    marker = directory / "epoch"
    retired = directory.parent / ("retired-dispatch-" + uuid4().hex)
    try:
        marker.rename(retired)
    except FileNotFoundError:
        if not directory.is_dir():
            return
    sync_directory(directory)
    sync_directory(directory.parent)


def stage(directory):
    directory.mkdir(mode=0o755, parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=directory) as temporary:
        temporary.write((str(uuid4()) + "\n").encode("ascii"))
        temporary.flush()
        os.fchmod(temporary.fileno(), 0o644)
        os.fsync(temporary.fileno())
        # Create only when isolated. Never write over the epoch used by a live DB.
        os.link(temporary.name, directory / "epoch")
    sync_directory(directory)
    sync_directory(directory.parent)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("isolate", "stage"))
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    if args.action == "isolate":
        isolate(args.directory)
    else:
        stage(args.directory)


if __name__ == "__main__":
    main()
