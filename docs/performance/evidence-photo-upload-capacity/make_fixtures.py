"""Synthetic meal-photo JPEGs for the photo upload capacity measurement.

Every pixel comes from a seeded random.Random, so the bytes depend only on this
script and the locked Pillow (11.2.1, bundled libjpeg-turbo). Nothing is taken
from a real photo.

    python make_fixtures.py OUT_DIR           # write the JPEGs and manifest.json
    python make_fixtures.py --check DIR       # regenerate in memory, compare bytes

Sizes:
  common   2048x1536, quality 85, 4:2:0. The app stores photos with a long edge
           of at most 2048 px at quality 0.85 (STORED_MAX_EDGE_PX,
           STORED_JPEG_QUALITY in health-ai-app/src/infrastructure/photos).
  mib      the same dimensions with more grain, about 1 MiB.
  nearcap  4000x3000 = 12,000,000 px (MAX_PHOTO_PIXELS) at just under the
           8 MiB MAX_PHOTO_BYTES, the largest photo the server accepts.
"""

import hashlib
import io
import json
import sys
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter, __version__ as PIL_VERSION

CHUNK_BYTES = 192 * 1024
MAX_PHOTO_BYTES = 8 * 1024 * 1024
FIXTURES = {
    # name: (width, height, grain blend, grain blur radius, quality)
    "common": (2048, 1536, 0.20, 0.8, 85),
    "mib": (2048, 1536, 0.42, 0.6, 85),
    "nearcap": (4000, 3000, 0.54, 0, 90),
}
SEED = 1


def render(width, height, grain, blur, quality):
    rnd = Random(SEED)
    image = Image.new("RGB", (width, height), (196, 172, 140))
    draw = ImageDraw.Draw(image)
    for _ in range(40):
        x, y = rnd.randrange(width), rnd.randrange(height)
        r = rnd.randrange(width // 20, width // 5)
        draw.ellipse(
            (x - r, y - r, x + r, y + r),
            fill=tuple(rnd.randrange(40, 240) for _ in range(3)),
        )
    noise = Image.frombytes("RGB", (width, height), rnd.randbytes(width * height * 3))
    if blur:
        noise = noise.filter(ImageFilter.GaussianBlur(blur))
    out = io.BytesIO()
    Image.blend(image, noise, grain).save(
        out, format="JPEG", quality=quality, subsampling=2
    )
    return out.getvalue()


def describe(name, data):
    width, height, grain, blur, quality = FIXTURES[name]
    assert data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9")
    assert len(data) <= MAX_PHOTO_BYTES and width * height <= 12_000_000
    chunks = -(-len(data) // CHUNK_BYTES)
    return {
        "file": f"{name}.jpg",
        "byte_size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "width": width,
        "height": height,
        "quality": quality,
        "subsampling": "4:2:0",
        "grain": grain,
        "grain_blur": blur,
        "chunks": chunks,
        "final_chunk_bytes": len(data) - (chunks - 1) * CHUNK_BYTES,
        "bytes_below_max": MAX_PHOTO_BYTES - len(data),
    }


def main(argv):
    check = argv[:1] == ["--check"]
    if check:
        argv = argv[1:]
    if len(argv) != 1:
        raise SystemExit(__doc__)
    root = Path(argv[0])
    manifest = {"pillow": PIL_VERSION, "seed": SEED, "fixtures": {}}
    for name, spec in FIXTURES.items():
        data = render(*spec)
        manifest["fixtures"][name] = describe(name, data)
        path = root / f"{name}.jpg"
        if check:
            if path.read_bytes() != data:
                raise SystemExit(f"fixture differs from generator output: {path}")
        else:
            root.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    text = json.dumps(manifest, indent=2, sort_keys=True) + "\n"
    if check:
        if (root / "manifest.json").read_text() != text:
            raise SystemExit("manifest.json differs from generator output")
        print(f"fixtures match generator (Pillow {PIL_VERSION})")
    else:
        (root / "manifest.json").write_text(text)
        print(text, end="")


if __name__ == "__main__":
    main(sys.argv[1:])
