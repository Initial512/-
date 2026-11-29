import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { productionReplacements } from './architecture-audit.ts';

type MetroSourceMap = { sources?: string[]; sections?: { map: MetroSourceMap }[] };

function sources(map: MetroSourceMap): string[] {
  return map.sources ?? map.sections?.flatMap(section => sources(section.map)) ?? [];
}

for (const profile of ['preview', 'hosted-internal', 'development'] as const) {
  const development = profile === 'development';
  const output = mkdtempSync(join(tmpdir(), 'health-ai-production-bundle-'));
  try {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const expo = createRequire(import.meta.url).resolve('expo/bin/cli');
    const result = spawnSync(process.execPath, [
      expo, 'export', ...(development ? ['--dev'] : []), '--platform', 'android', '--no-bytecode', '--source-maps', 'external', '--max-workers', '2', '--output-dir', output,
    ], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        CI: '1',
        EXPO_OFFLINE: '1',
        EXPO_NO_DOTENV: '1',
        NODE_ENV: development ? 'development' : 'production',
        EAS_BUILD_PROFILE: profile,
        APP_VARIANT: profile,
        EXPO_PUBLIC_HOSTED_INTERNAL: String(profile === 'hosted-internal'),
        EXPO_PUBLIC_ACCOUNT_API_URL: profile === 'hosted-internal' ? 'https://release-fixture.example' : '',
        EXPO_PUBLIC_ACCOUNT_DEV: 'false',
        EXPO_PUBLIC_GATEWAY_TEST: 'false',
        EXPO_PUBLIC_INTERNAL_BUILD: String(development),
        EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE: 'false',
      },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Production Metro export failed (${result.status ?? result.signal})`);

    const metadata = JSON.parse(readFileSync(join(output, 'metadata.json'), 'utf8'));
    if (metadata.bundler !== 'metro') throw new Error('Expected a Metro export');
    const bundle = join(output, metadata.fileMetadata.android.bundle);
    const code = readFileSync(bundle, 'utf8');
    const bundled = new Set(sources(JSON.parse(readFileSync(bundle + '.map', 'utf8'))).map(file => file.replace(/^\//, '')));
    const requiredReplacements = development ? [productionReplacements['src/features/nativeTest/NativeTestScreen.tsx']] : Object.values(productionReplacements);
    const absent = ['index.ts', 'App.tsx', ...requiredReplacements].filter(file => !bundled.has(file));
    const leaked = development ? [] : [...bundled].filter(file => Object.hasOwn(productionReplacements, file) ||
      /^(?:__tests__\/|src\/features\/(?:internal|nativeTest)\/)/.test(file));
    const markers = [...(development ? [] : ['原生隔离测试', '并发提交', '照片临时保存原型', '模型原文（解析失败）', '正式版没有内部诊断', '调试：删除照片文件']), 'api.deepseek.com', 'DeepSeek API Key 输入框', 'AI 与 Key', '粘贴你的 API Key'];
    const leakedMarkers = markers.filter(marker => code.includes(marker));
    if (/deepseek_(?:api_key|key_paused_reason)/u.test(code)) leakedMarkers.push('legacy provider credential storage');
    if (absent.length || leaked.length || leakedMarkers.length) {
      throw new Error(`Production bundle isolation failed\nMissing: ${absent.join(', ')}\nLeaked modules: ${leaked.join(', ')}\nLeaked markers: ${leakedMarkers.join(', ')}`);
    }
    process.stdout.write(`Client bundle audit passed (${statSync(bundle).size} bytes, index.ts, App.tsx, ${profile}, all production replacements, no diagnostic markers)\n`);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}
