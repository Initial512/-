/**
 * 文本脱敏：任何进入日志、错误信息、SQLite 诊断字段的字符串都必须先经过这里。
 */
const SK_PATTERN = /sk-[A-Za-z0-9_-]{6,}/g;
const BEARER_PATTERN = /Bearer\s+[^\s"',;]+/gi;
const DATA_URL_PATTERN = /data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/gi;

export function redactSecrets(text: string, knownSecrets: readonly string[] = []): string {
  let out = text;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED_KEY]');
    }
  }
  return out
    .replace(SK_PATTERN, 'sk-[REDACTED]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(DATA_URL_PATTERN, 'data:image/[REDACTED_IMAGE]');
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…[truncated ${text.length - max}]`;
}
