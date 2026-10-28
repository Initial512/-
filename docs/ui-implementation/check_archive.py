"""Verify the actual EAS archive against production inputs; never modifies app data."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
archive = Path(sys.argv[1])
app = root / 'health-ai-app'
names = {'app.json', 'package.json', 'package-lock.json', 'eas.json', 'tsconfig.json', 'eslint.config.js'}
inputs = [p for p in app.rglob('*') if p.is_file() and 'node_modules' not in p.parts
          and 'docs' not in p.parts and '__tests__' not in p.parts
          and (p.suffix in {'.ts', '.tsx'} or p.parent.name == 'assets' or p.name in names)]
missing, different, hashes = [], [], {}
for p in inputs:
    key = str(p.relative_to(root))
    hashes[key] = hashlib.sha256(p.read_bytes()).hexdigest()
    target = archive / key
    if not target.exists():
        missing.append(key)
    elif hashlib.sha256(target.read_bytes()).hexdigest() != hashes[key]:
        different.append(key)
forbidden = [str(p.relative_to(archive)) for p in archive.rglob('*') if p.is_file()
             and '.git' not in p.parts and (p.suffix in {'.sqlite', '.db', '.pem', '.key', '.apk', '.jks', '.keystore'}
             or p.name.startswith('.env') or 'evidence' in p.parts or 'design' in p.parts)]
changed = []
for folder in ['domain', 'application', 'infrastructure']:
    for p in (app / 'src' / folder).rglob('*.ts'):
        original = subprocess.check_output(['git', 'show', 'HEAD:' + str(p.relative_to(root))], cwd=root)
        if original != p.read_bytes():
            changed.append(str(p.relative_to(root)))
report = dict(production_inputs_compared=len(inputs), missing=missing, different=different,
              sensitive_or_reference_paths=forbidden, modified_business_files=changed, sha256=hashes)
(app / 'docs/evidence/moonlight-archive-check.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({k: v for k, v in report.items() if k != 'sha256'}, ensure_ascii=False))
assert not missing and not different and not forbidden and not changed
