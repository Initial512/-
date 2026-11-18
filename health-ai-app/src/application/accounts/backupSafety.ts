import type { BackupManifest } from './datasets.ts';
export const BACKUP_RESERVE_BYTES = 32 * 1024 * 1024;
export function requireBackupSpace(available: number, databaseBytes: number, photoBytes: number) {
  const needed = databaseBytes * 2 + photoBytes + BACKUP_RESERVE_BYTES;
  if (![available,databaseBytes,photoBytes,needed].every(Number.isSafeInteger) || available < 0 || databaseBytes < 0 || photoBytes < 0 || available < needed) throw new Error('空间不足或无法确认容量，原数据未修改');
  return needed;
}
export function validPhotoPath(path: string) { return /^photos\/[A-Za-z0-9_.-]+$/.test(path) && !path.includes('..'); }
export function validateBackupManifest(value: unknown, expectedId: string): BackupManifest {
  const m = value as BackupManifest;
  if (!m || m.backup_id !== expectedId || !/^[a-f0-9]{64}$/.test(m.database_sha256 ?? '') || !m.counts || typeof m.counts !== 'object' || Array.isArray(m.counts) || !Array.isArray(m.photos)) throw new Error('备份清单无效');
  if (!Object.entries(m.counts).length || Object.entries(m.counts).some(([table,n]) => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table) || !Number.isSafeInteger(n) || n < 0)) throw new Error('备份行数无效');
  const paths = new Set<string>();
  for (const p of m.photos) {
    if (!p || !validPhotoPath(p.path) || paths.has(p.path) || !/^[a-f0-9]{64}$/.test(p.sha256) || !Number.isSafeInteger(p.bytes) || p.bytes < 0) throw new Error('备份照片清单无效');
    paths.add(p.path);
  }
  return m;
}
