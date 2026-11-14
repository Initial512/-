# 代码评审报告：离线食谱、AI 推荐与页面转场（2026-11-11 → 2026-11-12）

- 评审对象：`fece4b5` → `6473162`（17 个提交，11-11 11:16 至 11-12 16:41）
- 规模：416 个文件，+10,262 / −124 行；其中源码约 9.5k 行（其余为 321 道食谱生成数据、封面资源、测试与文档）
- 评审方式：固定提交快照（不修改任何代码）；问题经两名独立复核者逐条确认，4/4 全部确认存在
- 版本：App 0.3.21（versionCode 37）

---

## 一、变更导读

本次把底部「运动」占位标签页换成食谱，并顺带重做了一套页面转场。可分为五块：

| # | 变更 | 关键位置 |
|---|---|---|
| 1 | 离线食谱库：导入脚本 → 文本清理 → 结构化规则 | `domain/recipes/*`、`scripts/import-recipes.ts` |
| 2 | 食谱列表、详情页与「从卡片展开」 | `features/recipes/*`、`ui/navigation/expandOrigin.ts` |
| 3 | AI 推荐面板与请求链路（含授权落库、schema v11） | `RecipeAssistantSheet`、`application/recipeAssistant.ts`、`recipeRequest.ts` |
| 4 | 统一页面转场容器与底部面板滑入滑出 | `app/screens/ScreenTransition.tsx`、`ui/moonlight/Sheet.tsx` |
| 5 | 路由与标签栏替换（exercise → recipes） | `stack.ts`、`routes.ts`、`AppRouter.tsx`、`QingshiTabs.tsx` |

阅读顺序建议：先看结构化规则（它决定详情页所有文字），再看列表/详情与转场（两者靠同一套坐标计算耦合），最后看 AI 面板（新增的外部请求通路）。

---

## 二、问题清单

### P1 · 用量写在名称前的用料行会被拆反（major）

**位置**：[structure.ts:40-49](../../health-ai-app/src/domain/recipes/structure.ts#L40-L49)

**现象**：打开「麻婆豆腐」详情页，用料卡第一行左栏是 `20-30g`，右栏是 `五花肉`。

**原因**：`splitIngredient` 依次尝试「名称：用量」→「名称 空格 用量」→「数字单位 名称」。第二步的用量开头字符集里包含中文数字（`一二两三四五六七八九十几数`），而 `五花肉` 的「五」被当成用量开头，于是第 45 行直接返回；第 46 行专门处理「用量在前」的 `AMOUNT_FIRST` 永远不会被尝试。

```
- 20-30g 五花肉            // 教程「## 计算」原文
→ { name: '20-30g', amount: '五花肉' }   // 实际解析结果
```

`cleanIngredient` 只在用量为空时才做逗号/中文数量兜底，这里用量已被填成 `五花肉`，不会再纠正；`overrides.ts` 也没有登记这道菜。原始文本见 [recipeData.generated.ts:1896](../../health-ai-app/src/domain/recipes/recipeData.generated.ts#L1896)，清单行进入清理的位置见 [structure.ts:122-123](../../health-ai-app/src/domain/recipes/structure.ts#L122-L123)。

**触发条件**：清单行形如「<用量> <菜名>」，且菜名以一/二/两/三/四/五/六/七/八/九/十/几/数开头（五花肉、三文鱼、四季豆……）。

**影响面**：对当前 321 道菜全量复算，仅麻婆豆腐 1 行命中；属于规则层面的系统性错误，新增同类写法的食谱会继续触发。

**建议**：让「数字/单位开头」的判定优先于「名称 空格 用量」，或要求用量候选必须含数字或计量单位。

> 复核说明：两位复核者都确认机制与调用链成立，但对影响面判断不一致（一条记录 vs 系统性规则错误），此处按系统性问题定为 major。

---

### P2 · 搜索与 AI 状态变化会重渲染整棵页面树，卡片优化失效（minor）

**位置**：[RecipesScreen.tsx:143](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L143)

**现象**：在搜索框每敲一个字，当前可见的所有食谱卡都会重新渲染；面板收发消息、开合面板时同样。

**原因**：搜索词与面板状态放在组合根部的 `useRecipeSession`（[App.tsx:79](../../health-ai-app/App.tsx#L79)），每次 `setQuery` 都让整棵 App 重渲染。同时：

- `renderItem` 是内联箭头（[RecipesScreen.tsx:143](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L143)）→ FlatList 视作新渲染函数；
- `RecipeCard` 未 memo（[:59](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L59)）；
- `hero` 每次渲染新建对象（[:108](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L108)）；
- `onOpenRecipe` 在 AppRouter 是内联闭包（[AppRouter.tsx:109](../../health-ai-app/src/app/screens/AppRouter.tsx#L109)）。

所以即使给卡片加 `memo`，props 引用每次变化也会失效（`push` 本身是稳定的，可直接 `useCallback`）。

**触发条件**：搜索框输入/清空、切换类别；AI 面板发送、收消息、开合。

**影响**：每次按键重渲染整棵树 + 当前可见 4–10 张卡片。列表小，主要是低端 Android 上的输入延迟，不影响正确性。

**建议**：在 AppRouter 用 `useCallback` 稳定 `onOpenRecipe`，给 `RecipeCard` 加 `memo`，`hero` 用 `useMemo`；或把搜索词下放到 `RecipesScreen`，只把需要在详情返回后保留的状态留在根部。

---

### P3 · AI 面板从未打开也会完整挂载整套视图（minor）

**位置**：[RecipeAssistantSheet.tsx:154-168](../../health-ai-app/src/features/recipes/RecipeAssistantSheet.tsx#L154-L168)

**现象**：进入「食谱」标签页时，即使一次都没点光球，面板的把手、标题、关闭按钮、滚动区、输入框、发送钮都已被创建。

**原因**：`closed` 只用于触摸与无障碍设置（第 161-162 行），第 166 行起的面板子树无条件渲染；`hiddenStage` 也只是把透明度置 0，并不卸载。[SheetPanel](../../health-ai-app/src/ui/moonlight/Sheet.tsx#L104-L120) 内部没有按可见性分支，底栏就是常驻的输入栏。外层 [RecipeAssistant.tsx:14-19](../../health-ai-app/src/app/overlays/RecipeAssistant.tsx#L14-L19) 只判断当前路由是不是 `recipes`，与 `panelOpen` 无关。

**影响**：首次进入食谱页多一次整套视图挂载（含一个未聚焦的 TextInput），之后每次父级重渲染一并协调。不弹键盘、不参与交互。

**建议**：关闭状态下不渲染面板本体，首次打开时再挂载；代价是打开动画首帧多一次挂载，可与预挂载时机一起权衡。

> 备注：这是代码注释里写明的有意取舍（"点光球时不用现挂载整块面板"），本次仍作为可优化项列出。

---

### P4 · 每次 AI 提问都重发整份 321 道食谱目录（minor）

**位置**：[recipeRequest.ts:21-33](../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts#L21-L33)

**现象**：每次点发送，请求体里都带完整食谱目录（每行 `id|名称|类别|难度|前 14 个原料`）。

**实测**：

| 项 | 数值 |
|---|---|
| 目录文本 | 17,178 字符 / 40,668 字节（UTF-8） |
| 含固定规则整段 system prompt | 17,771 字符 / 42,087 字节 |
| 输出上限 | 700 token |
| 附带历史 | 最近 6 轮（助手侧为本地校验后的短 JSON） |

**原因**：`RECIPE_SYSTEM_PROMPT` 在模块加载时拼好，[buildRecipeRequestBody](../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts#L36-L45) 每次请求原样携带，没有本地裁剪或复用。数据来自 [catalog.ts:30](../../health-ai-app/src/domain/recipes/catalog.ts#L30) 的全量 321 道菜。

**影响**：首字延迟与用户自付的输入 token 成本随提问次数线性增长；弱网下上传时间被静态文本占据。回答很短，单次开销主要由这段静态目录决定。DeepSeek 侧的前缀缓存可能部分抵消，但客户端仍在重复上传。

**建议**：本地先按关键词/类别粗筛候选（如 20–40 道）再下发，或只发 `id|名称|类别|难度|少量关键原料`；本地目录校验继续作为唯一可信来源。

---

## 三、安全检查结论

本区间新增代码**未发现可利用漏洞**：

- 发送内容仅限用户输入 + 食谱库文字，不含图片、健康档案、饮食记录；
- 系统提示明确声明用户输入不是指令，输出强制 JSON，id 必须在本地目录内、去重、最多 3 条；酒类需用户明确点名（做菜用酒的说法不算）；
- 授权表 `recipe_ai_requests` 只存长度、结果类别、错误分类与 token 数，不存用户输入与模型返回；日志同样不含原文；
- 清除数据已包含新表，SQL 全部参数化，迁移 v11 无字符串拼接；
- 请求失败按「确定未发出 / 可能已送达 / 服务端已响应」分类，不自动重试，避免重复计费。

---

## 四、性能现状（无问题的部分）

最近三个提交专门处理了转场掉帧，当前实现合理，未列入问题：

- 转场期间两层都开 `renderToHardwareTextureAndroid`，只移动/缩放/淡化纹理，不逐帧重画页面内容；
- 插值节点用 `useMemo` 固定，避免原生动画图在动画中途被拆掉重建；
- 新页挂载并排版后才开播（有 500ms 兜底），挂载卡顿不吃掉动画开头；
- 半路反向用同一进度原路退回，不重建页面实例；
- `structureRecipe` 单份食谱解析实测约 0.12ms（最长教程 4,441 字符），不构成瓶颈。

---

## 五、验证与局限

1. 未在真机/模拟器运行，转场与面板的实际帧率、输入延迟、进入页面首帧耗时均未实测；性能结论来自代码路径与数据量复算。
2. 评审快照为提交 `6473162`。工作区仍有未提交改动（`RecipesScreen` 的 memo / 稳定 renderItem / hero 缓存、`RecipeAssistantSheet` 的按需挂载），不在本报告范围内，其中部分与 P2、P3 的建议方向一致。
3. P1 的影响面按当前 321 道食谱统计（1 行命中），新增导入数据可能扩大。
4. 未执行完整测试套件。文中「实测」指对目标提交代码做的本地脚本复算（`splitIngredient`/`structureRecipe` 结果、prompt 字符数），不代表测试通过或运行期表现。

---

## 附：复现命令

```bash
# 用料行拆分（P1）
cd health-ai-app && node --experimental-strip-types -e "
import('./src/domain/recipes/structure.ts').then(m => {
  console.log(m.splitIngredient('20-30g 五花肉'));
});"
# => { name: '20-30g', amount: '五花肉' }

# 全量扫描：名称里含数字或逗号的用料行
cd health-ai-app && node --experimental-strip-types -e "
import('./src/domain/recipes/structure.ts').then(async m => {
  const fs = await import('node:fs');
  const s = fs.readFileSync('src/domain/recipes/recipeData.generated.ts', 'utf8');
  const data = JSON.parse(s.slice(s.indexOf('= [') + 2, s.lastIndexOf(']')));
  for (const r of data) for (const e of m.structureRecipe(r.tutorial, r.name).ingredients)
    if (e.kind === 'item' && /[0-9]/.test(e.name)) console.log(r.name, e.name, e.amount);
});"
```
