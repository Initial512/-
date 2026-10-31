# 首页导航与照片入口修改交付

2026-10-31 · CR-HOME-NAV-01 · 当前基线提交 `7062ee7d5c19e655b6d93518387a8d429f42243e` + 本轮未提交 UI 修改。

已移除右上“我的”和贯穿底部的胶囊材质。底部为记录 56dp / 照片来源 80dp / 我的 56dp 三个独立圆形按钮，无可见横向容器背景，无按钮间全宽触控遮挡，使用现有月白 GlassIconButton 和图标。导航在滚动区外真实占位，底边留安全区 + 16dp；标题、日期、透镜、目标和背景的代码保持原有布局。

中央按钮现在打开“记录这一餐”月白 Sheet，可选拍照、从相册选择或取消。点击来源关闭面板后派发原 picker；拍照走原权限处理，相册不额外请求相机权限。取消、遮罩、Android Modal 返回均仅关闭；选图完成后仍进入原预览和保存，未绕过费用同意。

设计变更全文：`../docs/design/round-4/CR-HOME-NAV-01.md`。

## 本轮文件清单

| 文件 | 变更 |
|---|---|
| App.tsx | 来源选择接入原 pick；保留原预览、保存和调度 |
| src/app/featureFlags.ts | 首页固定三入口顺序 |
| src/features/dashboard/MoonlightHome.tsx | 移除顶端我的和长条，独立圆形按钮，来源选择面板 |
| src/features/meals/photoSourceFlow.ts（新增） | UI 来源控制器 / picker ports，权限及取消判定 |
| src/ui/moonlight/Sheet.tsx | 可选关闭回焦点，防止外部 picker 打开时被抢焦点，默认行为不变 |
| __tests__/wave1.test.ts | 原首页导航预期改为本轮批准顺序，未删除测试 |
| __tests__/home-navigation.test.ts（新增） | 8 项新增回归 |
| ../docs/design/round-4/CR-HOME-NAV-01.md（新增） | 冻结基线的局部导航变更记录 |
| HOME_NAV_UI_CHANGE_REPORT.md（新增） | 本次交付及验证边界 |

项目此前未提交的报告、证据和根目录文档保持原状，本轮没有清理或覆盖它们。没有执行 git add / commit / push。

## 测试

`npm run verify` 实际退出 0：typecheck、lint、**228/228 测试**和密钥扫描通过。原 220 项保留，新 8 项，0 skipped / TODO。`git diff --check` 本轮代码范围通过。

| 用户要求 | 自动化证据 |
|---|---|
| 底部恰好三个按钮，无右上我的 | 顺序表 + Home 源码结构断言 |
| 记录 / 我的进入原页 | 按钮回调和 App 原 records / me route 接线断言 |
| 拍照只打开面板 | controller.open + flush：没有选择时 0 次 picker 调用 |
| 取消不调用相机、相册、AI | 取消 / 遮罩 / 返回都清除选择；flush 0 次；入口模块不依赖保存 / AI |
| 选择拍照 / 相册 | 控制器关闭后单次派发对应来源；相机权限和 picker ports 真实执行 Mock |
| 权限拒绝、系统取消 | denied 不启动相机；camera / library canceled 均无照片返回；保留原权限提示接线 |
| Android 返回键 | Sheet 原生 Modal.onRequestClose 到 cancel 的静态接线验证；真实设备未执行 |
| 连点与错误 | 同时 flush 单次派发；picker 在途不重开；异常交回原错误处理 |
| 业务安全 | 来源入口不调用 submit / queue / authorize；App 原保存同意和导入时间标记保留；全部旧队列 P0 继续通过 |
| 独立按钮 / 不遮挡 | 真实占位、box-none、无胶囊材质、56 / 80dp 圆形和 safe area 源码断言 |

这些测试不是 RN 点击 E2E，也不是 Android 真机 PASS。未安装依赖、构建或运行设备，因此没有修改后真实 RN 渲染截图；未把 HTML / 历史稿件当作新实现截图。视觉依据为既有实现、冻结月白规范和已有 home.png 历史稿。

## 用户统一构建后的人工验证

1. 320 / 360 / 390 / 412dp 及平板宽度，1× / 1.3× / 2× 字体；检查底部空隙、滚动底边、手势和三键安全区，确保无胶囊背景、无截断或内容遮挡。
2. 首页仅有下方记录 / 相机 / 我的，路由返回顺序正确；按钮空隙不拦截触控。
3. 拍照来源面板的遮罩 / 返回键 / 取消都留在首页，底部无穿透；外部 picker 出现前面板正确关闭。真实动画和原生窗口时序尚未验证。
4. 权限拒绝、相机取消、相册取消、选图成功和重拍，均进入预期原流程；相册仍提示可能是导入时间。
5. TalkBack 标题、三个图标中文标签、面板焦点、取消回焦点、系统 picker 焦点交接；检查深色和减少透明效果下对比度。
6. 本机保存与明确收费确认继续分开；真实 API 调用仍需另行授权，本轮不进行真实调用。

本轮没有修改原生模块、数据库、营养计算、DeepSeek 协议 / 费用规则或构建配置；没有 EAS、安装、手机操作、真实请求或用户数据操作。等待用户决定统一构建与验收，正式版本的 BUILD BLOCKED 状态不因本轮 UI 单元测试而改变。
