/**
 * 未晞手书（InDew）集中式图标注册表（Icon SSOT）
 *
 * 命名原则：key = 功能语义（非文件名）；同一语义只注册一次，多处复用同一 key。
 * 视觉分层策略：
 * - 14–18px 行内高频图标：使用温润双色圆角矢量 SVG（kind: 'duotone'），严控单主色 + 中性墨灰，保证锐利清透；
 * - 24–48px+ 大展示/情感位：使用手绘水彩原生透明 WebP（kind: 'webp'），呈现手账温馨质感；
 * - 彩色实心主按钮：使用高对比纯白线性 SVG（kind: 'svg'）。
 */
(function (globalScope) {
  "use strict";

  const ICON_VERSION = "v=20261212_matte3";
  const WEBP_BASE_DIR = "icons/ui/";

  const ICONS = {
    // ── 实验性替换：9 枚日式哑光手账风格 WebP ──
    brand_indew: { kind: "webp", src: "matte_brand_indew.webp", type: "sticker", defaultClass: "" },
    family_aidiet: { kind: "webp", src: "family_aidiet.webp", type: "sticker", defaultClass: "" },
    brand_indew_art: { kind: "webp", src: "brand_indew.webp", type: "sticker", defaultClass: "" },
    vip_crown_art: { kind: "webp", src: "vip_crown.webp", type: "sticker", defaultClass: "" },
    achievement_gift_art: { kind: "webp", src: "achievement_gift.webp", type: "sticker", defaultClass: "" },
    quota_jar_art: { kind: "webp", src: "quota_jar.webp", type: "sticker", defaultClass: "" },

    // ── 行内常规工具与导航（tone: neutral 90% 中性暖灰墨，不抢戏零跳色） ──
    ad_skip: { kind: "webp", src: "matte_ad_skip.webp", type: "sticker", defaultClass: "" },
    mic: { kind: "webp", src: "matte_mic.webp", type: "sticker", defaultClass: "" },
    wrench: { kind: "webp", src: "matte_wrench.webp", type: "sticker", defaultClass: "" },
    settings: { kind: "webp", src: "matte_settings.webp", type: "sticker", defaultClass: "" },
    refresh: { kind: "webp", src: "matte_refresh.webp", type: "sticker", defaultClass: "" },
    trash: { kind: "webp", src: "matte_trash.webp", type: "sticker", defaultClass: "" },
    tab_notes: { kind: "webp", src: "matte_tab_notes.webp", type: "sticker", defaultClass: "" },
    tab_subtitles: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<path class="duotone-fill" d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7.5a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V16.5A2.5 2.5 0 0 1 4 14V6.5z"></path>' +
        '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7.5a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V16.5A2.5 2.5 0 0 1 4 14V6.5z"></path>' +
        '<line x1="8" y1="9" x2="16" y2="9"></line>' +
        '<line x1="8" y1="12.5" x2="13.5" y2="12.5"></line>',
    },
    tab_journal: { kind: "webp", src: "matte_tab_journal.webp", type: "sticker", defaultClass: "" },
    comment_bubble: { kind: "webp", src: "matte_comment_bubble.webp", type: "sticker", defaultClass: "" },
    copy: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<rect class="duotone-fill" x="9" y="9" width="11" height="11" rx="2"></rect>' +
        '<rect x="9" y="9" width="11" height="11" rx="2"></rect>' +
        '<path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"></path>',
    },
    pause: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<circle class="duotone-fill" cx="12" cy="12" r="9"></circle>' +
        '<circle cx="12" cy="12" r="9"></circle>' +
        '<line x1="10" y1="8.8" x2="10" y2="15.2"></line>' +
        '<line x1="14" y1="8.8" x2="14" y2="15.2"></line>',
    },
    dot_whitelist: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<polygon class="duotone-fill" points="12 3 14.9 8.8 21.2 9.7 16.6 14.2 17.7 20.5 12 17.5 6.3 20.5 7.4 14.2 2.8 9.7 9.1 8.8 12 3"></polygon>' +
        '<polygon points="12 3 14.9 8.8 21.2 9.7 16.6 14.2 17.7 20.5 12 17.5 6.3 20.5 7.4 14.2 2.8 9.7 9.1 8.8 12 3"></polygon>',
    },
    restore: { kind: "webp", src: "matte_restore.webp", type: "sticker", defaultClass: "" },
    close: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<line x1="17.5" y1="6.5" x2="6.5" y2="17.5"></line>' +
        '<line x1="6.5" y1="6.5" x2="17.5" y2="17.5"></line>',
    },
    eye: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<path class="duotone-fill" d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"></path>' +
        '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"></path>' +
        '<circle cx="12" cy="12" r="2.8"></circle>',
    },
    key: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<circle class="duotone-fill" cx="7.5" cy="15.5" r="4.8"></circle>' +
        '<circle cx="7.5" cy="15.5" r="4.8"></circle>' +
        '<path d="m20.5 3.5-9.2 9.2"></path>' +
        '<path d="m16 8 2.8 2.8"></path>',
    },
    unlock: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<rect class="duotone-fill" x="4" y="11" width="16" height="9.5" rx="2.2"></rect>' +
        '<rect x="4" y="11" width="16" height="9.5" rx="2.2"></rect>' +
        '<path d="M7.5 11V7.5a4.5 4.5 0 0 1 8.8-1.3"></path>',
    },
    link: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<path d="M10 13.5a4.5 4.5 0 0 0 6.8.5l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5"></path>' +
        '<path d="M14 10.5a4.5 4.5 0 0 0-6.8-.5L4.6 12.6a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5"></path>',
    },
    server: {
      kind: "duotone",
      tone: "neutral",
      paths:
        '<rect class="duotone-fill" x="3" y="4" width="18" height="6.5" rx="1.8"></rect>' +
        '<rect class="duotone-fill" x="3" y="13.5" width="18" height="6.5" rx="1.8"></rect>' +
        '<rect x="3" y="4" width="18" height="6.5" rx="1.8"></rect>' +
        '<rect x="3" y="13.5" width="18" height="6.5" rx="1.8"></rect>' +
        '<circle class="duotone-dot" cx="6.8" cy="7.25" r="0.9"></circle>' +
        '<circle class="duotone-dot" cx="6.8" cy="16.75" r="0.9"></circle>',
    },
    up_watch: { kind: "webp", src: "matte_up_watch.webp", type: "sticker", defaultClass: "" },
    up_muted: { kind: "webp", src: "matte_up_muted.webp", type: "sticker", defaultClass: "" },

    // ── 单主色强调与独立分享意象 ──
    quota_analyze: { kind: "webp", src: "matte_quota_analyze.webp", type: "sticker", defaultClass: "" },
    export_md: { kind: "webp", src: "matte_export_md.webp", type: "sticker", defaultClass: "" },
    share_friend: { kind: "webp", src: "matte_share_friend.webp", type: "sticker", defaultClass: "" },
    vip_crown: { kind: "webp", src: "matte_vip_crown.webp", type: "sticker", defaultClass: "" },
    achievement_gift: { kind: "webp", src: "matte_achievement_gift.webp", type: "sticker", defaultClass: "" },
    quota_jar: { kind: "webp", src: "matte_quota_jar.webp", type: "sticker", defaultClass: "" },
    ad_gem: { kind: "webp", src: "matte_ad_gem.webp", type: "sticker", defaultClass: "" },
    up_preferred: { kind: "webp", src: "matte_up_preferred.webp", type: "sticker", defaultClass: "" },

    // ── 手书笔记核心双意象：观点书签（takeaway）与行动纸飞机（practice） ──
    insight_idea: { kind: "webp", src: "matte_insight_idea.webp", type: "sticker", defaultClass: "" },
    insight_practice: { kind: "webp", src: "matte_practice_plane.webp", type: "sticker", defaultClass: "" },
    info: { kind: "webp", src: "matte_info.webp", type: "sticker", defaultClass: "" },
    alert_pitfall: { kind: "webp", src: "matte_alert_pitfall.webp", type: "sticker", defaultClass: "" },
    stale_news: { kind: "webp", src: "matte_stale_news.webp", type: "sticker", defaultClass: "" },

    // ── 低饱和鼠尾草绿 / 柔和玫红（tone: sage / rose） ──
    judge_score: {
      kind: "duotone",
      tone: "sage",
      paths:
        '<path class="duotone-fill" d="M4.5 14h5a2.5 2.5 0 0 1-5 0zm10 0h5a2.5 2.5 0 0 1-5 0z"></path>' +
        '<line x1="12" y1="4" x2="12" y2="20"></line>' +
        '<line x1="7" y1="20" x2="17" y2="20"></line>' +
        '<line x1="5" y1="7" x2="19" y2="7"></line>' +
        '<path d="M7 7 4.5 14h5L7 7z"></path>' +
        '<path d="M17 7 14.5 14h5L17 7z"></path>',
    },
    check: {
      kind: "duotone",
      tone: "sage",
      paths:
        '<circle class="duotone-fill" cx="12" cy="12" r="9"></circle>' +
        '<circle cx="12" cy="12" r="9"></circle>' +
        '<path d="m8.5 12.2 2.4 2.4 4.8-5.1"></path>',
    },
    error: {
      kind: "duotone",
      tone: "rose",
      paths:
        '<circle class="duotone-fill" cx="12" cy="12" r="9"></circle>' +
        '<circle cx="12" cy="12" r="9"></circle>' +
        '<line x1="15" y1="9" x2="9" y2="15"></line>' +
        '<line x1="9" y1="9" x2="15" y2="15"></line>',
    },

    // ── 彩色实心主按钮专用高对比纯白线性 SVG ──
    btn_skip: {
      kind: "svg",
      defaultClass: "",
      paths:
        '<polygon points="13 19 22 12 13 5 13 19"></polygon>' +
        '<polygon points="2 19 11 12 2 5 2 19"></polygon>',
    },
    btn_check: {
      kind: "svg",
      defaultClass: "",
      paths: '<polyline points="20 6 9 17 4 12"></polyline>',
    },
    btn_hourglass: {
      kind: "svg",
      defaultClass: "",
      paths:
        '<path d="M5 22h14"></path>' +
        '<path d="M5 2h14"></path>' +
        '<path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"></path>' +
        '<path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"></path>',
    },
    btn_question: {
      kind: "svg",
      defaultClass: "",
      paths:
        '<circle cx="12" cy="12" r="9"></circle>' +
        '<path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>' +
        '<line x1="12" y1="17" x2="12.01" y2="17"></line>',
    },
    btn_ban: {
      kind: "svg",
      defaultClass: "",
      paths:
        '<circle cx="12" cy="12" r="9"></circle>' +
        '<line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>',
    },

    // ── 页脚外链品牌实心矢量图标 ──
    brand_bilibili: {
      kind: "svg",
      viewBox: "0 0 1024 1024",
      defaultClass: "indew-icon-fill",
      paths:
        '<path d="M306.005333 117.632L444.330667 256h135.296l138.368-138.325333a42.666667 42.666667 0 0 1 60.373333 60.373333L700.330667 256H789.333333A149.333333 149.333333 0 0 1 938.666667 405.333333v341.333334a149.333333 149.333333 0 0 1-149.333334 149.333333h-554.666666A149.333333 149.333333 0 0 1 85.333333 746.666667v-341.333334A149.333333 149.333333 0 0 1 234.666667 256h88.96L245.632 177.962667a42.666667 42.666667 0 0 1 60.373333-60.373334zM789.333333 341.333333h-554.666666a64 64 0 0 0-63.701334 57.856L170.666667 405.333333v341.333334a64 64 0 0 0 57.856 63.701333L234.666667 810.666667h554.666666a64 64 0 0 0 63.701334-57.856L853.333333 746.666667v-341.333334a64 64 0 0 0-57.856-63.701333L789.333333 341.333333zM341.333333 469.333333a42.666667 42.666667 0 0 1 42.666667 42.666667v85.333333a42.666667 42.666667 0 0 1-85.333333 0v-85.333333a42.666667 42.666667 0 0 1 42.666666-42.666667z m341.333334 0a42.666667 42.666667 0 0 1 42.666666 42.666667v85.333333a42.666667 42.666667 0 0 1-85.333333 0v-85.333333a42.666667 42.666667 0 0 1 42.666667-42.666667z"></path>',
    },
    brand_github: {
      kind: "svg",
      viewBox: "0 0 16 16",
      defaultClass: "indew-icon-fill",
      paths:
        '<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"></path>',
    },
  };

  function escapeAttr(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function resolveUrl(relativePath) {
    try {
      if (
        typeof chrome !== "undefined" &&
        chrome.runtime &&
        chrome.runtime.id &&
        typeof chrome.runtime.getURL === "function"
      ) {
        return chrome.runtime.getURL(relativePath);
      }
    } catch (_) {
      // 扩展上下文失效时降级返回相对路径，避免抛错打断渲染
    }
    return relativePath;
  }

  function buildClasses(config, extraClasses) {
    const typeClass = config.type ? `icon-${config.type}` : "";
    let kindClass = "indew-icon-webp";
    if (config.kind === "svg") {
      kindClass = "indew-icon-svg";
    } else if (config.kind === "duotone") {
      kindClass = `indew-icon-duotone tone-${config.tone || "neutral"}`;
    }
    return ["indew-icon", kindClass, typeClass, config.defaultClass || "", extraClasses || ""]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const IconManager = {
    getSrc(name) {
      const config = ICONS[name];
      if (!config || config.kind !== "webp") return "";
      return resolveUrl(`${WEBP_BASE_DIR}${config.src}?${ICON_VERSION}`);
    },

    render(name, extraClasses = "", style = "") {
      const config = ICONS[name];
      if (!config) {
        console.warn(`[IconManager] 未注册图标: ${name}`);
        return "";
      }
      const classes = escapeAttr(buildClasses(config, extraClasses));
      const styleAttr = style ? ` style="${escapeAttr(style)}"` : "";

      if (config.kind === "svg" || config.kind === "duotone") {
        const viewBox = escapeAttr(config.viewBox || "0 0 24 24");
        return (
          `<svg class="${classes}" viewBox="${viewBox}" aria-hidden="true"${styleAttr}>` +
          `${config.paths}</svg>`
        );
      }

      const src = escapeAttr(this.getSrc(name));
      return `<img src="${src}" class="${classes}" alt="${escapeAttr(name)}" aria-hidden="true"${styleAttr}>`;
    },

    createElement(name, extraClasses = "", style = "") {
      const html = this.render(name, extraClasses, style);
      if (!html) return null;
      const tpl = document.createElement("template");
      tpl.innerHTML = html;
      return tpl.content.firstElementChild;
    },

    hydrateDataIcons(root = document) {
      if (!root || typeof root.querySelectorAll !== "function") return;
      root.querySelectorAll("[data-icon]").forEach((el) => {
        const name = el.dataset.icon;
        const config = ICONS[name];
        if (!config) {
          console.warn(`[IconManager] 未注册 data-icon: ${name}`);
          return;
        }
        const extraClasses = el.dataset.iconClass || "";
        const style = el.getAttribute("data-icon-style") || "";

        if (el.tagName === "IMG" && config.kind === "webp") {
          el.src = this.getSrc(name);
          buildClasses(config, extraClasses)
            .split(" ")
            .filter(Boolean)
            .forEach((cls) => el.classList.add(cls));
          return;
        }

        const rendered = this.createElement(name, extraClasses, style);
        if (rendered) {
          el.replaceWith(rendered);
        }
      });
    },

    has(name) {
      return Boolean(ICONS[name]);
    },

    listKeys() {
      return Object.keys(ICONS);
    },
  };

  globalScope.IconManager = IconManager;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener(
        "DOMContentLoaded",
        () => IconManager.hydrateDataIcons(document),
        { once: true },
      );
    } else {
      IconManager.hydrateDataIcons(document);
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
