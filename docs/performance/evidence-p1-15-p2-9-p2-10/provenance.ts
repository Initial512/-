import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

export const SCRIPT_VERSION = 'v2-2026-11-30';

export interface BenchProvenance {
  scriptVersion: string;
  scriptFileSha256: string;
  sourceGitSha: string;
  sourceDirty: boolean;
  sourcePatchId: string | null;
  sourceDiffSha256: string | null;
  command: string | null;
}

export function collectProvenance(scriptPath: string, repoDir = resolve(process.cwd(), '..')): BenchProvenance {
  const sourceGitSha = execSync('git rev-parse HEAD', { cwd: repoDir }).toString().trim();
  const statusOut = execSync('git status --porcelain -- health-ai-app/src', { cwd: repoDir }).toString().trim();
  const sourceDirty = statusOut.length > 0;
  let sourceDiffSha256: string | null = null;
  if (sourceDirty) {
    const diffBuf = execSync('git diff HEAD -- health-ai-app/src', { cwd: repoDir });
    sourceDiffSha256 = createHash('sha256').update(diffBuf).digest('hex');
  }
  const scriptFileSha256 = createHash('sha256').update(readFileSync(scriptPath)).digest('hex');
  return {
    scriptVersion: SCRIPT_VERSION,
    scriptFileSha256,
    sourceGitSha,
    sourceDirty,
    sourcePatchId: process.env.BENCH_PATCH_ID || null,
    sourceDiffSha256,
    command: process.env.BENCH_COMMAND || null,
  };
}
