# D0.1 AST 架构守卫传递依赖检测

## 实施状态

实验分支为 `spike/c2-3-2b2-android-camera`，起始 HEAD 为 `428098b`，master 为 `ccf5b22`，起始暂存区为空。额外 Worktree `/private/tmp/c232c-reltree` 仍在 detached HEAD。原有未跟踪报告与 `moonlight-background.png` 的未暂存删除保留。

本轮变更仅涉及架构脚本与其测试。维护者批准 Application 作为 Features 的合法出口。最终提交为 `fd24e7485de2d1321f2ab8298f9f385ff34a8eff`。

## 守卫实现

- 以 TypeScript AST 收集模块边，沿生产 Features 与 Persistence 源文件递归可达的边检查禁止目标。每个入口按模块及首次离开 Features 的状态去重，允许合法循环。首次出口是 Application 时允许到达 Infrastructure，并继续检查 App 和解析错误。首次进入 UI 或其他中间层后，即使随后经过 Application，仍禁止到达 Infrastructure。Persistence 的所有可达路径均检查是否进入 App。每条违规输出位置、目标以及间接依赖链。
- 保留 import、import type、export/re-export、动态 import、require、import equals 与类型表达式检查。沿 tsconfig 解析别名、扩展名、目录 index 和平台后缀。相对请求、配置别名、baseUrl 下可识别的路径和内部 # 请求无法解析时报告错误，npm 外部模块不纳入本地依赖图。
- 按既有生产替换表检查真实替换目标，诊断例外仍限定于原先的具体文件。verify 沿用现有 `npm run audit` 接入。
- 审计按模块边和所有可解析的平台变体检查，静态条件不裁剪依赖。外部 npm 包内部依赖和 Metro 运行时行为仍由其自身验证范围覆盖。

## 反向验证

使用临时副本重建 D-Final 的条件动态导入，CLI 返回 1，输出：

```text
src/ui/auditBridge.ts:1 src/features/ → src/infrastructure/: forbidden dependency "../infrastructure/photos/androidPhotoTemp.ts" resolves to src/infrastructure/photos/androidPhotoTemp.ts; chain: src/features/meals/MealCameraScreen.tsx:1 → src/ui/auditBridge.ts:1 → src/infrastructure/photos/androidPhotoTemp.ts
```

测试覆盖直接违规、UI barrel、两层类型转导出、条件动态导入、Persistence 间接 require、合法 App 装配、外部包、合法循环、循环内违规以及无法解析的相对路径和别名。原有直接边、诊断例外与旧相机导入回归测试仍通过。补充用例验证合法 Application 出口、同一 Application 模块同时经合法和非法路径可达，以及合法出口后的 App 违规。

## 历史路径复核与最终验证

- 逐条重新分类此前 162 条严格规则诊断。其中 141 条从入口直接进入 Application，21 条先经过另一个 Feature 模块，首次离开 Features 时同样进入 Application。现有源码按批准策略重新扫描，没有违规或无法分类的路径。
- 两次 `npm run audit` 均退出 0。D-Final 的独立反向探针仍退出 1，并给出上文完整链路。
- `npm run verify` 退出 0。TypeScript、Node 528 项、Jest 289 项、401 文件密钥扫描及当前源码 Metro 生产 Bundle 全部通过。ESLint 为 0 错误和 1 条既有未使用变量警告。
- `git diff --check` 与暂存区检查通过。报告保持未跟踪，等待人工评审。
