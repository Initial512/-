import hashlib
import io
import subprocess
import sys
import tarfile
from pathlib import Path

root = Path("docs/performance/evidence-photo-upload-capacity/results")
baseline = "92ad83a8b1f90924f1a2d7d9c9917e4f45944916"
target = Path(sys.argv[1])
target.mkdir()
tracked = {}
with tarfile.open(fileobj=io.BytesIO(subprocess.check_output(
    ["git", "archive", baseline, "--", str(root)]
))) as archive:
    for member in archive:
        path = Path(member.name)
        if path.is_relative_to(root):
            tracked[path] = ("dir" if member.isdir() else "file",
                             hashlib.sha256(archive.extractfile(member).read()).hexdigest()
                             if member.isfile() else None)
actual = {
    path: ("link", None) if path.is_symlink() else
    ("dir", None) if path.is_dir() else
    ("file", hashlib.sha256(path.read_bytes()).hexdigest())
    for path in [root, *root.rglob("*")]
}
for name, entries in (("baseline", tracked), ("worktree", actual)):
    (target / f"{name}-files.txt").write_text("".join(
        f"{kind} {path.relative_to(root).as_posix()}\n"
        for path, (kind, _) in sorted(entries.items())
    ))
    (target / f"{name}-sha256.txt").write_text("".join(
        f"{sha}  {path.relative_to(root).as_posix()}\n"
        for path, (_, sha) in sorted(entries.items()) if sha is not None
    ))
assert actual == tracked, "archive differs from baseline"
print(f"{baseline}: {sum(kind == 'file' for kind, _ in actual.values())} files, "
      f"{sum(kind == 'dir' for kind, _ in actual.values())} directories. "
      "File list and SHA-256 match.")
