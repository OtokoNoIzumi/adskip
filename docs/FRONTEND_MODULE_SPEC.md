# 未晞手书（InDew）前端模块重构与编码规范

> **定位**：`chrome_plugin/bilibili-sidebar_self` 的模块落地与审阅标准。
> **上位原则**：后端仓 `reference_dont_use_direct/REFACTOR_STANDARD.md`（三层架构、拆分判定、产品策略对象化）。
> **跨领域心法与协作策略母版**：`C:\Users\A\Product_AIDiet\docs\ATTENTION_STRATEGY_AND_PHILOSOPHY.md`（完整推演、边界与 Agent 协作 4 条规则；产品侧投影见同目录 `SYSTEM_PHILOSOPHY_AND_METHODOLOGY.md`）。
> **唯一标杆样板**：`modules/note-export/noteExport.js` + `note-export.css`（当前阶段唯一按本规范完成打磨的示范模块；其余已完成迁移的模块仅先归档待后续逐站对齐）。

---

## 一、搬家式目录架构（新旧物理隔离）

通过「新旧目录不混装」，打开目录树即可 MECE 判断重构进度（动态进度与已迁清单见 `docs/FRONTEND_AUDIT_CHECKLIST.md`，本规范只保留稳定架构约定）：

- **`core/` — 工程能力层**：与具体业务无关的基础能力（存储、桥接、B 站接口、工具、埋点）。
- **`modules/` — 业务能力层**：产品经理叫得出名字的独立业务动作（每模块自含 JS 与配套 CSS）。
- **`views/` — 页面薄壳层**：独立扩展页面入口（如弹窗页、设置页）。
- **旧屋（待搬空清单，收官时归零）**：`shared/`、`services/`、`content/`、`pages/`。
- **`styles/` 最终归宿**：业务 CSS 全部随模块迁出，收官时 `styles/` 仅保留全站公共底座 **`styles/tokens.css`** 与 **`styles/icons.css`**。

---

## 二、核心架构五原则（通用准则）

1. **单向依赖 DAG（`views/` → `modules/` → `core/`）**：下层严禁反向依赖上层，同层模块禁止循环依赖；`core/` 与 `modules/` 拆分只认两种理由——换业务还能复用的工程能力，或产品经理叫得出名字的独立业务动作。**严禁**为行数或形式上的 DRY 硬拆。
2. **主干与脏活分离**：对外核心函数只描述产品步骤序列，不混入 `fetch` / `JSON.parse` / DOM 操作；纯计算与格式化函数保持无副作用，避免跨多层透传可变集合。
3. **策略对象化与单一真源（SSOT）**：档位差异、文案、图标与符号字典合并为单一声明式表（不维护多张同 key 平行表）；展示层直接消费模块提供的渲染入口，避免双写。
4. **最小公开面与入口归一化**：跨子函数共用的上下文（如来源元信息）只在边界归一化一次；同一业务动作的全部触发入口收口到唯一业务入口，移除无外部调用的底层拼串函数；未知档位/分支直接抛错，不静默兜底。
5. **正交原始事实实时派生**：依赖“今天”或运行态的派生指标必须由原始不可变事实实时计算并做好边界校验（合法日期、非负值等），严禁消费固化过期快照，也严禁保留“优先实时算、失败回落旧快照”的双轨旁支。

> **样板示例（`modules/note-export/`）**：将四档导出文案与策略合并为 `EXPORT_MODES`；图标与图例统一收敛到 `EXPORT_SYMBOLS` 并按渲染正文动态过滤（防“粉红大象”）；`normalizeExportMeta` + `buildSourceHeaderLines` 收口 `document` / `subtitle` / `quote` 三类头部；`buildSegmentCopyText` / `buildAdHighlightCopyText` / `buildEntryCopyText` 统一复用 `wrapAsQuote`；时效提醒从 `核心事件日期` 实时计算距今天数。

---

## 三、文件内自顶向下 `// region` 规范

使用 IDE 原生折叠语法 `// region 标题` … `// endregion`，标题 **≤6 个字**，直观易读。**适用阈值**：文件 ≥120 行时启用；不足 120 行的小文件无需强行切分。

**为什么推荐自顶向下（报纸原则）**：
- **对人**：折叠后从上到下就是一份自然目录，前 50 行即看懂常量策略与主流程，不必先翻百行辅助工具。
- **对 Agent**：分片读取与注意力机制天然「首尾强、中间弱」；核心主干靠前、对外导出表垫底，能显著降低误读和误改概率。
- **JS 安全前提**：`const` / `let` 会提升但处于暂时性死区（TDZ），须放在顶部确保初始化前不被执行；具名 `function` 完整提升，可安心把主干写在工具函数前。

**标准顺序（按模块实际内容取子集）**：

| 顺序 | 推荐标题（≤6 字） | 内容 |
|:---:|-------------------|------|
| 1 | `导出策略` / `常量配置` / `常量状态` | 声明式策略表、配置字典、模块运行状态 |
| 2 | `导出主干` / `弹窗主控` / `挂载入口` | 核心业务流程与对外主入口 |
| 3 | `笔记组装` / `字幕组装` / `子页逻辑` | 业务能力主体与分支动作 |
| 4 | `信号判定` / `角标渲染` / `反馈组件` | 规则判定、组件渲染与局部交互 |
| 5 | `基础工具` | 时间格式化、转义、链接拼接等纯辅助函数 |
| 6 | *（末尾无需 region）* | `window.xxx = { ... }` 对外导出表 |

---

## 四、样式、安全与依赖红线

1. **样式令牌约束**：模块 CSS 的色值、间距、圆角、投影与层级统一消费 `styles/tokens.css` 变量（**0 裸 `#hex`**、**0 裸 `z-index`**）；按钮皮肤统一复用 `.indew-btn` 系列，**禁止重复手写按钮皮肤**。
2. **禁止内联交互与样式**：模板字符串中严禁写 `onclick=` 与内联 `style=`；动态文本入 DOM 须经 `escapeHtml` 转义；含引号/长文本的复制载荷使用内存 `WeakMap` 传递，禁止塞进 `data-*` 属性。
3. **禁止系统弹窗与吞异常**：业务确认与反馈统一走面板内原位提示/确认条，不使用 `alert()` / `confirm()` / `prompt()`；内部模块调用不草率吞错假装正常，Chrome API 须处理 `chrome.runtime.lastError`。
4. **区分内部契约与外部边界**：`manifest.json` 已保证加载顺序的**内部模块**，**严禁**写 `if (window.Module && typeof fn === "function")` 这类掩盖加载故障的存在性探测；但面对**外部宿主边界**（B 站变化中的 DOM 节点、历史损坏的本地缓存、第三方接口返回），必须显式校验形状并妥善降级。
5. **走既有唯一入口**：例如清理单视频本地缓存必须走 `adskipStorage.removeVideoData(videoId)`，严禁在业务模块另写平行 `removeKeys` 双轨链。
6. **无障碍（WCAG 2.1 AA）与本仓排版约定**：
   - 正文与辅助描述文案对比度 ≥ 4.5:1（如使用 `var(--indew-text-meta)` 或更深墨色）；
   - 交互控件必须提供明确的 `:focus-visible` 键盘焦点环（如 `2px solid var(--indew-brand-plum)`），禁止裸删轮廓；
   - 遵循 WAI-ARIA APG“**没有 ARIA 好过错误的 ARIA**”原则：除非完整实现键盘方向键漫游焦点与焦点归还，否则弹出选择面板使用普通按钮 + `aria-pressed` / `aria-expanded` / `aria-controls`，不半途挂载 `role="menu"` / `role="menuitemradio"`；
   - *本仓视觉约定（非 WCAG 硬规则）*：字号统一使用整数像素（避免 `.5px` 在 Windows 100%/125% DPI 下亚像素发虚），具体大小按信息层级由视觉决定。
7. **SPA 生命周期清理**：挂接在 B 站页面上的事件监听、`MutationObserver` 与定时器必须绑定可释放句柄（如 `AbortController` / `observer.disconnect()`），在切换视频或重新挂载时成对清理，防止监听泄漏与重复触发。

---

## 五、Git 搬家两步法（保护历史追踪）

Git 是通过**纯移动提交的内容相似度**自动识别重命名的，并非依赖 `git mv` 写入元数据；因此关键在于把“搬家”和“改代码”拆成两次独立提交：

- **1 对 1 搬家模块**（如 `uiOpsPanel.js`、`popup.js`、`options.js`、`adDetection.js`）：
  1. **Step 1（纯搬家提交）**：先将文件移至新目录（可用 `git mv` 或移动后暂存）+ 更新 `manifest.json` / `html` 引用，不改业务逻辑（Git 识别为高相似度 `R100`，完整保留 `git blame` 与 `git log --follow`）。
  2. **Step 2（重构提交）**：在新路径原地修改，IDE 与主程审阅直接看到精确逐行 diff。
- **1 拆 N 大文件**（如 `ui.js`、`storage.js`）：主体文件做纯搬家提交承接主历史，拆分出的独立新模块按常规新建。

---

## 六、合入前校验清单（标杆模块准入门槛）

- [ ] 每个改动 JS 文件通过 `node --check <path>`（退出码 `0`）。
- [ ] **标杆与纯逻辑模块**补齐零依赖 `node --test` 单元测试并通过（覆盖边界值、异常输入、核心契约与导出面）。
- [ ] `manifest.json` 为合法 UTF-8 JSON，全部声明的 `js`/`css` 路径均存在且无废弃旧路径残留。
- [ ] 新增/重构模块 CSS 满足 `hexCount=0`、`rawZIndexCount=0`、花括号成对。
- [ ] ≥120 行文件启用 `// region` 与 `// endregion`，全部成对且标题 ≤6 字。
- [ ] `git grep` 确认无新增 `onclick=`、内联 `style=`、`confirm(`/`alert(`/`prompt(` 或多余的内部模块 `typeof` 存在性兜底。
- [ ] 对外变更说明聚焦 **Feature 与用户可感知结果**，不堆砌实现细节。

### 单元测试使用与维护规范（防僵尸测试、防空跑）

- **存放位置**：`chrome_plugin/tests/<模块名>.test.js`（位于扩展目录外，不进插件包，零依赖 `node:test`）。
- **适用范围**：只为纯逻辑、状态机、格式转换类模块编写；纯 UI / DOM 搬运不强求。
- **同步纪律**：改动模块规则、入参或导出面时，**同一提交同步更新测试**。
- **执行节奏**：仅在改动对应模块或提交前跑一次对应单测（如 `node --test chrome_plugin/tests/noteExport.test.js`），收官或跨模块改动时跑全量（`node --test chrome_plugin/tests/`）；未改对应模块不反复空跑。
