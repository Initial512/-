# 代码复查（R4）：性能 / 潜在 Bug / 死代码与冗余

- 复查时间：2026-11-05
- 代码基线：`5ecf1ae`（工作区干净），`src/**` + `App.tsx` 共 112 个文件 / 8,777 行
- 验证基线：`npm run verify` → typecheck ✔ / lint ✔ / node:test **461/461** ✔ / jest **169/169** ✔ / 密钥扫描 ✔
- 结论提要：**数据库层已不是瓶颈，不必再加索引**；剩余问题集中在三处 UI 安全/体验回归、一处 Key 读取冗余、一处分层倒置。死代码层已基本清干净。

---

## 一、性能：先给实测，再谈优化

用真实仓储代码 + `node:sqlite` 建库造数，跑了 `EXPLAIN QUERY PLAN` 与均值计时（20 次）。

### 1.1 规模退化测试（结论：数据库不是瓶颈）

| 数据量 | `loadDashboard`（当天 5 餐） | `listRecordDates`（全历史） |
|---|---|---|
| 400 餐 / 400 任务（约 80 天） | 0.216 ms | 0.248 ms |
| 2,000 餐 / 2,000 任务（约 400 天） | 0.085 ms | 0.159 ms |
| 5,000 餐 / 5,000 任务（约 1,000 天） | 0.581 ms | 0.411 ms |

执行计划全部走索引：

```
SEARCH m USING INDEX idx_meals_statistics_date (statistics_date=?)
SEARCH p USING INDEX idx_photos_meal_status (meal_id=? AND status=?)
SEARCH replacement USING INDEX idx_ai_jobs_photo (photo_id=?)
SEARCH rm USING INDEX sqlite_autoindex_meals_1 (id=?)
SEARCH j USING INDEX idx_ai_jobs_meal_created (meal_id=?)
```

**含义**：v7 / v8 那两轮索引已经把读路径覆盖住了。三年数据量下仍是亚毫秒级，**再为读路径新增索引是没有收益的改动**（唯一代价是写入变慢和迁移风险）。这一条是本次复查最重要的判断——避免继续在 SQL 上做无效优化。

> 备注：`activeResultJson()` 里的 `SEARCH old USING INDEX idx_ai_jobs_state_locked (state=?)` 理论上不如按 `meal_id` 检索，但实测未产生可见退化，所以不建议为它加索引或改写。

### 1.2 真正的成本：Android Keystore 读取次数

`readKeyStatus`（`src/application/keySetup.ts:189`）一次要读 **5 次** SecureStore：

| 调用 | 读取次数 |
|---|---|
| `deps.keys.status()` | 1 |
| `deps.keys.verifiedAt()` → `verifiedInstance()` | 3 |
| `deps.keys.verifiedAt()` 内部再读 `API_KEY_VERIFIED_STORAGE_KEY` | 1 |

`src/infrastructure/secrets/apiKeyStore.ts:99-105`：

```ts
async verifiedAt() {
  const instance = await verifiedInstance();          // 内部已读过 API_KEY_VERIFIED_STORAGE_KEY
  if (!instance) return null;
  const stored = await storage.getItemAsync(API_KEY_VERIFIED_STORAGE_KEY);  // 又读一次
  ...
}
```

**冗余明确**：同一次调用里把同一个 key 读了两遍。改成内部返回 `{ instance, stored }` 即可省掉 1 次（-20%），零行为变化。

单个识别任务更明显：每轮 `doRun` 起步 4 次（`verifiedInstance` 3 + `load` 1），`claimNextJob` 的 validate 4 次，`reserveRequest` 的 validate 4 次 → **每任务约 12 次 Keystore 解密 + 3 次原生网络查询**，且全部串在 `withKeyGate`（`src/application/keyGate.ts:3`）的单条 Promise 链上。中端机单次 1–3 ms，累计 10–35 ms/任务。

- 影响性质：**是请求发出前的延迟，不是界面卡顿**（全异步）。
- 不建议动 claim 处的 validate：删掉它会改变「Key 变更期间仍领取任务」的语义，风险大于收益。
- 建议只做 `verifiedAt()` 那一处去重。

### 1.3 渲染层：唯一的可量化点

全项目 **0 个 `React.memo`**，`AppContent` 有 40+ 个 `useState`，任何 `setBusy` / `setOnline` / `setCameraStage` 都会整树重渲染当前页。但页面组件本身很轻（`MoonlightHome` 172 行、无列表聚合），实测影响不大。

唯一值得改的是 `MealResultScreen`：458 行、45 KB，**每次渲染都解析 JSON**：

```ts
// src/features/meals/MealResultScreen.tsx:97
const recognition = recognitionFromRow(record);              // JSON.parse(result_json)
// :99-101
const snapshotFoods = (() => { try { return JSON.parse(record?.snapshot_foods_json ?? '[]'); } catch { return []; } })();
```

这个组件在编辑器、确认框、忙碌态每次切换时都会重渲染，`result_json` 通常 2–5 KB。建议用 `useMemo` 包住这两处（依赖 `record?.snapshot_foods_json` / `record?.result_json`）。

### 1.4 明确不建议做的事

| 想法 | 为什么不建议 |
|---|---|
| 详情页新增「单餐查询」替代 `loadDashboard` | 实测整日 0.20 ms、单餐 0.05 ms，差 0.15 ms。新增一条 SQL 与一个仓储函数的维护成本高于收益。 |
| 再给 `ai_jobs` / `meals` 加索引 | 见 1.1，读路径已覆盖，三年数据亚毫秒。 |
| 把 `onRecordsChanged`（每任务 2 次）合并 | 两次分别对应「领取」和「落库」，中间隔一次网络请求（数秒），都是有效 UI 更新，不是重复刷新。 |

---

## 二、潜在 Bug

### B-1【高】批量删除确认框丢失了计费说明

`src/features/records/RecordsScreen.tsx:134`

```tsx
<ConfirmDialog visible={confirmDelete && !!selection} title={`删除选中的 ${selectedIds.length} 条饮食记录？`}
  busy={deleting} destructive cancelLabel="保留" confirmLabel={`删除 ${selectedIds.length} 条`}
  onCancel={() => setConfirmDelete(false)} onConfirm={runDelete} paragraphs={[]} />
```

`git log -S` 显示提交 `1910c45` 把这三段删成了 `paragraphs={[]}`：

- 「将删除 N 条记录，它们的照片、识别结果和食物明细会一起删除，当天估算会重新计算。」
- 「其中有正在识别的记录。删除后，App 不再接收、也不使用结果。**已发给 DeepSeek 的请求仍可能执行并收费。**」
- 「删除后不能撤销。已经发给 DeepSeek 的照片，App 收不回来。」

对比项目里其他对话框，只要涉及收费都保留了这类文案：

- `MealResultScreen.tsx:408`「首次请求可能收费，最多自动重试 2 次…」
- `SettingsScreen.tsx:60`「将清除所有餐食记录与照片…此操作不可撤销。」
- `AiKeyScreen.tsx:181`「删除后不再识别新照片…」

**只有「批量删除」这个同时具备「不可撤销 + 可能继续计费」的操作没有说明。** 且无任何测试覆盖该文案，所以 `npm run verify` 全绿也发现不了。

### B-2【中】相册权限在进入相机页时就申请

`src/features/meals/MealCameraScreen.tsx:37-51` → `src/features/meals/albumThumbnail.ts:9-15`

```ts
let permission = await ports.permission();
if (!permission.granted && permission.accessPrivileges !== 'limited') {
  if (!permission.canAskAgain) return null;
  permission = await ports.request();   // 主动申请 READ_MEDIA_IMAGES
  ...
}
```

调用点是相机页的挂载 effect：相机权限 settle 之后紧接着申请媒体权限。用户点「拍照」，会连续看到两个权限弹窗，而此刻他的意图只是拍照，不是选相册。

- 这一行为是上一轮修 B-1（缩略图永不出现）时引入的，功能上正确，**时机不对**。
- Android 13+ 的 `READ_MEDIA_IMAGES` 属于宽泛权限，商店审核倾向「在用户表达意图时申请」。
- 三个选项：① 回退到只读（没权限就显示图标）；② 挪到点「从相册补记」按钮时申请；③ 维持现状。**建议 ②**，既保住缩略图，又不打扰拍照用户。

### B-3【中】三个功能开关是「永远跑不到」的死配置

`src/app/featureFlags.ts:26-34` 与 `App.tsx:80-88`

```ts
export interface FeatureAvailability { reminders: boolean; dataPrivacy: boolean; help: boolean; }
export const WAVE1_FEATURES = Object.freeze({ reminders: false, dataPrivacy: false, help: false });

const ME_ROUTES: Record<MeRow, Route | null> = { ..., reminders: null, data: null, help: null, ... };
```

三个开关全为 `false`，对应路由全是 `null`。即使把开关改成 `true`，`openMe` 也只会写一条 `logger.warn('me.row_without_screen')` —— 用户看到的是「点了没反应」。

这不是 bug（现在不可达），但它是**能编译、永远执行不到、还占着 3 个接口字段 + 3 处条件展开 + 3 个 null 分支**的配置。建议二选一：实现对应页面，或本轮直接删掉这三个字段与路由表项。

### B-4【低】两套 transport gate 的包名白名单不一致

| 实现 | 生效场景 | 放行的 applicationId |
|---|---|---|
| `src/infrastructure/deepseek/transportGate.ts:8` | native-test 包、node 测试 | 仅 `com.aihealth.mvp` |
| `src/infrastructure/deepseek/productionTransportGate.ts:6` | 生产包（metro 别名注入） | `com.aihealth.mvp` **+ `com.aihealth.mvp.dev`** |

生产侧多放行一个 `.dev` 包名。如果这是为了让 dev 变体能真实调用 AI，那是有意的；否则应统一。**建议在 `productionTransportGate.ts` 补一行注释说明为什么放行 `.dev`**，避免下次被当成漏洞「修」掉。

### B-5【低】retention 与孤儿扫描的顺序

`src/application/keyAndMaintenance.ts:69-78`：先 `findOrphanPhotos`，后 `purgeDeletedMealRemnants`。

purge 删除 `meal_photos` 行之后，如果磁盘上还留着对应文件（例如之前删除失败），这些文件在本轮已经扫过了，要等**下一次冷启动**才会被当孤儿清掉。把 purge 放到孤儿扫描之前，一次启动就能收干净。

### 已确认修复、无需再动的问题

- `syncMealStatusFromJobs` 的 NULL 状态：`src/infrastructure/persistence/mealStatusSync.ts:33` 已加 `AND ${mirrored} IS NOT NULL` 守卫，旧数据由冷启动全表 sweep 修回。
- 详情页重试按钮条件：`src/features/meals/presentation.ts:19-25` 的 `retryAction` 逻辑已正确（key/照片/错误类三重判断）。
- 空闲写放大：`recoverInterruptedJobs` 已做只读预检，无 stale 任务时不开写事务。

---

## 三、死代码与冗余

### 3.1 导出层：基本干净

对 472 个导出符号做全项目词边界引用统计（排除定义行）：

- **生产代码零引用：6 个，全部是测试夹具**（有意保留、已有注释）：
  `saveApiKey`、`canResumeOnNetwork`、`canTransition`、`clearLogs`、`createNativeConfigReader`、`createPhotoSourceController`
- **完全无引用（含测试）：0 个**
- **孤儿模块：0 个**（见 3.2 的说明）
- **未调用的文件内局部函数/常量：0 个**

另外全项目 **无 `TODO` / `FIXME` / `@ts-ignore` / `as any`**，`!` 非空断言集中在 SQL 参数数组（如 `food.kcal!`），可接受。

### 3.2 两个「看起来是死代码」的文件，**不要删**

| 文件 | 为什么不是死代码 |
|---|---|
| `src/infrastructure/deepseek/productionTransportGate.ts` | `metro.config.js:9` 在非 native-test 打包时把它替换掉 `transportGate.ts` |
| `src/features/nativeTestDisabled.tsx` | `metro.config.js:10` 把它替换掉 `nativeTest/NativeTestScreen.tsx` |

`metro.config.js`：

```js
if (!isolated) {
  if (moduleName.endsWith('/transportGate.ts')) return { type: 'sourceFile', filePath: ... 'productionTransportGate.ts' };
  if (moduleName.endsWith('/nativeTest/NativeTestScreen.tsx')) return { type: 'sourceFile', filePath: ... 'nativeTestDisabled.tsx' };
}
```

普通静态引用分析（以及任何按 import 关系找死代码的工具）都会把它们判为孤儿。**删掉会同时导致：生产包失去 transport 防护（真能发请求）、native-test 包混入测试页。** 建议在两个文件头部各加一句 `// 由 metro.config.js 别名注入，勿删`。

### 3.3 重复 SQL：餐食列表列清单抄了两份

`src/infrastructure/persistence/mealRepository.ts`

- `listActiveMeals`（:563-583）
- `findMealRecord`（:586-606）

两者有约 35 行**逐字相同**的列清单（含 `activeResultJson`、`snapshotFoodsJson`、consent 字段），只差：

| | listActiveMeals | findMealRecord |
|---|---|---|
| 任务 JOIN | `j.id = (SELECT latest.id ...)` 子查询 | 直接 JOIN + `ORDER BY ... LIMIT 1` |
| WHERE | `m.deleted_at IS NULL` | `+ m.id = ?` |

建议抽 `mealListColumns(alias: string, jobAlias: string): string`，与 `sqlFragments.ts` 的做法保持一致。这份清单已经是第三处被手抄的 SQL 片段（前两处已在上一轮收敛）。

### 3.4 分层倒置仍存在

`src/infrastructure/persistence/mealRepository.ts:16`

```ts
import { periodOf } from '../../features/records/recordsModel.ts';
```

persistence → features 的反向依赖。只为在 `updateMealDate`（:770）里把时间映射成餐次。`periodOf` 是纯函数，应下沉到 `src/domain/meals/period.ts`，由 features 与 persistence 共同依赖。当前唯一副作用是：`mealRepository` 会连带把 records 的展示层拖进任何依赖它的模块（包括 node 测试）。

### 3.5 一个可忽略的冗余

`src/infrastructure/deepseek/productionTransportGate.ts:5` 的 `isAllowedDeepSeekApplicationId` 被 `export`，但只在本文件内使用。改为非导出即可。

---

## 四、建议的修复顺序

| 顺序 | 改动 | 触及文件 | 风险 |
|---|---|---|---|
| 1 | 恢复批量删除的三段说明（含计费提示） | `RecordsScreen.tsx` | 极低，纯 JSX |
| 2 | 相册权限改到「点相册按钮」时申请 | `MealCameraScreen.tsx`、`albumThumbnail.ts` + 1 个测试 | 低 |
| 3 | 删除或实现 3 个死开关 | `featureFlags.ts`、`App.tsx`、`featureFlags` 测试 | 低 |
| 4 | `verifiedAt()` 少读一次 SecureStore | `apiKeyStore.ts` + 1 个测试 | 低 |
| 5 | 抽 `mealListColumns`、`periodOf` 下沉 | `mealRepository.ts`、新建 `domain/meals/period.ts` | 中（动 SQL 文本，需回归 461 条） |
| 6 | `MealResultScreen` 的 JSON 解析 memo 化 | `MealResultScreen.tsx` | 低 |
| 7 | `retention` 与孤儿扫描调序、补两处「勿删」注释 | `keyAndMaintenance.ts`、两个别名文件 | 极低 |

第 1–2 项都是用户可感知的安全/体验问题，建议优先。第 6 项收益最小（真机可感知度低），可作为顺手改。

---

## 五、本轮未做的事

- 没有修改任何业务代码（纯只读复查）。
- 未跑真机验证；性能数据来自 `node:sqlite`，与 `expo-sqlite` 的绝对数值不同，但**相对结论（索引已覆盖、无平方级退化）成立**。
- 探针脚本（`.probe-perf.ts` / `.probe-scale.ts` / `.probe-db*`）已全部删除，工作区与复查前一致。
