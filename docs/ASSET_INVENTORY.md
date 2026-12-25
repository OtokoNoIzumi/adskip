# 「未晞手书 · InDew」跨端设计系统资产与缺口审计报告（5 层全景版）

> **审计范围**：插件端（`chrome_plugin/bilibili-sidebar_self/`：`tokens.css`、9 个业务 CSS、`shared/icons.js`、`assets/stationery/`、`icons/`）+ 独立 Web 端（`Project_BILI_Tools/web/`：`indew-web.css`、`pay.html`、`gift.html`、`auth.html` 及镜像贴图）。  
> **活体预览台（推荐直接双击打开验收）**：[design_system_preview.html](file:///c:/Users/A/Project_adskip/docs/design_system_preview.html)（零构建、零 CDN、直连真源，支持底板切换 / 9-Slice 宽高压力滑块 / 图标三档实寸 / 7 态组件平铺墙）。  
> **配套文档**：[DESIGN_CODE.md](file:///c:/Users/A/Project_adskip/docs/DESIGN_CODE.md) · [STEP2_3_REFACTOR_ROADMAP.md](file:///c:/Users/A/Project_adskip/docs/STEP2_3_REFACTOR_ROADMAP.md)  
> **更新日期**：2026-12-25（已完成批次 A 9 枚小图标 + 批次 B 4 件微插画/托盘裁切入库，并按主 UI 5 层全景框架重构）

---

## 第 1 层｜Foundation Tokens 总账（跨端对齐审计）

> 目标：脱离具体图片后，插件端与 Web 端的纯 CSS 控件能否靠同一套原子变量自洽？

### 1.1 色彩语义（Color Tokens · 插件 `tokens.css` vs Web `indew-web.css`）

| 语义分类 | Token 名 | 插件端 `tokens.css` | Web 端 `indew-web.css` | 对齐状态 |
| :--- | :--- | :---: | :---: | :---: |
| Surface | `--indew-bg-paper` | `#fdfbf9` | `#fdfbf9` | **✅ 已拉齐**（2026-12-25） |
| Surface | `--indew-bg-outer` | `#efe7db` | `#efe7db` | **✅ 已拉齐** |
| Surface | `--indew-bg-tint` | `#fff7f9` | `#fff7f9` | ✅ 一致 |
| Surface | `--indew-border` | `#e9dfd7` | `#e9dfd7` | **✅ 已拉齐**（2026-12-25） |
| Surface | `--indew-border-strong` | `#d8c7ba` | `#d8c7ba` | ✅ 一致 |
| Surface | `--indew-border-subtle` | `rgba(92, 77, 73, 0.16)` | `rgba(92, 77, 73, 0.16)` | **✅ 已补齐** |
| Ink | `--indew-text-main` | `#38312e` | `#38312e` | ✅ 一致 |
| Ink | `--indew-text-heading` | `#5c4d49` | `#5c4d49` | ✅ 一致 |
| Ink | `--indew-text-meta` | `#7a5c63` | `#7a5c63` | ✅ 一致 |
| Ink | `--indew-text-muted` | `#847067` | `#847067` | ✅ 一致 |
| Brand | `--indew-brand` | `#fb7299` | `#fb7299` | ✅ 一致 |
| Brand | `--indew-brand-plum` | `#c95a7a` | `#c95a7a` | ✅ 一致 |
| Brand | `--indew-brand-ink` | `#b63d61` | `#b63d61` | ✅ 一致 |
| Semantic | `--indew-vermilion` | `#b8322a` | `#b8322a` | ✅ 一致 |
| Semantic | `--indew-reed` | `#7a8a74` | `#7a8a74` | ✅ 一致 |
| Semantic | `--indew-success` / `-bg` / `-border` | `#36682c` / `#f1f6ee` / `#b7d3af` | 同左 | **✅ 已补齐三元组** |
| Semantic | `--indew-warning` / `-bg` / `-border` | `#8f5c1a` / `#fbf3e4` / `#e6c690` | 同左 | **✅ 已补齐三元组** |
| Semantic | `--indew-danger` / `-bg` / `-border` | `#b23a3a` / `#fff3f2` / `#e6b4b4` | 同左 | **✅ 已补齐三元组** |
| Semantic | `--indew-info` / `-bg` / `-border` | `#155a9c` / `#eef6fd` / `#a9cdf2` | 同左 | **✅ 已补齐三元组** |
| Status | `--indew-status-*`（8 态） | 已定义 | 不适用 | **✅ 已补齐**（待接入 `adDetection.css` & `dock-layout.css`） |

**裸十六进制色值审计现状**：插件端 9 个非 token CSS 共 **420 处**裸色（`theme-stationery.css` 89、`notes-stream.css` 74、`dock-layout.css` 51、`ops-drawer.css` 51、`admin-panel.css` 43、`options.css` 41、`popup.css` 40、`adDetection.css` 17、`icons.css` 14）；Web 端 `indew-web.css` 共 **90 处**裸色。

### 1.2 基础维度对齐表（Typography / Spacing / Radius / Elevation / Z-Index / Motion）

| 维度 | 插件端现状 | Web 端现状 | 缺口结论 |
| :--- | :--- | :--- | :--- |
| **Typography（字体栈）** | `--indew-font-serif`、`--indew-font-sans`（微软雅黑优先）；但 `popup.css`/`options.css` 仍多处硬编码 | 同名但 `--indew-font-sans` 为 `-apple-system` 优先 | **⚠️ 漂移** + **❌ 缺字号/行高阶梯与 `tabular-nums` 规范令牌** |
| **Spacing（间距标尺）** | 无令牌，手写 `4/6/8/10/12/14px` | 无令牌 | **❌ 缺失**（建议在 Slice 1 补 `--indew-space-1..5`：`4/8/12/16/24px`） |
| **Radius（圆角阶梯）** | 无令牌，手写 `4/6/7/8/10/999px` | 无令牌 | **❌ 缺失**（建议补 `--indew-radius-sm/md/lg/pill`：`4/6/8/999px`） |
| **Elevation（阴影阶梯）** | 仅 `--indew-shadow-soft` | `--indew-shadow-soft` + `--indew-shadow-folio` | **⚠️ 半对齐**（缺弹窗/浮层高阶阴影） |
| **Z-Index（层叠阶梯）** | 7 阶令牌（`25 / 600 / 999 / 1000 / 1001 / 10001 / 10003`）；`adDetection.css` 仍有裸写 `1000/1001/9999` | 无令牌，裸写 `-1..4` 与弹窗层级 | **⚠️ 未全量接入**（Slice 2 清理裸写） |
| **Motion（动效节奏）** | 无令牌，零散 `0.15s/0.16s/0.18s/0.2s`；`popup.css` 有 `prefers-reduced-motion` | 无令牌 | **❌ 缺失**（建议补 `--indew-dur-fast: 140ms / base: 180ms`） |

---

## 第 2 层｜Craft & Surface（手账工艺与材质分层协议）

### 2.1 三层材质红线（防止「缝线按钮贴着扁平细线框」混搭）

| 工艺层级 | 材质载体 | 允许使用场景 | 禁止事项 |
| :--- | :--- | :--- | :--- |
| **L1 · 骨架与主 CTA** | `9-Slice` 手账纸件贴图（引用 `tokens.css` 切片令牌） | 独立视口主 CTA（`晨露补给` / `立即添置`）、弹窗核心操作钮、主卡片容器、活页页签、顶栏木刻胶囊、Popup 徽章托盘 | 严禁塞进 `≤28px` 的紧凑行内工具行；严禁在业务 CSS 裸写 `border-image-slice` 数字 |
| **L2 · 表单与行内控件** | 暖纸扁平 CSS（1px 细边框 + 令牌底色 + 无投影，参考 Web `.btn-drawer-*`） | 抽屉内小按钮、表格/列表行内操作、输入框、下拉菜单、语义小胶囊、未签核虚线签核 chip、Toast | 严禁出现无令牌的纯冷白 `#fff` / 亮蓝亮绿高饱和色块 |
| **L3 · 仪式感节点** | 透明 WebP 火漆印章、回形针、丝带、微插画、压纹水印 | 品牌篆刻章、分享按钮火漆、主推卡片装饰、空态/断连/受限/余额不足情绪锚点、明信片背景 | 严禁遮挡正文文字；深色宿主底须检验边缘光晕 |

### 2.2 全量 9-Slice 素材参数与跨端工艺规范表（16 件，实测像素尺寸）

| 预览 | 文件名 | 实测源尺寸 | 当前 `border-image-slice` | 令牌状态 | 建议最小安全尺寸 | 使用端 |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/btn_export_bar.webp" width="96" /> | `btn_export_bar.webp` | `512×70` | `14 18 14 18 fill` | **Deprecated**（由纯 CSS `.indew-btn--primary` 替代） | 过渡兼容 | Dock / Popup / Options / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/btn_secondary_9slice.webp" width="84" /> | `btn_secondary_9slice.webp` | `320×139` | `24 26 36 26 fill` | **Deprecated**（由纯 CSS `.indew-btn--secondary` 替代） | 过渡兼容 | Dock / Popup / Options / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/btn_danger_9slice.webp" width="84" /> | `btn_danger_9slice.webp` | `320×138` | `24 26 36 26 fill` | **Deprecated**（由纯 CSS `.indew-btn--danger` 替代） | 过渡兼容 | Dock / Options / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/wood_capsule_9slice.webp" width="84" /> | `wood_capsule_9slice.webp` | `360×130` | `24 76 24 76 fill` | ✅ `--indew-slice-wood-capsule` | `64×26px` | Dock / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/card_torn_paper.webp" width="84" /> | `card_torn_paper.webp` | `512×153` | `18 20 20 18 fill` | ✅ `--indew-slice-torn-paper` | `120×56px` | Dock / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/card_timeline_note.webp" width="84" /> | `card_timeline_note.webp` | `512×207` | 借用 `18 20 20 18 fill` | ⚠️ 借用 torn-paper 令牌 | `140×60px` | Dock |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/options_card_9slice.webp" width="60" /> | `options_card_9slice.webp` | `480×483` | `66 66 66 66 fill` | ✅ `--indew-slice-options-card` | `140×100px` | Web（插件端**孤儿未引用**） |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/options_note_yellow.webp" width="60" /> | `options_note_yellow.webp` | `420×417` | 借用 `--indew-slice-options-card` | ⚠️ 借用 options-card 令牌 | `140×90px` | Options |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/popup_member_card.webp" width="76" /> | `popup_member_card.webp` | `480×326` | `32 34 32 34 fill` | ✅ `--indew-slice-member-card` | `160×100px` | Popup / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/popup_tip_tape.webp" width="84" /> | `popup_tip_tape.webp` | `480×190` | `38 42 36 42 fill` | ✅ `--indew-slice-tip-tape` | `140×46px` | Popup / Web |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/badge_showcase_tray.webp" width="88" /> | `badge_showcase_tray.webp` **已弃用/待归档** | `480×266` | `36 42 36 42 fill` | ✅ `--indew-slice-badge-tray`（Popup 改用纯 CSS 可折叠方格橱窗，不再引用） | `180×72px` | 无引用（待归档） |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/popup_qr_frame.webp" width="52" /> | `popup_qr_frame.webp` | `360×402` | `72 68 92 68 fill` | ✅ `--indew-slice-qr-frame` | `140×156px` | Web `/pay`（插件端遗留） |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/tab_active.webp" width="84" /> | `tab_active.webp` | `320×52` | `14 18 2 18 fill` | ✅ `--indew-slice-tab` | `68×30px` | Dock |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/tab_inactive.webp" width="84" /> | `tab_inactive.webp` | `320×51` | `14 18 2 18 fill` | ✅ `--indew-slice-tab` | `68×30px` | Dock |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/dock_stale_flag.webp" width="84" /> | `dock_stale_flag.webp` | `320×118` | `16 48 16 24 fill` | ✅ `--indew-slice-stale-flag` | `86×24px` | Dock |
| <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/dock_ad_note_tag.webp" width="76" /> | `dock_ad_note_tag.webp` | `260×148` | `24 32 24 32 fill` | ✅ `--indew-slice-ad-note-tag` | `64×24px` | Dock |

---

## 第 3 层｜Component × 7-State 完整覆盖矩阵

图例：`✅` 已有清晰定义 ｜ `⚠️` 两端不一致或仅部分页面有 ｜ `❌` 缺失待补

| 组件（层级） | Default | Hover | Active / Pressed | Focus-Visible | Disabled | Loading | Error | 备注 / 关键缺陷 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Primary Button**（L1 9-Slice） | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ❌ | N/A | 侧栏裁剪墙仍用扁平裸色块，未统一到 9-Slice；`options.css` 缺 focus-visible |
| **Secondary Button**（L1 9-Slice） | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ❌ | N/A | 插件与 Web `border-image-repeat`（`round` vs `stretch`）混用 |
| **Danger Button**（L1 9-Slice） | ✅ | ✅ | ⚠️ | ⚠️ | ⚠️ | ❌ | N/A | 缺乏统一提交中禁用/旋转态 |
| **Flat / Drawer Inline Button**（L2 CSS） | ⚠️ | ⚠️ | ❌ | ⚠️ | ⚠️ | ❌ | N/A | 仅 Web 有 `.btn-drawer-*` 标准；插件侧栏 `.indew-wall-btn` 与 `.indew-mini-btn` 各自为政 |
| **Icon Button**（L2 CSS） | ✅ | ✅ | ❌ | ❌ | ❌ | N/A | N/A | Dock 顶栏图标钮缺 focus-visible 与 disabled |
| **Text Link** | ⚠️ | ⚠️ | ❌ | ⚠️ | N/A | N/A | N/A | Web 统一下划线淡梅粉；插件端零散 |
| **Text Input**（L2 CSS） | ⚠️ | ❌ | N/A | ⚠️ | ❌ | N/A | ⚠️ | 仅 Web 有 `.is-invalid` 错误态；插件 `options.css` / `popup.css` 缺 Error 与 Disabled |
| **Switch**（贴图/CSS） | ✅ | ❌ | ❌ | ❌ | ❌ | N/A | N/A | 使用 `switch_on/off.webp`；缺键盘焦点与禁用灰化态 |
| **Slider**（木尺贴图） | ✅ | ❌ | ❌ | ❌ | ❌ | N/A | N/A | 缺 `Dragging`（Active）高亮与 `Disabled` 态 |
| **Tabs**（Dock / Options / Web） | ⚠️ | ⚠️ | ✅ | ⚠️ | ❌ | N/A | N/A | 三端各自一套皮（书签签 / 活页签 / 胶囊导航），合理差异但缺统一 focus-visible |
| **Card**（普通 / 撕边 / 高亮） | ✅ | ⚠️ | N/A | N/A | N/A | ❌ | ⚠️ | 缺统一异常态卡 `.indew-session-card`（Slice 1 补） |
| **Badge / Tag / Stamp** | ⚠️ | ⚠️ | N/A | N/A | N/A | N/A | ❌ | 顶栏胶囊与耳标缺 `.account-restricted`；4 套预警胶囊各写裸色 |
| **Calib Chip（本人签核）** | ❌ | ❌ | ❌ | ❌ | N/A | N/A | N/A | 待新增 `.indew-calib-chip`（虚线未签核 ↔ 实心已签核） |
| **Modal / Inline Confirm** | ⚠️ | N/A | N/A | ⚠️ | N/A | ❌ | ⚠️ | Web 为完整弹窗；插件侧栏已做 `.indew-inline-confirm`，缺统一确认禁用防连点态 |
| **Popover / Hover Tooltip** | ✅ | N/A | N/A | ❌ | N/A | N/A | N/A | Dock `.adskip-hover-tip` 用冷黑底，仅支持 hover 不支持键盘 focus |
| **Toast（四态反馈）** | ⚠️ | N/A | N/A | N/A | N/A | N/A | ⚠️ | **严重割裂**：插件 `.adskip-floating-toast` 用刺眼亮绿/亮橙/亮红（`#20bf6b/#fa8231/#eb3b5a`）且 Web 无统一 Toast |
| **Drawer / Accordion** | ✅ | ⚠️ | N/A | ⚠️ | N/A | N/A | N/A | Options/Web `details` 样式各自维护 |
| **Skeleton / Loading** | ❌ | N/A | N/A | N/A | N/A | ❌ | N/A | 全端均无骨架屏，仅靠纯文本「正在读取…」过渡 |

---

## 第 4 层｜Iconography & Illustration（图形、图标与状态插画语义体系）

### 4.1 成就徽章、账号设备与核心品牌符号（`24–32px` 展示位 · 含本次新增）

| 预览 | Key | 文件名 | 状态 | 用途与使用端 |
| :---: | :--- | :--- | :---: | :--- |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_badge_founder.webp" width="36" /> | `badge_founder` | `matte_badge_founder.webp` | **Active (NEW)** | Popup 徽章橱窗：创世手书人（替代昵称旁重复「创世老友」胶囊） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_badge_regular.webp" width="36" /> | `badge_regular` | `matte_badge_regular.webp` | **Active (NEW)** | Popup 徽章橱窗：手书常客（近 30 天活跃 10 天） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_badge_ad_hunter.webp" width="36" /> | `badge_ad_hunter` | `matte_badge_ad_hunter.webp` | **Active (NEW)** | Popup 徽章橱窗：避坑达人（累计跳广 180 分钟） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_dew_drop.webp" width="36" /> | `dew_drop` | `matte_dew_drop.webp` | **Active (NEW)** | 全端「晨露」主符号（余额格 / 底栏微条 / 扣点按钮） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_cheers_cup.webp" width="36" /> | `cheers_cup` | `matte_cheers_cup.webp` | **Active (NEW)** | 侧栏「干杯 · 同好已记，免费直达」 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_account_device.webp" width="36" /> | `account_device` | `matte_account_device.webp` | **Active (NEW)** | Options「账号与设备」Tab / Popup 下沉入口链 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/family_aidiet.webp" width="36" /> | `family_aidiet` | `family_aidiet.webp` | Active | 食间手书（InMeal）家族生态卡片标 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_vip_crown.webp" width="36" /> | `vip_crown` | `matte_vip_crown.webp` | Active | 权益 / 畅享皇冠 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_achievement_gift.webp" width="36" /> | `achievement_gift` | `matte_achievement_gift.webp` | Active | 老友领礼横幅 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_quota_jar.webp" width="36" /> | `quota_jar` | `matte_quota_jar.webp` | Active | 额度罐（旧名保留备用） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_quota_analyze.webp" width="36" /> | `quota_analyze` | `matte_quota_analyze.webp` | Active | 分析放大镜（旧名保留备用） |

### 4.2 预警体检、手书双意象与 UP 本地记忆（`16–20px` 行内微标）

| 预览 | Key | 文件名 | 状态 | 语义与使用端 |
| :---: | :--- | :--- | :---: | :--- |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_signal_hype.webp" width="32" /> | `signal_hype` | `matte_signal_hype.webp` | **Active (NEW)** | 顶栏 `2+1` 胶囊 / 二阶体检：`hype_level` 高夸张度预警 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_signal_mismatch.webp" width="32" /> | `signal_mismatch` | `matte_signal_mismatch.webp` | **Active (NEW)** | 顶栏 `2+1` 胶囊 / 二阶体检：`reupload_mismatch` 搬运错位 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_calib_stamp.webp" width="32" /> | `calib_stamp` | `matte_calib_stamp.webp` | **Active (NEW)** | §3 本地沉淀「本人签核」印记（虚线/实心双态共用） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_stale_news.webp" width="32" /> | `stale_news` | `matte_stale_news.webp` | Active | 冷饭 / 旧闻预警 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_alert_pitfall.webp" width="32" /> | `alert_pitfall` | `matte_alert_pitfall.webp` | Active | 避坑警示 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_info.webp" width="32" /> | `info` | `matte_info.webp` | Active | 常规提示 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_check.webp" width="32" /> | `check` | `matte_check.webp` | Active | 完成 / 启用 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_insight_idea.webp" width="32" /> | `insight_idea` | `matte_insight_idea.webp` | Active | 观点书签（`takeaway`） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_practice_plane.webp" width="32" /> | `insight_practice` | `matte_practice_plane.webp` | Active | 行动纸飞机（`practice`） |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_up_preferred.webp" width="32" /> | `up_preferred` | `matte_up_preferred.webp` | Active | UP 记忆：优选 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_up_watch.webp" width="32" /> | `up_watch` | `matte_up_watch.webp` | Active | UP 记忆：观察 |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_up_muted.webp" width="32" /> | `up_muted` | `matte_up_muted.webp` | Active | UP 记忆：避坑/降权 |

### 4.3 常规工具、导航与导出图标（`16–20px` · 19 件 WebP）

| 预览 | Key | 预览 | Key | 预览 | Key | 预览 | Key |
| :---: | :--- | :---: | :--- | :---: | :--- | :---: | :--- |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_ad_skip.webp" width="28" /> | `ad_skip` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_mic.webp" width="28" /> | `mic` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_wrench.webp" width="28" /> | `wrench` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_settings.webp" width="28" /> | `settings` |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_refresh.webp" width="28" /> | `refresh` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_trash.webp" width="28" /> | `trash` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_tab_notes.webp" width="28" /> | `tab_notes` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_subtitles.webp" width="28" /> | `tab_subtitles` |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_tab_journal.webp" width="28" /> | `tab_journal` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_comment_bubble.webp" width="28" /> | `comment_bubble` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_copy.webp" width="28" /> | `copy` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_pause.webp" width="28" /> | `pause` |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_whitelist.webp" width="28" /> | `dot_whitelist` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_restore.webp" width="28" /> | `restore` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_close.webp" width="28" /> | `close` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_key.webp" width="28" /> | `key` |
| <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_unlock.webp" width="28" /> | `unlock` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_server.webp" width="28" /> | `server` | <img src="../chrome_plugin/bilibili-sidebar_self/icons/ui/matte_export_md.webp" width="28" /> | `export_md` | | |

- **内联矢量图标（10 件，详见 [design_system_preview.html](file:///c:/Users/A/Project_adskip/docs/design_system_preview.html) 实时渲染）**：
  - `duotone`：`eye`、`link`、`error`
  - 实心胶囊纯白线性 SVG：`btn_skip`、`btn_check`、`btn_hourglass`、`btn_question`、`btn_ban`
  - 页脚品牌实心 SVG：`brand_bilibili`、`brand_github`
- **扩展主图标（拟人主角）**：`icons/icon16.png`、`icon32.png`、`icon48.png`、`icon128.png`（源件归档于 `reference_do_not_use_directly/izumi_brand_exports/`）。

### 4.4 状态微插画与装饰印章闭环表（`64–120px+`）

| 状态场景 | 预览 | 文件名（实测尺寸） | 覆盖状态 | 备注 |
| :--- | :---: | :--- | :---: | :--- |
| **Loading / 分析准备中** | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_analyzing.webp" width="64" /> | `illus_analyzing.webp`（`240×242`） | ✅ 已覆盖 | 侧栏等待分析 |
| **Empty / 记录空态** | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_journal_empty.webp" width="64" /> | `illus_journal_empty.webp`（`240×248`） | ✅ 已覆盖 | 侧栏「记录」Tab 空态 |
| **Disconnected / 断连或已退出** | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_session_disconnected.webp" width="64" /> | `illus_session_disconnected.webp`（`240×211`）**NEW** | ✅ 已入库 | Slice 6 接入 Popup/侧栏异常卡 |
| **Restricted / 账号受限** | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_account_restricted.webp" width="64" /> | `illus_account_restricted.webp`（`240×224`）**NEW** | ✅ 已入库 | Slice 6 接入受限态卡 |
| **Dew-Empty / 余额不足** | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_dew_empty.webp" width="56" /> | `illus_dew_empty.webp`（`203×240`）**NEW** | ✅ 已入库 | Slice 5/6 接入余额不足引导卡 |
| **Error / 服务开小差** | — | — | **⚠️ 缺口** | 暂复用 `illus_session_disconnected.webp` 或纯文本，非阻塞 |
| **Success / 支付成功回执** | — | Web 用纯净 SVG 对勾 | **✅ 轻量覆盖** | `/pay` 已封板，可维持克制 |

**L3 装饰印章 / 水印 / 基础纹理与控件贴图（共 16 件）**：
- 基底与纹理：`paper_tile.webp`（`512×512`）、`spine_edge.webp`（`32×512`）、`watermark_reed_dew.webp`（`220×384`）、`poster_reed_dew.webp`（`720×839`，257 KB 分享海报底图）
- 控件与高亮：`switch_on.webp`（`96×52`）、`switch_off.webp`（`96×52`）、`slider_track.webp`（`420×113`）、`slider_thumb.webp`（`64×64`）、`highlight_current_row.webp`（`512×45`）、`brush_highlight_sakura.webp`（`360×94`）、`options_tab_active.webp`（`320×118`）、`options_tab_inactive.webp`（`320×118`）
- 印章与装饰：`deco_seal_indew.webp`（`96×97`）、`deco_wax_envelope.webp`（`128×130`）、`deco_paperclip.webp`（`48×82`）、`deco_ribbon.webp`（`72×248`）、`stamp_ad_vermilion.webp`（`128×89`）、`dock_score_ribbon.webp`（`160×127`）

> **深色宿主模式（B 站 `#18191C`）验收**：请打开 [design_system_preview.html](file:///c:/Users/A/Project_adskip/docs/design_system_preview.html) 切换顶部「B 站深色底」按钮，重点检查 `btn_export_bar.webp`（四角不透明米色）与 3 张新微插画在暗底上的边缘微光表现。

---

## 第 5 层｜跨端缺口清单（Gap List）与死资产/孤儿资产清理表

### 5.1 系统缺口（按 P0 / P1 / P2 排序）

| 优先级 | 缺口项 | 为什么是缺口 | 推荐补法 | 对应切片 |
| :---: | :--- | :--- | :--- | :---: |
| **P0** | 双端 Foundation Token 拉齐与纯 CSS `.indew-btn` 底座（`tokens.css` & `indew-web.css`） | 已于 2026-12-25 在 `:root` 与 `.indew-btn` **落地**；待插件 420 / Web 90 处裸色及业务按钮逐页替换 | 按 Slice 1–2 逐步收口 | Slice 1–2 |
| **P0** | 缺失 `--indew-border-subtle`、`--indew-status-*`、`--indew-info-*`、`.account-restricted` 样式，搜索页漏载 `tokens.css` | 受限态胶囊/耳标静默回退粉/蓝底；搜索页无法复用令牌 | 纯 CSS + `manifest.json` 补载 | Slice 1 |
| **P0** | 按钮/Toast/胶囊材质混搭（侧栏裁剪墙扁平裸色 vs Popup 9-Slice；Toast 刺眼荧光绿橙红） | 违背 60-30-10 与三层材质红线 | 纯 CSS 抽 `.indew-btn-*`、`.indew-pill`、暖纸 Toast 四态 | Slice 1–2 |
| **P0** | 关键交互态缺失（`options.css` 仅 1 处状态伪类；Input 缺 Error/Disabled；Switch/Slider 缺 Disabled；全端缺 `:focus-visible` 统一规范） | 键盘无障碍与表单校验体验不完整 | 纯 CSS 补齐 7 态规则 | Slice 1–2 |
| **P1** | 4 处裸写 `border-image-slice` + 2 处借用错配 + `badge_showcase_tray` 待入令牌 | 维护易误改变形 | 纯 CSS 入 `tokens.css` + 同步 `DESIGN_CODE.md` | Slice 1 |
| **P1** | 缺 Spacing / Radius / Typography 阶梯 / Motion 令牌与 Skeleton 加载态 | 列表与 Popup 加载仅文字易抖动 | 纯 CSS 补原子令牌 + 暖纸微闪 Skeleton | Slice 1 / 6 |
| **P1** | 缺 `.indew-session-card`（异常会话卡）与 `.indew-calib-chip`（虚线/实心签核控件） | Popup/侧栏异常态与 §3 本地沉淀无统一载体 | 纯 CSS + 接入刚入库的新插画/印章 | Slice 1 / 6 / 8 |
| **P2** | 通用「网络异常/服务开小差」专属插画 | 非阻塞，可先复用 `illus_session_disconnected.webp` | 视主 UI 审阅反馈决定是否补图 | 后续可选 |

### 5.2 孤儿 / 遗留 / 镜像资产卫生表

| 资产 | 预览 | 所在端 | 状态标签 | 说明与处理建议 |
| :--- | :---: | :--- | :---: | :--- |
| `deco_wax_sakura.webp`（`96×94`） | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/deco_wax_sakura.webp" width="40" /> | 插件 + Web | **Orphan** | 0 处 CSS 引用；可评估用于徽章/空态点缀或保留备用 |
| `popup_stamp_frame.webp`（`280×237`） | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/popup_stamp_frame.webp" width="48" /> | 仅插件 | **Orphan** | 0 处 CSS 引用；待确认是否复用或清理 |
| `dock_ad_stamp.webp`（`120×134`） | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/dock_ad_stamp.webp" width="40" /> | 仅插件 | **Deprecated?** | 需核查是否已被 `stamp_ad_vermilion.webp` 完全替代 |
| `popup_qr_frame.webp`（`360×402`） | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/popup_qr_frame.webp" width="40" /> | 插件（遗留）+ Web `/pay`（Active） | **Deprecated (插件)** | 插件 Popup 已移除赞赏区，清理 `popup.css` 死样式后仅保留 Web 端用途 |
| `options_card_9slice.webp`（`480×483`） | <img src="../chrome_plugin/bilibili-sidebar_self/assets/stationery/options_card_9slice.webp" width="44" /> | 插件（Orphan）+ Web（Active） | **跨端错配** | Web 端主力卡片，插件端未直接引用 |
| Web `assets/stationery/` 镜像包（18 件） | — | `Project_BILI_Tools/web/` | **Mirrored** | 与插件端同名物理拷贝，后续每次替换原图须**双端同步更新** |

---

## 附录｜AI 资产双轨生产规范与历史 Prompt 归档

> 后续如需补图，**严禁新开空对话裸生图**，请回到以下两个对应对话串延续画风：

### 批次 A（[x] 已于 2026-12-25 生成并切图入库）
- **平台与对话串**：Google AI Studio → Images（`Nano Banana 3` / `2K` / `Transparent` / Thinking `Medium`）→ **`Stationery UI Icon Prompt Generation`**
- **原图归档**：`C:\Users\A\Project_adskip\reference_do_not_use_directly\Generated Image December 25, 2026 - 2_06PM.png`（`2048×2048 RGBA`）
- **9 件产物**：`matte_badge_founder / regular / ad_hunter`、`matte_account_device`、`matte_dew_drop`、`matte_cheers_cup`、`matte_signal_hype / mismatch`、`matte_calib_stamp`（均归一化 `128×128` 透明 WebP）。

```text
A clean 3×3 grid of 9 flat matte Japanese stationery hand-drawn UI icons on a pure transparent background (RGBA alpha=0), no grid lines, no labels, no frames, generously padded in each equal cell.
Style: warm cocoa outline (#5C4D49), matte colored pencil and dry gouache fill, soft warm paper aesthetic matching the previous 3×3 Japanese bullet journal icon sheet in this thread. Strictly NO glossy, NO specular highlight, NO 3D bevel, NO candy shine, NO dark muddy watercolor bloom.

9 Icons Layout (3 rows x 3 columns, left to right):
• Row 1, Col 1 (Founder Badge / 创世手书人): A delicate hand-drawn wax-seal ribbon medallion in antique honey-gold (#D6A456) and soft sakura-pink (#E7A1B3) with a tiny minimal reed leaf embossed inside, warm cocoa outline.
• Row 1, Col 2 (Regular Reader Badge / 手书常客): A charming hand-drawn mini open journal booklet sticker with cream paper pages (#FAF3E8), a sage-green ribbon bookmark (#7BB062), and a tiny warm-amber star corner dot, warm cocoa outline.
• Row 1, Col 3 (Ad Hunter Badge / 避坑达人): A cute hand-drawn circular shield stamp in botanical sage-green (#7BB062) with a crisp cream-white fast-forward skip symbol inside and a tiny warm brass pin edge, warm cocoa outline.
• Row 2, Col 1 (Account & Devices / 账号与设备): A minimal hand-drawn overlapping laptop and pocket card badge in warm stone-beige (#D8CFC4) with a tiny sakura-pink user dot (#F48BA9) on the front card, warm cocoa outline.
• Row 2, Col 2 (Morning Dew / 晨露): A single serene hand-drawn morning dew droplet resting beside a tiny curved sage-green reed leaf tip (#7BB062), droplet tinted pale misty ice-blue (#CFE5EC) with a soft cream dry-brush rim, warm cocoa outline.
• Row 2, Col 3 (Cheers Cup / 干杯): Two cozy tiny hand-drawn ceramic teacups/tumblers lightly clinking together in warm cream (#FAF3E8) with soft sakura-pink bands (#F48BA9) and two subtle cocoa toast spark dashes above, warm cocoa outline.
• Row 3, Col 1 (Hype Warning / 高夸张度): A compact hand-drawn megaphone/speech burst sticker in muted warm amber (#E8B35E) with two short slanted coral-rose sound lines (#E07A7A), warm cocoa outline.
• Row 3, Col 2 (Mismatch / 搬运错位): Two slightly offset hand-drawn overlapping photo/frame slips—one warm stone-beige (#D8CFC4), one muted coral-rose (#E07A7A)—with two subtle curved swap arrows between them, warm cocoa outline.
• Row 3, Col 3 (Personal Calibration Stamp / 本人签核): A neat hand-drawn square wooden chop stamp in muted vermilion-rose (#C96B77) tilted slightly, leaving a tiny clean inner checkmark impression, warm cocoa outline.
```

### 批次 B（[x] 已于 2026-12-25 生成并切图入库）
- **平台与对话串**：Gemini 网页版（`Neon High`）→ **`这是一个叫未晞手书的bilibili视频分析浏...`**
- **原图归档**：`C:\Users\A\Project_adskip\reference_do_not_use_directly\Gemini_Generated_Image_4b85b35cb587aa84.png`（`2048×2048 RGBA`）
- **4 件产物**：`illus_session_disconnected.webp`（`240×211`）、`illus_account_restricted.webp`（`240×224`）、`illus_dew_empty.webp`（`203×240`）、`badge_showcase_tray.webp`（`480×266`）。

```text
请延续本对话前面「晨露手账」那组和风手账微插画的完全一致画风（温润哑光彩铅/水粉、低饱和暖米纸/梅粉/灰青/茶墨配色、柔和手绘边缘、无刺眼高光塑料感），生成一张 2×2 四格排版、纯透明背景（无背景底色、无网格线、无文字、每件居中留 ≥15% 透明边距）的独立素材图：

1. **左上格（断连 / 已退出态微插画）**：一封轻轻解开丝带的米白和纸信笺与一枚松开停靠在一旁的黄铜小回形针、半截浅樱粉丝带书签，传达「暂时断开连接、随时可以重新系好」的安静温和感，不要出现红色警告叉号或报错情绪。
2. **右上格（账号受限态克制微插画）**：一本合拢并用一枚低饱和复古灰褐/黯梅色火漆印轻轻封住的小手账本，旁放一支平放未启用的淡竹钢笔，氛围克制、中性、有礼貌，不刺眼不恐怖。
3. **左下格（晨露余量不足温和微插画）**：一只清透哑光的玻璃小晨露瓶（瓶身贴空白无字米纸小标签），瓶底仅剩一两滴浅灰青小露珠，旁边一枝微微低垂的嫩苇叶，给人温柔提醒「随时可以再添置一点」的治愈感。
4. **右下格（徽章陈列托盘 · 空白无字 9-Slice 底衬）**：一块完全空白无字的横长条浅暖杏米色和纸书签插袋/浅压纹缝线陈列托盘底板（四周保留细腻针脚虚线与轻微自然纸边阴影，中间大面积纯洁留白），方便前端九宫格拉伸后横向排布多枚手账徽章图标。
```

---

## 附录 B｜新素材裁切、入库与验收标准链路（替代原 `ui_redesign_handoff/`）

> 后续只要再补小图标、微插画或 9-Slice 纸件，统一按本附录 4 步执行，不再把几十 MB 原图与临时脚本长期堆在 `docs/` 里。

### 1. 生图与源图要求
- **尺寸与背景**：`2048×2048 RGBA` 原生透明网格图（3×3 九宫格或 2×2 四宫格），无网格线、无文字标签、每格居中留 ≥15% 透明边距。
- **风格延续**：新图尽量在「批次 A / 批次 B」对应对话串继续生成，保证暖茶墨描边与低饱和哑光水粉色温一致。
- **按钮禁令**：普通交互按钮一律走 `tokens.css` 的纯 CSS 和纸按钮（`.indew-btn`），**不再**新增 9-Slice 按钮贴图；只有低频特色铭牌、撕边纸卡、火漆印章与微插画保留 WebP 贴图。

### 2. 三类产物输出规格

| 产物类别 | 目标目录与命名 | 规格与压缩 | 透明度噪点阈值 |
| :--- | :--- | :--- | :---: |
| **哑光小图标** | `chrome_plugin/bilibili-sidebar_self/icons/ui/matte_<key>.webp` | 等比缩至 `108×108` 内盒，居中贴于 **`128×128` 透明画布**（约 8% 边距），WebP `quality=92, method=6` | `alpha <= 8` 清零 |
| **状态微插画** | `chrome_plugin/bilibili-sidebar_self/assets/stationery/illus_<key>.webp` | 最大边等比缩至 **`240px`**（含四周 **`4px` 透明边距**），WebP `quality=90, method=6` | `alpha <= 12` 清零 |
| **9-Slice 容器纸件** | `chrome_plugin/bilibili-sidebar_self/assets/stationery/<name>.webp` | 宽度等比缩至 **`480px`**，**不额外留白**（边缘紧贴），WebP `quality=90, method=6` | `alpha <= 12` 清零 |

### 3. 可复用裁切脚本模板（仅限本机 `WorkSpace` 环境执行）
- **唯一指定解释器**：`C:\Users\A\anaconda3\envs\WorkSpace\python.exe`（依赖 `Pillow`）。
- 将下方模板保存到临时目录（如 `scratch/crop_batch.py`），按需改 `ICON_SRC`、`icon_map` / `illus_map` 后运行；跑完后可把临时原图移出仓库或手动删除：

```python
import os
from PIL import Image

BASE_DIR = r"C:\Users\A\Project_adskip"
ICON_OUT_DIR = os.path.join(BASE_DIR, r"chrome_plugin\bilibili-sidebar_self\icons\ui")
STATIONERY_OUT_DIR = os.path.join(BASE_DIR, r"chrome_plugin\bilibili-sidebar_self\assets\stationery")


def strip_alpha_noise(img: Image.Image, threshold: int) -> Image.Image:
    """清除极弱透明噪点，确保包围盒紧贴真实主体。"""
    rgba = img.convert("RGBA")
    r, g, b, a = rgba.split()
    return Image.merge("RGBA", (r, g, b, a.point(lambda p: 0 if p <= threshold else p)))


def crop_grid_cell(sheet: Image.Image, rows: int, cols: int, row: int, col: int, alpha_threshold: int) -> Image.Image:
    w, h = sheet.size
    cell = sheet.crop((round(col * w / cols), round(row * h / rows), round((col + 1) * w / cols), round((row + 1) * h / rows)))
    cleaned = strip_alpha_noise(cell, alpha_threshold)
    bbox = cleaned.getbbox()
    if bbox is None:
        raise ValueError(f"网格 ({row}, {col}) 裁剪后为空")
    return cleaned.crop(bbox)


def save_icon_128(cropped: Image.Image, out_path: str) -> tuple[tuple[int, int], int]:
    cw, ch = cropped.size
    scale = min(108 / cw, 108 / ch)
    nw, nh = max(1, round(cw * scale)), max(1, round(ch * scale))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    canvas.paste(resized, ((128 - nw) // 2, (128 - nh) // 2), resized)
    canvas.save(out_path, format="WEBP", quality=92, method=6)
    return canvas.size, os.path.getsize(out_path)


def save_illustration(cropped: Image.Image, out_path: str, max_edge: int = 240, pad: int = 4) -> tuple[tuple[int, int], int]:
    cw, ch = cropped.size
    scale = min((max_edge - pad * 2) / cw, (max_edge - pad * 2) / ch)
    nw, nh = max(1, round(cw * scale)), max(1, round(ch * scale))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (nw + pad * 2, nh + pad * 2), (0, 0, 0, 0))
    canvas.paste(resized, (pad, pad), resized)
    canvas.save(out_path, format="WEBP", quality=90, method=6)
    return canvas.size, os.path.getsize(out_path)


def save_9slice_tray(cropped: Image.Image, out_path: str, target_width: int = 480) -> tuple[tuple[int, int], int]:
    cw, ch = cropped.size
    resized = cropped.resize((target_width, max(1, round(ch * target_width / cw))), Image.Resampling.LANCZOS)
    resized.save(out_path, format="WEBP", quality=90, method=6)
    return resized.size, os.path.getsize(out_path)
```

### 4. 入库后 4 步验收清单
1. **注册真源**：
   - 小图标 → 写入 `chrome_plugin/bilibili-sidebar_self/shared/icons.js` 并递增 `ICON_VERSION`（如 `v=20261226_matte7`），用 `node --check shared/icons.js` 校验语法；
   - 9-Slice 纸件 → 在 `styles/tokens.css`（及 Web 端 `web/indew-web.css` 若共用）新增 `--indew-slice-<name>` 令牌，业务 CSS **禁止裸写切片数字**。
2. **活体预览台验收**：浏览器直接打开 `docs/design_system_preview.html`，逐项切换 **和纸底 / 纯白底 / B 站深色底 `#18191C` / 透明棋盘格**，肉眼排查白边、灰晕、描边粗细漂移与 9-Slice 极端宽高拉伸畸变。
3. **总账同步**：更新本文件 [ASSET_INVENTORY.md](file:///C:/Users/A/Project_adskip/docs/ASSET_INVENTORY.md) 表格与预览缩略图。
4. **打包边界**：切勿将原图 PNG/JFIF 或裁切脚本放进 `chrome_plugin/bilibili-sidebar_self/`，以免污染商店提审包体积。
