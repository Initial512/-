/**
 * 统一日志：内存环形缓冲 + 开发期 console。
 * - 只允许写入事件名和经过白名单的小字段，禁止写入请求体、照片、Key。
 * - 每条消息再过一遍 redactSecrets 作为兜底。
 */
import { redactSecrets, truncate } from './redact.ts';

export interface LogEntry {
  at: number;
  level: 'info' | 'warn' | 'error';
  event: string;
  detail?: string;
}

const MAX_ENTRIES = 300;
const buffer: LogEntry[] = [];
const knownSecrets = new Set<string>();
const MAX_REDACTED_SECRETS = 32;
/** W1-11：测试新 Key 期间，候选 Key 也要脱敏（它还没保存，不能顶替当前 Key 的登记） */
let candidateSecret: string | null = null;

/** 由 Key 存储层在读取/保存后登记，使 logger 能精确替换（只保存在内存中） */
export function registerSecretForRedaction(secret: string | null): void {
  if (!secret) return;
  knownSecrets.delete(secret);
  knownSecrets.add(secret);
  if (knownSecrets.size > MAX_REDACTED_SECRETS) {
    const oldest = knownSecrets.values().next().value;
    if (oldest) knownSecrets.delete(oldest);
  }
}

export function registerCandidateSecretForRedaction(secret: string | null): void {
  candidateSecret = secret;
}

const allSecrets = (): string[] => [...knownSecrets, ...(candidateSecret ? [candidateSecret] : [])];

type Fields = Record<string, string | number | boolean | null | undefined>;

function write(level: LogEntry['level'], event: string, fields?: Fields): void {
  const detail = fields
    ? truncate(redactSecrets(JSON.stringify(fields), allSecrets()), 500)
    : undefined;
  const entry: LogEntry = { at: Date.now(), level, event: redactSecrets(event, allSecrets()), detail };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.shift();
  const isDev = (globalThis as { __DEV__?: boolean }).__DEV__ === true;
  if (isDev) {
    const line = `[${level}] ${entry.event}${detail ? ` ${detail}` : ''}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }
}

export const logger = {
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields) => write('warn', event, fields),
  error: (event: string, fields?: Fields) => write('error', event, fields),
};

export function getLogEntries(): readonly LogEntry[] {
  return buffer.slice();
}
