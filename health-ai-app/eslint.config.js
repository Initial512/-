// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', 'artifacts/**', 'modules/*/android/build/**', 'modules/*/android/.gradle/**'],
  },
  {
    // 禁止直接 console 输出：所有日志必须经过脱敏 logger，避免 Key 泄露
    rules: {
      'no-console': 'error',
    },
  },
  {
    files: ['src/infrastructure/logging/logger.ts', 'scripts/**/*.{js,mjs}'],
    rules: { 'no-console': 'off' },
  },
  {
    // scripts 为 CommonJS（package.json 无 type: module），补充 Node 全局变量
    files: ['scripts/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        __dirname: 'readonly',
        __filename: 'readonly',
        require: 'readonly',
        module: 'readonly',
        exports: 'readonly',
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
      },
    },
  },
  {
    // .mjs 脚本（如 scripts/perf 的真机探针）是 ES 模块，同样在 Node 下运行
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly' },
    },
  },
]);
