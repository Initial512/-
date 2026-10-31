# CR-HOME-NAV-01 · 首页独立圆形导航与照片来源选择

2026-10-31 · 依据用户本轮明确批准的首页 UI 调整。范围仅 H1 首页导航和照片入口；其余 Round 4 冻结稿保持既有基线。本 CR 对首页导航的规定覆盖原 A2 的“左侧空白、中央相机、右侧记录”安排，不改变其他页面或未来趋势功能的上线条件。

## 修改前后

| 部分 | 修改前（本轮开始的 RN 源码） | 修改后 |
|---|---|---|
| 右上角 | 我的圆形按钮 | 完全移除；日期与原有 header 高度保留 |
| 底部 | 长胶囊背景，左侧空白、中央拍照、右侧记录 | 三个独立玻璃圆形按钮：左记录、中照片来源、右我的 |
| 背景 / 命中区域 | 胶囊自身有 tint、边框与圆角 | 不创建横向材质；两层布局 View 使用 box-none，空隙不拦截触控 |
| 相机入口 | 直接请求相机权限并启动相机 | 先显示“记录这一餐”：拍照 / 从相册选择 / 取消 |

次级按钮 56dp，中央 80dp，复用现有图标、玻璃材质、按压、焦点环与减少透明降级。无额外底部文字标签。导航独立占位于 ScrollView 外，使用 bottom inset + 16dp，适配横向安全区；内容底边始终在按钮区域上方，不依靠透明全宽覆盖层模拟悬浮。

## 交互与返回

1. 记录按钮进入原 records；我的按钮进入原 me；相机按钮仅打开来源面板。
2. 点击拍照或从相册选择先把来源面板置为关闭；在该关闭状态提交后的 effect 中，单次派发到原 picker 流程。来源选择和正在打开 picker 的期间防止重复派发。不使用固定延时猜测关闭完成，也不依赖 Android 上不支持的 Modal.onDismiss。
3. 取消、遮罩、Modal 的 Android onRequestClose 均只清除选择并关闭面板，不改导航栈，不请求权限、不保存照片、不创建餐食、不发 AI 请求。
4. 相机权限拒绝继续使用原 PhotoDraftSheet 权限提示；系统 picker 取消不产生 pending；picker 异常交回 App 原错误处理。
5. 来源面板复用月白 Sheet，原生 Modal 遮罩阻挡底部点击，底层首页对 TalkBack 隐藏。打开时记录相机按钮焦点；取消时沿用焦点恢复。选择来源时关闭 Sheet 的焦点恢复，避免其定时回焦点打断系统 picker。共享 Sheet 的默认行为保持原样。

“关闭状态提交”是 React 层面的顺序，不是宣称已在真实 Android 设备上验证了关闭动画、原生相机窗口和无障碍事件的最终时序；这部分须人工验收。

## 组件与范围

- `health-ai-app/src/features/dashboard/MoonlightHome.tsx`：三个圆形按钮、来源 Sheet、移除右上我的和胶囊。
- `health-ai-app/src/app/featureFlags.ts`：固定 records / camera / me 顺序，不因未来功能标记增加第四个入口。
- `health-ai-app/src/features/meals/photoSourceFlow.ts`：纯 UI 来源控制器与 picker 适配，取消 / 连点 / 权限 / 系统取消均可 Mock 测试。
- `health-ai-app/App.tsx`：首页来源回调接到原 pick；记录页从相册补记、重拍继续复用同一个 pick。
- `health-ai-app/src/ui/moonlight/Sheet.tsx`：增加可选 restoreFocusOnClose，默认 true；只在打开外部 picker 时关闭回焦点，不更改其他页面结构。

保留标题、日期、透镜、目标、背景、照片私有存储、预览、压缩、本机保存、逐任务同意、Key 实例校验、预算、送达不确定和队列门禁。来源选择只产生照片来源意图，不产生收费授权。`capturedAtUtc: null` 与 `exif: false` 保持；相册仍显示可能是导入时间，不能视为真实拍摄时间。

不修改原生配置模块、数据库迁移、营养算法、全局导航框架或其余冻结页面。不重做冻结视觉稿；现有 home.png 等旧稿作为历史基线，本 CR 描述最新首页导航差异。

## 验证状态

2026-10-31 `npm run verify`：**228/228 PASS**，原有 220 项保留，新增 8 项；0 skipped / TODO。原导航预期仅按本 CR 更新，全部 P0 安全断言保留。新增用例包含纯控制器 / picker ports 行为测试和 RN 源码结构接线检查，未渲染或操作真实 RN 界面。

Android 实际 UI、手势 / 返回键、触控穿透、相机 / 相册衔接、TalkBack 焦点、不同字体与减少透明效果均待用户统一构建后人工验收。
