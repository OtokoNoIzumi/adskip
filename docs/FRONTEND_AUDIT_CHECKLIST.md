# 未晞手书前端全量 MECE 盘点与重构清单

- **盘点范围**：`chrome_plugin/bilibili-sidebar_self`（全部 37 个代码/样式/页面/配置文件 + `assets/stationery/`、`icons/` 两个资源目录）
- **真源原则**：**现行代码为唯一真源（SSOT）**。历史文档（`DESIGN_CODE.md`、`ASSET_INVENTORY.md`、`STEP2_3_REFACTOR_ROADMAP.md`）仅作对照，其中的裸色计数、部分令牌值与目录清单已落后于当前代码。
- **规范对照**：`REFACTOR_STANDARD.md`（三层架构、拆分判定、约束三级、无构建器前端组件化立场）与 [FRONTEND_MODULE_SPEC.md](file:///c:/Users/A/Project_adskip/docs/FRONTEND_MODULE_SPEC.md)（本仓模块结构、`// region`、令牌与 `git mv` 两步法标杆规范）
- **核心策略**：**全量 MECE 目录索引防漏项 + 按反向依赖（扇入）排动刀顺序（叶子优先 → 底座后置）**；盘点阶段优先做**零污染可视化只读查阅**，不动主力环境存储。

---

## 一、MVP0 ~ MVP3 分层推荐顺序（按反向依赖 / 爆炸半径）

为了全量清理历史债且不引发连锁回归，动刀顺序严格按「**谁的反向依赖最少、爆炸半径最小，谁就排最前面**」排列：

| 档位 | 定位 | 反向依赖特征 | 包含模块 |
|------|------|--------------|----------|
| **MVP0** | **零/单一入口叶子模块（✅ 已全部完成）** | 0 个或仅 1 个调用点，改坏/下线几乎不波及其他模块 | ~~`adminPanel.js`~~（✅ `modules/admin-panel/`）、~~`webBindBridge.js`~~（✅ `core/bridge/`）、~~`searchPrecheck.js`~~（✅ `modules/card-marker/`）、~~`sharePoster.js`~~（✅ `modules/share-poster/`）、~~`uiExport.js`~~（✅ `modules/note-export/`） |
| **MVP1** | **独立页面与外围抽屉** | 无其他核心业务模块反向依赖，只需对齐共享底座接口 | `pages/popup.html` / `popup.js` / `styles/popup.css`、`pages/options.html` / `options.js` / `optionsAccount.js` / `styles/options.css`、`content/uiOpsPanel.js` / `styles/ops-drawer.css` |
| **MVP2** | **视频页核心业务协同环** | 模块间存在双向协作（侧栏 ↔ 状态 ↔ 商业化 ↔ 检测），须摸清边界后再改 | `content/uiCommerce.js`、`content/uiDockStatus.js`、`content/ui.js`、`styles/dock-layout.css`、`styles/notes-stream.css`、`styles/theme-stationery.css`、`styles/adDetection.css`、`content/videoMonitor.js`、`content/adDetection.js`、`content/core.js` |
| **MVP3** | **高扇入核心底座与全局真源（最后收口）** | 全仓强依赖，牵一发动全身；等外围调用点全部摸清后再统一收口 | `styles/tokens.css`、`styles/icons.css`、`shared/icons.js`、`shared/stateMachine.js`、`shared/accountClient.js`、`shared/storage.js`、`shared/utils.js`、`shared/communication.js`、`services/serviceIndex.js`、`background.js`、`manifest.json`、`assets/stationery/`、`icons/` |

### 目标「搬家式整理」目录蓝图（新旧物理隔离）

- **新房子（已完成重构的新代码，0 混装）**：
  - `core/` — 工程能力层（跨页复用基础设施）：`core/bridge/`（✅ `webBindBridge.js`）、`core/storage/`、`core/bilibili/`、`core/utils/`（以及后续独立排期的 `core/telemetry/` 一方轻埋点底座）
  - `modules/` — 业务能力层（JS + CSS 内聚）：`card-marker/`（✅）、`admin-panel/`（✅）、`share-poster/`（✅）、`note-export/`（✅）、`ops-drawer/`（MVP1）、`playback-dock/`（MVP2）
  - `views/` — 独立扩展页面薄壳：`views/popup/`、`views/options/`
- **旧房子（待搬空清单，收官时归零）**：`shared/`、`services/`、`content/`、`pages/`；`styles/` 业务样式全部属地化搬走后，**最终仅保留全站公共底座 `styles/tokens.css` 与 `styles/icons.css`**。
- **跨端后续独立项（不塞入本轮前端搬家）**：
  - `core/telemetry/` 一方轻埋点底座（前后端协同，严守不采集未分析浏览历史红线）；
  - `https://indew.izumitech.com/` 官网首页落地页（按设备引导安装，承接已发出的分享海报二维码；根路由欢迎语已先行改为 `InDew API Service is running!`）。

---

## 二、按文件夹天然目录树的全量 MECE 文件与依赖地图

按编辑器资源管理器天然顺序逐目录列出全部文件，确保 **100% MECE 无遗漏**。

### 根目录（3 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `manifest.json` | 工程配置真源 | Chrome 扩展运行时 | MVP3 | 三组 `content_scripts` 注入范围；`web_accessible_resources` 仍含 4 个已删旧路径 |
| - [ ] | `background.js` | 工程能力层 | `shared/communication.js` 发消息 | MVP3 | 未加载 `adskipStorage` 时存在直接读写 `chrome.storage.local` 的回退双轨 |
| - [ ] | `changelog.md` | 文档 | 无 | — | 仅核对版本信息是否滞后 |

### `assets/`（资源目录）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `assets/stationery/` | 视觉资源 | `ui.js` 贴图变量注入、`theme-stationery.css`、`popup.css`、`options.css`、`sharePoster.js` | MVP3 | 核对是否有未引用的废弃贴图，以及哪些页面尚未接入统一变量注入 |

### `content/`（11 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `content/adDetection.js` | 业务能力层 | `core.js`、`ui.js`、`uiDockStatus.js`、`uiCommerce.js`、`uiOpsPanel.js`、`adminPanel.js` | MVP2 | `updateVideoStatus` 收口状态与 `button.dataset` 缓存；仅注释提及与 `adminPanel` 字段兼容 |
| - [x] | `content/adminPanel.js` | 1.x 遗留调试弹窗 | 仅 `uiOpsPanel.js:749` 一处调用（`adskipAdmin.showAdminPanel()`） | **MVP0** | ✅ 已迁至 `modules/admin-panel/`（空壳暂留对比） |
| - [ ] | `content/core.js` | 业务流程层 | 视频页入口脚本，无外部调用 | MVP2 | 核对启动主干是否读起来像产品步骤序列，是否混入工程细节 |
| - [x] | `content/searchPrecheck.js` | 独立业务子系统 | 无（已删旧混装入口） | **MVP0** | ✅ 已删旧混装入口，迁至 `modules/card-marker/`（已完成首个独立 MVP 模块样板） |
| - [ ] | `content/ui.js` | 业务流程 + 能力混杂 | `core.js`、`adDetection.js`、`uiCommerce.js`、`uiDockStatus.js`、`uiOpsPanel.js`、`adminPanel.js` | MVP2 | 约 2300 行，混有骨架、分栏、字幕轴、空态、贴图注入；含 Slice 7/8 预留位 |
| - [ ] | `content/uiCommerce.js` | 业务能力层 | `ui.js`、`uiDockStatus.js`、`adDetection.js` | MVP2 | `ACTION_ACCESS_RULES` 对象化门控（后续 Decision 新动作挂接位） |
| - [ ] | `content/uiDockStatus.js` | 业务能力层 | `ui.js`、`uiCommerce.js`、`adDetection.js` | MVP2 | `applySessionStatusToDock` 仍把受限写回按钮 `ACCOUNT_RESTRICTED` |
| - [x] | `content/uiExport.js` | 业务能力 / 工具 | `ui.js`、`uiDockStatus.js` | **MVP0** | ✅ 已迁至 `modules/note-export/`（空壳暂留对比） |
| - [ ] | `content/uiOpsPanel.js` | 业务能力层 | `ui.js`、`uiCommerce.js`、`uiDockStatus.js` | MVP1 | 设置抽屉交互；内部含管理员入口（调用 `adminPanel.js`）；仍用旧按钮皮肤 `adskip-btn-*` |
| - [ ] | `content/videoMonitor.js` | 业务能力层 | `adDetection.js`、`core.js`、`uiDockStatus.js` | MVP2 | 播放监控与进度条广告标记（需用真实有广告视频验证） |
| - [x] | `content/webBindBridge.js` | 工程能力层（跨端桥接） | 无（仅 `manifest.json` 注入 `/pay` `/gift` `/auth/*`） | **MVP0** | ✅ 已迁至 `core/bridge/webBindBridge.js`（空壳暂留对比） |

### `modules/card-marker/`（7 个 · ✅ 首个已完成重构的独立 MVP 模块）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [x] | `modules/card-marker/cardMarkerEngine.js` | 业务能力层 | `searchAdapter.js`、`homeAdapter.js`、`spaceAdapter.js`、`headerPopoverAdapter.js` | **MVP0** | ✅ 单一宿主挂载、多适配器并行、`rAF` 分帧 + `IntersectionObserver` 视口懒预检、防竞态防抖缓存、打通 `adskip_insight_*` 与多 P 主 BV 归一 |
| - [x] | `modules/card-marker/card-marker.css` | 模块专属样式 | 搜索页 / 首页 / 空间页 / 播放页 | **MVP0** | ✅ 100% 消费 `tokens.css`（0 裸 `#hex` / 0 裸 `z-index`）、手账纸签/印章风、`--indew-z-card-badge: 5`、原生 CSS Anchor Positioning |
| - [x] | `modules/card-marker/searchAdapter.js` | 页面适配器 | `manifest.json` 搜索页 | **MVP0** | ✅ 仅声明搜索页选择器与广告判定 |
| - [x] | `modules/card-marker/homeAdapter.js` | 页面适配器 | `manifest.json` 首页 | **MVP0** | ✅ 仅声明首页选择器与广告判定（计费域名 `cm.bilibili.com` 优先） |
| - [x] | `modules/card-marker/spaceAdapter.js` | 页面适配器 | `manifest.json` 空间/收藏夹 | **MVP0** | ✅ 过滤「已失效视频」避免无效字幕请求 |
| - [x] | `modules/card-marker/headerPopoverAdapter.js` | 全站浮层适配器 | 搜索页 / 首页 / 空间页 / 播放页 | **MVP0** | ✅ 覆盖顶栏「动态」「收藏」紧凑横条（`compact: true`），原生锚定封面内侧 |
| - [x] | `modules/card-marker/README.md` | 意图规范文档 | 无 | — | ✅ 沉淀两层选点原则、原生锚定、DOM+计算样式采集清单与 Decision 5W1H 槽位方向 |

### `icons/`（资源目录）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `icons/`（含 `icons/ui/*.webp`） | 视觉资源 | `manifest.json`、`shared/icons.js` | MVP3 | 核对与 `shared/icons.js` 映射表是否一一对应，无失效图标键 |

### `pages/`（6 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `pages/options.html` | 独立页面骨架 | `manifest.json` `options_ui`、`popup.js` | MVP1 | 5 个 Tab 入口；前 4 个 Tab 含大量内联 `style` 与 1.x 文案 |
| - [ ] | `pages/options.js` | 独立页面流程 | `options.html` | MVP1 | 前 4 个 Tab 逻辑；自定义服务器走 `chrome.storage.sync` |
| - [ ] | `pages/optionsAccount.js` | 独立页面能力 | `options.html` / `options.js` | MVP1 | 已切到 `.indew-btn` 与 `stateMachine.resolvePopupSessionCard` |
| - [ ] | `pages/popup.html` | 独立页面骨架 | `manifest.json` `action.default_popup` | MVP1 | 账号台入口与页脚说明 |
| - [ ] | `pages/popup.js` | 独立页面流程 | `popup.html` | MVP1 | 2.0 账号台逻辑，仍含内联 `style` 与旧按钮类 |
| - [ ] | `pages/sharePoster.js` | 独立业务能力 | 仅 `popup.js:1032` 一处调用（`IndewSharePoster.mount`） | **MVP0** | 单一入口叶子模块；canvas 内自管色板与字体，未走 `tokens.css` |

### `services/`（1 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `services/serviceIndex.js` | 工程/接口聚合层 | `adDetection.js`、`adminPanel.js`、`core.js` | MVP3 | 现行唯一字幕与 B 站 API 聚合入口，替代 `manifest.json` 中已删的 4 个旧声明 |

### `shared/`（6 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `shared/accountClient.js` | 业务/工程能力层 | 启动后 `Object.assign` 回挂 `window.adskipStorage` | MVP3 | 核对与 `storage.js` 的过渡双轨及会话状态副作用（切非 `active` 会清晨露快照） |
| - [ ] | `shared/communication.js` | 工程能力层 | `services/serviceIndex.js` 等 | MVP3 | 与 `background.js` 的消息协议核对 |
| - [ ] | `shared/icons.js` | 工程能力层 | 几乎所有 UI 模块 | MVP3 | 图标注册真源；评估后续 Decision 胶囊图标拓展方式 |
| - [ ] | `shared/stateMachine.js` | 业务状态真源 | `adDetection.js`、`uiDockStatus.js`、`uiCommerce.js`、`popup.js`、`optionsAccount.js` | MVP3 | 会话态 × 视频态唯一 SSOT，纯函数零 DOM/网络副作用 |
| - [ ] | `shared/storage.js` | 工程能力层 | 全仓所有页面与脚本 | MVP3 | 约 3700 行；只按业务动作/通用能力评估拆解，禁止按行数硬拆 |
| - [ ] | `shared/utils.js` | 工程能力层 | 全仓所有页面与脚本 | MVP3 | 核对是否混入特定业务规则 |

### `styles/`（10 个）

| Check | 路径 | 归属层 | 反向依赖（谁依赖它） | 档位 | 盘点要点 |
|:---:|------|--------|----------------------|:---:|----------|
| - [ ] | `styles/adDetection.css` | 业务样式 | 视频页（`manifest.json`） | MVP2 | 已迁出搜索页旧角标规则至 `modules/card-marker/card-marker.css`；残留测试按钮 `#adskip-test-status-button` 与裸 `z-index: 9999` |
| - [ ] | `styles/admin-panel.css` | 1.x 遗留样式 | 仅 `content/adminPanel.js`（另被 `theme-stationery.css` 覆写） | **MVP0** | 实测 43 处裸色；随 `adminPanel.js` 一并评估下线或收敛 |
| - [ ] | `styles/dock-layout.css` | 骨架样式 | 视频页侧栏（`ui.js`） | MVP2 | 实测 17 处裸色 |
| - [ ] | `styles/icons.css` | 工程样式 | 视频页 + 搜索页 + Popup + Options | MVP3 | 实测 14 处裸色 |
| - [ ] | `styles/notes-stream.css` | 业务样式 | 视频页笔记流（`ui.js`） | MVP2 | 实测 92 处裸色（含 Toast `#20bf6b` / `#fa8231` / `#eb3b5a`） |
| - [ ] | `styles/ops-drawer.css` | 业务样式 | 设置抽屉（`uiOpsPanel.js`） | MVP1 | 实测 51 处裸色；旧按钮类 `adskip-btn-*` |
| - [ ] | `styles/options.css` | 独立页样式 | `pages/options.html` | MVP1 | 实测 73 处裸色 |
| - [ ] | `styles/popup.css` | 独立页样式 | `pages/popup.html` | MVP1 | 实测 88 处裸色；旧按钮类 `indew-popup-primary-btn` |
| - [ ] | `styles/theme-stationery.css` | 主题皮肤覆写 | 视频页（`manifest.json`） | MVP2 | 实测 127 处裸色（全仓最高），含约 300 行针对 `admin-panel` 的覆写（L915 起） |
| - [ ] | `styles/tokens.css` | 视觉令牌真源 | 全仓所有页面 | MVP3 | 实测 86 处色值（真源自身）；已新增 `--indew-z-card-badge: 5`；待核查重复变量与 `.indew-btn` 规范 |

---

## 三、重构判定标尺（对齐 `REFACTOR_STANDARD.md`）

逐站走查与制定重构方案时，统一使用以下 4 条硬标尺：

- [ ] **三层归属清晰，禁止混层**（§一、§三）：区分业务流程层、业务能力层、工程能力层；主干不直接调 `fetch`、`chrome.storage`、Toast 等工程层，单函数不混杂 DOM + 网络 + 业务计算 + UI 提示。
- [ ] **只按两种理由拆分**（§二、§六）：仅当存在「产品说得出名字的独立业务动作」或「换完全不同业务也能用的可复用工程能力」时才拆；**严禁仅因文件太长或函数行数过多而硬拆**。
- [ ] **优先消灭第二条能跑通的路**（§九）：约束强度为「代码唯一路径 > 可执行检查（检索/单测） > 文档」；凡发现双轨实现，优先收敛为唯一路径或补可执行检查。
- [ ] **按无构建器前端的三层可挂接推进**（§八、§十）：不强行上重型组件树，聚焦「视觉令牌单一来源」「页面依赖成套」「交互骨架与访问档位对象化」。

---

## 四、第 0 站 · 可视化只读查阅指南（零污染优先）

盘点阶段**先用 Chrome DevTools 图形界面做零污染只读查阅**，不要上来就往页面写全局变量或修改存储。

### 1. 图形化查看扩展真实存储（唯一推荐入口）

- [ ] 在 B 站视频页按 `F12` → 切到 **应用程序（Application）** → 左侧展开 **存储 → 扩展存储（Extension storage）→ 未晞手书**。
- [ ] **不要看错位置**：上方「本地存储（Local Storage）`https://message.bilibili.com`」是 **B 站网页自己的存储**，不是本扩展的。
- [ ] 核对「未晞手书」下 4 个分区的预期状态：

| 分区 | 预期是否有内容 | 说明（已全仓检索核实） |
|------|:---:|------------------------|
| **本地（Local）** | **有（主存储）** | 存放 99% 扩展数据：`indew_*` 会话与晨露快照、`adskip_BV*` 广告缓存、`adskip_insight_BV*` 2.0 笔记缓存、白名单、开关、管理员授权等 |
| **同步（Sync）** | 按需 | 全仓仅 `options.js` 与 `storage.js` 用来存取「自定义服务器地址」；**未配置过自定义服务器时为空完全正常** |
| **会话（Session）** | 空 | 全仓 0 处调用，为空属预期 |
| **已托管（Managed）** | 空 | 企业策略只读区，全仓 0 处调用，为空属预期 |

### 2. 控制台上下文入口表（仅在后续需要手动验证子态时使用）

| 场景 | 打开方式 | 控制台上下文 |
|------|----------|--------------|
| 视频 / 番剧 / 列表页 | `F12` | 控制台下拉选扩展名「未晞手书」（否则看不到 `window.adskipUI`） |
| 搜索页 | `F12` | 同上；仅含 `adskipStorage` 与搜索脚本 |
| Popup | 扩展图标右键 → 审查弹出内容；或新标签打开 `chrome-extension://<扩展ID>/pages/popup.html` | 该页自身控制台 |
| Options | 打开设置页后 `F12`（支持 `#general` / `#whitelist` / `#skipintro` / `#data` / `#account`） | 该页自身控制台 |
| Service Worker | `chrome://extensions` → 未晞手书 → Service Worker | 后台控制台 |
| 收银台 / 领礼 / 登录 | `https://indew.izumitech.com/...` 或 `http://localhost:2233/...` | 页面看 `data-indew-ext-installed`；桥接逻辑在扩展上下文 |

### 3. 破坏性测试隔离策略（测异常卡时才需要）

- **首选推荐**：在 Chrome 新建一个**独立测试配置（Profile）**加载本扩展，专门测「清空/篡改令牌」的异常卡，**完全不碰主力环境**。
- **备选方案**：若确需在主力环境临时测 **MVP1 站 1-C 末尾的 3 张异常卡**，再按需展开下方折叠块做临时备份：

<details>
<summary>按需展开：仅在主力环境执行破坏性测试前使用的临时备份/恢复脚本</summary>

> **红线**：任何时候**严禁调用 `adskipStorage.logoutCurrentSession()`**，该函数会真实请求 `POST /api/auth/sessions/revoke` 吊销服务端令牌，导致本地恢复后依然失效。

备份（视频页扩展上下文）：
```js
window.__indewBackup = {
  local: await chrome.storage.local.get([
    "indew_device_id",
    "indew_sessions_by_origin",
    "indew_session_status_by_origin",
    "indew_manual_logout_by_origin",
    "indew_latest_dew_status",
    "indew_exhausted_auto_open_date",
    "adskip_enabled",
    "adskip_debug_mode",
  ]),
  sync: await chrome.storage.sync.get(null),
};
console.log(window.__indewBackup);
```

恢复：
```js
await chrome.storage.local.set(window.__indewBackup.local);
await chrome.storage.sync.set(window.__indewBackup.sync);
location.reload();
```
</details>

---

## 五、按 MVP0 → MVP3 推进的分站详细检查清单

### 【MVP0】叶子模块率先清障（爆炸半径最小）

#### 站 0-A：`content/adminPanel.js` + `styles/admin-panel.css` → ✅ 已重构为 `modules/admin-panel/`

- **状态**：已完成独立模块重构并迁入 `modules/admin-panel/`，同步清理 `styles/theme-stationery.css` 中 360 行旧管理员覆写样式。
- **架构与视觉收口**：100% 消费 `styles/tokens.css`（0 裸 `#hex` / 0 裸 `z-index`）、所有按钮复用 `.indew-btn` 统一皮肤；补充轻遮罩（支持点遮罩与 `Esc` 关闭）、统一提示条；消除内联 `style` / `onclick` 与 JSON 单引号属性截断。

- [x] 默认打开「API 诊断」页，并行拉取凭证、元数据与字幕响应，支持「重新拉取」与完整复制。
- [x] 「常规与状态」移除废弃的 URL 广告段数，补充当前页面 ID、扩展会话状态与脱敏 UID。
- [x] 「本地视频数据」按 `videoId` 合并广告段与 2.0 `adskip_insight_*` 笔记缓存，展示类型徽标、摘要与大纲完整度，支持番剧 `ep` 跳转与关联键联删。
- [x] 「无广告白名单」兼容 `ep` 跳转并补齐添加/移除反馈提示。
- [x] 修复底部「退出管理员」调用废弃 `#adskip-panel` / `createLinkGenerator` 的报错，以及「视频数据」卡片底部虚线上下留白不对称问题（改为 `8px / 8px` 对称）。
- [ ] **后续备忘（并入 MVP3 `storage.js`）**：`saveAdTimestampsForVideo` 在番剧页未拿到普通视频标题时回落写为「未知视频」，且番剧页双键（`ep828751` + `BV1eS411A7uT`）在列表里并列展示，后续可由 `storage.js` 统一传参 `videoInfo` 并收口键归一策略。
- [x] **本站拍板方向**：作为 `modules/` 第二个重构样板收官；功能保持轻维护、视觉 100% 统一。

#### 站 0-B：`content/webBindBridge.js` → ✅ 已重构迁入 `core/bridge/webBindBridge.js`

- **归属层**：工程能力层（跨端通信桥接基础设施），0 反向依赖。
- **旧文件处理**：`content/webBindBridge.js` 暂留迁移说明空壳供 IDE 对比差异。

- [x] 已迁入 `core/bridge/webBindBridge.js` 并更新 `manifest.json` 注入路径。
- [x] 已移除多余的 `adskipStorage.exchangePairingCode` 存在性兜底（`manifest.json` 保证依赖先行加载）。
- [x] 保留同源 `event.origin` 校验与 `baseUrlOverride: window.location.origin` 防跨环境错配。
- [x] **本站拍板方向**：作为 `core/` 工程能力层首个落位文件收官。

#### 站 0-C：`content/searchPrecheck.js` → ✅ 已重构为 `modules/card-marker/`

- **状态**：已完成首个独立 MVP 模块重构样板，旧混装文件 `content/searchPrecheck.js` 已删除。
- **已落地范围**：搜索页（`searchAdapter.js`）+ 首页（`homeAdapter.js`）+ 个人空间/收藏夹（`spaceAdapter.js`）+ 全站顶栏「动态/收藏」下拉浮层（`headerPopoverAdapter.js`）+ 播放页顶栏浮层挂载。
- **架构与视觉收口**：单一宿主挂载点、同页多适配器并行、`rAF` 分帧 + `IntersectionObserver` 视口懒预检、降并发礼让、防竞态内存+防抖缓存、打通 `adskip_insight_*` 与多 P 主 BV、100% 消费 `tokens.css`（0 裸 `#hex` / 0 裸 `z-index`）、原生 CSS Anchor Positioning 锚定紧凑浮层封面。

- [x] 已完成旧 `searchPrecheck.js` 拆解与 `manifest.json` 切换，通过主程审阅与实机验证。
- [x] 搜索页、首页、空间收藏夹三类互斥角标（广告 > 已读 > 无字幕）正常，滚出视口收于顶栏下。
- [x] 顶栏「动态/收藏」浮层紧凑小纸签使用原生 CSS Anchor Positioning 精准落进各自封面内侧。
- [x] 已沉淀分层架构与采集规范至 `modules/card-marker/README.md`（预留后续 Decision 5W1H 信号签槽位）。
- [ ] **遗留备忘（并入后续 MVP3 `storage.js` 收口）**：字幕缓存键 `adskip_search_subtitle_cache` 仍直写 `chrome.storage.local` 且损坏缓存 `JSON.parse` 未兜底。
- [x] **本站拍板方向**：作为新目录 `modules/` 的首个标准样板收官；后续 Decision 5W1H 卡片信号签直接按 `README.md` 槽位扩展。

#### 站 0-D：`pages/sharePoster.js` → ✅ 已重构迁入 `modules/share-poster/`

- **归属层**：业务能力层（Popup 独立业务模块，含 `sharePoster.js` + `share-poster.css`）。
- **旧文件处理**：`pages/sharePoster.js` 暂留迁移说明空壳；原 `styles/popup.css` 中 115 行分享海报样式（含重复手写下载按钮）已清理。

- [x] 二维码目标链接切换为官网 `https://indew.izumitech.com/?source=share_poster`，移除第三方 `api.counterapi.dev` 计数请求。
- [x] 提升页脚「扫码洁净观影」及右下角 `Recorded by` 署名在苇叶水彩上的墨色对比度与纸色柔光可读性。
- [x] 配套 `share-poster.css` 统一消费 `tokens.css` 令牌，下载按钮改用 `.indew-btn`，移除 `typeof chrome` / `typeof IndewSharePoster` 兜底与内联 `style.display`。
- [x] **本站拍板方向**：收官；后续配合官网 `/` 落地页与 `core/telemetry/` 一方轻埋点闭环。

#### 站 0-E：`content/uiExport.js` → ✅ 已重构迁入 `modules/note-export/`

- **归属层**：业务能力层（`noteExport.js` + `note-export.css`）。
- **旧文件处理**：`content/uiExport.js` 暂留迁移说明空壳；原 `styles/notes-stream.css` 中导出弹出菜单样式已迁出。

- [x] 修复导出菜单偏窄时左侧「复制全 / 部」标题折行 bug（`white-space: nowrap; flex-shrink: 0;` + 右侧描述 `text-align: right;`）。
- [x] 修复 Markdown 导出头来源链接兼容番剧 `ep` 剧集（`/bangumi/play/ep...`）。
- [x] 配套 `note-export.css` 统一消费 `tokens.css` 令牌（0 裸 `#hex` / 0 裸 `z-index`）；移除未使用死函数 `formatCopyPayload`。
- [x] **本站拍板方向**：MVP0 全部 5 站收官，下一步转入 MVP1（站 1-A 运维抽屉 / 站 1-B Popup / 站 1-C Options）。

---

### 【MVP1】独立页面与外围抽屉

#### 站 1-A：`content/uiOpsPanel.js` + `styles/ops-drawer.css`

- [ ] 打开设置抽屉，逐项验证：总开关、跳过百分比、白名单、本片时段、重新听译、清缓存、片头片尾。
- [ ] 确认管理员入口仅在 `adskip_admin_authorized === true` 时渲染（依赖站 0-A `adminPanel.js`）。
- [ ] 记录 `ops-drawer.css`（51 处裸色）与旧按钮类 `adskip-btn-*` 迁移到 `.indew-btn` 的清单。
- [ ] **本站拍板方向**：`__________________________`

#### 站 1-B：`pages/popup.html` + `pages/popup.js` + `styles/popup.css`

- [ ] 正常游客态：确认展示「登录 / 同步账号」按钮，晨露账本与提示文案准确。
- [ ] 正常已登录通行证态：确认不展示「登录 / 同步账号」按钮。
- [ ] 畅享中态、老友领礼横幅（无创世徽章时）。
- [ ] 绑定码面板、页脚「使用方式与计费说明」、徽章橱窗展开/收起。
- [ ] 网络错误兜底态，以及弹窗高度超约 600px 时是否出现滚动条抖动。
- [ ] 记录内联 `style="..."`、裸色（88 处）与旧按钮类 `indew-popup-primary-btn` 收敛范围。
- [ ] **本站拍板方向**：`__________________________`

#### 站 1-C：`pages/options.html` + `pages/options.js` + `pages/optionsAccount.js` + `styles/options.css`

直达 hash：`#general`、`#whitelist`、`#skipintro`、`#data`、`#account`

- [ ] `#general`：基本设置开关与 1.x 旧文案排查（「识别次数」、右上角悬浮按钮、字幕动态轴等）。
- [ ] `#whitelist`：白名单增删改启停与空态样式。
- [ ] `#skipintro`：全局与 UP 主片头/片尾设置及列表联动。
- [ ] `#data`：自定义服务器（`chrome.storage.sync` 层）、管理员登录、修正密钥、重置操作风险提示（**勿误点真实重置**）。
- [ ] `#account` 正常子态：加载中、发码、绑码、设备列表、单台吊销确认、全部退出确认、网络错误重试（**勿误点确认吊销**）。
- [ ] 记录前 4 个 Tab 的内联 `style` 与裸色（73 处）与账号 Tab `.indew-btn` 皮肤的代际差异。

**集中测试 Popup / Options 三张异常卡**（推荐在独立测试 Profile 执行；若用主力环境，先展开第 0 站临时备份）：

```js
// 1) 主动退出卡（仅改本地，不吊销服务端令牌）
await adskipStorage.clearSessionToken({ markManualLogout: true });

// 2) 失效卡（清掉 manual_logout 后写入假令牌触发接口 401，避免误建新游客）
await adskipStorage.setManualLogoutFlag(false);
await adskipStorage.saveSessionInfo({
  sessionToken: "invalid_token_for_local_review",
  uid: "review_expired_test",
});

// 3) 受限卡（清掉 manual_logout 与令牌，写入本地 restricted）
await adskipStorage.setManualLogoutFlag(false);
await adskipStorage.clearSessionToken();
await adskipStorage.setSessionStatus("restricted", "盘点：账号受限");
```

- [ ] 主动退出卡：核对 Popup 与 `#account` 标题、文案、按钮与未误建游客行为。
- [ ] 失效卡：核对 Popup 与 `#account` 401 失效卡，确认未新建垃圾游客会话。
- [ ] 受限卡：核对 Popup 与 `#account` 受限说明与隐藏游客重建入口。
- [ ] 若在主力环境测试，确认已恢复临时备份并刷新核对余额正常。
- [ ] **本站拍板方向**：`__________________________`

---

### 【MVP2】视频页核心业务协同环

#### 站 2-A：识别主链（`content/core.js`、`content/videoMonitor.js`、`content/adDetection.js`）

```js
const S = adskipStateMachine.VIDEO_STATUS;
const paint = (status, data = {}) =>
  adskipAdDetection.updateVideoStatus(status, data, "盘点强制态");

paint(S.PREPARE);
paint(S.UNDETECTED);
paint(S.DETECTING, { phase_label: "正在提取字幕…" });
paint(S.NO_SUBTITLE);
paint(S.NO_ADS);
paint(S.HAS_ADS, {
  ad_timestamps: [{ start_time: 10, end_time: 40, integration: "hard_cut" }],
  main_point: "盘点用核心结论",
  recommendation_reason: "盘点用推荐理由",
  value_score: 7.5,
  timeline: [
    { start_time: 0, end_time: 30, type: "takeaway", text: "示例要点（单条）" },
    {
      start_time: 45,
      end_time: 120,
      summary: "示例分组小标题",
      items: [
        { start_time: 45, type: "takeaway", text: "分组要点一" },
        { start_time: 80, type: "practice", text: "分组实操二" },
      ],
    },
  ],
});
paint(S.QUOTA_EXHAUSTED, {
  insufficient_dew: { dew_cost: 5, shortfall: 5, action_mode: "full" },
});
paint(S.CONTENT_BLOCKED, {
  ui_label: "受限未分析",
  user_message: "盘点用：敏感内容不可分析",
});
paint(S.ACCOUNT_RESTRICTED);
```

裁剪墙与失败空态（**时间字段名必须为 `start_time` / `end_time`**）：

```js
paint(S.HAS_ADS, {
  ad_timestamps: [{ start_time: 10, end_time: 40 }],
  main_point: "前半段可见结论",
  timeline: [{ start_time: 0, end_time: 20, type: "takeaway", text: "可见要点" }],
  truncated: true,
  timeline_total_count: 12,
  duration: 600,
});
paint(S.UNDETECTED, { failure_message: "分析未完成，请稍后重试" });
```

> 说明：`paint(S.HAS_ADS, { ad_timestamps })` 不会更新运行时 `currentAdTimestamps` 或触发进度条标记，进度条标记须用真实有广告视频验证。

- [ ] 三类真实视频验证：有字幕有广告、有字幕无广告、无字幕。
- [ ] 四种页面形态验证：普通视频页、番剧 `ep`、列表 `/list/`、多 P（`p=2` 起确认 ID 为 `BVxxx_p2`）。
- [ ] 跑完 9 种 `VIDEO_STATUS` 强制态 + `HAS_ADS` 单条/分组时间轴 + 裁剪墙 + 失败空态。
- [ ] 评估 `button.dataset` 兼任「状态机输入 + 笔记数据缓存」的承载上限，确定后续 Decision 5W1H 字段落点。
- [ ] 核对 `core.js` 主干流程是否清晰、无混层。
- [x] **番剧页专项已修（2026-12-26 实测 `ep828751` / `BV1eS411A7uT`《王泪里的建筑怎么样？》）**：
  - 已于 2026-12-26 原地修复并通过实机验证与风控复核：独立校验 `bvid`/`epid`、真实 `BV` 本地缓存回查、无软字幕 0 晨露公共库回查（遵守 `restricted`/`expired`/`manual_logout` 三态不自动发请求）及 `refreshTruncatedCacheIfUnlocked` 真实 `BV` 传参。
- [ ] **本站拍板方向**：`__________________________`

#### 站 2-B：会话态 × 侧栏四处表面 & 晨露门控（`content/uiDockStatus.js`、`content/uiCommerce.js`）

```js
// 会话四态（注意：切非 active 会自动清空晨露快照，切回 active 后需手动 setDew 或刷新）
await adskipStorage.setSessionStatus("restricted", "盘点：账号受限");
await adskipStorage.setSessionStatus("expired");
await adskipStorage.setSessionStatus("manual_logout");
await adskipStorage.setSessionStatus("active");

// 底栏三档余量
const setDew = async (snap) => {
  await adskipStorage.saveLatestDewStatus(snap);
  adskipUICommerce.setActiveDewStatusSnapshot(snap);
  adskipUICommerce.syncDewFooter(snap);
};
setDew({ total_available: 120, has_ad_skip_free: false });
setDew({ total_available: 20, has_ad_skip_free: true });
setDew({ total_available: 0, has_ad_skip_free: false });
```

重复测试「0 晨露当日自动展开一次」前清日期标记：

```js
await chrome.storage.local.remove("indew_exhausted_auto_open_date");
```

- [ ] 核对四种会话态下顶栏胶囊、外侧耳标、笔记空态、底栏微条 4 处表现一致。
- [ ] 核对底栏三档余量（120 / 20+畅享 / 0）与 0 晨露每日自动展开一次。
- [ ] 核对 `QUOTA_EXHAUSTED` 原位余额不足引导卡与两种二次确认条（重分析、转录）。
- [ ] 核对 `ACTION_ACCESS_RULES` 对象化门控（确认顺序：会话态 → 余额 → 确认 → 放行），标出 Decision 新动作挂接位。
- [ ] 评估 `applySessionStatusToDock` 写回 `ACCOUNT_RESTRICTED` 是否仍有必要保留。
- [ ] **本站拍板方向**：`__________________________`

#### 站 2-C：侧栏骨架、笔记流与皮肤（`content/ui.js`、`styles/dock-layout.css`、`styles/notes-stream.css`、`styles/theme-stationery.css`、`styles/adDetection.css`）

```js
adskipUI._internal.revealDockNowForNotes();          // 展开并切到笔记
adskipUI._internal.switchDockTab("journal");         // 记录空态（Slice 8 预留）
adskipUI._internal.applyDockCollapseDOM(true);       // 收起，查看外侧耳标
adskipUI.openOpsDrawer();
adskipUI.closeOpsDrawer();
document.getElementById("adskip-copy-menu-btn").click();
document.getElementById("adskip-pane-insight-toggle").click();
document.getElementById("adskip-pane-subtitles-toggle").click();
```

- [ ] 展开/收起切换、快捷键 `Alt+\``、右缘 hover peek、全屏隐藏。
- [ ] 记录 Tab 空态（标注为 Slice 8 预留空位）与顶栏 `decision_signals` 预留位评估（Slice 7）。
- [ ] 双栏折叠按钮与复制菜单交互。
- [ ] 用**真实有广告视频**验证播放器进度条广告标记与点击跳转。
- [ ] 核对 `adDetection.css` 中的测试按钮 `#adskip-test-status-button` 与裸 `z-index: 9999` 残留。
- [ ] 按「独立业务动作 / 可复用工程能力」梳理 `ui.js` 混杂职责（不按行数切分）。
- [ ] **本站拍板方向**：`__________________________`

---

### 【MVP3】高扇入核心底座与横切收口（全量摸清后统一动刀）

#### 站 3-A：配置、后台、聚合层与 `shared/*`

- [ ] `manifest.json`：清理 `web_accessible_resources` 中已删的 4 个 `services/*` 旧路径声明。
- [ ] `background.js`：收敛未加载 `adskipStorage` 时直接读写 `chrome.storage.local` 的双轨。
- [ ] `services/serviceIndex.js`：核对仅做接口与字幕聚合，未混入 UI 逻辑。
- [ ] `shared/storage.js` + `shared/accountClient.js`：梳理过渡回挂双轨，以及 `getVideoDataKeys()` 把 `adskip_insight_` 前缀混入的真源问题。
- [ ] `shared/stateMachine.js`：确认全仓视图判断已收口，无绕过直写。
- [ ] `shared/icons.js` / `shared/utils.js` / `shared/communication.js`：确认无混入业务私有逻辑，核对与资源目录一一对应。
- [ ] **本站拍板方向**：`__________________________`

#### 站 3-B：视觉令牌、裸色基线与按钮皮肤收敛

现行 CSS `#hex` 裸色数量实测基线：

| 样式文件 | 数量 | 备注 |
|----------|-----:|------|
| `theme-stationery.css` | 127 | 全仓最高；含约 300 行 `admin-panel` 覆写 |
| `notes-stream.css` | 92 | 含 Toast `#20bf6b` / `#fa8231` / `#eb3b5a` |
| `popup.css` | 88 | 随 Popup 2.0 收口 |
| `tokens.css` | 86 | 真源自身，核查重复/废弃变量 |
| `options.css` | 73 | 随前 4 个 Tab 翻新 |
| `ops-drawer.css` | 51 | 随抽屉按钮收口 |
| `admin-panel.css` | 43 | 随 MVP0 站 0-A 决定下线或精简 |
| `dock-layout.css` | 17 | 低成本回收 |
| `icons.css` | 14 | 随图标真源顺手回收 |
| `adDetection.css` | 5 | 低成本回收 + 清测试残留 |

- [ ] **三套按钮皮肤收敛方案**：`tokens.css` `.indew-btn` / Popup 专用 `indew-popup-primary-btn` / 侧栏与抽屉旧 `adskip-btn-*`。
- [ ] **贴图变量作用域**：明确 Popup 与 Options 是否接入统一纸纹变量注入。
- [ ] **静态资源核对**：`assets/stationery/` 与 `icons/ui/*.webp` 是否存在未引用废弃文件。
- [ ] **可执行防回退检查**（落实约束强度第 2 级）：为「禁止业务 CSS 新增非 token 裸色」「禁止业务直连 `chrome.storage`」等规则规划搜索检查或提交前脚本。
- [ ] **本站拍板方向**：`__________________________`

---

## 六、动手重构前 / 收尾前自检清单（对齐 `REFACTOR_STANDARD.md §十一`）

### 动手前

- [ ] 本次改动属于哪一档反向依赖（MVP0 ~ MVP3）？爆炸半径是否在预期内？
- [ ] 涉及的场景属于哪一档产品策略/权限？是否沉淀资产？是否允许建游客账户？（禁止默认「和现有某接口一样」）
- [ ] 要用的能力是否已经存在？归属三层里的哪一层？
- [ ] 打算新建的模块是独立业务动作还是可复用工程能力？都不是就不要拆。

### 收尾前

- [ ] 主干代码读起来像产品步骤序列，还是像管道？
- [ ] 有没有单个函数同时混杂 DOM 操作、网络请求、业务计算与 UI 提示？
- [ ] 本次新增的哪段逻辑「下一页也会用到」？如果是，不应留在业务页私有实现里。
- [ ] 有没有和现有函数 20 行以上高度重复的代码？
- [ ] **死链路自检**：新增或改名的字段、事件与 DOM `dataset`，是否已全局检索确认下游真实读取？
- [ ] 是否消灭或收口了原本存在的「第二条能跑通的路」？
