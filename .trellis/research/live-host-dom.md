# 线上宿主 DOM 结构（探针证据）

来源：2026-11-22 在已登录的 ChatGPT 与 Gemini 会话中，用 ego-browser 运行只读结构探针（1707×909，DPR 1.5，每站各取一个对话；只读结构，不读正文）。线上 DOM 会继续变化，适配器和夹具应以最新一次探针结果为准。相关 spec：[#16](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/16)，tickets #17–#22。

## 实测事实

### ChatGPT

- **轮次标记**：`data-message-author-role`、`article[data-turn]`、`conversation-turn-*`、`.agent-turn`、user/assistant 相关 testid **全部消失**。每一轮是 `[data-turn-key]`（内部有 `[data-virtualized-turn]`）。角色写在 `[data-content-search-unit-key]` 的末尾，形如 `…:0:user` / `…:2:assistant`。回复正文是 `[data-markdown-text-style="assistant-message"]`；提问气泡是 `[data-user-message-bubble="true"]`，最大宽度由 `--user-chat-width` 控制。
- **限宽元素**：`[class*="transcriptContent"]`，由 `--thread-content-max-width: 48rem` 加左右各 20px 内边距决定，最大 808px。
- **输入框**：外层是 `form[data-chatgpt-composer]`；绘制底色的是 `ComposerLayoutRoot`（带 `data-composer-dark`，底色约 rgba 0.13 / 0.95），带 `data-composer-layout="single-line"`；底栏是三列 grid：`36px | 输入 | 右侧按钮`。按钮没有 testid，只能靠 aria-label 定位：`Add files and more`、`Select ChatGPT model`、`Dictate`、`Start Voice`。
- **模型标签**：模型按钮上显示的是**档位**（例如 "High"，并带 `data-selected-reasoning-effort`），看不到模型系列。
- **底部区域**：输入框外层的容器都是透明的，原生不画底色。
- **标题**：h2 18px/600，h3 16px/600，层级正常。

### Gemini

- **轮次标记**：`user-query`、`model-response` 仍然有效。
- **限宽方式**：在 `.md-content` 的**每个直接子块**上设 `max-width: 708px`（`.enable-extended-and-xl-grid` 下的作用域规则），外层面板约 1395px 宽；`user-query` 也是 708px，`.input-area-container` 是 660px，`--bard-chat-window-content-width-default` 是 744px。
- **输入框**：`.text-input-field` 是 grid，areas 为 `"file-preview file-preview file-preview" "leading-actions text-input trailing-actions"`；`input-area-v2` 自己画底色（约 rgb 30,31,32）。
- **原生底部遮罩**：`input-container.input-gradient` 是绝对定位、约 133px 高的渐变层，渐变到不透明的近黑色。
- **标题**：h2 24px/字重 380，h3 20px/字重 470。原生 h2 比 h3 细，层级是反的。
- **模型标签**：aria-label 形如 "Open mode picker, currently Neon High"。

## 由此得出的结论（v0.3.0 为什么 CI 绿、线上坏）

v0.3.0 的夹具是按推测的结构手写的，浏览器测试量的是扩展自己打了标记的包装元素，没有量正文段落的实际宽度和像素。

## 已实现（#17，`5ce0d76` / `0caadcc`）

- 先取证：只读结构探针在 `tools/structure-probe.js`（开发工具，不进发布包；运行方法和隐私约束见 `tests/README.md`）。按本页事实生成的匿名夹具是 `tests/fixtures/chatgpt-live.html` 和 `tests/fixtures/gemini-live.html`；`tests/live-fixtures.mjs` 在不加载扩展的情况下断言原生基线，测量辅助函数在 `tests/measure.mjs`。本页事实之外的夹具数值（ChatGPT h1/h4、输入框附件行、Gemini h1/h4 等）是推断值，已在夹具 CSS 中标注。

## 已实现（#18，`ebc60e8`）

- ChatGPT 轮次：适配器以 `[data-content-search-unit-key]` 的 `:user` / `:assistant` 后缀为主，`[data-user-message-bubble="true"]` 和 `[data-markdown-text-style="assistant-message"]` 为辅，`[data-turn-key]` 作为轮次容器；v0.3.0 的旧选择器保留为后备。没有这些标记的虚拟化占位轮次不计入（ADR-0001）。识别恢复后 Context Vial 非零、Conversation Rail 出现、Home State 为 false。
- ChatGPT 容量：Pro / Thinking / High / xHigh 为 400K，Instant 为 128K；识别不了的标签按 128K 兜底，胶囊显示 `?`，弹层写明"未识别型号，可在设置中指定"。手动指定始终优先。Gemini 自定义模式名（如 "Neon High"）继续按 1M 兜底，弹层标为"自动兜底"。评审修复（S9，`da2a6a8`）后容量结果只用一个 `source` 字段（`manual` / `matched` / `fallback` / `unrecognized`），文案不变。
- 断言在 `tests/live-turns.mjs`（在 live 夹具上注入扩展）和 `tests/adapters.test.cjs`、`tests/surfaces.test.cjs`。

## 已实现（#20，`1acfbc2`）

- 标题：非 Native Palette 下，User Turn 和 Assistant Turn 内的 h1–h4 继承所在消息正文的字体族，颜色用 `--op-fg`，字重按 700/650/600/600 排层级；字号保持宿主原值（两端原生已逐级递减）。规则在 `styles/hosts.css` 的 `v0.3.1 #20` 块，只按消息正文选择器（新旧标记）生效，不碰侧栏、宿主界面和扩展控件；扩展不新增阅读字体选项。浏览器测试 `tests/heading-typography.mjs`。

## 已实现（#19，`38bf145`）

- 两行输入框：只改宿主 grid 的列和 areas，不移动、不包装节点（ADR-0002）。适配器只在宿主 grid 的直接子节点用到全部约定的 area 名时才重排（ChatGPT `leading`/`primary`/`trailing`，Gemini `leading-actions`/`text-input`/`trailing-actions`），否则保留原生单行；ChatGPT 的卡片是带底色的 `[data-composer-layout]`。规则在 `styles/hosts.css` 的 `v0.3.1 #19` 块，浏览器测试 `tests/composer-two-row.mjs`。
- 评审修复（P1，`1db668e`）：ChatGPT 的 area 名是推断值（探针只看到 `36px | 输入 | 右侧按钮` 三列）。当 ChatGPT 网格的子节点都没有命名区域时，适配器按角色识别槽位（含添加按钮的为 leading、含编辑器的为 primary、编辑器之后唯一带控件的为 trailing），在这些现有子节点上加可逆的 `data-op-composer-leading` / `-primary` / `-trailing` 标记，由 CSS 命名区域；缺失或有歧义时保持原生单行。测试用不带 `grid-template-areas` 的位置式夹具变体。

## 已实现（#21，`1f4f378`）

- 宽度：standard 不覆盖，保持宿主原生宽度；full = 主区宽度 − 左侧安全边 20px − 给 Conversation Rail 留的右侧 56px；wide = (原生 + full) / 2，最多 1200px；视口不足 900px 时 wide 和 full 都回退为主区宽度减两侧各 16px。宽度指正文（段落）宽度；中点用每站点声明的原生正文宽度（ChatGPT 768px = 48rem，即 808px transcript 减去两侧 20px；Gemini 708px），不在运行时测量。`content.js` 只量主区宽度（Primary Surface），把结果写成根节点的 `--op-reading-width` 和 `--op-reading-shift`（列在容器内居中后向左平移，使全栏正文和输入框避开 Conversation Rail）。限宽选择器在 `src/adapters.js` 的 `contentWidth` 里按站点声明：ChatGPT 是 transcript 容器上的 `--thread-content-max-width`，以及 `#thread-bottom` 内带该变量的输入列；Gemini 是 `.md-content > *`、`user-query`、`.response-footer`、`hallucination-disclaimer`，输入区 `.input-area-container` 保持比正文窄 48px。运行时不做几何查找、不逐节点打标记。规则在 `styles/hosts.css` 的 `v0.3.1 #21` 块；User Turn 气泡在加宽和全栏下不超过 min(78%, 820px)。测试：`tests/content-width.test.cjs`、`tests/surfaces.test.cjs`、浏览器 `tests/live-width.mjs`。ChatGPT 夹具的输入列用同一个变量限宽是推断值（探针未测），线上输入列结构需人工验收。
- 评审修复（P3，`3dc7592`）：推断的输入列限宽元素缺失时，由互斥的 `:has()` 规则让探针确认的 `form[data-chatgpt-composer]` 直接跟随阅读宽度，不会双重限宽；测试用去掉该类名的夹具变体。评审修复（S5，`5215f60`）：限宽选择器归 `src/adapters.js` 所有，`hosts.css` 的宽度规则只是副本，由 `tests/content-width.test.cjs` 的静态守卫检查两者一致。评审修复（S2，`bc0b594`）：根变量按 `--op-ambient-alpha` 的方式保存并还原原始内联值与优先级，不留 `style=""`。Native Palette 下宽度预设照常生效（宽度是布局偏好，不是配色）。Gemini 的表格保持内在宽度、不超出阅读列，内容足够宽时增长到阅读列宽（P6，`08bc7d6`）。

## 已实现（#22，`79012d1`）

- Composer Scrim：在对话状态（非 Home State、非 Native Palette）下，scrim 宿主清除自身绘制并只获得层叠上下文；其 `::before` 在子节点之下绘制约 45% 画布色加 `backdrop-filter: blur(14px)`，顶部用 28px mask 羽化，不画实色底。光晕层的层级和遮罩不变，能从下方连续透出。不支持背景模糊时回退为最高 58% 画布色的渐变。Gemini 的 scrim 宿主就是 `input-container.input-gradient`，近黑色带被清除，布局不变。规则在 `styles/hosts.css` 的 `Blur Composer Scrim (v0.3.1 #22)` 段，浏览器测试 `tests/live-scrim.mjs`。已否决的方案：给滚动容器加 mask（会把 ChatGPT 的 sticky 输入框一起淡化）；在 scrim 里再复制一份光晕（会和背景错位）。
- 评审修复（P2，`53bea5e`）：Gemini 夹具的滚动区底部留白固定为 150px（推断值），#19 的两行输入框让 `input-container` 从约 170px 增高到约 238px，曾压住最后一条回复的操作栏。现在运行时识别覆盖在滚动容器上的停靠区，给该滚动容器加可逆标记 `data-op-thread-scroller`，把实测重叠量加 8px 写入根变量 `--op-dock-clearance`，CSS 在会话末尾追加同高的空 `::after`。默认设置下两站点的模糊与回退路径都断言操作行在输入框上方且可点中。线上 Gemini 是否动态调整留白尚未取证。
- Playwright 的 Firefox 报告支持 backdrop-filter，但截图里没有模糊；离线只能在 Chromium 中验证模糊的视觉效果。评审修复（P4，`1d86ced`）后两种引擎都断言 scrim 层计算出的 `backdrop-filter` 含 `blur(`。

## 已实现（来自 2026-11-22 的 grill，用户已确认）

- 测试断言用户能看到的结果：#18–#22 均已把断言迁到新夹具上。评审修复删除了与渲染检查重复的 `hosts.css` 源码正则断言，只保留声明与 CSS 的静态同步守卫（S1，`5215f60`）。

## 已实现（v0.4.0，#23–#27）

- **探针与基线夹具（#23，`f308560` / `274f1d3`）**：`tools/structure-probe.js` 新增 `::before`/`::after` 伪元素绘制与遮罩样式（`pseudos`）、无截断 `ancestorsOf` 链、`siblingsAfter` 及右下角浮件 `cornerFloats` 采集；`chatgpt-live.html` 与 `gemini-live.html` 同步流内底栏与 `.host-corner-help`，并新增 `PRISM_SUITE=live-baselines` 只运行原生基线与探针隐私断言。
- **双态 Composer Scrim 与底部留白治理（#25，`1f507b5` / `02d82fc` / `7226189` / `908930a`）**：`Adapters.isComposerDockOverlaid` 区分流内弹性底栏与叠层停靠区；流内底栏清除原生遮罩与背景且不绘制画布遮罩与模糊，折叠空占位兄弟节点并收紧声明与底栏间距；叠层底栏（Gemini 或粘性滚动区底栏）启用 `data-op-composer-scrim`，暗色 44% / 浅色 26% 模糊遮罩（无 `backdrop-filter` 回退 56% / 36% 渐变）并同步 `--op-dock-clearance`。`tests/live-scrim.mjs` 覆盖四套主题与两站点变体，并按浅色 26% 光学衰减公式校准无模糊截图方差上限。
- **双端输入框重塑、宽度桥接与左侧四芒星胶囊（#26，`37758e6` / `2a26620` / `7558a6d` / `1cd55fe`）**：`contentWidth` 声明与 `hosts.css` 桥接 ChatGPT `main`、`#thread-bottom-container`、`#thread-bottom` 及包装/直属表单，使其三档宽度与正文严格对齐；`Composer Surface` 收敛为单层 1px 描边与紧凑圆角，将两行网格设成 `auto minmax(0, 1fr)` 并以 `order: -10; margin-inline-end: auto` 把带四芒星的 `Model Capsule` 原位排到 `+` 右侧（ADR-0002 零节点重排），右侧渲染高对比墨曜主圆钮与幽灵次级按钮。`tests/live-width.mjs` 与 `tests/composer-two-row.mjs` 覆盖 1707/1280 视口、四套主题对比度及直属表单/位置式网格变体。
- **Bottom Dock 单例接管与零轮询避让（#27，`9834ae5` / `0a66954`）**：`src/content.js` 引入 `data-op-instance` 唯一所有权标记、`pruneOrphanRoots()` 孤儿清理与静默 `yieldOwnership()`（并确保重载接管后停用/原生配色/`stop()` 完全可逆、无残余标记与根变量）；`styles/hosts.css` 锁定 `#op-bottom-dock` 11px 胶囊字体与 `flex-shrink: 0`；`Adapters.findCornerFloatingObstacles`、`computeDockAvoidance` 与 `syncDockPopoverPosition` 在 scan/resize/scroll 时通过 `--op-dock-offset-x`/`-y` 与 `--op-vial-popover-shift-x` / `data-op-popover-side="below"` 自动避让角落浮件、输入框和 Conversation Rail。`tests/bottom-dock.mjs` 与单测覆盖跨实例接管、防挤压、3×3 零重叠与命中矩阵及完全卸载清理。

## 已实现（v0.4.1，#28–#31）

- **只读探针扩展与底栏变体夹具（#29）**：`tools/structure-probe.js` 扩展深层祖先链（ChatGPT depth 12 / Gemini depth 10，去除 `SAMPLE_LIMIT` 截断）、`contentFades`/`disclaimerShells` 的 `spec.limit` 采集、视口底部偏移（`viewportBottomOffset` / `bottomOffsets`）、`--sharp-edge-*`/`--composer-surface-primary`/`--main-surface-primary` 变量，以及 `viewTransitionName`、`*-placeholder-content` 与 CSS ID 脱敏；`tests/fixtures/chatgpt-live.html` 与 `tests/live-fixtures.mjs` (`applyChatGPTBottomVariants`) 提供 `.content-fade-container::after`、dock `::after`、`--sharp-edge-*` `box-shadow`、外层占位、`view-transition-name` 免责声明与粘性内置滚动变体夹具。
- **ChatGPT 纯透明底栏、安全 Alpha 淡出与策略解耦（#29 / #30）**：`styles/hosts.css` 无条件清除 `[data-op-composer-backdrop="true"]` 链与相邻免责声明壳上的 `--sharp-edge-*`、`box-shadow`、`::after` 与 `.content-fade` 遮罩（严格保护 `[role="dialog"]`、`[role="menu"]`、附件与 `Composer Surface`）；`src/adapters.js` 通过 `usesOverlayScrim`（ChatGPT `false` / Gemini `true`）与 `usesScrollerAlphaFade`（ChatGPT `true` / Gemini `false`）统一声明宿主遮罩/淡出能力，使 `src/content.js` 无需按站点名分支；ChatGPT 无论流内或叠层都不再挂载 `data-op-composer-scrim`，仅独立消息滚动容器（`Adapters.isIndependentMessageScroller`）挂载可逆 `data-op-scroller-fade`（`--op-scroller-fade-start` / `--op-scroller-fade-end`）以 Alpha 通道淡出正文，粘性内置滚动区跳过淡出并保留 `data-op-composer-overlaid` 与 `--op-dock-clearance`；Gemini 保持 `data-op-composer-scrim`（`--op-scrim-feather: 16px`、44%/26% 模糊与 56%/36% 回退）。
- **双端激活态 5px 贴底、空头行折叠与外层空壳/隐藏内容收敛（#28 / #31）**：`src/adapters.js` 收紧外层尾部兄弟判断，仅在 `dock` 内外至多 2 层祖先末尾可逆折叠纯空壳及"仅含隐藏文本/隐藏交互子节点但保留高度"的外层空壳（`hasVisibleText` / `hasVisibleInteractiveDescendant`，严格避让表单控件、`details`/`summary`、消息区、思考块与弹窗菜单），隐藏内层与外层显式/`view-transition-name`/负 `margin-top`/已标记免责声明壳（不再误隐藏外部非免责普通控件），并识别空网格头行（`data-op-composer-header-empty`）；`styles/hosts.css` 恢复粘性代码标题栏 `z-index: 5`，将 `[data-op-composer-overlaid="true"]` 设为 `z-index: 6 !important` 置于其上方，并把包括 `.composer-container`/`.composer-hint` 在内的双端 5px 贴底与占位折叠统一门控在 `[data-op-composer="true"]` 下。单测与双引擎 `live-fixtures` 验证 `composerRestyle: false`、原生配色、Home State 与停用零残留恢复（`未在真实登录会话验证`）。

## 已实现（v0.4.2，#36–#39）

- **设置界面独立主题与色卡修复（#37）**：`src/config-schema.js` 新增枚举 `uiThemeMode`（`auto` / `light` / `dark`，默认 `auto`）与 `resolveUiScheme` / `resolveUiPalette` / `applyUiThemeToRoot`，使设置弹窗和完整设置页的明暗解析与 Host Surface `themeMode`、光学配色及 `enabled` 开关彻底解耦（`host` 时安全回退到 `obsidian` / `crystal`）；`popup/popup.html`、`popup/popup.css`、`popup/popup.js` 与 `styles/prism-tokens.css` 补全文档/原生配色 `color-scheme` 声明与 `@media (prefers-color-scheme: light)` 预加载兜底，在顶栏新增 `#btn-ui-theme` 一键循环切换按钮、在外观「细节」卡片新增 `#cfg-uiThemeMode` 下拉框并双向同步，同时修复色卡点击（`handlePaletteCard` 通过 `previewSchemeOverride` 驱动预览而不覆盖 `themeMode`，且已选默认色卡同样响应）。Node 单测与双浏览器弹窗/选项页回归测试通过。
- **只读探针扩展与双端 User Turn / 输入区宽度治理（#38）**：`tools/structure-probe.js` 新增双端 `userBubbleAncestors`（depth 8）、Gemini `userQueryText` 与 `inputAreaChildren` 以及 `--bard-chat-window-content-width` 变量采集（保持零正文、不入发布包）；`src/adapters.js`（新增 `contentWidth.userTurnTargets` 并扩展 `targets`/`composerTargets`）与 `styles/hosts.css` 桥接 Gemini `chat-window` 变量、ChatGPT `main`/`transcriptContent`/User Turn 包裹链上的 `--user-chat-width`，解开双端多层 User Turn 包裹与内层文本限宽以及输入区外/内层包装壳限宽，去除旧 `820px` 硬顶，使长提问按 `calc(var(--op-reading-width, ...) * 0.8)` 随 `standard < wide < full` 等比正向递增，短提问保持 `fit-content` 紧凑贴右，Composer Surface 与阅读列同步加宽并避让 Conversation Rail。`tests/live-width.mjs` 在长/短双提问夹具与 `applyGeminiNestedNativeCap` / `applyChatGPTNestedNativeCap` 多层原生限宽变体、Native Palette、`<900px` 窄视口及零残留停用还原上通过（`未在真实登录会话验证`）。

## 2026-11-24 线上实测（v0.4.2 生效；spec [#40](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/40)，tickets #41–#43）

来源：已登录 ChatGPT 对话页，`dist/chrome` 解包加载 v0.4.2，深色 Obsidian 配色，ego-browser 临时只读脚本（只取结构、几何、计算样式，不读正文；不是仓库里的 `tools/structure-probe.js`）。宿主构建 `data-build=361f1c56…`，外观预设 `codex`。

### 实测事实

- **底栏黑带的绘制者**：会话滚动容器（`.thread-scroll-container`）的一个绝对定位直接子节点（`z-index: 20`，`anchor-scope: --thread-composer`）。它包着 `[data-thread-scroll-footer="true"]` → `[data-thread-composer-backdrop="true"]`（同时带 `data-pip-obstacle="thread-footer"`）→ `form[data-chatgpt-composer]`。这三层自身背景透明，底色由底栏的两个伪元素画出：
  - `::before`：输入框垂直中线到输入框底边，`linear-gradient(transparent → var(--color-surface))`；
  - `::after`：输入框底边到底栏底边，纯色 `var(--color-surface)`；
  - 两者 `inset-inline: var(--padding-toolbar)`（16px），用 CSS 锚点定位；规则只在 `:has([data-thread-composer-backdrop] [data-composer-body])` 时生效。`--color-surface` 线上为不透明 `#0e0e0e`。
- **扩展没有清掉的原因**：线上 `data-op-composer-backdrop` 标记数为 0。底栏识别最多向上走 14 层祖先；线上 `form` 到底栏 19 层，Composer Surface 卡片到底栏 25 层，编辑器到底栏 32 层，其中 13–15 层是 `display: contents` 的零尺寸包装。`#thread-bottom-container`、`#thread-bottom`、`content-fade` 等声明的选择器线上已全部不匹配。`data-op-scroller-fade` 线上同样为 0。
- **现场验证**：临时把这两个伪元素的 `background` 置为 `none`，黑带消失，光晕透到输入框两侧和下方，Composer Surface、Bottom Dock、Conversation Rail 不受影响。
- **侧栏激活态**：图标栏激活按钮是 `button[data-uniform][data-selected][aria-current="page"]`，36×36，宿主用 `::before` 画 10% 白色蒙层；扩展的行高亮（11% 强调色底 + 左侧 2px 边）叠在其上。会话激活行的 `aria-current="page"` 同时在整行 `div[role="group"]`（262×36，背景 `rgba(255,255,255,.1)`）和行内 `a`（243×20）上，扩展的 `data-op-sidebar-active` 落在行内 `a`，形成两层高亮。
- 宿主类名带哈希后缀（如 `footer-A8ZvKV`），不能作选择器；可依赖的是上述 `data-*` 标记和结构关系。

### spec #40 的方案（助手起草，用户 2026-11-24 确认"都按推荐走"；v0.4.3 已实现，见「已实现（v0.4.3，#40–#43）」）

- 版本取 `0.4.3`；spec 与 tickets 按已发布的内容和拆分执行。

- 底栏识别以 `[data-thread-scroll-footer="true"]`、`[data-thread-composer-backdrop="true"]` 为主，祖先遍历兜底且 `display: contents` 不计层数；只清绘制，不改定位，不新增遮罩或正文淡出。
- 激活高亮按形状分两种：图标瓷片（强调色填充 + 1px 内描边 + 强调色图标，无左边条）和整行单层高亮。
- 本次不加正文淡出（用户已确认）。清掉黑带后滚动中的正文会从输入框两侧经过，是否可接受留到 #43 线上复看时由所有者判断，不可接受则另开 issue。底栏是滚动容器的子节点，给滚动容器加遮罩会连输入框一起淡化。

### 取证方法备注

- ego-browser 截图前先执行 `Page.bringToFront`，否则 `Page.captureScreenshot` 会超时；需要固定视口时用 `Emulation.setDeviceMetricsOverride`，结束后清除。

## 已实现（v0.4.3，#40–#43）

- **ChatGPT 底栏黑带（#41，`fe20878` / `4906e2a` / `a8c57ac` / `9629a4a` / `142ab4d`，集成合并 `7e55286`）**：ChatGPT 适配器新增 `threadFooters`（`[data-thread-scroll-footer="true"]`、`[data-thread-composer-backdrop="true"]`），`findThreadFooter` 不设层数上限，取这两个标记加上滚动容器内直接包着它们的那一层（宿主把标记本身扁平化为滚动容器直接子节点时，该层就是标记本身）；无标记时以原有的有界祖先遍历兜底（小区域 / 底部 dock 启发式，14 层预算，`display: contents` 不计层数）。"标记或滚动容器的绝对/固定定位子节点"这一结构判断只用于让 Home State 的底栏保持原生、并阻止底栏成为 dock 宿主，本身不负责识别底栏。沿用 `data-op-composer-backdrop` 与现有清除规则，只清底栏及其 `::before`/`::after` 的绘制；底栏不作 dock 宿主，定位、`z-index`、锚点保持宿主原样；Home State（滚动容器内无消息）不标记。探针新增 `composerFooter`（表单 / 卡片 / 编辑器到绘制底栏的层数、不生成盒的层数、两个标记的位置、伪元素绘制与锚点属性）。夹具变体 `applyChatGPTThreadFooter` 复现 21 层（18 层 `display: contents`）与不透明 `#0e0e0e` 伪元素黑带；底栏下方 16px 内边距与 `[data-composer-body]` 所在节点为推断值。
- **侧栏激活高亮（#42，`4511d14` / `7e8b9ac` / `92a4e32` / `de2d85f` / `b66350d`，集成合并 `bd526dd`）**：`Adapters.sidebarActiveTargets` 返回 `{ element, shape }`；接近正方形、最长边 ≤ 64px、无可见文字的按钮为图标瓷片（几何优先，`data-uniform` 只放宽比例容差），其余为行；宿主在整行与行内链接重复激活态时，取带激活态、高度 ≤ 96px、只含一个且垂直居中链接的最外层行。瓷片打 `data-op-sidebar-active-tile`。浅色配色的图标墨色、行左边线与焦点环取 75% 强调色混前景色（`--op-sidebar-active-ink`），以保证不低于 3:1，属有意偏离纯强调色。
- **版本与文档（#43，`106af55` 等）**：三处版本号为 `0.4.3`；架构、测试、README、修改记录与本笔记同步。
- 以上均在离线 live 夹具上双引擎验证。2026-11-24 所有者在已登录 ChatGPT 对话页加载 v0.4.3 `dist/chrome` 复看：黑带消失，图标瓷片与整行高亮符合设计，滚动正文从输入框两侧经过可以接受（详见 `docs/TESTING.md` 的 v0.4.3 记录）。
- 本次取证推翻的旧结论：v0.4.1 的"ChatGPT 独立消息滚动容器挂 `data-op-scroller-fade` 淡出正文"在线上未生效（标记数 0），且现在底栏是滚动容器的子节点，不能再用滚动容器遮罩；v0.4.3 有意不加正文淡出，清掉黑带后正文会从输入框两侧经过。

## 2026-11-24 线上实测续（v0.4.3 生效；spec [#44](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/44)，tickets #45–#48）

来源：已登录 ChatGPT 与 Gemini 会话，`dist/chrome` 解包加载 v0.4.3，ego-browser 临时只读探针（1213×904，DPR 1.5，只取结构、几何与计算样式，未读正文），结合用户深色实机截图与 `ref/obsidian-prism` 原版样式对照。

### 实测事实

- **Gemini 底栏两侧暗色矩形框的来源**：线上底部停靠容器为 `input-container.hide-on-print.input-gradient.input-gradient-overlay.edge-to-edge.lm-input-redesign.grow-input-downwards`（`position: absolute; bottom: 0; padding: 8px 16px 0`，宽 `925.3px` 铺满整个 `chat-window`），内部居中的 `.input-area-container` 宽仅 `660px`。暗框并非宿主残留绘制，而是扩展挂在全宽 `input-container` 上的 `data-op-composer-scrim="true"`：其 `::before` 铺满全宽绘制 `44%` 画布色（浅色 `26%`）加 `backdrop-filter: blur(14px)`，且 `mask-image` 仅做顶边 `16px` 单向纵向羽化、左右无裁剪，在深色极光背景上将 `.input-area-container` 左右两翼压暗成高约 `106–136px` 的矩形暗带（左侧翼区平均 RGB `[16.9, 20.5, 29.6]`，正上方 `[18.3, 23.8, 35.8]`）。
- **ChatGPT 输入框下方 `72px`（1.5x 物理像素约 `89–108px`）空白的三重叠加根因**：视口高 `904px` 时，`ComposerLayoutRoot`（`[data-op-composer-surface="true"]`）底边在 `y=832px`（`vpBottomGap: 72px`）：
  1. 外层两个非滚动弹性布局壳（`div.@container/app-shell-main-content...[--thread-content-top-inset:...]` 与内层 `div.[--thread-content-responsive-max-width:...]`，以及更内层的 `div.group/thread-scroll-layout.[--thread-content-x:initial]`）因 Tailwind 自定义属性类名包含子串 `thread-content`，被 `src/adapters.js` 的 `threadColumns`（`[class*="thread-content"]`）误标 `data-op-thread-column="true"` 并各注入 `padding-bottom: 24px !important`，最外两层合计 `48px` 直接把整个滚动容器与绝对定位底栏顶高到 `y=856px`；
  2. `[data-thread-scroll-footer="true"]` 带有 `after:block after:h-(--thread-composer-bottom-inset)`（`::after` 静态块高 `24px`），把 `[data-thread-composer-backdrop="true"]`（宽 `808px`，左右内边距 `20px`，带 `[--thread-content-max-width:var(--thread-content-responsive-max-width,inherit)]` 与 `[--thread-body-max-width:...]`）及输入框底边再推高 `24px` 至 `y=832px`；
  3. v0.4.3 中 `findComposerScrim` 遇到 `Thread Footer` 直接返回 `null`，导致 `dockHost === null`，整条 `data-op-composer-dock` 贴底、空兄弟折叠与底栏内免责声明扫描链路被跳过。
- **ChatGPT 线上输入框计算样式与按钮细节**：`ComposerLayoutRoot` 计算出的 `border` 为 `0px none`（宿主规则压过了扩展描边颜色或重置了边框宽度），且残留宿主 `backdrop-filter: blur(12px)`；空输入状态下最右侧按钮为开始语音按钮（`[data-composer-voice-start="true"]`），被扩展 `findComposerPrimaryAction` 回退命中并染成 `30×30` 实心圆钮。
- **原版 `ref/obsidian-prism` 生产输入框基线**：生产样式 `ref/obsidian-prism/style.css` 对对话区底部渐变层与滚动遮罩全部清零（纯透明底栏，无全宽模糊带）；输入框卡片圆角为 `sharp: 6px / balanced: 10px / soft: 14px`，采用高不透明实底（`backdrop-filter: none`）+ `172°` 顶面微漫反光 + 低对比度 `1px` 物理描边 + 顶缘 `inset 0 1px 0` 镜面高光 + 分层投影，静态无宽幅紫青外发光雾，棱镜流光为 `1px` 贴边光谱细边；单行编辑区 `min-height: 40px`、卡片 `gap: 6px`；`+` 与模型胶囊同为 `28px` 中性微凸药丸（仅左侧星芒与档位后缀着色）；语音与麦克风为 `28×28` 透明幽灵圆钮，仅发送与停止按钮为 `30×30` 高对比实心圆钮。

### spec #44 的方案（2026-11-24 用户确认“都按照推荐来”；v0.4.4 已实现，见「已实现（v0.4.4，#44–#48）」）

- **已确认方案摘要**：双端统一纯透明底栏（取消 Gemini 叠层模糊遮罩，保留 `--op-dock-clearance` 末尾避让）；对齐原版光学 `Composer Surface`（`6/12/16px` 圆角、清 `backdrop-filter`、四边 `1px` 实线物理描边 + 顶缘内高光 + `172°`/`176°` 漫反光实底、去静态外雾与 `3px` 外环、悬停/聚焦纯 CSS `1px` 贴边光谱细边、`min-height: 38px` 双行呼吸空间、中性微凸 `+` 与 `Model Capsule`、`30×30` 实心圆钮仅限发送/停止、语音与麦克风幽灵化）；ChatGPT `threadColumns` 排除外层 `--thread-content-*` 非滚动应用壳、活跃态重塑下收敛 `Thread Footer` 内部 `::after` 占位与免责声明至 `6–8px` 底距、将 `[data-thread-composer-backdrop="true"]` 纳入 `contentWidth.composerTargets`；目标版本 `0.4.4`。

## 已实现（v0.4.4，#44–#48）

- **Gemini 纯透明底栏与叠层滚动避让（#45，`f16cb51` / `03aae91`）**：Gemini 适配器关闭 `usesOverlayScrim` 并声明 `conversationOnlyBackdrops: true`，将 `input-container` / `.input-gradient` 纳入底栏清绘范围；`src/content.js` 仅在非 Native Palette（且非 Gemini Home State）下挂载 `data-op-composer-backdrop`；`styles/hosts.css` 移除 Gemini 模糊 `Composer Scrim` 的 `44%`/`26%` 染色与 `backdrop-filter: blur(14px)` 及 `56%`/`36%` 回退渐变，无条件清除 `[data-op-composer-backdrop="true"]` 及其 `::before`/`::after` 绘制与模糊，保留 `[data-op-thread-scroller="true"]::after` 的动态 `--op-dock-clearance` 末尾留白。离线夹具复现全宽 `edge-to-edge` 渐变容器包裹居中 `660px` 输入区，双引擎覆盖四套配色 × 三档宽度两翼连续透明、末条 `message-actions` 可点与零残留还原。
- **原版光学 `Composer Surface` 与控件分级（#47，`d10e2dd` / `0b22fd5` / `de6b3e6`，集成合并 `669ce85`）**：`styles/prism-tokens.css` 新增 `--op-composer-radius`（`6px / 12px / 16px`）、`--op-composer-attachment-radius`（`4px / 8px / 10px`）与四套配色专属光学实底/漫反光/描边/内高光/阴影/中性药丸/主圆钮 Token；`styles/hosts.css` 合并重复输入框卡片规则、清除宿主 `backdrop-filter`、强制四边 `1px solid` 物理描边、去常态宽幅外雾与 `:focus-within` `3px` 外环、新增仅悬停/聚焦态激活的纯 CSS `1px` 贴边棱镜光谱 `::before`（`mask-composite: exclude` / `-webkit-mask-composite: xor`，受 `composerGlow`/`motionLevel`/`prefers-reduced-motion` 门控）、卡片内边距 `10px 12px 8px`、工具栏上距 `6px` 与单行编辑区 `min-height: 38px`、`+` 与 `Model Capsule` 统一 `28px` 中性微凸药丸（保留四芒星与档位强调色）；`src/adapters.js` `findComposerPrimaryAction` 严格仅匹配真正的发送与停止按钮（排除 `[data-composer-voice-start]`、语音、麦克风、听写并移除盲目尾按钮回退），使空态语音与麦克风退回 `28×28` 透明幽灵圆钮。
- **ChatGPT 外层防误伤、`Thread Footer` 底部收紧与加宽桥接（#46，`6583196` / `1ed76ea` / `923ab6f` / `80cb03f`）**：`tools/structure-probe.js` 新增 `threadFooterBottomOffset`、外层壳 `outerWrappers`、`threadScrollFooter`、`threadComposerBackdrop`、`scrollFooterSiblings`、`composerBackdropSiblings`、底栏内部占位/免责声明及 `scrollerOverlap` 只读指标并通过隐私单测；`src/adapters.js` 的 `findThreadColumnSurfaces` 排除包含滚动容器的外层壳及仅凭 `[--thread-content-*]` 自定义属性类命中的容器（消除 `48px` 误注入）；新增 `threadFooterLayer` 与可逆标记 `data-op-thread-footer="true"`（已注册入 `RUNTIME_SURFACE_ATTRS`），在活跃对话且 `composerRestyle: true` 时不改底栏定位/`z-index`/`anchor-scope` 而收敛 `[data-thread-scroll-footer="true"]` 的 `--thread-composer-bottom-inset` / `::after` 高度、内部包裹层底距并恢复底栏内免责声明隐藏与空兄弟折叠，使输入框底距视口落入 `6–8px`（离线实测 `7px`），同时将 `[data-thread-composer-backdrop="true"]` 及其内部表单包裹接入 `contentWidth.composerTargets`（与 `styles/hosts.css` 静态同步）实现三档宽度对齐与 `Bottom Dock` 避让。
- **版本与文档（#48）**：三处版本号对齐为 `0.4.4`，领域词汇表、架构、测试文档、README、修改记录与本笔记同步；以上均在离线 live 夹具上双引擎验证（`未在真实登录会话验证`）。

## 2026-11-25 实机对比截图取证与侧栏激活态显著度优化

来源：用户提供的已登录 Gemini 与 ChatGPT 浅色（`crystal` + `follow` + `glass`）实机对比截图逐像素采样。

- **实测事实**：
  - Gemini 侧栏激活行已命中 `data-op-sidebar-active="true"`（行宽/行高完整，左侧 `x=28..29` 存在 2px 蓝色内阴影），但实测激活底色 `rgb(231, 238, 254)`（`color-mix(#2563EB 11%, #FFFFFF)`）与周边侧栏 `rgb(229, 236, 243)`–`rgb(231, 238, 246)` 几乎零亮度差（理论对纯色 `#E8EEF6` `ΔE = 3.6`，甚至淡于悬停态 `ΔE = 5.9`）；深色模式下 `11%` 混 `--op-card` 与 `7%` 混 `--op-secondary` 悬停态同样撞车（`obsidian/mono` `ΔE = 0.7`、`obsidian/gemini` `ΔE = 1.9`）；同时 `--gem-sys-color--on-surface: var(--op-fg)` 使 Gemini 所有非激活标题与激活项字色、字重完全一致。
  - 次要对照观察（`OUT_OF_SCOPE_NOTED`）：ChatGPT 实机截图中窄图标轨为 `#E8EEF6` (`rgb(228, 236, 246)`)，宽会话侧栏底色呈近纯白 `rgb(252, 252, 252)`，叠加青绿异色相放大了局部反差；本次保持范围聚焦在侧栏激活态系统本身，未改动 ChatGPT 宽侧栏底色。
- **已实现**：`styles/hosts.css` 引入分明暗语义变量（浅色 `17%` 混 `--op-sidebar` / 深色 `16%` 混 `--op-secondary`；悬停浅色 `6%` 混 `--op-sidebar` / 深色 `6%` 混 `--op-card`）、`3px` 左主色竖条 + `1px` 强调色四周微描边、`font-weight: 600` + 浅色深强调墨色、激活行 `::before`/`::after` 背景安全清绘、`@media (forced-colors: active)` `Highlight` 轮廓兜底，以及 Gemini 侧栏 `--gem-sys-color--on-surface: var(--op-fg-secondary)`；`popup/popup.css` 同步 `.preview-nav-active`；`tools/structure-probe.js` 新增双端 `sidebarActive` 只读采集及 `borderRadius` / 侧栏变量；`tests/fixtures/gemini-live.html` 补充 `.conversation-title`、`--gem-sys-color--on-surface` 与宿主 `::before` 压力层；`tests/sidebar-highlight.mjs` 新增全 4 配色 × 5 强调色及 `crystal/solid` 激活底板 `ΔE >= 9` / `channelGap >= 20`、悬停分离 `ΔE >= 5`、`3px+1px` 边缘与字重回归门禁（离线双引擎已通过，`未在真实登录会话验证`）。

## 2026-11-28 ChatGPT 首页输入框内层绘制

Ego Browser 的深色首页中，外层 `[data-op-composer-surface="true"]` 绘制 12px 圆角 Prism 卡片，宿主内层 `[data-composer-body][data-composer-layout]` 的底色及 1px 模糊内阴影曾形成第二道胶囊轮廓。已在首页主题下清除这两项绘制，并重载仓库构建的扩展复核。首页空态、聚焦与多行输入的内层均透明且无阴影，外卡和四个按钮的几何保持一致。该普通对话页的 body 本身透明、没有 `data-composer-layout`，修复前后局部截图逐像素相同。见[优化计划与验证记录](../../docs/CHATGPT_COMPOSER_SURFACE_PLAN.md)。

## 2026-11-30 线上实测（v0.4.5 生效；spec [#56](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/56)，tickets #57–#60）

来源：2026-11-30 在已登录 ChatGPT 会话（普通对话、Work 模式与 Dots 视图）中运行的只读结构与样式级联采样（仅采集 DOM 结构、几何、计算样式与 `@layer` 规则层级，零对话正文读取、零个人标识、不以哈希类名作为选择器）。

### 实测事实

- **Work 模式 `Model Capsule` 模糊色团遮字与主模型名染色根因**：
  - Work 模式模型触发按钮带有 `data-selected-reasoning-effort` 属性，内部同时包含独立主模型名标记（`[data-model-selector-label]`，如 `GPT-6.2 Sol`）与独立推理档位动画视口；
  - 动画视口内同位叠加渲染全部 9 个 `[data-reasoning-effort]` 文本节点（`None`、`Minimal`、`Light`、`Medium`、`High`、`Extra High`、`Max`、`Ultra`、`Persistent`），其中 8 个非激活节点带有 `aria-hidden="true"` 并以行内 `opacity: 0; filter: blur(4px)` 隐藏，仅当前激活项为 `opacity: 1; filter: blur(0px)`；
  - `styles/common.css` 原先对 `[data-op-model-capsule="true"]` 所有后代文本容器无差别施加 `opacity: 1 !important`，击穿行内 `opacity: 0` 将 8 个模糊槽全部显影叠在当前激活档位文字上形成高亮模糊色团；同时按钮的直接子节点包裹了主模型名与档位槽，连带将主模型名染成强调色并加粗，且未过滤隐藏槽时还会污染 `Context Vial` 标签提取；
  - 对照 Chat 首页单段档位胶囊不含该 9 项动画槽；现场只读移除胶囊标记后可见档位立即从 9 个恢复为 1 个，主模型名恢复中性色。
- **Dots 视图 `Composer Surface`、底栏、画布、滚底留白与宽度根因**：
  1. **宿主 `@layer components` 压制四边描边**：宿主在 `@layer components` 中对输入框表面声明了 `!important` 零边框，按 CSS Cascade Level 5 优先级高于扩展未分层的 `!important` 边框声明，使卡片计算边框退化为 `0px none`；实机 1 帧只读验证确认，早于宿主 `@layer components` 声明的顶层具名 `@layer` 内的 `!important` 边框可立即恢复 `1px solid` 实线边框与聚焦态强调色描边；
  2. **底栏 `78px` 兄弟渐变黑带**：Dots 底部容器内存在全宽 `78px` 高、非交互的兄弟渐变背景层，未被原先仅沿祖先链收集的底栏清绘逻辑覆盖；
  3. **无 `Model Capsule` 单行网格被强拆成空洞两行**：Dots 输入框原生为 `42px` 高单行三列网格（左 `+`、中编辑区、右听写与发送，无 `Model Capsule`），强行套用两行布局后被拉成约 `92px` 高的大框且底部工具栏中段出现约 `620px` 空白，同时底部包装层多出约 `12px` 高度导致底距视口高达约 `16.6px`；
  4. **三层不透明深黑画布壳与弹性列滚底留白塌缩**：`Primary Surface` 内部嵌套三层不透明深色画布包装壳遮挡扩展配色与极光氛围；消息滚动容器为 `display: flex; flex-direction: column`，将扩展追加的 `[data-op-thread-scroller="true"]::after` 压扁为 `0px`（缺 `flex-shrink: 0`），且额外施加了底部淡出遮罩；
  5. **宽度变量未桥接与右侧 profile 侧板**：Dots 消息列与输入框外层读取 `--thread-content-responsive-max-width`（原生 `48rem`），未接入 `Content Width Preset`，且展开右侧可切换的 profile 侧板时需要同步收缩可用列宽并避让右侧侧板与 `Bottom Dock`。

## 已实现（v0.4.6，#56–#60）

- **只读探针扩展与 Work / Dots 离线夹具基线（#57，`6daab6f`）**：`tools/structure-probe.js` 新增 `modelCapsule`（9 档动画槽数量、可见数、模糊可见数、`aria-hidden` 统计及主模型名与档位视口分离检测）与 `dotsView`（`composerBorder` 含无原始选择器泄露的 `@layer` 边框级联检查、`footerSiblingBackdrop`、`opaqueCanvasShells`、弹性列 `scrollerLayout` `::after` 塌缩检测与 `profileSidePanel` 几何），并强化哈希类名脱敏；`tests/structure-probe.test.cjs` 覆盖隐私脱敏与双端 ZIP 排除守卫；`tests/fixtures/chatgpt-live.html` 与 `tests/live-fixtures.mjs` 新增 `applyChatGPTWorkModelCapsule` / `setChatGPTWorkReasoningEffort` 与 `applyChatGPTDotsView` / `toggleChatGPTDotsProfilePanel` 离线夹具变体与原生基线断言。
- **Work 模式 `Model Capsule` 模糊色团修复与标签净化（#58，`7fb9f53`）**：`styles/common.css` 移除对 `[data-op-model-capsule="true"]` 后代文本容器的无差别 `opacity: 1 !important` 覆写并保护 `[data-reasoning-effort]` 与隐藏槽；`styles/host-chatgpt.css` 区分双段 Work 胶囊（`[data-model-selector-label]` 保持中性前景色与 `500` 字重，仅 `[data-reasoning-effort]` 强调色 `600`）与旧版单段/成对档位胶囊，保持 Gemini 胶囊零退化；`src/adapters.js` 新增 `readModelTriggerLabel` 跳过 `[aria-hidden="true"]`、`[hidden]` 及非激活 `[data-reasoning-effort]` 节点，`src/content.js` 监听 `data-selected-reasoning-effort` 属性变更即时刷新 `Context Vial` 与 `Reference Capacity`。
- **Dots 单行紧凑 `Composer Surface`、`@layer` 边框、透明底栏、画布与宽幅避让（#59，`8f1f400`）**：`styles/common.css` 顶部声明早于宿主 `@layer components` 的 `@layer op-composer-border` 恢复双引擎四边 `1px solid` 与 `:focus-within` 强调色边框，并为 `[data-op-thread-scroller="true"]::after` 补齐 `flex-shrink: 0 !important`；`src/adapters.js` 与 `src/content.js` 识别无 `Model Capsule` 的 Dots 单行输入结构（`isCompactSingleLineComposer` -> `data-op-composer-compact` / `data-op-composer-compact-grid`），原位呈现均衡三列单行紧凑光学卡片（多行自然增高，底距 `6–8px`，零节点搬移），扩展底栏清绘覆盖非交互全宽兄弟渐变带（`78px` 黑带），在非 Native Palette 下清绘三层不透明画布壳（`canvasShellSurfaces` -> `data-op-canvas-shell`）并清除 Dots 滚动容器硬裁淡出遮罩，同步右侧 profile 侧板配色可读性（`rightSidePanel` -> `data-op-side-panel`），将 `[class*="--thread-content-responsive-max-width"]` 消息列与输入外层桥接入 `Content Width Preset`（同步 `tests/content-width.test.cjs` 静态守卫），并在 `syncReadingWidth()` 与 `computeDockAvoidance()` 中动态避让展开的右侧 profile 侧板；所有新增标记均登记入 `RUNTIME_SURFACE_ATTRS` 确保零残留可逆还原；`tests/live-fixtures.mjs` 对齐 `document_start` 样式注入顺序。
- **版本与发版基线（#60）**：三处版本号升级至 `0.4.6`，同步 `GLOSSARY.md`、架构文档、测试文档、README、修改记录与本笔记，并完成静态校验、Node 全量单测、Chromium（含 headed 真实弹窗）与 Firefox 双引擎全量浏览器测试及连续两次可复现打包验收。

## 2026-11-30 线上实测续（v0.4.6 生效；spec [#61](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/61)，tickets #62–#65）

来源：2026-11-30 在已登录 ChatGPT 首页 Chat / Work 模式（Ego 会话 + Floorp / Firefox 160 内核真机，扩展 `0.4.6`）运行的只读结构、几何与同帧 A/B 采样（零正文读取、零个人标识、不以哈希类名作为选择器）。

### 实测事实

- **新一代首页 composer DOM 换代**：首页输入框不再依赖旧版 `#prompt-textarea`，部分变体也已移除 `data-chatgpt-composer`。当前结构为 `form[data-composer-placement="home"]`（Floorp 真机同时带 `data-chatgpt-composer`）→ `[data-composer-layout="multiline"]`（`role="presentation"`，`position: relative; z-index: 10`）→ 网格 `[data-composer-rows="stacked"][data-composer-footer-responsive]`（子节点包含 `[data-composer-leading-controls]`、主编辑区、`[data-composer-expansion-control]`、`[data-composer-trailing-controls]`），表单位于 `main [class*="--thread-content-responsive-max-width"]` 内的纵向 flex 父包装（`display: flex; flex-direction: column`）中，祖先链含多层 `display: contents` 包装。扩展仍通过 `[data-composer-layout]` 识别 `Composer Surface`，在 `standard` 下两行重排正常生效。
- **宽幅预设下首页 Chat `Composer Surface` 横向塌缩根因（Floorp 真机 + 双引擎回放已验证）**：
  - Floorp（`data-op-content-width="wide"`、`data-op-home="true"`）中 composer 含 `Model Capsule`，紧凑标记（`data-op-composer-compact` / `data-op-composer-compact-grid`）计数均为 `0`（未走 Dots 紧凑路径）；
  - `v0.4.6 #59` 为 Dots 新增的宽度桥接规则 `main [class*="--thread-content-responsive-max-width"] :has(> form[data-chatgpt-composer])…` 未限定到 Dots，命中了首页表单的纵向 flex 父包装，施加了 `max-width: 1081.83px`（阅读宽度 + `40px`）与交叉轴 `margin-right: auto`（计算值 `960.5px`），按 CSS Flexbox 规范取消 `align-items: stretch` 拉伸，使父包装退化为按内容收缩（fit-content），连带 `Composer Surface` 塌缩至 `41.33px`；
  - 同帧可逆 A/B 证实：仅关闭输入框重塑（`data-op-composer="false"`）后宽度仍塌为 `16px`（包装层已塌缩），停用扩展（`data-op-enabled="false"`）后立即恢复原生 `768px`；
  - 视口 `1707px` 双引擎回放验证：“Firefox 坏、Ego 好”的真实变量是宽度预设（`wide` vs `standard`）而非浏览器引擎——`standard` 下两引擎均为 `768px`，`wide` / `full` 下 Chromium 塌为 `50px`、Firefox 塌为 `42px`。
- **Work 模式 Utility 抽屉与 `Composer Surface` 底边重叠根因（已验证）**：
  - Utility 抽屉（含 `role="group"` 工具栏与 `Choose project` / `Files` / `Plugins` / `Open desktop app` 按钮）是 `Composer Surface`（`[data-composer-layout]`）的绝对定位直接子节点（`position: absolute; z-index: 0; top: 100%` 相对内边距盒），其内层包装故意上探 `20px`，使不透明宿主灰、下圆角（`0 0 16px 16px`）的抽屉面顶边高出卡片边框盒底边约 `4–5px`；
  - 原生 `[data-composer-layout]` 本身透明无描边，这点上探藏在内层卡片视觉之下；Prism 将实底、`1px` 物理描边和圆角直接绘制在 `[data-composer-layout]` 自身，按 CSS 层叠顺序，定位后代（`z-index: 0`）总是绘制在父元素背景与边框之上，因而抽屉顶边在双引擎下均覆盖卡片底部 `1px` 描边与下圆角。

## 已实现（v0.4.7，#61–#65）

- **只读结构探针扩展与新一代首页 Chat / Work 抽屉离线夹具基线（#62，`e654526`）**：
  - `tools/structure-probe.js`（开发工具，继续排除在 Chrome/Firefox 发布 ZIP 外）新增三项只读采样目标：`composerSurfaceAncestors`（从 `Composer Surface` 沿全部 `display: contents` 层无截断遍历至 `main`，采集 `display` / `flexDirection` / `alignItems` / `width` / `maxWidth` / `marginLeft` / `marginRight` 与宽度变量）、`composerWidthAB`（采集 `data-op-content-width`、`data-op-composer-compact` / `-compact-grid` 计数，以及同帧可逆 A/B 卡片宽度并在 `finally` 中严格按原状恢复/移除每个变更过的 `data-op-*` 属性）与 `workUtilityDrawer`（沿最多 3 层 `display: contents` 遍历采集抽屉与 `Composer Surface` 底边的 `drawerSurfaceTop` / `cardBottom` / `topDeltaPx` / `overlapPx`、`position` / `zIndex` 与 `role="group"` 按钮信息），同步在表单与 `cornerFloats` 排除列表中补齐 `form[data-composer-placement]`，全部维持零正文、零个人标识与哈希类名脱敏，并通过 `tests/structure-probe.test.cjs` 单测；
  - `tests/fixtures/chatgpt-live.html` 与 `tests/live-fixtures.mjs` 新增 `applyChatGPTNextGenHome` 与 `applyChatGPTWorkUtilityDrawer` 离线夹具变体及 `checkLiveFixtureBaselines` 原生基线和探针隐私门禁（仅用真实宿主标记，零 `data-fixture-*` 钩子与哈希选择器，保留现有全部变体）；
  - 在未修复 `dev` 上使用构建产物 `dist/chrome` / `dist/firefox` 于视口 `1707×909` 完成双引擎离线复现验证：首页 Chat 夹具 `standard` 基线双引擎均为 `768px`，`wide` / `full` 下 Chromium 塌缩为 `50px`（同帧 A/B：`composerRestyleOff=28px`、`extensionOff=768px`）、Firefox 塌缩为 `42px`（同帧 A/B：`composerRestyleOff=16px`、`extensionOff=768px`），紧凑标记均为 `0`；Work Utility 抽屉夹具在双引擎下均复现 `drawerSurfaceTop` 高于 `cardBottom` `5px`（`topDeltaPx=-5`、`overlapPx=5`）。
- **Dots 宽度桥接收回、跨轴居中加固与 ChatGPT `Composer Surface` 行内尺寸保障（#63，`314d3a2` + review 返修）**：
  - `src/adapters.js` 与 `styles/host-chatgpt.css` 将 Dots 响应式消息列与输入外层宽度桥接对称限定至正向 Dots 结构条件（排除新一代首页 `[data-composer-placement="home"]`、标准 transcript/footer 标记及所有 `Model Capsule` 触发器），彻底排除新一代首页、Work 首页、普通对话与 Work 活跃对话的误命中与非对称 `-18px` 偏移；
  - `styles/host-chatgpt.css` 与 `styles/host-gemini.css` 全面移除所有宽度居中规则中取消 flex 拉伸的交叉轴 `margin-right: auto`（改为 `box-sizing: border-box`、`width: 100%` / `align-self: stretch` + 显式计算 `margin-left` + `margin-right: 0`，同时保留 Gemini `.md-content > *` 短表格固有宽度）；
  - `styles/host-chatgpt.css`、`src/adapters.js`（`computeComposerMinWidth`）与 `src/content.js`（`--op-composer-min-width` 登记入 `RUNTIME_ROOT_VARS`）仅在 ChatGPT 作用域内施加行内尺寸保障（`box-sizing: border-box; width: 100%; max-width: 100%; min-width: min(var(--op-composer-min-width, 280px), calc(100vw - 32px)); align-self: stretch` 及编辑区/两行与紧凑网格 `width: 100%; min-width: 0`，保持 Gemini `Composer Surface` 零改动），在 shrink-to-fit 祖先下保持 `>= 280px` 不塌缩，同时在 `< 280px` 窄列、`<main>` 外兄弟右侧面板与 `<= 540px` 窄视口开侧栏下动态收敛零溢出并在 `standard`/禁用/`stop()` 零残留；
  - `tests/content-width.test.cjs` 与 `tests/live-width.mjs`（`checkChatGPTHomeAndWorkWidth`、`checkComposerInlineSizeGuarantee`）在双引擎下验证新一代首页 Chat（含/不含 `data-chatgpt-composer`）、Work 首页与活跃对话（`checkHost` 与 `checkChatGPTDotsWidth` 分别覆盖普通对话与 Dots）在 `standard`/`wide`/`full` 下满阅读列宽并居中对齐，且覆盖 `220px` 窄列、`<main>` 外兄弟侧板、`500px` 窄视口及 shrink-to-fit 祖先断言。
- **Work 模式 Utility 抽屉纯结构识别、零重叠对齐与 Prism 抽屉面（#64，`b5b52c3` + review 返修）**：
  - `src/adapters.js` 新增 `composerDrawer: true` 与 `findComposerDrawer()` / `composerDrawer()`（零节点搬移、零文本与 `aria-label` 读取、不依赖 `spec.addTriggers`、零哈希选择器：沿 `Composer Surface` 直接布局子节点穿过最多 3 层 `display: contents` 识别 `position: absolute` 且位于卡片底边以下、包含 `[role="group"]` 工具栏或 `>= 2` 个非附件按钮的容器与内层绘制面 `{ container, surface }`），并通过 `isInsideDrawer` / `isDrawerBranch` 在模型触发器/标签、附件、`+` 按钮、chips、输入框网格/槽位、主操作按钮与空头行提取中完全隔离抽屉后代；
  - `src/content.js` 将 `data-op-composer-drawer` 与 `data-op-composer-drawer-surface` 纳入 `RUNTIME_SURFACE_ATTRS`，在 `composerRestyle: true` 时可逆标记并在关闭重塑、Native Palette、禁用与 `stop()` 时零残留清除，同时在 `readDockAvoidance()` 中合并可见 Utility 抽屉矩形与卡片矩形，确保短视口（`820×500`）下 `Bottom Dock` 同样避让抽屉；
  - `styles/prism-tokens.css` 为四套光学配色新增 `--op-composer-drawer-bg` / `-sheen` / `-border` / `-shadow`；`styles/common.css` 在顶层 `@layer op-composer-border` 中保护 `[data-op-composer-drawer-surface="true"]` 的 `0px` 顶边与 `1px solid` 侧/底描边；`styles/host-chatgpt.css` 清除宿主内层向上探出（含 `transform: none` 与 Tailwind v4 `translate: none`）并将抽屉顶边对齐卡片边框盒底边（`top: calc(100% + 1px)`）、按圆角预设内缩至少 `max(12px, var(--op-composer-radius))` 保护卡片底部 `1px` 描边与两个下圆角、采用不透明同源 Prism 抽屉面与 `overflow: visible`，保留原生按钮点击、弹出菜单、键盘焦点与下方建议卡片间距；
  - `tests/adapters.test.cjs`、`tests/surfaces.test.cjs`、`tests/composer-two-row.mjs`（`checkChatGPTWorkUtilityDrawer`，含 Tailwind v4 `translate: 0 -24px` 压力场景）与 `tests/bottom-dock.mjs`（含 `820×500` 短视口与下移抽屉避让场景）完成双引擎、四配色、三圆角、按钮/菜单交互、Dots 负例与全开关零残留回归验证。
- **版本基线、文档同步与双浏览器全量验收（#65）**：三处版本清单统一升级至 `0.4.7`，同步 `GLOSSARY.md`、`docs/ARCHITECTURE.md`、`docs/TESTING.md`、`tests/README.md`、`README.md`、`MODIFICATIONS.md` 与本笔记，并完成静态校验、Node 全量单测、Chromium（含 headed 真实弹窗）与 Firefox 双引擎全量浏览器套件及连续两次可复现打包验收。

## 仍是推断值或未在线上验证

- 2026-11-24 与 2026-11-30 实测已确认（替代旧推断）：ChatGPT `#thread-bottom-container` / `#thread-bottom` 已下线，普通对话输入列限宽落在 `[data-thread-composer-backdrop="true"]`（承载 `--thread-content-max-width` 与 `--thread-body-max-width`），Dots 视图输入与消息外层读取 `--thread-content-responsive-max-width`；新一代首页使用 `form[data-composer-placement="home"]` → `[data-composer-layout="multiline"]` → `[data-composer-rows="stacked"][data-composer-footer-responsive]`（祖先链含多层 `display: contents` 与纵向 flex 包装），Work 模式 Utility 抽屉为 `[data-composer-layout]` 绝对定位直接子节点（`z-index: 0; top: 100%`、内层上探 `20px`、抽屉面高出卡片底边 `4–5px`）；外层应用壳含 `[--thread-content-*]` Tailwind 变量类名；`[data-thread-scroll-footer="true"]::after` 提供 `24px` `--thread-composer-bottom-inset`；Work 模式 `Model Capsule` 含独立 `[data-model-selector-label]` 与 9 个同位叠加 `[data-reasoning-effort]` 动画槽；Dots 视图存在 `@layer components` 零边框声明、`78px` 兄弟渐变黑带、无 `Model Capsule` 单行三列网格、三层不透明深色画布壳及弹性列滚动容器；Gemini 底部停靠层为全宽 `input-container.input-gradient.input-gradient-overlay.edge-to-edge` 包裹 `660px` `.input-area-container`。
- 仍是推断选择器与数值：ChatGPT 嵌套用户气泡外/内限宽包裹层（`userTurnTargets` 覆盖链）、ChatGPT 两行输入框的 area 名 `leading`/`primary`/`trailing`（有结构槽位兜底）、输入框附件头行、h1/h4、线上真实角落浮件形态（`cornerFloatingObstacles`）、Dots 夹具中右侧 profile 侧板的具体展开宽度/按钮细节、新一代首页夹具标题字号/建议卡片尺寸及 Work 抽屉原生灰底 RGB（`#2f2f2f`）与按钮内边距；Gemini 网格列宽、`.response-footer` 宽度、h1/h4、User Turn 中间包裹容器链、滚动区底部留白数值及是否动态调白；Gemini 夹具的 `.conversation-title` 类名与激活行 `::before` 状态层数值为离线压力推断值。
- `OUT_OF_SCOPE_NOTED` / `NOT_PROVEN`：`#59` 的 Dots 紧凑单行判定尚无正向 Dots 信号，理论上会命中不含 `Model Capsule` 的其他 composer；2026-11-30 Floorp 与 Ego 真机采样中紧凑标记计数均为 `0`，未纳入 `v0.4.7` 施工范围。
- 未在线上验证（`NOT_PROVEN`）：仓库内的 `tools/structure-probe.js` 本身仍未直接在真实登录页面运行（2026-11-24 与 2026-11-30 实测均来自临时只读探针采样）；v0.4.4、侧栏激活高亮升级、v0.4.5、v0.4.6 及本次 **v0.4.7（#61–#65）全部修复仅在离线探针夹具完成 Chromium / Firefox 双引擎验收**。其中真实登录会话复看状态严格标注如下：
  - **Ego Lite（`v0.4.7` `dist/chrome`）**：`NOT_PROVEN`（只读检查确认 Ego Lite 进程在线且仅存在用户持有的默认任务空间 `spaceId: 0`，未在不打扰用户会话/不修改浏览器配置的前提下强制接管或重载扩展；且主工作区 `dist/chrome/manifest.json` 仍为 `0.4.6`，尚未加载隔离集成分支新构建的 `0.4.7` `dist/chrome`）。
  - **Firefox / Floorp（`v0.4.7` `dist/firefox`）**：`NOT_PROVEN`（需所有者在已登录会话中临时加载 `dist/firefox/manifest.json`，并按需在 DevTools 中手动执行 `tools/structure-probe.js` 复核 Chat / Work / 对话页 / Dots 在 `standard` / `wide` / `full` 下的宽度居中、Work 抽屉零重叠与 Dots 紧凑单行外观）。

## 2026-12-07 线上实测（Gemini 展开/附件态 `+` 与 `Model Capsule` 重叠修复）

来源：2026-12-07 在已登录 `gemini.google.com/app` 页面中通过 `ego-browser` 运行的只读结构、计算样式与同帧 CSS A/B 采样（零正文读取、零个人标识、不以哈希类名作为选择器）。

### 实测事实

- **展开/附件态首列塌缩与 `18px` 重叠根因**：在 Gemini `lm-input-redesign` 输入框中，单行空输入时 `.text-input-field` 携带 `.simplified-input-area`（`leading-actions` 宽 `34px`，无尺寸隔离）；一旦粘贴附件（`.with-file-preview`）或输入多行展开（`.height-expanded-past-single-line.with-toolbox-drawer`），`.text-input-field` 移除 `.simplified-input-area`，切换为原生三列两行网格（`minmax(0px, 1fr) minmax(0px, 1fr) auto`，`"leading-actions leading-actions trailing-actions"`），同时宿主规则对 `.leading-actions-wrapper`（携带 `.has-model-picker`）施加 `container-type: inline-size`（仅用于 `@container (max-width: 420px)` / `(max-width: 320px)` 折叠 `connect-folder-button`、`share-screen-button` 与 `toolbox-drawer` 标签）。在扩展 `styles/host-gemini.css` 将首列覆写为 `auto` 后，`inline-size` 容器隔离使首列固有行内宽度归零（实测 `grid-template-columns: 0px 626.4px`，`.leading-actions-wrapper` 宽 `0px`），内部的 `30×30px` `+` 按钮受 `.simplified-input-menu-container` 的 `margin-inline-start: 0.375rem`（`6px`）推动向右溢出，而第二列 `trailing-actions` 在 `0px + 8px` 处紧接起排，与模型胶囊形成 `18px` 重叠。
- **模型选择器包装层漂移与相对偏移**：线上 `.trailing-actions-wrapper.with-model-picker` 已在 `bard-mode-switcher` 外多包一层 `div.model-picker-container`（`data-op-model-capsule-item="true"` 落在该包装层而非 `bard-mode-switcher` 上），其内部 `.pill-ui-logo-container.under-input.gem-menu-redesign` 带有 `position: relative; inset-inline-start: 0.625rem`（`+10px` 视觉右偏），`button.input-area-switch` 带有 `margin-right: 4px`；`.leading-actions-wrapper` 与 `.simplified-input-menu-container` 在单行态（`2px + 2px`）与展开态（`0px + 6px`）下起始外边距不一致，导致切换时 `+` 横向跳动 `2px`，且展开态带有 `align-items: end`。

### 已实现

- **`styles/host-gemini.css`**：
  - 将 `bard-mode-switcher` 的 `inline-flex` 规则扩展为 `:is(bard-mode-switcher[data-op-model-capsule-item="true"], [data-op-model-capsule-item="true"] bard-mode-switcher)`，新增 `[data-op-model-capsule-item="true"] .pill-ui-logo-container { inset-inline-start: 0 !important; }` 与 `[data-op-model-capsule="true"] { margin-inline: 0 !important; }`；
  - 在 `[data-op-composer-grid="true"]` 下的首列容器（`:is([data-op-composer-leading="true"], .leading-actions-wrapper, :has([data-op-composer-add="true"]))`）施加 `container-type: normal !important; min-width: 30px !important; align-items: center !important; margin-inline-start: 0 !important;` 并归零 `:is(simplified-input-menu, .simplified-input-menu-container)` 的 `margin-inline-start`，在单行态与展开态下均保持 `+` 贴齐卡片内左缘且与 `Model Capsule` 严格相距 `8px`。
- **离线回归夹具与验证**：`tests/live-fixtures.mjs` 新增 `applyGeminiExpandedComposer`，`tests/composer-two-row.mjs` 新增 `checkGeminiExpandedComposer`，在 Chromium 与 Firefox 双引擎离线夹具上覆盖四配色、点击命中（含原 `18px` 重叠区）、`toolbox-drawer` 芯片共存、`360px` 窄宽与 `wide` 预设、单行/展开切换横向稳定及全开关/`stop()` 零残留还原；线上实机已通过同帧 CSS A/B 验证（重新加载重建后的 `dist/chrome` 扩展包仍需所有者在浏览器扩展页手动确认）。

## 2026-12-07 ChatGPT 免费版输入框右侧 `Think` 与麦克风重叠修复

来源：用户提供的 ChatGPT Free 首页深色实机截图结合源码静态分析（本地 Ego Lite 登录账号为付费 Work 账号，未在真实 Free 账号中实机重载复核，标注 `NOT_PROVEN`）。

### 根因分析

- ChatGPT Free 单行首页输入框不含 `Model Capsule`（`findModelTrigger()` 返回 `null`，`Context Vial` 显示 `0 / 128.0K?`），因此进入紧凑单行模式（`data-op-composer-compact="true"` / `data-op-composer-compact-grid="true"`）；其右侧工具栏（`[data-op-composer-toolbar="true"]`）在听写麦克风（`Dictate`）与语音按钮（`Start Voice`）左侧渲染了带图标和文字标签的 `Think` 按钮（不带旧版 `data-testid="composer-mode-pill" | "composer-chip" | "composer-tool-chip"`，也不命中 `modelTriggers`）。
- `styles/common.css` 对 `[data-op-composer-toolbar="true"]` 下所有未归类按钮无差别强制施加 `width: 30px !important; min-width: 30px !important; padding: 0 !important; justify-content: center !important;`。文字加图标按钮固有宽度约 `65–75px`，在 `30px` 居中布局盒中向左右溢出并跨过 `6px` 间距，右端文字直接叠在相邻 `30×30px` 麦克风图标上。

### 已实现

- **双层防御修复**：
  - **`styles/common.css`**：将通用工具栏次级按钮的基础宽度改为 `width: auto !important; min-width: 30px !important; flex: 0 0 auto !important; white-space: nowrap !important;`（第 0 帧即防挤压重叠），仅对显式无文字的听写/麦克风（`30×30px`）与语音启动图标（`32×32px`）保留固定圆形宽度；同时升级 `[data-op-composer-chip="true"]`（`width: auto`、三层前景色/SVG 穿透、`nowrap` 与溢出省略、悬停/展开及 `[aria-pressed="true"]` 等激活态强调色配色），并为 `[data-op-composer-compact-grid="true"]` 的空头行补充无 `display: none` 的零高折叠规则。
  - **`src/adapters.js` & `src/content.js`**：新增 `hasVisibleButtonLabel()` / `visibleButtonLabelText()` / `isVisuallyHiddenLabelNode()`，使 `findComposerChips()` 在原有显式选择器之外一并识别工具栏内带可见文字标签的按钮（兼容中英文、`1–2` 字 CJK 与直属文本节点，排除 `svg`/`<title>`、`mat-icon` 连字、`.sr-only` 与 `<= 1px` 裁剪隐藏节点、单字符符号、模型胶囊与主发送/停止按钮）；`isCompactSingleLineComposer()` 对“无模型胶囊且仅右侧含单个文字芯片（如 Free `Think`）”保持单行紧凑布局，遇多枚芯片或左侧芯片时平滑切回两行；`collectSurfaceState()` 同步在紧凑网格下标记空头行并将 `toolbar`/`primaryAction` 传入 `composerChips()`。
- **验证**：`npm run check`、`npm test`（186/186）、`python scripts/build.py`、Chromium（`PRISM_SKIP_EXTENSION=1`）与 Firefox 全量浏览器套件（含新增 `applyChatGPTFreeComposer` / `checkChatGPTFreeComposer` 覆盖四配色、点击命中、激活态、中文直属文本、帧 0 CSS 兜底、360px 窄宽/wide、双芯片切两行与零残留还原）全部通过，并完成 `test-artifacts/chromium-chatgpt-free-composer.png` 视觉截图核验；真实 ChatGPT Free 登录会话需用户重载 `dist/chrome` 或 `dist/firefox` 后确认（`NOT_PROVEN`）。

## 2026-12-07 Gemini 模型胶囊点击卡顿取证（spec [#66](https://github.com/bahayonghang/obsidian-prism-chrome-plugin/issues/66)，tickets #67–#70）

- **实测事实（Ego Lite，已登录 Gemini，LoAF + CDP Tracing）**：
  - 长帧主要由 Gemini 自身同步触发的强制样式重算造成（`focus()`、`showPopover()`）；Prism 选择器约占选择器匹配耗时一半。
  - 模型菜单渲染在 composer 内的 `[popover]` / CDK overlay 里；开关时按钮 class 会翻转 `cdk-focused`、`cdk-mouse-focused`、ripple 等交互态 token，胶囊上的 `aria-expanded` 也会变。旧的 observer 把这些都当成结构变化，每轮开关多跑 2 次全量 `scan()`。
  - 首次（冷）展开包含宿主懒加载帧，这部分不归 Prism。
- **Chrome 样式引擎结论（经实测验证）**：
  - 多参数 `:is()`/`:where()` 不分桶。单参数 `:is(X)`/`:where(X)` 按 X 的最右复合选择器分桶。
  - `:where(complex)` 内部的祖先对 bloom filter 不可见。
  - `:has()` 参数中出现 `[class*=…]` 时，任意 class 变化都会让整个子树失效。
- **方案与实现状态**：已在工作区实现，尚未提交；度量见 `docs/PERFORMANCE_PLAN.md` §4。
- **线上复测补充**：用户在 Ego 中重载扩展后，复测时 Gemini 胶囊下拉箭头 `gem-icon.dropdown-icon` 的 `open` class 切换，以及收起后 Gemini 在已脱离文档的菜单子树上继续改 class、删子节点，都会触发扫描。已修复：在可展开的 composer 控件内把展开态 token 视为纯外观变化；目标已脱离文档的记录直接忽略。
- **线上复看**：样式重算改善已在 Ego 中实测确认（见 PERFORMANCE_PLAN §4.2）；箭头 class 修复后的扫描次数尚未复测。
