# 「未晞手书 · InDew」UI & 图标 Design Code (v2.1)

> **适用范围**：`Project_adskip` 浏览器插件（B 站网页端主侧栏、悬浮操作面板、Popup 弹窗、Options 设置页）及 `Project_BILI_Tools/web` 独立网页（`/pay`、`/gift`）。  
> **Token 代码真源（SSOT）**：[tokens.css](file:///c:/Users/A/Project_adskip/chrome_plugin/bilibili-sidebar_self/styles/tokens.css)（插件端）与 `Project_BILI_Tools/web/indew-web.css`（网页端同源镜像，已完成色板/字体/间距/圆角/动效拉齐）。
> **活体预览台**：[design_system_preview.html](file:///c:/Users/A/Project_adskip/docs/design_system_preview.html) ｜ **跨端资产审计**：[ASSET_INVENTORY.md](file:///c:/Users/A/Project_adskip/docs/ASSET_INVENTORY.md)

> **工作流铁律（严禁违背）**  
> 任何前端样式开发或迭代，**只允许两种操作**：  
> 1. **引用** `styles/tokens.css` 与本文档中已登记的 Token / 制式贴图组件；  
> 2. **正式新建**（先在 `styles/tokens.css` 定义并同步登记至本文档，必要时镜像至 `indew-web.css`），再引用。  
> **严禁在业务 CSS 中手写裸色值、裸 `border-image-slice` 数字或凭空编写扁平替代按钮皮肤。**

---

## 1. 基底与色域隔离（60-30-10 法则）
- **60% 暖纸基底**：使用 `--indew-bg-paper`、`--indew-bg-tint`、`--indew-border`。禁止大面积使用纯冷白 `#FFFFFF` 与纯冷灰 `#CCCCCC`。
- **30% 暖墨与玫瑰灰**：使用 `--indew-text-main`、`--indew-text-heading`、`--indew-text-meta`、`--indew-text-muted`。禁止用高饱和粉色渲染常规标题与时间戳。
- **10% 语义与品牌焦点**：使用 `--indew-brand`、`--indew-brand-plum`、`--indew-brand-ink`，仅用于主 CTA、悬停态与品牌锚点。
- **语义色优先原则**：当列表行内存在高优先级的「评分胶囊（绿 / 橙 / 红）」时，同行的次级辅助图标（如批注气泡）默认必须降噪（`opacity: 0.42; filter: grayscale(0.65);`），Hover 时再恢复原色。

---

## 2. Design Token 唯一真相源目录（SSOT）

### 2.1 色板与语义色 Token（19 个）

| 分类 | Token 名 | 值 | 用途说明 |
| :--- | :--- | :--- | :--- |
| 基底与边框 | `--indew-bg-paper` | `#fdfbf9` | 暖纸主背景 |
| 基底与边框 | `--indew-bg-tint` | `#fff7f9` | 樱花微晕卡片/表头浅底 |
| 基底与边框 | `--indew-border` | `#efe9e6` | 常规暖米灰细边框与分隔线 |
| 基底与边框 | `--indew-border-strong` | `#d8c7ba` | 输入框、次级控件强化边框 |
| 文字色阶 | `--indew-text-main` | `#38312e` | 正文主墨色 |
| 文字色阶 | `--indew-text-heading` | `#5c4d49` | 次级标题与可可暖字 |
| 文字色阶 | `--indew-text-meta` | `#7a5c63` | 时间戳与玫瑰灰辅助信息 |
| 文字色阶 | `--indew-text-muted` | `#847067` | 次要说明文字 |
| 品牌焦点 | `--indew-brand` | `#fb7299` | B 站樱花粉品牌主色 |
| 品牌焦点 | `--indew-brand-plum` | `#c95a7a` | 链接、交互边框与悬停梅粉 |
| 品牌焦点 | `--indew-brand-ink` | `#b63d61` | 关键数值、深玫红强调文字与焦点轮廓 |
| 语义状态 | `--indew-vermilion` | `#b8322a` | 印章朱砂红（广告/避坑印记） |
| 语义状态 | `--indew-reed` | `#7a8a74` | 蒹葭青灰（中性/自然点缀） |
| 语义状态 | `--indew-success` | `#36682c` | 成功态文字（青绿） |
| 语义状态 | `--indew-success-bg` | `#f1f6ee` | 成功态浅底 |
| 语义状态 | `--indew-warning` | `#8f5c1a` | 提示/老友赠礼/警示文字（暖金） |
| 语义状态 | `--indew-warning-bg` | `#fbf3e4` | 提示/老友赠礼浅底 |
| 语义状态 | `--indew-danger` | `#b23a3a` | 报错/危险操作文字（珊瑚红） |
| 语义状态 | `--indew-danger-bg` | `#fff3f2` | 报错/危险操作浅底 |

### 2.2 布局、字体与投影 Token（4 个）

| Token 名 | 值 | 用途说明 |
| :--- | :--- | :--- |
| `--indew-dock-top` | `64px` | 右侧 Dock 距视口顶部偏移 |
| `--indew-font-serif` | `"Songti SC", "Noto Serif CJK SC", "STSong", "SimSun", Georgia, serif` | 刊物大数字、省时时长与强调标题 |
| `--indew-font-sans` | `"Microsoft YaHei", "PingFang SC", -apple-system, BlinkMacSystemFont, sans-serif` | 正文与通用界面文字 |
| `--indew-shadow-soft` | `0 4px 12px rgba(75, 57, 42, 0.07)` | 浮层/卡片轻投影 |

### 2.3 Z-Index 层叠阶梯 Token（7 个）

| Token 名 | 值 | 用途说明 |
| :--- | :--- | :--- |
| `--indew-z-drawer` | `25` | 侧栏内部折叠抽屉 |
| `--indew-z-export-menu` | `600` | 导出菜单弹出层 |
| `--indew-z-dock-peek` | `999` | 侧栏收起态吸附把手 |
| `--indew-z-dock` | `1000` | 右侧 Dock 主容器 |
| `--indew-z-hover-tip` | `1001` | 悬停提示泡 |
| `--indew-z-admin` | `10001` | 管理员调试面板 |
| `--indew-z-toast` | `10003` | 全局 Toast 提示 |

### 2.4 9-Slice 按钮与容器参数化令牌（11 个）

| Token 名 | 值 | 对应贴图资产 |
| :--- | :--- | :--- |
| `--indew-btn-width-primary` | `7px 10px` | `btn_export_bar.webp` |
| `--indew-btn-slice-primary` | `14 18 14 18 fill` | `btn_export_bar.webp` |
| `--indew-btn-width-pill` | `10px 12px 14px 12px` | `btn_secondary_9slice.webp` / `btn_danger_9slice.webp` |
| `--indew-btn-width-pill-sm` | `8px 12px 12px 12px` | 小号次按钮 / 小号危险按钮 |
| `--indew-btn-slice-secondary` | `24 26 36 26 fill` | `btn_secondary_9slice.webp` |
| `--indew-btn-slice-danger` | `24 26 36 26 fill` | `btn_danger_9slice.webp` |
| `--indew-slice-wood-capsule` | `24 76 24 76 fill` | `wood_capsule_9slice.webp` |
| `--indew-slice-options-card` | `66 66 66 66 fill` | `options_card_9slice.webp` |
| `--indew-slice-torn-paper` | `18 20 20 18 fill` | `card_torn_paper.webp` |
| `--indew-slice-member-card` | `32 34 32 34 fill` | `popup_member_card.webp` |
| `--indew-slice-tip-tape` | `38 42 36 42 fill` | `popup_tip_tape.webp` |
| `--indew-slice-tab` | `14 18 2 18 fill` | `tab_active.webp` / `tab_inactive.webp` |
| `--indew-slice-stale-flag` | `16 48 16 24 fill` | `dock_stale_flag.webp` |
| `--indew-slice-ad-note-tag` | `24 32 24 32 fill` | `dock_ad_note_tag.webp` |
| `--indew-slice-qr-frame` | `72 68 92 68 fill` | `popup_qr_frame.webp`（Web `/pay` 用） |
| `--indew-slice-badge-tray` | `36 42 36 42 fill` | `badge_showcase_tray.webp`（容器须补偿 `padding-bottom` 安全区） |

### 2.5 「晨露手账」4 层贴图资产槽位 Token（26 个）

> 以下槽位在 `tokens.css` 默认值为 `none`（`--indew-layer-highlight` 为 `#fff1f4`），运行期由 `content/ui.js` 注入真实 `chrome.runtime.getURL(...)` 并接入 `styles/theme-stationery.css`。

| Token 名 | 默认值 / 映射资产（`assets/stationery/`） |
| :--- | :--- |
| `--indew-layer-paper` | `paper_tile.webp` |
| `--indew-layer-spine` | `spine_edge.webp` |
| `--indew-layer-tab-active` | `tab_active.webp` |
| `--indew-layer-tab-inactive` | `tab_inactive.webp` |
| `--indew-layer-card-9slice` | `card_timeline_note.webp` |
| `--indew-layer-note-9slice` | `card_torn_paper.webp` |
| `--indew-layer-bar-9slice` | `btn_export_bar.webp` |
| `--indew-layer-highlight` | `#fff1f4`（高亮底色） |
| `--indew-layer-highlight-bg` | `highlight_current_row.webp` |
| `--indew-layer-paperclip` | `deco_paperclip.webp` |
| `--indew-layer-ribbon` | `deco_ribbon.webp` |
| `--indew-layer-wood-capsule` | `wood_capsule_9slice.webp` |
| `--indew-layer-switch-off` | `switch_off.webp` |
| `--indew-layer-switch-on` | `switch_on.webp` |
| `--indew-layer-btn-secondary` | `btn_secondary_9slice.webp` |
| `--indew-layer-btn-danger` | `btn_danger_9slice.webp` |
| `--indew-layer-stale-flag` | `dock_stale_flag.webp` |
| `--indew-layer-ad-note-tag` | `dock_ad_note_tag.webp` |
| `--indew-layer-ad-stamp` | `dock_ad_stamp.webp` |
| `--indew-layer-illus-journal` | `illus_journal_empty.webp` |
| `--indew-layer-slider-track` | `slider_track.webp` |
| `--indew-layer-slider-thumb` | `slider_thumb.webp` |
| `--indew-layer-illus-analyzing` | `illus_analyzing.webp` |
| `--indew-layer-score-ribbon` | `dock_score_ribbon.webp` |
| `--indew-layer-brush-highlight` | `brush_highlight_sakura.webp` |
| `--indew-layer-ad-stamp-vermilion` | `stamp_ad_vermilion.webp` |

---

## 3. 纯 CSS 和纸按钮规范（路线 A 定稿 · v2.1 SSOT）
> 自 v2.1 起，**所有按钮全面弃用 9-Slice 贴图**（旧 `btn_export_bar` / `btn_secondary_9slice` / `btn_danger_9slice` 仅作过渡兼容），统一引用 `styles/tokens.css` 内置的 `.indew-btn` 组件类；**撕边纸卡、折角便签、木刻胶囊、徽章托盘、火漆印章与微插画继续保留 WebP 贴图**。

- **6 种语义层级**：
  - `.indew-btn--primary`：樱花粉白（`#e4688b`，单视口唯一主 CTA）；
  - `.indew-btn--soft`：暖哑光奶盖粉（`#faebee`，次主引导与非付款确认）；
  - `.indew-btn--secondary`：暖麦纸（`#f7f1e3`，常规次操作）；
  - `.indew-btn--danger`：实心珊瑚砖红（`#cc5c56`，独立确认弹窗高危动作）；
  - `.indew-btn--danger-soft`：浅胭脂（`#faece9`，页内轻警示）；
  - `.indew-btn--ghost`：透明辅助钮（悬停浮现虚线，自动适配深色底）。
- **3 档统一尺寸**（严格整数像素）：`--sm`（`28px` / `r:8px` / `d:1px`，保留 `inset:3px` 虚线）、`--md`（`36px` / `r:11px` / `d:2px`，与 `38px` `.indew-input` 在 `.indew-field-row` 下 0px 底线精准对齐）、`--lg`（`44px` / `r:13px` / `d:3px`）；另支持 `--icon`、`--block` 及火漆特型 `--has-seal`。
- **物理与状态铁律**：
  - **刚性上浮悬停**：严禁在按钮上使用 `filter`（防止多层合成脱节）；悬停时纸厚 `0 var(--btn-d) 0 var(--btn-edge)` 保持 100% 恒定，整块上浮 `translateY(-2px)` 并仅拉开地面投影；
  - **按压贴地**：下压 `translateY(var(--btn-d))`，纸厚压平至 `0`；
  - **`focus-visible`**：统一圆润双环樱花柔光（绑定 `--indew-surface-bg`），弃用尖角黑框；
  - **`Loading`**：使用 `aria-busy="true"` + `.indew-btn__spin`，不降整体 `opacity`，保证文字高可读性；悬停/按压选择器严格排除 `:disabled` 与 `[aria-busy="true"]`。

---

## 4. 图标分级与资产规范
- **15px–22px 核心功能图标**：统一采用「日系哑光彩铅 / 干画法水粉（Matte Japanese Stationery）」透明位图（`.webp`）。严禁高光果冻风、严禁深棕泥泞湿水彩、严禁死板等宽矢量简笔画。
- **28px–48px 大展示位**（2.0 会员卡、空状态、跨产品推荐）：允许使用高精度水彩插画资产；浏览器工具栏与弹窗左上角保留原拟人主角扩展图标。
- **彩色实心高饱和宿主按钮**（如播放器右上角状态胶囊）：保留高对比纯白线性 SVG，保证在绿/蓝/紫/粉实底上锐利可读。
- **暗黑模式适配**：不为暗黑模式单独重绘位图，统一通过 CSS 极轻暖白边缘微光（`drop-shadow(0 0 1px rgba(255, 250, 245, 0.45))`）保持辨识度。

---

## 5. AI 图标生产锁死规范
- 任何新增图标必须附上「v1 风格校准组 3×3 透明原图」作为视觉参考（Image Reference）。
- 严格禁用词：`glossy`、`specular`、`highlight`、`3D`、`bevel`、`candy`、`chubby`、`watercolor bloom`。
- 裁切后统一归一化至 `64×64` 或 `128×128` 透明画布，主体内边距控制在 `8%` 左右，确保实装 `15px–18px` 时视觉大小绝对对齐。

---

## 6. Chrome 扩展 Popup 零抖动滚动条铁律（实战沉淀 · 2026-12-25）
- **现象与根因**：当滚动发生在根视口 `html` 上、且弹窗高度跨过 Chrome 原生 `600px` 上限时，Chrome 弹窗外壳会动态撑宽滚动条宽度并向左推动整个弹窗；仅在 `html` 上写 `scrollbar-gutter: stable` **无法阻止外壳变宽**，还会因未铺底纹露出刺眼白条。
- **唯一正确写法**（示例见 [popup.css](file:///c:/Users/A/Project_adskip/chrome_plugin/bilibili-sidebar_self/styles/popup.css#L5-L53)）：
  - `html` 锁死 `width: 348px; overflow: hidden;`（禁止根视口出滚动条，外壳宽度永久恒定）；
  - `body` 承接 `width: 348px; max-height: 600px; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable;`（配合 5px 自定义细滚动条与同源和纸底纹，展开/收起零白条、零抖动）。
- **延伸注意（从 9-Slice 迁纯 CSS 时）**：旧贴图自带透明留白与烘焙阴影，纯 CSS 按钮是 100% 实色撑满盒模型；尺寸必须严格引用 `--indew-btn-h-sm / md / lg` 令牌阶梯，并与同行控件（如 Dock 底栏左侧晨露条）明确对齐高度。
