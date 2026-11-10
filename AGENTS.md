# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

- The git root is this folder. The app is in `health-ai-app/` (Expo SDK 58, React Native 0.88, React 19, TypeScript strict, Android-first, ARM64 only). Run all npm commands from `health-ai-app/`.
- Project status lives in `项目进度与交接.md`. Product scope, version, APK hashes and release gates live in `docs/reports/PRODUCT_BASELINE.md`. Do not copy version numbers or verification results into code or other docs; link to these instead.
- Project docs are written in Chinese. Match the language of the document you edit.

## Commands

Node `^22.13.0 || ^24.3.0`. Run `npm ci` in `health-ai-app/` first.

```bash
npm run start           # Expo dev client; Expo Go cannot substitute (camera, SecureStore, SQLite, photo staging are native)
npm run android         # expo run:android; regenerates the git-ignored android/ directory
npm run typecheck
npm run lint            # no-console is an error outside the logger
npm run audit           # architecture guard (AST import graph)
npm test                # Node tests: __tests__/**/*.test.ts (node:test)
npm run test:ui         # Jest + RNTL: __tests__/**/*.test.tsx
npm run scan:secrets    # fails on real sk- keys in project files
npm run audit:bundle    # production Metro bundle check
npm run verify          # typecheck + lint + audit + tests + secret scan + bundle audit; the full gate
```

Single test files:

```bash
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/bmi.test.ts
npx jest --config jest.config.cjs __tests__/ui/home-date.test.tsx
```

Builds (EAS profiles in `health-ai-app/eas.json`): `build:dev:android`, `build:apk:android` (preview), `build:apk:single-request`; check the APK with `verify:apk`. Version is set in `package.json`: bump both `version` and `androidVersionCode` (`app.config.cjs` reads both and throws if the code is missing).

## Architecture

Layers, from `health-ai-app/src/`:

- **`App.tsx` + `bootstrap/composition.ts`**: the composition root. `createAppDeps()` wires Expo implementations (SQLite, SecureStore, expo-crypto, expo-network, image prep) into `AppDeps` (`application/deps.ts`). Unit tests never load `composition.ts`; they inject fakes through `AppDeps`.
- **`app/`**: React glue. Hooks (`useAppBoot`, `useJobQueue`, `usePhotoCapture`, `useNavigation`, `useMealDetail`, `useLocalSnapshot`), the screen router, overlays. Navigation is a pure back stack in `app/navigation/stack.ts`; only `App.tsx` registers the hardware back handler.
- **`application/`**: use cases that orchestrate domain and infrastructure (`submitPhoto`, `appendMealPhoto`, `replaceMealPhoto`, `retakeRecovery`, `jobRunner`, `recoveryCoordinator`, `keyGate`, `clearData`, `homeSnapshot`, `recordsData`).
- **`domain/`**: pure rules with no I/O (`jobs/jobPolicy`, `recognition/*`, `health/*`, `time/*`, `meals/*`).
- **`infrastructure/`**: `persistence/` (expo-sqlite repositories, migrations), `deepseek/` (client, request building, response parsing), `secrets/`, `photos/`, `logging/`, `maintenanceLock.ts`.
- **`features/`**: screens grouped by area (meals, records, dashboard, health, me, ai, internal, nativeTest, photoTemp).
- **`ui/`**: design system. Current tokens are in `ui/oura/index.tsx`; the directory name is historical (see `docs/DESIGN.md`). `ui/moonlight` also exists.

Dependency rules, enforced by `npm run audit` (`scripts/architecture-audit.ts`):

- `features/` may not depend on `app/` or `infrastructure/` directly. It may reach infrastructure only when the first exit from `features/` is `application/`. A path that goes through `ui/` or another feature first and then reaches infrastructure is a violation.
- `infrastructure/persistence/` may not depend on `app/`.

Run `npm run audit` after changing imports. The guard uses literal module specifiers and fails on dynamic ones.

### Key flows

- **Meal capture**: `usePhotoCapture` → `application/submitPhoto.ts`. The photo is written to app-private storage, then one SQLite transaction creates the Meal, MealPhoto and AI job. The write is idempotent on `clientOpId`.
- **Recognition**: asynchronous. `jobRunner` runs on app start, foreground, network restore and manual trigger (`app/queueTriggers.ts`, `app/useJobQueue.ts`). Each job goes through `claimNextJob` → `reserveRequest` (per-task cost authorization) → `infrastructure/deepseek/client.ts` → `parseFoodRecognition` → saved nutrition snapshot. Job state is entirely in SQLite, so a crash resumes from the database.
- **Request safety** (do not weaken):
  - A request is never sent without the per-task consent recorded in the authorization table (schema v4).
  - Cancelled, unauthorized, key-mismatch or quota-exhausted paths must not spend money.
  - A delivery-uncertain request is never retried automatically.
  - The single-request build allows exactly one request per authorization and never retries.
  - Read `docs/reports/PRODUCT_BASELINE.md` §4 before changing this path.
- **Photos**: the Android native module `modules/photo-temp` streams picker and camera content into a staging store, then atomically moves it into app-private storage. The database stores only relative paths, never the original content URI.
- **Retake**: schema v9 `retake_operations` holds a pending intent in the same transaction as the new meal, so replacing a meal is recoverable after process death.
- **Migrations**: `infrastructure/persistence/migrations.ts` is append-only and currently ends at v10. Never edit a shipped migration; add a new version. Each migration and its `schema_migrations` row commit in one transaction.
- **Secrets**: the DeepSeek key is stored only in SecureStore. Logs go through `infrastructure/logging/logger.ts`, which redacts. Test keys use the `sk-test` / `sk-newkey` / `sk-replaced` prefixes, which the secret scanner allows.

### Build variants and transport identity

- `EXPO_PUBLIC_*` flags must be read as literal `process.env.EXPO_PUBLIC_…` so Expo inlines them at bundle time (`src/config/featureFlags.ts`). Profiles in `eas.json` set them.
- `metro.config.js` swaps files by filename for non-internal and non-isolated builds: `transportGate.ts`, `InternalDiagnosticsScreen.tsx`, `NativeTestScreen.tsx`, `PhotoTempPrototypeScreen.tsx`. A new dev-only screen follows the same pattern, and its mapping must also be added to `productionReplacements` in `scripts/architecture-audit.ts`.
- `infrastructure/deepseek/transportGate.ts` chooses the transport from the Android application ID. `com.aihealth.mvp` uses the real fetch, `com.aihealth.mvp.nativeconfigtest` uses a mock, anything else is blocked. Do not add another route to the real network.

## Testing notes

- Many `__tests__` files (about 21) read source text and extract sections with `__tests__/helpers/sourceSection.ts`. Renaming or moving an anchored string breaks them even when behavior is unchanged.
- `__tests__/helpers/nodeAdapters.ts` provides Node-side fakes for `AppDeps`.
- Automated tests do not cover real Android behavior: camera, system picker, SecureStore, photo quality, or upgrades from real old databases. Those need device acceptance, and the docs record their status.
