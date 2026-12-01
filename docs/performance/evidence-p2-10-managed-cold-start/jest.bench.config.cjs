const path = require('node:path');

module.exports = {
  preset: 'jest-expo',
  rootDir: path.resolve(__dirname, '../../../health-ai-app'),
  roots: ['<rootDir>', __dirname],
  moduleDirectories: ['node_modules', path.resolve(__dirname, '../../../health-ai-app/node_modules')],
  testMatch: [path.join(__dirname, '**/*.bench.tsx')],
  clearMocks: true,
  setupFilesAfterEnv: ['<rootDir>/__tests__/helpers/jestNetworkGuard.cjs'],
};
