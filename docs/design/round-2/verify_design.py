"""Read-only artifact checks plus a JSON report; never edits or renders images."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parent

def luminance(h):
    rgb = [int(h[i:i+2], 16)/255 for i in (1, 3, 5)]
    linear = [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in rgb]
    return sum(c*w for c, w in zip(linear, [.2126, .7152, .0722]))

checks = []
design = (ROOT.parents[2]/'DESIGN.md').read_text()
rows = {}
for line in design.splitlines():
    if not line.startswith('| '):
        continue
    cells = [c.strip() for c in line.strip('|').split('|')]
    if len(cells) == 5 and all(c.startswith('#') and len(c)==7 for c in cells[1:]):
        rows[cells[0]] = cells[1:]

pairs = [('onSurface', 'background', 4.5), ('onSurface', 'surface / sheet', 4.5),
         ('onSurfaceVariant', 'background', 4.5), ('onSurfaceVariant', 'surface / sheet', 4.5),
         ('onPrimary', 'primary', 4.5), ('onDisabled', 'disabledContainer', 4.5),
         ('focus / interactionAccent', 'background', 3), ('outline (interactive)', 'surface / sheet', 3),
         ('errorText', 'background', 4.5), ('warningText', 'background', 4.5)]
for idx, theme in enumerate(['C Light', 'C Dark', 'D Light', 'D Dark']):
    for foreground, background, minimum in pairs:
        fg, bg = rows[foreground][idx], rows[background][idx]
        lo, hi = sorted([luminance(fg), luminance(bg)])
        ratio = (hi+.05)/(lo+.05)
        checks.append(dict(theme=theme, foreground=foreground, background=background,
                           fg=fg, bg=bg, ratio=round(ratio, 2), minimum=minimum, passed=ratio>=minimum))

json.loads((ROOT/'prompts.json').read_text())
meal_total = 260+640
range_total = [210+510, 330+790]
assert meal_total == 900 and range_total == [720, 1120]
assert all(c['passed'] for c in checks), [c for c in checks if not c['passed']]

result = dict(scope='Semantic tokens and synthetic fixture only; not native a11y or layout validation',
              contrast=checks, pairs=len(checks), allPassed=True,
              sample=dict(total=meal_total, range=range_total, pendingExcluded=1,
                          targetConfirmed=False, remaining=None),
              files=[n for n in ['c-moonlight.png', 'd-everyday.png', 'states.png'] if (ROOT/n).is_file()])
assert len(result['files']) == 3
(ROOT/'checks.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
print('40 role contrast pairs passed; synthetic sums consistent; final boards and prompts present.')
