#!/usr/bin/env python3
"""Build a deterministic manifest from a fixed Git commit, never from the worktree."""

import argparse
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
APP_ROOT = 'health-ai-app/'
RULES_VERSION = 3
ROOT_FILES = frozenset({
    '.easignore', '.gitignore', 'App.tsx', 'app.json', 'app.config.cjs', 'eas.json',
    'index.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'metro.config.js',
    'eslint.config.js',
})
ALLOWED_PREFIXES = (
    'src/', 'plugins/', 'assets/brand/', 'assets/recipes/', 'modules/native-config/',
    'modules/photo-temp/', 'vendor/deepmerge/',
)
REQUIRED_FILES = frozenset({
    'App.tsx', 'index.ts', 'app.config.cjs', 'package.json', 'package-lock.json',
    'plugins/androidBuildProfile.cjs', 'plugins/withAndroidBuildMetadata.cjs',
    'plugins/withAndroidBuildSize.cjs', 'plugins/withAndroidDataExtractionRules.cjs',
    'plugins/withAndroidReleaseSecurity.cjs', 'plugins/withAndroidStartupTheme.cjs',
    'assets/brand/startup.json', 'assets/brand/splash-icon.png',
    'modules/native-config/expo-module.config.json', 'modules/native-config/index.ts',
    'modules/photo-temp/expo-module.config.json', 'modules/photo-temp/index.ts',
    'modules/photo-temp/android/build.gradle',
    'vendor/deepmerge/package.json', 'vendor/deepmerge/index.cjs',
})
REQUIRED_PREFIXES = ('src/', 'assets/brand/', 'assets/recipes/', 'modules/native-config/', 'modules/photo-temp/', 'vendor/deepmerge/')
DENIED_PARTS = frozenset({
    '__tests__', 'test', 'tests', 'androidtest', 'build', 'dist', 'artifacts', 'coverage',
    '.expo', '.gradle', '.screenshots', 'screenshots', 'recordings', 'screen-recordings', 'videos',
    'health-data', 'private-health-data', 'personal-data', 'tmp', 'temp', 'node_modules',
})
DENIED_NAMES = frozenset({'credentials.json', 'secrets.json', 'service-account.json', 'google-services.json'})
DENIED_SUFFIXES = (
    '.pem', '.key', '.p12', '.keystore', '.jks', '.sqlite', '.sqlite-wal', '.sqlite-shm',
    '.sqlite3', '.db', '.db-wal', '.db-shm', '.apk', '.aab', '.ipa', '.zip', '.tar', '.gz',
    '.jpg', '.jpeg', '.heic', '.heif', '.mp4', '.mov', '.webm', '.mkv', '.tmp', '.bak',
)
TEST_SUFFIXES = ('.test.ts', '.test.tsx', '.test.js', '.test.jsx', '.spec.ts', '.spec.tsx', 'test.kt', 'test.java')


def denied(path):
    lowered = path.lower()
    name = lowered.rsplit('/', 1)[-1]
    parts = set(lowered.split('/'))
    return (
        bool(parts & DENIED_PARTS)
        or lowered.startswith(('photos/', 'backups/', 'exports/', 'src/photos/', 'src/backups/', 'src/exports/'))
        or name in DENIED_NAMES
        or name == '.env' or name.startswith('.env.')
        or lowered.endswith(DENIED_SUFFIXES)
        or name.endswith(TEST_SUFFIXES)
    )


def allowed(path):
    if not path or path.startswith('/') or '..' in path.split('/') or denied(path):
        return False
    return path in ROOT_FILES or path.startswith(ALLOWED_PREFIXES)


def manifest_from_contents(sha, contents):
    rows = [
        {'path': path, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
        for path, data in sorted(contents)
    ]
    canonical = ''.join(f"{row['path']}\t{row['sha256']}\n" for row in rows).encode()
    return {
        'rulesVersion': RULES_VERSION,
        'gitSha': sha,
        'files': rows,
        'count': len(rows),
        'bytes': sum(row['bytes'] for row in rows),
        'manifestSha256': hashlib.sha256(canonical).hexdigest(),
    }


def serialize(manifest):
    return json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + '\n'


def resolve_ref(ref, repo_root=REPO_ROOT):
    return subprocess.check_output(
        ['git', 'rev-parse', '--verify', '--end-of-options', f'{ref}^{{commit}}'],
        cwd=repo_root, text=True,
    ).strip()


def build_from_ref(ref, repo_root=REPO_ROOT):
    sha = resolve_ref(ref, repo_root)
    listed_bytes = subprocess.check_output(
        ['git', 'ls-tree', '-r', '-z', '--name-only', sha, '--', APP_ROOT.rstrip('/')],
        cwd=repo_root,
    )
    listed = [os.fsdecode(path) for path in listed_bytes.split(b'\0') if path]
    paths = sorted(path[len(APP_ROOT):] for path in listed if path.startswith(APP_ROOT) and allowed(path[len(APP_ROOT):]))
    missing = sorted(REQUIRED_FILES - set(paths))
    if missing:
        raise RuntimeError(f'missing required source inputs: {missing}')
    missing_prefixes = [prefix for prefix in REQUIRED_PREFIXES if not any(path.startswith(prefix) for path in paths)]
    if missing_prefixes:
        raise RuntimeError(f'missing required source directories: {missing_prefixes}')
    contents = [
        (path, subprocess.check_output(['git', 'show', f'{sha}:{APP_ROOT}{path}'], cwd=repo_root))
        for path in paths
    ]
    return manifest_from_contents(sha, contents)


def temporary_git_regression():
    private_inputs = {
        '.env.production', 'src/config/credentials.json', 'src/data/private.sqlite',
        'photos/private.png', 'backups/private.json', 'exports/private.json',
        'src/photos/synthetic.png', 'src/backups/synthetic.json', 'src/exports/synthetic.json',
        'modules/photo-temp/android/.gradle/cache.bin', '.gradle/cache.bin',
        'src/.screenshots/private.png', '__tests__/fixture.ts',
        'modules/photo-temp/android/build/outputs/sample.apk', 'dist/index.bundle',
    }
    tracked = set(REQUIRED_FILES) | {
        'src/index.ts', 'src/中文/源码.ts', 'src/domain/photos/policy.ts',
        'assets/recipes/synthetic.webp', *private_inputs,
    }
    with tempfile.TemporaryDirectory(prefix='qingshi-source-manifest-') as directory:
        repo = Path(directory)

        def git(*args, env=None):
            return subprocess.check_output(['git', '-C', str(repo), *args], text=True, env=env).strip()

        git('init', '--quiet')
        for path in tracked:
            target = repo / APP_ROOT / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(f'fixture {path}\n'.encode())
        git('add', '--all')
        tree = git('write-tree')
        env = os.environ.copy()
        env.update({
            'GIT_AUTHOR_NAME': 'S-11 Fixture', 'GIT_AUTHOR_EMAIL': 's11@example.invalid',
            'GIT_COMMITTER_NAME': 'S-11 Fixture', 'GIT_COMMITTER_EMAIL': 's11@example.invalid',
        })
        sha = git('commit-tree', tree, '-m', 's11 fixture', env=env)
        uncommitted = repo / APP_ROOT / 'src/uncommitted.ts'
        uncommitted.write_text('not in fixed ref\n', encoding='utf-8')

        git('config', 'core.quotePath', 'true')
        quoted = build_from_ref(sha, repo)
        git('config', 'core.quotePath', 'false')
        unquoted = build_from_ref(sha, repo)
        assert serialize(quoted) == serialize(unquoted)
        paths = {row['path'] for row in quoted['files']}
        assert 'src/中文/源码.ts' in paths and 'src/domain/photos/policy.ts' in paths
        assert 'src/中文/源码.ts' in serialize(quoted)
        assert private_inputs.isdisjoint(paths)
        assert 'src/uncommitted.ts' not in paths


def self_test():
    included = [
        'App.tsx', 'index.ts', 'plugins/withAndroidStartupTheme.cjs', 'assets/brand/startup.json',
        'assets/recipes/synthetic.webp', 'modules/native-config/index.ts', 'modules/photo-temp/index.ts',
        'vendor/deepmerge/index.cjs', 'src/domain/photos/policy.ts',
    ]
    excluded = [
        '.env.production', 'src/config/credentials.json', 'src/config/client.key',
        'src/data/private.sqlite', 'src/data/private.db-wal', 'photos/private.jpg',
        'backups/private.json', 'exports/private.json', 'src/photos/synthetic.png',
        'src/backups/synthetic.json', 'src/exports/synthetic.json', '.gradle/cache.bin',
        'modules/photo-temp/android/.gradle/cache.bin', 'src/.screenshots/private.png',
        'src/private-health-data/photo.heic', '__tests__/fixture.ts',
        'modules/photo-temp/android/src/test/FakeTest.kt',
        'modules/photo-temp/android/src/androidTest/PhotoTempStoreTest.kt',
        'modules/photo-temp/android/build/outputs/sample.apk', 'dist/index.bundle',
        'artifacts/evidence.json', 'f2t7e7uk', 'siniz4__', 'v4kpr2km',
    ]
    assert all(allowed(path) for path in included)
    assert not any(allowed(path) for path in excluded)
    first = manifest_from_contents('0' * 40, [('src/z.ts', b'z'), ('App.tsx', b'app')])
    second = manifest_from_contents('0' * 40, [('App.tsx', b'app'), ('src/z.ts', b'z')])
    assert serialize(first) == serialize(second)
    assert first['manifestSha256'] == second['manifestSha256']
    temporary_git_regression()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ref', default='HEAD', help='Git commit reference; worktree changes are ignored')
    parser.add_argument('--output', help='write the deterministic JSON manifest to this path')
    parser.add_argument('--self-test', action='store_true', help='check deterministic ordering and synthetic exclusions')
    parser.add_argument('--check', action='store_true', help='run self-test and validate the fixed Git tree without writing a file')
    args = parser.parse_args()
    if args.self_test:
        self_test()
        print('Source manifest self-test passed')
        return
    if args.check:
        self_test()
        manifest = build_from_ref(args.ref)
        print(f"Source manifest check passed: {manifest['count']} files, {manifest['manifestSha256']}")
        return
    if not args.output:
        parser.error('--output is required unless --self-test or --check is used')
    manifest = build_from_ref(args.ref)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(serialize(manifest), encoding='utf-8')
    print(f"{output}: {manifest['count']} files, {manifest['manifestSha256']}")


if __name__ == '__main__':
    main()
