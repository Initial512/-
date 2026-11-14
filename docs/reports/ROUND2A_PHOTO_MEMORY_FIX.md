# 第 2A 批：餐食详情页缩略图资源修复

## 1. 结论与基线

- 最终状态：**FIXED**。详情页 64dp 缩略图改为优先读取已有缩略图，并保留主图降级；大图资源与原有交互不变。Android 实际内存及视觉验收尚未测量，不纳入此 FIXED 的性能收益声明。
- 执行日期：2026-11-14；仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始与结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际 `health-ai-app/package.json:3–4`：version `0.3.27`、androidVersionCode `43`；`app.config.cjs` 继续读取该配置，没有升级版本。
- 开始依次执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，最后一项退出 0。
- 第 1A、1B、1C 批修改都仍在工作区；没有提交。第 1C 报告原有 PARTIAL 状态及其数据来源待核事项保留，本轮没有扩大修复范围。

开始时已有的 11 个 tracked 修改：

```text
health-ai-app/__tests__/profile-wizard.test.ts
health-ai-app/__tests__/recipe-assistant.test.ts
health-ai-app/__tests__/recipe-structure.test.ts
health-ai-app/__tests__/ui/health-profile.test.tsx
health-ai-app/__tests__/ui/recipes.test.tsx
health-ai-app/src/domain/recipes/catalog.ts
health-ai-app/src/domain/recipes/overrides.ts
health-ai-app/src/domain/recipes/recommendation.ts
health-ai-app/src/domain/recipes/structure.ts
health-ai-app/src/features/health/HealthProfileScreen.tsx
health-ai-app/src/features/health/ProfileWizardStep.tsx
```

开始时另有 11 个 untracked 文件，全部保留：

```text
docs/reports/FULL_CODEBASE_AUDIT_0_3_27.md
docs/reports/PERFORMANCE_AUDIT_2026-11-14.md
docs/reports/PERFORMANCE_REVIEW_0_3_27.md
docs/reports/ROUND1A_HEALTH_SCOPE_FIX.md
docs/reports/ROUND1B_ALCOHOL_FILTER_FIX.md
docs/reports/ROUND1C_RECIPE_DATA_FIX.md
docs/reports/ROUND1C_RECIPE_DATA_SCAN.json
docs/reports/性能瓶颈实测分析-2026-11-14.md
health-ai-app/__tests__/helpers/recipeConsistency.ts
health-ai-app/__tests__/recipe-consistency.test.ts
性能瓶颈分析与优化建议_v1.0.md
```

为开始时 11 个 tracked 修改、9 个非中文路径 untracked 文件及 package/config 建立 SHA-256 校验，共 **22 个文件**，结束核对全部相同。两份中文路径审计材料因 Git 默认路径转义未被初始哈希脚本纳入；它们仍在工作区，本轮没有写入这两份材料。没有使用 reset、clean、stash，没有操作真实用户照片或数据库。

## 2. 原始问题与复现

问题仍存在：原 `MealRoute.tsx` 仅将数据库 `relative_path` 转成 `uri`；原 `MealResultScreen.tsx` 的 64×64 容器直接 `<Image source={{ uri: photo.uri }}>`，与分页主图共用主图 URI。

附带问题：原缩略图 `onError` 写入与主图共享的 `brokenPhotos[photo.id]`，缩略图单独损坏也会禁用该照片的主图查看。

先新增 3 个真实组件测试，未改生产代码时执行：

```sh
npm run test:ui -- --runTestsByPath __tests__/ui/meal-result-slot.test.tsx
```

结果退出 1：**3 failed / 82 passed / 85 total**；新测试找不到预期的缩略图展示节点，现有代码没有接入对应 thumbnailUri。配合上述直接使用 `photo.uri` 的源码，确认资源选择问题。修复后同文件 85/85 通过。

这证明 URI 选择错误和降级行为缺失，并不证明 React Native 在目标设备必然完整解码 2048px 图片。

## 3. 保存与展示调用链（STATIC）

```text
相机/相册 → submitPhoto / appendMealPhoto
  → persistPhoto
  → expoFileOps.compressPhoto（Android controlled 分支同样调用该实现）
  → renderJpeg：主图长边上限 2048、JPEG 0.85
  → 从该主图生成缩略图：长边上限 320、JPEG 0.8
  → 主图落 photos/<id>.jpg，缩略图路径通过 thumbRelativePath 得出
  → SQLite meal_photos.relative_path 保存主图相对路径（无单独 thumbnail 列）
  → listMealPhotos 按 created_at,id 排序，排除 deleted/非正式照片
  → createMealDetailReader → MealRoute
  → MealResultScreen
      ├─ 64dp 缩略图：thumbnailUri，失败回退 uri，再失败显示原“不可用”文本
      ├─ 主图/PhotoPager：uri
      └─ 完整照片 Modal：当前照片 uri、contain
```

证据位置：

- `src/infrastructure/photos/photoStore.ts:33`、`:36`、`:97`：尺寸配置、主图/缩略图持久化。
- `src/infrastructure/photos/expoFileOps.ts:20`、`:32`、`:34`、`:101`：压缩、落盘、URI 转换；没有修改。
- `src/infrastructure/photos/imagePrep.ts:18`：maxWidth/maxHeight 解码配置；未修改，也未改变上传规格。
- `src/application/submitPhoto.ts:62`；`src/application/appendMealPhoto.ts:32`、`:47`；`src/infrastructure/persistence/mealRepository.ts:88`：保存路径。
- `src/infrastructure/persistence/appendPhotoRepository.ts:30`：详情照片类型和顺序查询。
- `src/application/mealDetail.ts:54`：详情读取附加照片列表，附加读取失败可降级。
- `src/domain/photos/photoPaths.ts:2`：已有路径工具仅替换结尾 `.jpg`，本轮不创建新路径约定。

其他组件检查：首页 `MoonlightHome.tsx:119`、饮食列表 `RecordsScreen.tsx:126` 已通过同一个 MealThumbnail 使用缩略图及主图降级，无须修改。详情主图、完整照片、纠正照片预览用于较大展示；相机/识别进度/内部诊断属于其他用途，未发现另一处同类持久化 64dp 缩略图错误。相机最近照片使用媒体来源，不属于此存储路径。未修改这些组件。

## 4. 修改文件与行号

以下相对应用目录；报告本身位于仓库 `docs/reports/ROUND2A_PHOTO_MEMORY_FIX.md`。

| 文件 | 行号 | 改动 |
| --- | --- | --- |
| `src/app/screens/MealRoute.tsx` | 2、102 | 通过已有 thumbRelativePath + files.toUri 增加 thumbnailUri，保持 uri 和数组顺序 |
| `src/features/meals/MealResultScreen.tsx` | 32、41、300 | 缩略图可选属性，64dp 区域复用 MealThumbnail，传入主图 fallback 和原有“不可用”文本 |
| 同上 | 540 | 为现有分页器增加测试标识，事件逻辑未改 |
| `src/ui/qingshi/MealThumbnail.tsx` | 1、9、14、21 | 可选 placeholder 插槽，详情保留原失败外观；首页/饮食页不传该属性，默认行为不变 |
| `__tests__/ui/meal-result-slot.test.tsx` | 752、777、801 | 新增三组组件交互回归 |
| `__tests__/ui/meal-completion-app.test.tsx` | 438 | 新增真实 SQLite → MealRoute → 组件的五图测试 |

主图、Modal 和分页逻辑只读核对，未替换图片库，未改变 border/尺寸/间距/选中色/点击目标。MealThumbnail 的 Image 未指定 resizeMode，沿用 React Native 默认 cover，与原缩略图一致。URI 变化时通过子组件 key 重置本次加载尝试，不把缩略图错误传播至主图状态。

## 5. 修复前后 URI

| 位置 | 修复前 | 修复后 |
| --- | --- | --- |
| 64dp 照片条 | `files.toUri(relative_path)` | 优先 `files.toUri(thumbRelativePath(relative_path))`，失败回退原主图 URI |
| 单图主展示 | 主图 URI | 同前 |
| 多图分页主展示 | 每张主图 URI | 同前 |
| 完整照片查看 | 当前索引主图 URI | 同前，contain、不降质量 |
| 识别进度/上传 | 原有资源 | 同前 |

## 6. 新旧照片与失败兼容

- 主图与缩略图均存在：小图优先缩略图，主图/完整查看仍取主图。
- 缩略图缺失或损坏：通过 Image.onError 回退主图，无新增文件检查/重建/写入，无额外数据库查询。
- 缩略图和主图均不可读：小图显示原“不可用”文本；主图失败沿用原不可用提示，该照片不会导致其余照片消失。
- 缩略图失败不再向共享 brokenPhotos 写入。主图是否可用由主图自身的错误处理判断，避免把独立缩略图错误扩散。
- 老格式不匹配 `.jpg`（如 `.png`/大写扩展名）：已有 helper 返回原路径，组件去重相同 URI 后直接尝试主图；不推断其他缩略图格式，不循环重试。
- 旧调用方没有 thumbnailUri：仍可直接使用主图。详情 photos 读取为空时沿用原 original/photoUri 单图路径，不凭空构造照片。
- 数据库 deleted 照片沿用原查询排除；传入 available=false 时原位置显示不可用。删除最后选中照片后现有 Math.min 将索引钳制到剩余末图，没有修改索引算法。
- 完全非法的数据库路径（例如含 `..`）仍受原 files.toUri 校验保护，本轮不扩大合法路径范围，也不声称修复全部数据库损坏场景。
- 不删除、批量重建、重新压缩、迁移任何历史照片；本轮生产修改仅构建 URI 与渲染。

## 7. 五图与相关测试

新增 4 项 Jest 测试，采用真实组件行为断言：

1. 五张缩略图逐一对应 thumbnailUri，点击每张后主图仍为对应主图；分页滑动结束到首图、再次切到末图、完整照片逐一上一张、首末按钮禁用及关闭后索引保持。
2. 缺失/损坏缩略图触发 error 后回退主图；再次 error 保留原失败文本而不禁用独立主图；老格式、available=false、主图失败后另一张仍可查看。
3. 删除末图后的索引钳制、显示与 URI 更新后的缩略图重试。
4. 实际 App 测试通过 submitPhoto/appendMealPhoto 写入临时 SQLite，混合相机/相册五张；包含旧 `.png` 路径、确实移除临时目录中的一张缩略图，验证路由/页面的五图 URI 和完整查看一致。新增照片未触发识别；原始完成使用测试 fakeFetch。

相关 Node 命令（应用目录）：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/photo-cleanup.test.ts __tests__/photo-capture-time.test.ts __tests__/recipe-consistency.test.ts __tests__/recipe-assistant.test.ts __tests__/profile-wizard.test.ts
npm run test:ui -- --runTestsByPath __tests__/ui/meal-result-slot.test.tsx __tests__/ui/meal-completion-app.test.tsx
```

结果：Node **78/78 通过**，退出 0；Jest **103/103 通过，2/2 suites**，退出 0。

测试不执行 Android 原生 JPEG 解码，缺失/损坏图片的加载错误通过 fireEvent 模拟。数据库/文件映射链路是真实本地临时数据；不能把此结果称为图片解码或真机滑动流畅度实测。

## 8. 完整自动化检查

已确认脚本安全：makeEnv 通过 mkdtemp 创建临时 SQLite/照片、fakeFetch 注入 Mock 请求；生产 Bundle audit 使用 EXPO_OFFLINE=1、EXPO_NO_DOTENV=1，导出临时 JS/assets 后删除自己的临时目录。无 APK 构建/安装、无真实 DeepSeek 调用，无用户目录数据库/照片读取和清理。

所有命令在应用目录执行。最终生产代码修改后重新完整运行，结果如下：

| 检查 | 命令 | 最终结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0 |
| Node | `npm test` | 733 total，731 pass，0 fail，2 skip，退出 0 |
| Jest | `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界及 production replacements，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | 422 files，无疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,916,208 bytes，四个生产替代模块与入口完整、无诊断标记，退出 0 |
| 差异格式 | `git diff --check` | 开始、修改中、交付前均通过，退出 0 |

Node 两项跳过是既有 `P2-1 budget fixture` 与 `FIX2 replay fixture`，本轮未新增跳过，也未移除断言。Jest 无 snapshot。

会话日志位于 `/tmp/round2a-*.log`（临时验证记录，不保证跨会话保留）。过程中的失败也如实记录：首次误从仓库根目录启动 npm，因该目录无 package.json 返回 254，随后转入应用目录；修复前上述 3 项红测按预期失败；新增滑动测试曾调用当前测试库不存在的 UNSAFE_getAllByType，1 fail/102 pass，随后改为已有分页器的 testID + 实际 momentumScrollEnd 事件，最终全部通过。没有改动测试预期来放行错误 URI。

## 9. 第 1A、1B、1C 批回归

- 1A：完整 Node 的 profile-wizard、领域/持久化健康测试及 Jest health-profile 全部通过，未修改健康档案。
- 1B：recipe-assistant 等酒类过滤测试继续通过，未改 recommendation 或其测试。
- 1C：recipe-consistency、recipe-structure 及 Jest recipes 继续通过，未改数据/override/catalog/扫描结果。
- 纳入初始快照的 22 个文件 SHA-256 全部匹配；既有报告、数据和未提交修改保留。

## 10. 静态证据与理论内存

**STATIC**：保存配置主图最大长边 2048px、缩略图 320px；64dp 区域此前和主图共用 URI，现在优先小资源。配置上限不等于每张图片实际尺寸；当前环境没有访问用户真实照片，也没有测得典型照片尺寸。

**CALCULATED**：仅假设未缩采样、每像素 4 字节的单份像素缓冲，`width × height × 4 / 1024²` MiB。以下为同宽高比示例，不是采样照片实测：

| 示例 | 主图缓冲 | 缩略图缓冲 |
| --- | --- | --- |
| 4:3，2048×1536 / 320×240 | 12 MiB | 0.293 MiB |
| 方图，2048×2048 / 320×320 | 16 MiB | 0.391 MiB |

相同宽高比且都达上限时，像素数量比 `(2048/320)² = 40.96`；4:3 五份缓冲为 60 MiB vs 约 1.465 MiB。**这不是本次优化的实测节省**：原生图片管线可能按显示尺寸缩采样、共享缓存，主图分页仍需加载主图，也可能存在 GPU/缓存的额外副本，不能据此认定整页内存下降上述数值。

**MEASURED**：没有 Android 原生内存、帧率、OOM、真实图片尺寸或文件大小测量。上述自动化结果测得的是测试通过数量和生产 JS Bundle 字节数，与图像内存收益不同。

## 11. 真机待验证与范围限制

待使用已存在的适配版本安装包在独立验证中核对：

- 单图/五图，首末切换、横滑、完整照片 contain 清晰度、关闭/返回、失败占位、亮暗主题和高密度屏下的视觉一致性。
- 实际缺失/损坏缩略图的 native onError 时序、回退主图、主图也缺失、被删除照片、旧版路径兼容。
- 冷缓存/暖缓存分别采样 Android native heap、图片解码、GPU 内存及帧耗时，记录设备型号/系统/图片尺寸，不只对比 JS heap。

没有自动连接、构建或安装 APK。多图 PhotoPager 当前仍 map 挂载最多五个主图节点，这是 STATIC；是否同时完整解码以及内存峰值大小是未测量的运行时问题。本轮未引入虚拟化/分页重构，不声称解决 OOM 或提高帧率。

## 12. 交付状态

**FIXED**：已修复明确的缩略图 URI 资源选择问题，兼容旧照片和加载失败，主图质量/顺序/选中算法/最多五张规则保持原样，自动化检查通过。性能收益和原生视觉仍待独立真机验证。

没有改 AI/重新识别/摄入比例/任务队列/Key、SQLite Schema/事务、食谱/健康档案、权限、版本、构建配置；没有清除真实照片或数据库；没有 Git 提交/推送。第 2A 批到此停止，不自动进入第 2B 批。
