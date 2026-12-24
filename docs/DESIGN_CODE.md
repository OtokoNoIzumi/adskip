# 「未晞手书 · InDew」UI & 图标 Design Code (v2.0)

> **适用范围**：`Project_adskip` 浏览器插件（B 站网页端主侧栏、悬浮操作面板、Popup 弹窗、Options 设置页）及 `Project_BILI_Tools/web` 独立网页（`/pay`、`/gift`）。  
> **Token 代码真源（SSOT）**：[tokens.css](file:///c:/Users/A/Project_adskip/chrome_plugin/bilibili-sidebar_self/styles/tokens.css)（插件端）与 `Project_BILI_Tools/web/indew-web.css`（网页端同源镜像）。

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

## 3. 制式按钮三层级引用范式
- **主操作按钮**（同一独立视口最多 1 个）：直接复用 `btn_export_bar.webp` + `var(--indew-btn-width-primary)` + `var(--indew-btn-slice-primary)`（短按钮用 `round`，通栏宽按钮用 `stretch`，`background: transparent; color: #ffffff;`）。
- **次级操作按钮**：直接复用 `btn_secondary_9slice.webp` + `var(--indew-btn-width-pill)` / `var(--indew-btn-width-pill-sm)` + `var(--indew-btn-slice-secondary)` + `color: var(--indew-text-heading)`。
- **危险操作按钮**：直接复用 `btn_danger_9slice.webp` + `var(--indew-btn-width-pill)` / `var(--indew-btn-width-pill-sm)` + `var(--indew-btn-slice-danger)`；扁平警示行按钮则使用 `var(--indew-danger-bg)` + `var(--indew-danger)`。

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
