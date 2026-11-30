import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export const SCRIPT_VERSION = 'v2-2026-11-30';
export const BENCH_SOURCE_SCOPE = ['health-ai-app/App.tsx', 'health-ai-app/src'] as const;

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
  const sourceGitSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir }).toString().trim();
  const statusOut = execFileSync('git', ['status', '--porcelain', '--', ...BENCH_SOURCE_SCOPE], { cwd: repoDir })
    .toString()
    .trim();
  const sourceDirty = statusOut.length > 0;
  let sourceDiffSha256: string | null = null;
  if (sourceDirty) {
    const diffBuf = execFileSync('git', ['diff', 'HEAD', '--', ...BENCH_SOURCE_SCOPE], { cwd: repoDir });
    const diffPayload = diffBuf.length > 0 ? diffBuf : Buffer.from(statusOut, 'utf8');
    sourceDiffSha256 = createHash('sha256').update(diffPayload).digest('hex');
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
