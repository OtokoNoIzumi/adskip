/**
 * modules/admin-panel/adminPanel.js - 诊断与管理面板模块（SSOT 令牌版）
 * 职责：
 * 1. 默认打开「API 诊断」页，集中排查 B 站凭证、视频元数据、字幕与原始响应；
 * 2. 提供「常规与状态」「本地视频数据（合并广告段与 2.0 手书笔记）」「无广告白名单」；
 * 3. 统一复用 tokens.css 令牌与 .indew-btn 按钮体系，彻底消除内联 style / onclick / 属性截断风险。
 */

"use strict";

(function () {
  // region 常量状态
  const INSIGHT_SUB_PREFIX = "insight_";
  const BACKDROP_ID = "indew-admin-backdrop";
  const PANEL_ID = "adskip-admin-panel";

  // 复制按钮原文存于内存 WeakMap，避免 JSON 含单引号时截断 HTML 属性
  const copyPayloadMap = new WeakMap();

  let activeToastTimer = null;
  let activeEscHandler = null;
  let toastSeq = 0;
  // endregion

  // region 基础工具

  /**
   * 转义 HTML 特殊字符，防止视频标题、字幕或报错信息破坏模板结构。
   * @param {*} value 待转义值
   * @returns {string}
   */
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * 安全地序列化 JSON 对象，处理循环引用、Error、Function 与 DOM 节点。
   * @param {Object} obj 待序列化对象
   * @returns {string}
   */
  function safeStringify(obj) {
    const seen = new WeakSet();
    const replacer = (key, value) => {
      if (value instanceof Error) {
        return {
          errorType: value.constructor.name,
          message: value.message,
          stack: value.stack,
        };
      }
      if (typeof value === "function") {
        return "[Function]";
      }
      if (typeof Node !== "undefined" && value instanceof Node) {
        return `[${value.nodeName}]`;
      }
      if (typeof value === "object" && value !== null) {
        if (seen.has(value)) {
          return "[Circular Reference]";
        }
        seen.add(value);
      }
      return value;
    };

    try {
      return JSON.stringify(obj, replacer, 2);
    } catch (err) {
      return JSON.stringify(
        { error: "无法序列化此对象", reason: err.message },
        null,
        2,
      );
    }
  }

  /**
   * 格式化重要参数用于界面预览（字幕仅截取前 10 条）。
   * @param {Object} params 重要参数对象
   * @returns {string}
   */
  function formatKeyParamsForDisplay(params) {
    const displayParams = JSON.parse(safeStringify(params));

    if (
      Array.isArray(displayParams.subtitle_contents) &&
      Array.isArray(displayParams.subtitle_contents[0]) &&
      displayParams.subtitle_contents[0].length > 10
    ) {
      const totalLength = displayParams.subtitle_contents[0].length;
      displayParams.subtitle_content_note = `显示前 10 条，共 ${totalLength} 条字幕`;
      displayParams.subtitle_contents[0] =
        displayParams.subtitle_contents[0].slice(0, 10);
    }

    if (typeof displayParams.pubdate === "number") {
      displayParams.pubdate = new Date(
        displayParams.pubdate * 1000,
      ).toLocaleString();
    }

    if (displayParams.dimension && typeof displayParams.dimension === "object") {
      displayParams.dimension = `${displayParams.dimension.width}x${displayParams.dimension.height}`;
    }

    return safeStringify(displayParams);
  }

  /**
   * 根据 videoId 生成兼容番剧与多 P 视频的 B 站跳转链接。
   * @param {string} videoId 视频 ID（BVxxx、BVxxx_p2 或 ep123456）
   * @returns {string}
   */
  function buildVideoUrl(videoId) {
    const cleanId = String(videoId || "").trim();
    if (/^ep/i.test(cleanId)) {
      return `https://www.bilibili.com/bangumi/play/${cleanId}`;
    }
    const baseId = cleanId.split("_p")[0];
    return `https://www.bilibili.com/video/${baseId}/`;
  }

  /**
   * 格式化时间戳用于列表展示。
   * @param {number|string} rawTs 时间戳或 ISO 字符串
   * @returns {string}
   */
  function formatDateTime(rawTs) {
    if (!rawTs) return "未知时间";
    const ms = typeof rawTs === "string" ? new Date(rawTs).getTime() : Number(rawTs);
    if (!Number.isFinite(ms) || ms <= 0) return "未知时间";
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /**
   * 截断过长摘要文案。
   * @param {string} text 原文
   * @param {number} maxLen 最大长度
   * @returns {string}
   */
  function truncateText(text, maxLen = 72) {
    const normalized = String(text || "").replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLen) return normalized;
    return `${normalized.slice(0, maxLen)}…`;
  }

  /**
   * 对用户 ID 仅保留尾 6 位展示，绝不输出敏感令牌。
   * @param {string} uid 用户 ID
   * @returns {string}
   */
  function maskUid(uid) {
    const clean = String(uid || "").trim();
    if (!clean) return "无";
    if (clean.length <= 6) return clean;
    return `…${clean.slice(-6)}`;
  }

  /**
   * 将会话状态码映射为直观中文。
   * @param {string} status 会话状态码
   * @returns {{ label: string, toneClass: string }}
   */
  function formatSessionStatus(status) {
    switch (status) {
      case "active":
        return { label: "正常活跃", toneClass: "is-success" };
      case "restricted":
        return { label: "账号受限", toneClass: "is-danger" };
      case "expired":
        return { label: "会话已失效", toneClass: "is-warning" };
      case "manual_logout":
        return { label: "已主动退出", toneClass: "is-warning" };
      default:
        return { label: status || "未知", toneClass: "" };
    }
  }
  // endregion

  // region 反馈组件
  /**
   * 在面板内顶部展示统一提示条。
   * @param {string} message 提示内容
   * @param {"info"|"success"|"warning"|"danger"} [type] 语义类型
   */
  function showPanelToast(message, type = "info") {
    const toast = document.getElementById("indew-admin-toast");
    if (!toast) return;

    toastSeq += 1;
    const currentSeq = toastSeq;
    toast.className = `indew-admin-toast indew-admin-toast--${type}`;
    toast.textContent = message;
    toast.hidden = false;

    if (activeToastTimer) {
      clearTimeout(activeToastTimer);
    }
    activeToastTimer = setTimeout(() => {
      if (toastSeq === currentSeq && toast) {
        toast.hidden = true;
      }
    }, 3200);
  }

  /**
   * 隐藏面板内原位二次确认条。
   */
  function hideInlineConfirm() {
    const confirmBar = document.getElementById("indew-admin-confirm");
    if (!confirmBar) return;
    confirmBar.hidden = true;
    confirmBar.innerHTML = "";
  }

  /**
   * 在面板内展示原位二次确认条，替代系统 confirm 弹窗。
   * @param {string} message 确认提示文案
   * @param {string} confirmLabel 确认按钮文字
   * @param {Function} onConfirm 点击确认后的回调
   */
  function showInlineConfirm(message, confirmLabel, onConfirm) {
    const confirmBar = document.getElementById("indew-admin-confirm");
    if (!confirmBar) return;

    confirmBar.innerHTML = "";
    const textEl = document.createElement("span");
    textEl.className = "indew-admin-confirm-text";
    textEl.textContent = message;

    const actionsEl = document.createElement("div");
    actionsEl.className = "indew-admin-confirm-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "indew-btn indew-btn--secondary indew-btn--sm";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", hideInlineConfirm);

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "indew-btn indew-btn--danger indew-btn--sm";
    okBtn.textContent = confirmLabel;
    okBtn.addEventListener("click", async () => {
      hideInlineConfirm();
      await onConfirm();
    });

    actionsEl.appendChild(cancelBtn);
    actionsEl.appendChild(okBtn);
    confirmBar.appendChild(textEl);
    confirmBar.appendChild(actionsEl);
    confirmBar.hidden = false;
  }

  /**
   * 关闭弹窗并清理 Escape 键盘监听与定时器。
   */
  function closeAdminPanel() {
    if (activeEscHandler) {
      document.removeEventListener("keydown", activeEscHandler);
      activeEscHandler = null;
    }
    if (activeToastTimer) {
      clearTimeout(activeToastTimer);
      activeToastTimer = null;
    }
    const backdrop = document.getElementById(BACKDROP_ID);
    if (backdrop) {
      backdrop.remove();
    }
  }

  /**
   * 构建带复制按钮的折叠 JSON 详情块（复制原文写入 WeakMap）。
   * @param {string} title 标题
   * @param {string} displayText 展示文本
   * @param {string} copyText 复制原文
   * @param {string} [extraHtml] 可选自定义内容区（需已转义）
   * @returns {HTMLElement}
   */
  function createCopyDetailsBlock(title, displayText, copyText, extraHtml = "") {
    const details = document.createElement("details");
    details.className = "indew-admin-details";

    const summary = document.createElement("summary");
    summary.className = "indew-admin-summary";

    const titleSpan = document.createElement("span");
    titleSpan.className = "indew-admin-summary-title";
    titleSpan.textContent = title;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "indew-btn indew-btn--secondary indew-btn--sm";
    copyBtn.textContent = "复制";
    copyPayloadMap.set(copyBtn, copyText);

    copyBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const payload = copyPayloadMap.get(copyBtn) || "";
      navigator.clipboard
        .writeText(payload)
        .then(() => {
          copyBtn.textContent = "已复制";
          showPanelToast(`已复制「${title}」`, "success");
          setTimeout(() => {
            copyBtn.textContent = "复制";
          }, 1500);
        })
        .catch(() => {
          showPanelToast("复制失败，请展开内容手动选中复制", "warning");
        });
    });

    summary.appendChild(titleSpan);
    summary.appendChild(copyBtn);
    details.appendChild(summary);

    if (extraHtml) {
      const customWrap = document.createElement("div");
      customWrap.innerHTML = extraHtml;
      details.appendChild(customWrap);
    } else {
      const pre = document.createElement("pre");
      pre.className = "indew-admin-pre";
      pre.textContent = displayText;
      details.appendChild(pre);
    }

    return details;
  }

  /**
   * 渲染错误卡片与重试按钮（不使用内联 onclick，符合 MV3 CSP）。
   * @param {HTMLElement} container 目标容器
   * @param {string} message 错误提示
   * @param {Function} onRetry 重试回调
   */
  function renderErrorCard(container, message, onRetry) {
    container.innerHTML = "";
    const box = document.createElement("div");
    box.className = "indew-admin-error";

    const msgEl = document.createElement("div");
    msgEl.textContent = message;
    box.appendChild(msgEl);

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "indew-btn indew-btn--secondary indew-btn--sm";
    retryBtn.textContent = "重试";
    retryBtn.addEventListener("click", onRetry);
    box.appendChild(retryBtn);

    container.appendChild(box);
  }

  /**
   * 读取 chrome.storage.local 键值（带 lastError 处理）。
   * @param {string[]} keys 键名列表
   * @returns {Promise<Object>}
   */
  function getLocalItems(keys) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(keys, (items) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(items || {});
      });
    });
  }
  // endregion

  // region 弹窗主控
  /**
   * 打开或关闭「未晞手书 · 诊断与管理」弹窗。
   */
  function showAdminPanel() {
    if (document.getElementById(BACKDROP_ID)) {
      closeAdminPanel();
      return;
    }

    const backdrop = document.createElement("div");
    backdrop.id = BACKDROP_ID;
    backdrop.className = "indew-admin-backdrop";

    const panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.className = "indew-admin-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "未晞手书诊断与管理");

    panel.innerHTML = `
      <div class="indew-admin-header">
        <h3 class="indew-admin-title">未晞手书 · 诊断与管理</h3>
        <button type="button" id="adskip-admin-close" class="indew-btn indew-btn--ghost indew-btn--sm indew-btn--icon" aria-label="关闭弹窗">
          ${IconManager.render("close", "sm")}
        </button>
      </div>

      <div id="indew-admin-toast" class="indew-admin-toast" hidden></div>
      <div id="indew-admin-confirm" class="indew-admin-confirm" hidden></div>

      <div class="indew-admin-tabs" role="tablist">
        <button type="button" class="indew-admin-tab is-active" data-tab="api-info" role="tab" aria-selected="true">API 诊断</button>
        <button type="button" class="indew-admin-tab" data-tab="general" role="tab" aria-selected="false">常规与状态</button>
        <button type="button" class="indew-admin-tab" data-tab="video-data" role="tab" aria-selected="false">本地视频数据</button>
        <button type="button" class="indew-admin-tab" data-tab="video-whitelist" role="tab" aria-selected="false">无广告白名单</button>
      </div>

      <div class="indew-admin-body">
        <section class="indew-admin-tab-panel is-active" id="indew-admin-panel-api-info" role="tabpanel">
          <div class="indew-admin-toolbar">
            <span class="indew-admin-count">默认拉取当前页面 B 站凭证、元数据与字幕接口响应</span>
            <button type="button" id="indew-admin-refresh-api" class="indew-btn indew-btn--secondary indew-btn--sm">
              ${IconManager.render("refresh", "xs indew-icon-inline")}重新拉取
            </button>
          </div>

          <div class="indew-admin-card">
            <h4 class="indew-admin-card-head">B 站用户凭证</h4>
            <div id="credential-info">
              <div class="indew-admin-empty">正在读取凭证信息…</div>
            </div>
          </div>

          <div class="indew-admin-card">
            <h4 class="indew-admin-card-head">当前视频与字幕信息</h4>
            <div id="subtitle-info">
              <div class="indew-admin-empty">正在读取视频与字幕信息…</div>
            </div>
          </div>
        </section>

        <section class="indew-admin-tab-panel" id="indew-admin-panel-general" role="tabpanel">
          <div class="indew-admin-card">
            <h4 class="indew-admin-card-head">调试开关</h4>
            <label class="indew-admin-toggle" for="adskip-debug-mode">
              <input type="checkbox" id="adskip-debug-mode" ${adskipStorage.getDebugMode() ? "checked" : ""}>
              <span>启用调试模式（在控制台输出详细日志）</span>
            </label>
          </div>

          <div class="indew-admin-card">
            <div class="indew-admin-card-head">
              <span>当前运行态</span>
              <button type="button" id="indew-admin-refresh-runtime" class="indew-btn indew-btn--secondary indew-btn--sm">刷新</button>
            </div>
            <div id="indew-admin-runtime-info" class="indew-admin-kv-list">
              <div class="indew-admin-empty">正在读取运行态…</div>
            </div>
          </div>
        </section>

        <section class="indew-admin-tab-panel" id="indew-admin-panel-video-data" role="tabpanel">
          <div class="indew-admin-toolbar">
            <span id="video-data-count" class="indew-admin-count">正在统计…</span>
            <button type="button" id="indew-admin-refresh-videos" class="indew-btn indew-btn--secondary indew-btn--sm">刷新列表</button>
          </div>
          <div id="adskip-video-list" class="indew-admin-record-list">
            <div class="indew-admin-empty">正在读取本地缓存…</div>
          </div>
        </section>

        <section class="indew-admin-tab-panel" id="indew-admin-panel-video-whitelist" role="tabpanel">
          <div class="indew-admin-toolbar">
            <span id="video-whitelist-count" class="indew-admin-count">正在统计…</span>
            <div class="indew-admin-toolbar-actions">
              <button type="button" id="refresh-video-whitelist" class="indew-btn indew-btn--secondary indew-btn--sm">刷新列表</button>
              <button type="button" id="add-current-to-whitelist" class="indew-btn indew-btn--primary indew-btn--sm">添加当前视频</button>
            </div>
          </div>
          <div id="adskip-video-whitelist">
            <div class="indew-admin-empty">正在读取白名单…</div>
          </div>
        </section>
      </div>

      <div class="indew-admin-footer">
        <div class="indew-admin-footer-group">
          <button type="button" id="adskip-clear-data" class="indew-btn indew-btn--danger indew-btn--sm">清除本地数据</button>
          <button type="button" id="adskip-export" class="indew-btn indew-btn--secondary indew-btn--sm">导出数据</button>
        </div>
        <button type="button" id="adskip-logout" class="indew-btn indew-btn--danger-soft indew-btn--sm">退出管理员</button>
      </div>
    `;

    adskipUI.applyStationeryAssetVars(panel);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);

    // 遮罩点击与 Escape 快捷键关闭弹窗
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeAdminPanel();
      }
    });
    activeEscHandler = (e) => {
      if (e.key === "Escape") {
        closeAdminPanel();
      }
    };
    document.addEventListener("keydown", activeEscHandler);

    panel
      .querySelector("#adskip-admin-close")
      .addEventListener("click", closeAdminPanel);

    // 绑定 Tab 切换
    const tabButtons = panel.querySelectorAll(".indew-admin-tab");
    const tabPanels = panel.querySelectorAll(".indew-admin-tab-panel");
    const loadedTabs = new Set(["api-info"]);

    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        hideInlineConfirm();
        const tabKey = btn.dataset.tab;
        tabButtons.forEach((item) => {
          const active = item === btn;
          item.classList.toggle("is-active", active);
          item.setAttribute("aria-selected", active ? "true" : "false");
        });
        tabPanels.forEach((section) => {
          section.classList.toggle(
            "is-active",
            section.id === `indew-admin-panel-${tabKey}`,
          );
        });

        if (!loadedTabs.has(tabKey)) {
          loadedTabs.add(tabKey);
          if (tabKey === "general") {
            loadRuntimeInfo();
          } else if (tabKey === "video-data") {
            loadVideoData();
          } else if (tabKey === "video-whitelist") {
            loadVideoWhitelistToUI();
          }
        }
      });
    });

    // API 诊断页手动重新拉取
    panel
      .querySelector("#indew-admin-refresh-api")
      .addEventListener("click", async () => {
        showPanelToast("正在重新拉取凭证与字幕信息…", "info");
        await Promise.all([loadCredentialInfo(), loadSubtitleInfo()]);
      });

    // 常规与状态页：调试开关与运行态刷新
    panel
      .querySelector("#adskip-debug-mode")
      .addEventListener("change", async function () {
        const enabled = Boolean(this.checked);
        await adskipStorage.setDebugMode(enabled);
        adskipStorage.updateDebugModeToggle();
        showPanelToast(`调试模式已${enabled ? "开启" : "关闭"}`, "success");
      });
    panel
      .querySelector("#indew-admin-refresh-runtime")
      .addEventListener("click", loadRuntimeInfo);

    // 本地视频数据页刷新
    panel
      .querySelector("#indew-admin-refresh-videos")
      .addEventListener("click", loadVideoData);

    // 无广告白名单操作
    panel
      .querySelector("#refresh-video-whitelist")
      .addEventListener("click", loadVideoWhitelistToUI);
    panel
      .querySelector("#add-current-to-whitelist")
      .addEventListener("click", addCurrentVideoToWhitelist);

    // 底栏：清除本地数据（面板内原位二次确认与提示，不关开弹窗）
    panel
      .querySelector("#adskip-clear-data")
      .addEventListener("click", () => {
        showInlineConfirm(
          "确定清除所有本地扩展数据吗？（将保留管理员状态，此操作不可撤销）",
          "确认清除",
          async () => {
            try {
              const keysToRemove = await adskipStorage.getAdminResetKeys();
              if (keysToRemove.length > 0) {
                await adskipStorage.removeKeys(keysToRemove);
              }
              await Promise.all([
                adskipStorage.setEnabled(true),
                adskipStorage.saveAdSkipPercentage(5),
                adskipStorage.setDebugMode(false),
                adskipStorage.saveUploaderWhitelist([]),
              ]);
              adskipStorage.updateDebugModeToggle();
              const debugCheckbox = panel.querySelector("#adskip-debug-mode");
              if (debugCheckbox) {
                debugCheckbox.checked = false;
              }
              if (loadedTabs.has("general")) {
                await loadRuntimeInfo();
              }
              if (loadedTabs.has("video-data")) {
                await loadVideoData();
              }
              if (loadedTabs.has("video-whitelist")) {
                await loadVideoWhitelistToUI();
              }
              showPanelToast("所有本地数据已重置完成", "success");
            } catch (err) {
              showPanelToast(`清除本地数据失败：${err.message}`, "danger");
            }
          },
        );
      });

    // 底栏：导出数据
    panel
      .querySelector("#adskip-export")
      .addEventListener("click", async () => {
        try {
          const adskipKeys = await adskipStorage.getVideoDataKeys();
          const items = await getLocalItems(adskipKeys);
          const dataStr = JSON.stringify(items, null, 2);
          const dataUri =
            "data:application/json;charset=utf-8," +
            encodeURIComponent(dataStr);

          const exportLink = document.createElement("a");
          exportLink.href = dataUri;
          exportLink.download = "indew_local_data.json";
          document.body.appendChild(exportLink);
          exportLink.click();
          document.body.removeChild(exportLink);
          showPanelToast(`已导出 ${adskipKeys.length} 条本地记录`, "success");
        } catch (err) {
          showPanelToast(`导出失败：${err.message}`, "danger");
        }
      });

    // 底栏：退出管理员后移除抽屉入口并引导至设置页 → 数据管理重新登录（不再在面板内重建旧登录按钮）
    panel.querySelector("#adskip-logout").addEventListener("click", () => {
      showInlineConfirm(
        "确定退出管理员模式吗？退出后如需重新登录，请前往设置页 → 数据管理。",
        "确认退出",
        async () => {
          await adskipStorage.removeKeys([adskipStorage.KEYS.ADMIN_AUTH]);
          closeAdminPanel();
          const adminContainer = document.querySelector(
            ".adskip-admin-container",
          );
          if (adminContainer) {
            adminContainer.remove();
          }
          adskipUI.updateStatusDisplay(
            "已退出管理员模式，如需重新登录请前往设置页 → 数据管理",
            "info",
          );
        },
      );
    });

    // 默认激活「API 诊断」，打开弹窗即自动并行加载
    Promise.all([loadCredentialInfo(), loadSubtitleInfo()]);
  }
  // endregion

  // region 子页逻辑
  /**
   * 加载「常规与状态」Tab 运行态信息。
   */
  async function loadRuntimeInfo() {
    const container = document.getElementById("indew-admin-runtime-info");
    if (!container) return;

    const pageVideoId = adskipUtils.getCurrentVideoId().id || "未识别";
    const prevVideoId = lastVideoId || "无";
    const adCount = currentAdTimestamps.length;

    try {
      const [sessStatus, sessInfo] = await Promise.all([
        adskipStorage.getSessionStatus(),
        adskipStorage.getSessionInfo(),
      ]);

      const statusMeta = formatSessionStatus(sessStatus?.status);
      const hasToken = Boolean(sessInfo?.sessionToken);

      container.innerHTML = `
      <div class="indew-admin-kv-row">
        <span class="indew-admin-kv-label">当前页面 ID</span>
        <span class="indew-admin-kv-val">${escapeHtml(pageVideoId)}</span>
      </div>
      <div class="indew-admin-kv-row">
        <span class="indew-admin-kv-label">上一个视频</span>
        <span class="indew-admin-kv-val">${escapeHtml(prevVideoId)}</span>
      </div>
      <div class="indew-admin-kv-row">
        <span class="indew-admin-kv-label">当前广告段数</span>
        <span class="indew-admin-kv-val">${adCount}</span>
      </div>
      <div class="indew-admin-kv-row">
        <span class="indew-admin-kv-label">扩展会话态</span>
        <span class="indew-admin-kv-val ${statusMeta.toneClass}">${escapeHtml(statusMeta.label)}（${hasToken ? "持票" : "无票"}）</span>
      </div>
      <div class="indew-admin-kv-row">
        <span class="indew-admin-kv-label">会话 UID</span>
        <span class="indew-admin-kv-val">${escapeHtml(maskUid(sessInfo?.uid))}</span>
      </div>
    `;
    } catch (err) {
      renderErrorCard(
        container,
        `读取会话与运行态失败：${err.message}`,
        loadRuntimeInfo,
      );
    }
  }

  /**
   * 按归一化 videoId 合并广告缓存与 2.0 手书笔记缓存并渲染列表。
   */
  async function loadVideoData() {
    const container = document.getElementById("adskip-video-list");
    const countEl = document.getElementById("video-data-count");
    if (!container) return;

    container.innerHTML = '<div class="indew-admin-empty">正在读取本地缓存…</div>';

    try {
      const adskipKeys = await adskipStorage.getVideoDataKeys();
      const items = await getLocalItems(adskipKeys);
      const videoPrefix = adskipStorage.KEYS.VIDEO_PREFIX;
      const mergedMap = new Map();
      let adOnlyCount = 0;
      let noteOnlyCount = 0;
      let bothCount = 0;

      const ensureEntry = (vid) => {
        if (!mergedMap.has(vid)) {
          mergedMap.set(vid, {
            videoId: vid,
            rawKeys: [],
            adData: null,
            insightData: null,
            savedAtMs: 0,
          });
        }
        return mergedMap.get(vid);
      };

      for (const key of adskipKeys) {
        const rawValue = items[key];
        if (typeof rawValue !== "string") continue;

        let parsed;
        try {
          parsed = JSON.parse(rawValue);
        } catch (err) {
          adskipUtils.logDebug(`[诊断面板] 解析缓存失败: ${key}`, err);
          continue;
        }
        if (!parsed || typeof parsed !== "object") continue;

        const subKey = key.startsWith(videoPrefix)
          ? key.slice(videoPrefix.length)
          : key;
        const savedAtMs =
          typeof parsed.savedAt === "string"
            ? new Date(parsed.savedAt).getTime() || 0
            : Number(parsed.savedAt) || 0;

        if (subKey.startsWith(INSIGHT_SUB_PREFIX)) {
          const vid = subKey.slice(INSIGHT_SUB_PREFIX.length);
          if (!vid) continue;
          const entry = ensureEntry(vid);
          entry.rawKeys.push(key);
          entry.insightData = parsed;
          entry.savedAtMs = Math.max(entry.savedAtMs, savedAtMs);
        } else if (Array.isArray(parsed.timestamps)) {
          const vid = subKey;
          if (!vid) continue;
          const entry = ensureEntry(vid);
          entry.rawKeys.push(key);
          entry.adData = parsed;
          entry.savedAtMs = Math.max(entry.savedAtMs, savedAtMs);
        }
      }

      const records = Array.from(mergedMap.values()).sort(
        (a, b) => b.savedAtMs - a.savedAtMs,
      );

      records.forEach((rec) => {
        if (rec.adData && rec.insightData) {
          bothCount += 1;
        } else if (rec.adData) {
          adOnlyCount += 1;
        } else {
          noteOnlyCount += 1;
        }
      });

      if (countEl) {
        countEl.textContent = `共 ${records.length} 条（广告+笔记 ${bothCount} / 仅广告 ${adOnlyCount} / 仅笔记 ${noteOnlyCount}）`;
      }

      container.innerHTML = "";
      if (records.length === 0) {
        container.innerHTML =
          '<div class="indew-admin-empty">暂无本地广告或手书笔记缓存</div>';
        return;
      }

      records.forEach((rec) => {
        const hasAd = Boolean(rec.adData);
        const hasNote = Boolean(rec.insightData);
        const tagClass =
          hasAd && hasNote
            ? "indew-admin-tag--both"
            : hasAd
              ? "indew-admin-tag--ad"
              : "indew-admin-tag--note";
        const tagLabel =
          hasAd && hasNote ? "广告 + 笔记" : hasAd ? "广告段" : "手书笔记";

        const titleText =
          rec.adData?.videoInfo?.title ||
          truncateText(rec.insightData?.main_point || "", 42) ||
          rec.videoId;
        const uploaderText = rec.adData?.videoInfo?.uploader || "";

        const adSummary = hasAd
          ? rec.adData.timestamps.length > 0
            ? adskipUtils.formatTimestampsForDisplay(rec.adData.timestamps)
            : "无广告时间段"
          : "";

        let noteSummary = "";
        if (hasNote) {
          const segCount = Array.isArray(rec.insightData.timeline)
            ? rec.insightData.timeline.length
            : 0;
          const totalCount = Number(rec.insightData.timeline_total_count) || segCount;
          const modeLabel = rec.insightData.truncated ? "裁剪预览" : "完整笔记";
          noteSummary = `${modeLabel}（大纲 ${segCount}${totalCount > segCount ? `/${totalCount}` : ""} 段）`;
        }

        const card = document.createElement("div");
        card.className = "indew-admin-record-card";

        card.innerHTML = `
          <div class="indew-admin-record-head">
            <div class="indew-admin-record-title" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</div>
            <span class="indew-admin-tag ${tagClass}">${tagLabel}</span>
          </div>
          <div class="indew-admin-record-meta">
            <span>ID: ${escapeHtml(rec.videoId)}</span>
            ${uploaderText ? `<span>UP: ${escapeHtml(uploaderText)}</span>` : ""}
            <span>更新: ${escapeHtml(formatDateTime(rec.savedAtMs))}</span>
          </div>
          ${adSummary ? `<div class="indew-admin-record-detail">广告时段: ${escapeHtml(adSummary)}</div>` : ""}
          ${noteSummary ? `<div class="indew-admin-record-detail">手书状态: ${escapeHtml(noteSummary)}</div>` : ""}
          ${hasNote && rec.insightData.main_point ? `<div class="indew-admin-record-detail indew-admin-record-detail--muted">核心结论: ${escapeHtml(truncateText(rec.insightData.main_point, 80))}</div>` : ""}
          <div class="indew-admin-record-footer">
            <span class="indew-admin-subtext">删除将一并清理该 ID 关联的广告、笔记、字幕、白名单与拦截态</span>
            <div class="indew-admin-row-actions">
              <button type="button" class="indew-btn indew-btn--secondary indew-btn--sm" data-action="goto">
                ${IconManager.render("link", "xs indew-icon-inline")}跳转
              </button>
              <button type="button" class="indew-btn indew-btn--danger-soft indew-btn--sm" data-action="delete">
                ${IconManager.render("trash", "xs indew-icon-inline")}删除
              </button>
            </div>
          </div>
        `;

        card
          .querySelector('[data-action="goto"]')
          .addEventListener("click", () => {
            window.open(buildVideoUrl(rec.videoId), "_blank");
            closeAdminPanel();
          });

        card
          .querySelector('[data-action="delete"]')
          .addEventListener("click", () => {
            showInlineConfirm(
              `确定删除 ${rec.videoId} 的全部本地缓存吗？（含广告、笔记、听译字幕、白名单与拦截态）`,
              "确认删除",
              async () => {
                try {
                  await adskipStorage.removeVideoData(rec.videoId);
                  if (rec.videoId === currentVideoId) {
                    adskipAdDetection.clearForcedSubtitleCache(rec.videoId);
                    currentAdTimestamps = [];
                  }
                  showPanelToast(`已删除 ${rec.videoId} 的全部本地缓存`, "success");
                  loadVideoData();
                } catch (err) {
                  showPanelToast(`删除失败：${err.message}`, "danger");
                }
              },
            );
          });

        container.appendChild(card);
      });
    } catch (err) {
      renderErrorCard(
        container,
        `加载本地视频数据失败：${err.message}`,
        loadVideoData,
      );
    }
  }

  /**
   * 加载 B 站用户凭证信息。
   */
  async function loadCredentialInfo() {
    const credentialSection = document.getElementById("credential-info");
    if (!credentialSection) return;

    credentialSection.innerHTML =
      '<div class="indew-admin-empty">正在读取凭证信息…</div>';

    try {
      const userInfo = await adskipCredentialService.getBilibiliLoginStatus();
      adskipUtils.logDebug("[诊断面板] 完整用户信息:", userInfo);

      const wrap = document.createElement("div");
      wrap.className = "indew-admin-kv-list";

      if (userInfo.isLoggedIn) {
        const vipLabel =
          userInfo.vipType === 0
            ? "普通用户"
            : userInfo.vipType === 1
              ? "大会员"
              : "年度大会员";
        const vipClass = userInfo.vipType > 0 ? "is-brand" : "";

        wrap.innerHTML = `
          <div class="indew-admin-kv-row">
            <span class="indew-admin-kv-label">状态</span>
            <span class="indew-admin-kv-val is-success">已登录</span>
          </div>
          ${userInfo.username ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">用户名</span><span class="indew-admin-kv-val">${escapeHtml(userInfo.username)}</span></div>` : ""}
          ${userInfo.uid ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">UID</span><span class="indew-admin-kv-val">${escapeHtml(userInfo.uid)}</span></div>` : ""}
          ${userInfo.vipType !== undefined ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">会员等级</span><span class="indew-admin-kv-val ${vipClass}">${escapeHtml(vipLabel)}</span></div>` : ""}
          ${userInfo.level !== undefined ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">等级</span><span class="indew-admin-kv-val">Lv.${escapeHtml(userInfo.level)}</span></div>` : ""}
          ${userInfo.avatar ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">头像</span><img class="indew-admin-avatar" src="${escapeHtml(userInfo.avatar)}" alt="用户头像"></div>` : ""}
        `;

        const rawJson = safeStringify(userInfo);
        wrap.appendChild(
          createCopyDetailsBlock("查看完整 API 数据", rawJson, rawJson),
        );
      } else {
        wrap.innerHTML = `
          <div class="indew-admin-kv-row">
            <span class="indew-admin-kv-label">状态</span>
            <span class="indew-admin-kv-val is-danger">未登录</span>
          </div>
          ${userInfo.message ? `<div class="indew-admin-kv-row"><span class="indew-admin-kv-label">失败原因</span><span class="indew-admin-kv-val is-danger">${escapeHtml(userInfo.message)}</span></div>` : ""}
          <div class="indew-admin-note">
            请先在 B 站网页登录，再点击右上角「重新拉取」。由于浏览器安全限制，插件不直接读取登录 Cookie。
          </div>
        `;
      }

      credentialSection.innerHTML = "";
      credentialSection.appendChild(wrap);
    } catch (error) {
      renderErrorCard(
        credentialSection,
        `获取用户信息失败：${error.message}`,
        loadCredentialInfo,
      );
    }
  }

  /**
   * 加载当前视频与字幕诊断信息。
   */
  async function loadSubtitleInfo() {
    const subtitleSection = document.getElementById("subtitle-info");
    if (!subtitleSection) return;

    subtitleSection.innerHTML =
      '<div class="indew-admin-empty">正在读取视频与字幕信息…</div>';

    try {
      const pageVideoId = adskipUtils.getCurrentVideoId().id || "未识别";
      const keyParams = await adskipAdDetection.getVideoSubtitleData();
      const videoData = await adskipSubtitleService.getVideoData();
      const subtitleInfo = await adskipSubtitleService.getVideoSubtitles();
      const subtitlePreview = await adskipSubtitleService.getSubtitlePreview();

      const wrap = document.createElement("div");
      wrap.className = "indew-admin-kv-list";

      let html = `
        <div class="indew-admin-kv-row">
          <span class="indew-admin-kv-label">页面 ID</span>
          <span class="indew-admin-kv-val">${escapeHtml(pageVideoId)}</span>
        </div>
        <div class="indew-admin-kv-row">
          <span class="indew-admin-kv-label">真实 BV 号</span>
          <span class="indew-admin-kv-val">${escapeHtml(videoData.bvid || "未知")}</span>
        </div>
        <div class="indew-admin-kv-row">
          <span class="indew-admin-kv-label">字幕功能</span>
          <span class="indew-admin-kv-val ${subtitleInfo.hasSubtitleFeature ? "is-success" : "is-danger"}">
            ${subtitleInfo.hasSubtitleFeature ? "支持" : "不支持"}
          </span>
        </div>
      `;

      if (subtitleInfo.hasSubtitleFeature && subtitleInfo.subtitles.length > 0) {
        html += `
          <div class="indew-admin-kv-row">
            <span class="indew-admin-kv-label">可用字幕</span>
            <span class="indew-admin-kv-val">${escapeHtml(subtitleInfo.subtitles.map((s) => s.languageName).join("、"))}</span>
          </div>
        `;

        if (
          Array.isArray(subtitlePreview.subtitleContent) &&
          subtitlePreview.subtitleContent.length > 0
        ) {
          const langLabel = subtitlePreview.availableLanguages?.[0] || "";
          html += `
            <div class="indew-admin-subtitle-head">字幕预览${langLabel ? `（${escapeHtml(langLabel)}）` : ""}</div>
            <div class="indew-admin-subtitle-list">
              ${subtitlePreview.subtitleContent
                .map(
                  (item) => `
                <div class="indew-admin-subtitle-item">
                  <span class="indew-admin-subtitle-time">${escapeHtml(item.time)}</span>
                  <span class="indew-admin-subtitle-text">${escapeHtml(item.text)}</span>
                </div>`,
                )
                .join("")}
            </div>
          `;
        } else {
          html += `
            <div class="indew-admin-kv-row">
              <span class="indew-admin-kv-label">字幕内容</span>
              <span class="indew-admin-kv-val is-warning">无法加载字幕内容预览</span>
            </div>
          `;
        }
      } else if (subtitleInfo.hasSubtitleFeature) {
        html += `
          <div class="indew-admin-kv-row">
            <span class="indew-admin-kv-label">字幕状态</span>
            <span class="indew-admin-kv-val is-warning">未返回软字幕轨道</span>
          </div>
        `;
      }

      const noteText = subtitlePreview.message || subtitleInfo.message || "";
      if (noteText) {
        html += `<div class="indew-admin-note">${escapeHtml(noteText)}</div>`;
      }

      wrap.innerHTML = html;

      // 折叠 JSON 详情区（复制原文走 WeakMap，彻底告别单引号截断）
      wrap.appendChild(
        createCopyDetailsBlock(
          "查看重要参数信息",
          formatKeyParamsForDisplay(keyParams),
          safeStringify(keyParams),
        ),
      );

      const videoRaw = safeStringify(videoData);
      wrap.appendChild(
        createCopyDetailsBlock("查看完整视频信息", videoRaw, videoRaw),
      );

      if (subtitleInfo.rawData) {
        const subRaw = safeStringify(subtitleInfo.rawData);
        wrap.appendChild(
          createCopyDetailsBlock("查看完整字幕 API 响应", subRaw, subRaw),
        );
      }

      if (subtitleInfo.subtitles.length > 0 && subtitleInfo.subtitles[0]?.url) {
        const firstSub = subtitleInfo.subtitles[0];
        const copyObj = safeStringify({
          url: firstSub.url,
          subtitles: subtitleInfo.subtitles,
        });
        const extraHtml = `
          <div class="indew-admin-pre-subtitle">字幕 URL：</div>
          <pre class="indew-admin-pre">${escapeHtml(firstSub.url)}</pre>
          <div class="indew-admin-pre-subtitle">完整字幕数据：</div>
          <pre class="indew-admin-pre">${escapeHtml(safeStringify(subtitleInfo.subtitles))}</pre>
        `;
        wrap.appendChild(
          createCopyDetailsBlock("查看字幕 URL 和数据", "", copyObj, extraHtml),
        );
      }

      subtitleSection.innerHTML = "";
      subtitleSection.appendChild(wrap);
    } catch (error) {
      renderErrorCard(
        subtitleSection,
        `加载视频信息失败：${error.message}`,
        loadSubtitleInfo,
      );
    }
  }

  /**
   * 将当前视频加入无广告白名单，并给出明确反馈。
   */
  async function addCurrentVideoToWhitelist() {
    const videoId = adskipUtils.getCurrentVideoId().id;
    if (!videoId) {
      showPanelToast("未识别到当前视频 ID，无法加入白名单", "warning");
      return;
    }

    const exists = await adskipStorage.checkVideoInNoAdsWhitelist(videoId);
    if (exists) {
      showPanelToast(`视频 ${videoId} 已在无广告白名单中`, "info");
      return;
    }

    try {
      await adskipStorage.addVideoToNoAdsWhitelist(videoId);
      adskipAdDetection.updateVideoStatus(
        adskipAdDetection.VIDEO_STATUS.NO_ADS,
        {},
        "管理员加入无广告白名单",
      );
      showPanelToast(`已将 ${videoId} 加入无广告白名单`, "success");
      loadVideoWhitelistToUI();
    } catch (err) {
      showPanelToast(`加入白名单失败：${err.message}`, "danger");
    }
  }

  /**
   * 加载无广告视频白名单列表（兼容番剧 ep 链接）。
   */
  async function loadVideoWhitelistToUI() {
    const container = document.getElementById("adskip-video-whitelist");
    const countEl = document.getElementById("video-whitelist-count");
    if (!container) return;

    container.innerHTML = '<div class="indew-admin-empty">正在读取白名单…</div>';

    try {
      const whitelist = await adskipStorage.loadVideoWhitelist();
      const noAdsVideos = whitelist.filter(
        (item) => typeof item === "object" && item.noAds === true,
      );

      if (countEl) {
        countEl.textContent = `共 ${noAdsVideos.length} 个无广告视频`;
      }

      container.innerHTML = "";
      if (noAdsVideos.length === 0) {
        container.innerHTML =
          '<div class="indew-admin-empty">白名单为空</div>';
        return;
      }

      const listEl = document.createElement("ul");
      listEl.className = "indew-admin-whitelist-list";

      noAdsVideos.forEach((item) => {
        const videoId = item.bvid;
        const addedAt = formatDateTime(item.addedAt);
        const li = document.createElement("li");
        li.className = "indew-admin-whitelist-item";

        li.innerHTML = `
          <div class="indew-admin-whitelist-info">
            <a class="indew-admin-link" href="${escapeHtml(buildVideoUrl(videoId))}" target="_blank" rel="noopener">${escapeHtml(videoId)}</a>
            <span class="indew-admin-subtext">添加时间: ${escapeHtml(addedAt)}</span>
          </div>
          <button type="button" class="indew-btn indew-btn--danger-soft indew-btn--sm">移除</button>
        `;

        li.querySelector("button").addEventListener("click", async () => {
          try {
            await adskipStorage.removeVideoFromWhitelist(videoId);
            li.remove();
            const remaining = listEl.querySelectorAll(
              ".indew-admin-whitelist-item",
            ).length;
            if (countEl) {
              countEl.textContent = `共 ${remaining} 个无广告视频`;
            }
            if (remaining === 0) {
              container.innerHTML =
                '<div class="indew-admin-empty">白名单为空</div>';
            }
            showPanelToast(`已移除 ${videoId}`, "success");
          } catch (err) {
            showPanelToast(`移除失败：${err.message}`, "danger");
          }
        });

        listEl.appendChild(li);
      });

      container.appendChild(listEl);
    } catch (err) {
      if (countEl) {
        countEl.textContent = "加载失败";
      }
      renderErrorCard(
        container,
        `加载白名单失败：${err.message}`,
        loadVideoWhitelistToUI,
      );
    }
  }
  // endregion

  window.adskipAdmin = {
    showAdminPanel,
    loadCredentialInfo,
    loadSubtitleInfo,
  };
})();
