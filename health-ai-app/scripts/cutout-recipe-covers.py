#!/usr/bin/env python3
"""
去掉食谱封面的纯色底，输出带透明通道和柔和投影的 webp。
用法：python3 scripts/cutout-recipe-covers.py <输入目录> <输出目录> [--sheet 样张.png]
输入目录里的 *.webp 是原始封面（主体居中、背景接近单色）；只读，不修改。
需要 Pillow（pip3 install Pillow），且 Pillow 需支持 webp。

做法：取四边像素中位数作为背景色，从图片边缘向内泛洪，色差不超过阈值的连通区域判为背景；
被主体包住的同色区域（例如透过玻璃杯看到的底色）不会被去掉。遮罩收缩 1px、羽化后，
在主体下方烘焙一层很淡的墨色投影，保证放在白卡和浅色渐变上都自然。
"""
import sys
from collections import deque
from pathlib import Path

try:
    from PIL import Image, ImageFilter, features
except ImportError:
    sys.exit('需要 Pillow：pip3 install Pillow')

SIZE = 720
THRESHOLD = 26
INK = (23, 36, 59)


def background_mask(im: Image.Image) -> Image.Image:
    w, h = im.size
    px = im.load()
    border = [px[x, 0] for x in range(w)] + [px[x, h - 1] for x in range(w)] \
        + [px[0, y] for y in range(h)] + [px[w - 1, y] for y in range(h)]
    ref = tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))
    limit = THRESHOLD * THRESHOLD
    mask = Image.new('L', (w, h), 255)
    m = mask.load()
    seen = bytearray(w * h)
    queue = deque([(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)]
                  + [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)])
    while queue:
        x, y = queue.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        c = px[x, y]
        if (c[0] - ref[0]) ** 2 + (c[1] - ref[1]) ** 2 + (c[2] - ref[2]) ** 2 > limit:
            continue
        m[x, y] = 0
        if x + 1 < w: queue.append((x + 1, y))
        if x > 0: queue.append((x - 1, y))
        if y + 1 < h: queue.append((x, y + 1))
        if y > 0: queue.append((x, y - 1))
    return mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))


def cutout(path: Path) -> Image.Image:
    im = Image.open(path).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    mask = background_mask(im)
    shadow = Image.new('L', im.size, 0)
    shadow.paste(mask, (0, round(SIZE * 0.025)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(SIZE * 0.035)).point(lambda v: int(v * 0.22))
    out = Image.new('RGBA', im.size, INK + (0,))
    out.putalpha(shadow)
    subject = im.copy()
    subject.putalpha(mask)
    out.alpha_composite(subject)
    return out


def main() -> None:
    args = sys.argv[1:]
    sheet = None
    if '--sheet' in args:
        k = args.index('--sheet')
        sheet = Path(args[k + 1])
        del args[k:k + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    if not features.check('webp'):
        sys.exit('当前 Pillow 不支持 webp')
    src, dst = Path(args[0]), Path(args[1])
    dst.mkdir(parents=True, exist_ok=True)
    files = sorted(src.glob('*.webp'))
    thumbs = []
    for f in files:
        img = cutout(f)
        img.save(dst / f.name, 'WEBP', quality=82, method=6)
        if sheet:
            tile = Image.new('RGBA', img.size, (255, 255, 255, 255))
            tile.alpha_composite(img)
            thumbs.append(tile.convert('RGB').resize((120, 120), Image.LANCZOS))
    if sheet:
        cols = 18
        rows = (len(thumbs) + cols - 1) // cols
        board = Image.new('RGB', (cols * 120, rows * 120), (239, 245, 251))
        for i, t in enumerate(thumbs):
            board.paste(t, ((i % cols) * 120, (i // cols) * 120))
        board.save(sheet)
    print(f'去底 {len(files)} 张封面')


if __name__ == '__main__':
    main()
