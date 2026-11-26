#!/usr/bin/env node
/**
 * 源码/配置密钥扫描：防止真实 DeepSeek Key 被提交进仓库或构建配置。
 * 用法：node scripts/scan-secrets.js            扫描项目文件
 *       node scripts/scan-secrets.js <file...>  额外扫描指定文件（如 adb logcat 导出、APK 解包目录中的文本）
 * 测试中使用的假 Key 以 test/newkey/replaced/synthetic/key-for-offline 前缀显式标记。
 */
const { readdirSync, readFileSync, lstatSync } = require('node:fs');
const { join, relative } = require('node:path');

const ROOT = join(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '.expo', 'dist', 'build', 'artifacts', 'validation-evidence', '.venv', '.pytest_cache', '.ruff_cache']);
const TEXT_EXT = /\.(ts|tsx|js|cjs|mjs|json|md|txt|log|yml|yaml|properties|xml|gradle|env|py|sh|kt|kts|sql)$/i;
const PATTERN = /sk-[A-Za-z0-9_-]{20,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_[a-zA-Z0-9]{30,}\b/g;
const ALLOW = /^sk-(test|newkey|replaced|replacement-test|synthetic|key-for-offline)/;

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const s = lstatSync(p);
    if (s.isSymbolicLink()) continue;
    const generatedNative = (name === 'android' || name === 'ios') && dir === ROOT;
    if (s.isDirectory()) {
      if (!generatedNative) walk(p, out);
    }
    else if (TEXT_EXT.test(name) || name.startsWith('.env')) out.push(p);
  }
  return out;
}

const files = walk(ROOT, []).concat(walk(join(ROOT, '../backend'), []), process.argv.slice(2));
const hits = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(PATTERN)) {
    if (!ALLOW.test(m[0])) hits.push(`${relative(ROOT, f)}: credential match (length ${m[0].length})`);
  }
}
console.log(`scanned ${files.length} files`);
if (hits.length) {
  console.error(`疑似真实 Key ${hits.length} 处：\n${hits.join('\n')}`);
  process.exit(1);
}
console.log('未发现疑似真实 DeepSeek Key');
