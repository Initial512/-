#!/usr/bin/env python3
"""Historical 0.2.1 preview exporter; use export-source-manifest.py for current versions."""
import hashlib, json, os, subprocess, tempfile
from pathlib import Path
root = Path(__file__).resolve().parents[1]
sha = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
files = subprocess.check_output(['git','ls-tree','--name-only','-r',sha,'--','.'],cwd=root,text=True).splitlines()
base = Path(tempfile.mkdtemp(prefix='aihealth-preview-021-',dir='/private/tmp'))
dest = base/'source'; dest.mkdir()
roots = {'.easignore','.gitignore','App.tsx','app.json','app.config.cjs','eas.json','index.ts','package.json','package-lock.json','tsconfig.json','metro.config.js','eslint.config.js'}
manifest=[]
for file in files:
    permitted = file in roots or file.startswith('src/') or file.startswith('modules/native-config/') or file=='assets/moonlight-background.png'
    excluded = file.startswith('src/features/nativeTest/') or file=='src/infrastructure/deepseek/transportGate.ts'
    if not permitted or excluded: continue
    data = subprocess.check_output(['git','show',f'{sha}:health-ai-app/{file}'],cwd=root)
    target=dest/file;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
    manifest.append({'path':file,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
canonical=''.join(f"{m['path']}\t{m['sha256']}\n" for m in manifest)
audit={'gitSha':sha,'files':manifest,'count':len(manifest),'bytes':sum(m['bytes'] for m in manifest),'manifestSha256':hashlib.sha256(canonical.encode()).hexdigest()}
(base/'source-manifest.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2)+'\n')
os.symlink(root/'node_modules',dest/'node_modules') # local config resolution only; excluded from archive
print(base)
