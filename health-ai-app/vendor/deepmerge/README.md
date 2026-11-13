# Local deepmerge security backport

This private package vendors the self-contained CommonJS distribution and TypeScript declarations of MIT-licensed deepmerge 4.3.1. The original copyright notice is in LICENSE. The version suffix `health.1` identifies a local backport, not an upstream release.

Upstream source: https://github.com/TehShrike/deepmerge/tree/v4.3.1
Advisory: https://github.com/advisories/GHSA-gcqx-w48m-w2h4
Reproduction and remediation: https://github.com/TehShrike/deepmerge/issues/273

The patch rejects `__proto__`, `constructor`, and `prototype` in both target and source loops before reading their values, and writes destination values using Object.defineProperty. This prevents inherited attacker-controlled properties when the target has a null prototype, a null placeholder, or its own dangerous key. Other merge behavior remains upstream's implementation.

package.json overrides every transitive deepmerge dependency with this local package, including Jest configuration. No postinstall patch or remote fork is required. Keep this directory in build source archives; npm ci resolves it locally. The package remains outside the Android runtime bundle.

Security and compatibility regressions run in __tests__/dependency-security.test.ts. Local packages are not covered by the npm registry advisory scan, so those behavior tests are required alongside npm audit. Remove this backport once a verified upstream release fixes the issue and dependent tooling accepts it; then regenerate the lockfile and rerun npm run verify.
