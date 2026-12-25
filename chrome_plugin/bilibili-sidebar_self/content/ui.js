/**
 * ui.js - 用户界面模块（主侧栏 Dock 骨架、状态耳标与同屏阅读器）
 * 对外唯一入口为 window.adskipUI；内部与 window.adskipUIOpsPanel 确定协作
 *
 * 双向关联（策略真相源与协议）：
 * - 后端 SSOT：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
 * - 接口契约：Project_BILI_Tools/adskip_frontend_contract.md
 * - 本文件入口：中间「立即分析」→ "manual_upgrade"｜右上角 ↻ 按钮 → "force_reanalyze"
 */

"use strict";

const {
  SUBTITLE_COPY_MODE_META,
  formatSubtitleTime,
  shouldDisplayAdHighlight,
  buildStaleBadgeInfo,
  findMatchingAdRange,
  isSubtitleInAdRange,
  resolveReasonMeta,
  anchorsWithin,
  anchorNoteTitle,
  formatSegmentMarkdown,
  formatAdHighlightMarkdown,
  buildCopyResult,
} = window.adskipUIExport;

// 状态与滚动协同控制变量
let subtitleTimelineSyncTimerId = null;
let subtitleTimelineVideoId = "";
let subtitleTimelineLastSubtitleHash = "";
let subtitleTimelineLastAdHash = "";
let subtitleTimelineLastInsightHash = "";
let subtitleTimelineManualLock = false;
let subtitleTimelineProgrammaticScroll = false;
let subtitleTimelineLockedRange = null; // { startTime, endTime }
let insightOutlineManualLock = false;
let insightOutlineProgrammaticScroll = false;
let subtitleTimelineLastSubtitles = [];
let subtitleTimelineLastMeta = { title: "", bvid: "", adRanges: [] };
let subtitleToastTimerId = null;
let revealedAdRangeKeys = new Set();
let currentSubtitleCopyMode = "all";
let currentDockTab = "notes";
let fullscreenWatcherBound = false;
let dockFullscreenObserver = null;
let insightSplitRatio = 52;
let insightPaneCollapsed = false;
let subtitlesPaneCollapsed = false;
let userManualCollapseState = null;
let savedCollapsedPreference = false;
let smartCollapseVideoId = "";
let isDockPeeking = false;
let suppressPeekUntilLeave = false;
let suppressPeekUntilTs = 0;
let dockPeekOpenTimerId = null;
let dockPeekCloseTimerId = null;
let isSplitResizing = false;
let lastExceptionStateKey = "";
let lastCollapsedCardSignature = "";
let dockHydrateFallbackTimerId = null;
let dockHydrateFallbackTriggered = false;
let currentExceptionState = {
  globalEnabled: true,
  whitelistEnabled: false,
  upName: "",
  introOutro: null,
};
const DOCK_STATUS_META = {
  "no-subtitle": { label: "无字幕", iconKey: "btn_ban" },
  "no-ads": { label: "无广告", iconKey: "btn_check" },
  "has-ads": { label: "已跳广告", pausedLabel: "发现广告", iconKey: "btn_skip" },
  undetected: { label: "未检测", iconKey: "btn_question" },
  detecting: { label: "分析中", iconKey: "btn_hourglass" },
  prepare: { label: "准备中", iconKey: "btn_hourglass" },
  "quota-exhausted": { label: "晨露已尽", iconKey: "btn_ban" },
  "content-blocked": { label: "受限未分析", iconKey: "btn_ban" },
  "account-restricted": { label: "账号受限", iconKey: "btn_ban" },
};

function getCurrentAdRanges() {
  if (!Array.isArray(currentAdTimestamps)) {
    return [];
  }
  return currentAdTimestamps.map((item) => ({
    start: Number(item.start_time),
    end: Number(item.end_time),
    integration: String(item.integration || "hard_cut").trim(),
    non_ad_content: String(item.non_ad_content || "").trim(),
    score: typeof item.score === "number" ? item.score : null,
    reason: typeof item.reason === "string" ? item.reason.trim() : "",
  }));
}

function parseDatasetList(text) {
  if (!text) return [];
  try {
    return JSON.parse(text);
  } catch (e) {
    return [];
  }
}

function parseDatasetObject(text) {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch (e) {
    return null;
  }
}

function getTimelineInsightData() {
  const button = document.getElementById("adskip-button");
  if (!button) {
    return {
      timeline: [],
      timeline_gaps: [],
      visual_anchors: [],
      time_context: null,
      value_score: null,
      recommendation_reason: "",
      main_point: "",
      video_status: null,
      blocked_ui_label: "",
      blocked_user_message: "",
      failure_message: "",
      truncated: false,
      timeline_total_count: 0,
      from_cache: false,
      duration: 0,
      insufficient_dew: null,
    };
  }

  const mainPoint = String(button.dataset.mainPoint || "").trim();
  const recommendationReason = String(
    button.dataset.recommendationReason || "",
  ).trim();
  const valueScore = button.dataset.valueScore
    ? Number(button.dataset.valueScore)
    : null;
  const videoStatus =
    button.dataset.status !== undefined && button.dataset.status !== ""
      ? Number(button.dataset.status)
      : null;
  const timeline = parseDatasetList(button.dataset.timeline);
  const rawTotal = Number(button.dataset.timelineTotalCount);
  const timelineTotalCount = Number.isFinite(rawTotal)
    ? Math.max(timeline.length, Math.trunc(rawTotal))
    : timeline.length;
  const rawDur = Number(button.dataset.insightDuration);
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;

  return {
    timeline,
    timeline_gaps: parseDatasetList(button.dataset.timelineGaps),
    visual_anchors: parseDatasetList(button.dataset.visualAnchors),
    time_context: parseDatasetObject(button.dataset.timeContext),
    value_score: valueScore,
    recommendation_reason: recommendationReason,
    main_point: mainPoint,
    video_status: videoStatus,
    blocked_ui_label: String(button.dataset.blockedUiLabel || "").trim(),
    blocked_user_message: String(button.dataset.blockedUserMessage || "").trim(),
    failure_message: String(button.dataset.failureMessage || "").trim(),
    truncated: button.dataset.truncated === "1",
    timeline_total_count: timelineTotalCount,
    from_cache: button.dataset.fromCache === "1",
    duration,
    insufficient_dew: parseDatasetObject(button.dataset.insufficientDew),
  };
}

function buildInsightHash(insightData) {
  const videoStatus = insightData?.video_status ?? "";
  const mainPoint = insightData?.main_point || "";
  const recommendationReason = insightData?.recommendation_reason || "";
  const valueScore = insightData?.value_score ?? "";
  const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
  const staleKey = staleInfo ? staleInfo.label : "";
  const timelineHash = (insightData?.timeline || [])
    .map((item) => {
      const grouped = Array.isArray(item.items) && item.items.length >= 2;
      const label = grouped ? item.summary || "" : item.text || "";
      const reviewKey = grouped
        ? item.items
            .map((sub) => `${sub.score ?? ""}:${sub.reason || ""}`)
            .join(",")
        : `${item.score ?? ""}:${item.reason || ""}`;
      return `${item.start_time}-${item.end_time}:${label}:${grouped ? item.items.length : 0}:${reviewKey}`;
    })
    .join("|");
  const rangeHash = (ranges) =>
    (ranges || [])
      .map((item) => `${item.start_time}-${item.end_time}`)
      .join("|");
  const blockedKey = `${insightData?.blocked_user_message || ""}__${insightData?.failure_message || ""}`;
  const truncatedKey = `${insightData?.truncated ? "1" : "0"}:${insightData?.timeline_total_count || 0}:${insightData?.duration || 0}`;
  const insufficientKey = insightData?.insufficient_dew
    ? `${insightData.insufficient_dew.dew_cost || 0}:${insightData.insufficient_dew.shortfall || 0}:${insightData.insufficient_dew.action_mode || ""}:${insightData.insufficient_dew.keep_preview ? "1" : "0"}`
    : "";
  return `${videoStatus}__${mainPoint}__${recommendationReason}__${valueScore}__${staleKey}__${timelineHash}__${rangeHash(insightData?.timeline_gaps)}__${rangeHash(insightData?.visual_anchors)}__${blockedKey}__${truncatedKey}__${insufficientKey}`;
}

function getAdRangeKey(adRange) {
  return `${adRange.start}-${adRange.end}`;
}

// 主动跳入广告区间时同步解开对应字幕遮罩，使用 .reveal 与悬停的 .reveal-group 隔离
function revealAdRangeInSubtitleList(adRange) {
  const adKey = getAdRangeKey(adRange);
  revealedAdRangeKeys.add(adKey);
  const list = document.getElementById("adskip-subtitle-list");
  if (!list) return;
  list.querySelectorAll(".adskip-subtitle-item.ad-segment").forEach((row) => {
    if (row.dataset.adRangeKey !== adKey) return;
    const textEl = row.querySelector(".adskip-subtitle-text.ad-mask");
    if (textEl) {
      textEl.classList.add("reveal");
    }
  });
}

function jumpToPlayerTime(targetTime) {
  const player = adskipUtils.findVideoPlayer();
  if (player) {
    const time = Number(targetTime || 0);
    const matchedAd = findMatchingAdRange(time, getCurrentAdRanges());
    if (matchedAd) {
      adskipVideoMonitor.allowAdSegmentOnce(matchedAd.start, matchedAd.end);
      revealAdRangeInSubtitleList(matchedAd);
    }
    player.currentTime = time;
    subtitleTimelineManualLock = false;
    subtitleTimelineLockedRange = null;
    insightOutlineManualLock = false;
  }
}

let hoverTip = null;

function ensureHoverTip() {
  if (hoverTip) return hoverTip;
  hoverTip = document.createElement("div");
  hoverTip.className = "adskip-hover-tip";
  document.body.appendChild(hoverTip);
  document.addEventListener("scroll", hideHoverTip, true);
  return hoverTip;
}

function showHoverTip(anchorEl, text) {
  const tip = ensureHoverTip();
  tip.textContent = text;
  tip.style.display = "block";
  const anchorRect = anchorEl.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const gap = 6;
  let top = anchorRect.top - tipRect.height - gap;
  if (top < 8) top = anchorRect.bottom + gap;
  let left = anchorRect.left;
  const maxLeft = window.innerWidth - tipRect.width - 8;
  if (left > maxLeft) left = Math.max(8, maxLeft);
  tip.style.top = `${top}px`;
  tip.style.left = `${left}px`;
}

function hideHoverTip() {
  if (hoverTip) hoverTip.style.display = "none";
}

function bindHoverTip(el, text) {
  const content = String(text || "").trim();
  if (!content) return;
  el.addEventListener("mouseenter", () => showHoverTip(el, content));
  el.addEventListener("mouseleave", hideHoverTip);
}

function showSubtitleToast(message, type = "success", duration = 1800) {
  let toast = document.getElementById("adskip-floating-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "adskip-floating-toast";
    toast.className = "adskip-floating-toast";
    document.body.appendChild(toast);
  }
  toast.className = `adskip-floating-toast toast-${type}`;
  toast.textContent = message;
  // 强制重排以重启淡入动画
  void toast.offsetWidth;
  toast.classList.add("visible");

  if (subtitleToastTimerId) {
    clearTimeout(subtitleToastTimerId);
  }
  subtitleToastTimerId = setTimeout(() => {
    toast.classList.remove("visible");
    subtitleToastTimerId = null;
  }, duration);
}

async function copyTextWithToast(text, successMsg) {
  const content = String(text || "").trim();
  if (!content) {
    showSubtitleToast("当前暂无可复制内容", "warning");
    return false;
  }
  try {
    await navigator.clipboard.writeText(content);
    showSubtitleToast(successMsg || "已复制到剪贴板", "success");
    return true;
  } catch (err) {
    showSubtitleToast("复制失败，请检查剪贴板权限", "error");
    return false;
  }
}

const LOW_DEW_REMINDER_THRESHOLD = 75;
const DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY = "indew_exhausted_auto_open_date";
let activeDewStatusSnapshot = null;
let activeSessionStatus = "active";
let dewFooterFetchInFlight = false;
let sessionStatusListenerBound = false;

function syncDewFooterForSessionStatus(status = "active") {
  const bar = document.getElementById("adskip-dew-footer-bar");
  if (!bar) return false;
  if (status === "restricted") {
    bar.className = "indew-dew-footer-bar is-exhausted";
    bar.textContent = "账号受限 · 暂不可用";
    bar.title = "当前账号已被限制使用，请打开插件弹窗查看详情";
    return true;
  }
  if (status === "expired") {
    bar.className = "indew-dew-footer-bar is-low";
    bar.textContent = "连接已失效 · 点击重连";
    bar.title = "当前设备连接已失效，请打开插件弹窗重新连接";
    return true;
  }
  if (status === "manual_logout") {
    bar.className = "indew-dew-footer-bar";
    bar.textContent = "已退出 · 点击登录";
    bar.title = "已退出当前账号，请打开插件弹窗重新登录";
    return true;
  }
  return false;
}

function applySessionStatusToDock(status = "active") {
  activeSessionStatus = String(status || "active");
  if (activeSessionStatus !== "active") {
    activeDewStatusSnapshot = null;
  }

  const button = document.getElementById("adskip-button");
  const curStatus = button ? Number(button.dataset.status) : NaN;
  const updateFn = window.adskipAdDetection?.updateVideoStatus;
  if (typeof updateFn === "function" && button) {
    if (
      activeSessionStatus === "restricted" &&
      (curStatus === 3 || curStatus === 5 || curStatus === 6 || Number.isNaN(curStatus))
    ) {
      updateFn(8, {}, "同步账号受限态");
    } else if (
      activeSessionStatus !== "restricted" &&
      (curStatus === 8 || curStatus === 5)
    ) {
      updateFn(3, {}, "同步会话状态");
    }
  }

  syncDewFooter();
  lastCollapsedCardSignature = "";
  syncToggleStatusDot();
  renderSubtitleTimelinePanel(false);
}

function bindSessionStatusStorageSyncOnce() {
  if (sessionStatusListenerBound) return;
  if (
    typeof chrome === "undefined" ||
    !chrome.storage ||
    !chrome.storage.onChanged
  ) {
    return;
  }
  sessionStatusListenerBound = true;
  const statusKey =
    (window.adskipStorage && window.adskipStorage.SESSION_STATUS_BY_ORIGIN_KEY) ||
    "indew_session_status_by_origin";
  const dewKey =
    (window.adskipStorage && window.adskipStorage.LATEST_DEW_STATUS_KEY) ||
    "indew_latest_dew_status";

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes[statusKey]) {
      adskipStorage
        .getSessionStatus()
        .then((sess) => {
          applySessionStatusToDock(sess?.status || "active");
        })
        .catch(() => {});
    }
    if (changes[dewKey]) {
      const nextVal = changes[dewKey].newValue;
      activeDewStatusSnapshot =
        nextVal && typeof nextVal === "object" ? nextVal : null;
      syncDewFooter();
    }
  });
}

/**
 * 连 1 晨露跳广都不足且侧栏收起时，按东八区每日仅自动展开提醒一次（不改写用户默认收起偏好）。
 */
function maybeRevealDockOnDewExhaustedOncePerDay() {
  if (isPlayerFullscreenMode()) return;
  const dockPanel = document.getElementById("adskip-subtitle-panel");
  if (dockPanel && dockPanel.style.display !== "none") return;

  const today = adskipUtils.getTodayInEast8();

  try {
    chrome.storage.local.get(DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY, (result) => {
      if (result?.[DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY] === today) {
        return;
      }
      chrome.storage.local.set({ [DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY]: today });
      if (isPlayerFullscreenMode()) return;
      userManualCollapseState = false;
      applyDockCollapseDOM(false);
      switchDockTab("notes");
      renderSubtitleTimelinePanel(false);
    });
  } catch (_err) {
    // 忽略存储读取异常，耳标仍会显示「去补给」
  }
}

/**
 * 统一计算当前可用晨露总数（兼容后端 daily_remaining + total_balance 及 gift/paid 分项）。
 * @param {Object|null} snapshot
 * @returns {number|null}
 */
function resolveAvailableDewCount(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return null;
  if (
    typeof snapshot.total_available === "number" &&
    Number.isFinite(snapshot.total_available)
  ) {
    return Math.max(0, Math.trunc(snapshot.total_available));
  }
  const daily = Math.max(0, Number(snapshot.daily_remaining) || 0);
  const permanent =
    snapshot.total_balance !== undefined && snapshot.total_balance !== null
      ? Math.max(0, Number(snapshot.total_balance) || 0)
      : Math.max(0, Number(snapshot.gift_balance) || 0) +
        Math.max(0, Number(snapshot.paid_balance) || 0);
  return daily + permanent;
}

/**
 * 解析当前视频真实时长（秒），优先使用 insightData.duration，否则回退读取播放器 video.duration。
 * @param {Object|null} insightData
 * @returns {number}
 */
function resolveCurrentVideoDurationSeconds(insightData = null) {
  const fromData = Number(insightData?.duration);
  if (Number.isFinite(fromData) && fromData > 0) {
    return fromData;
  }
  const videoEl = document.querySelector("video");
  const fromVideo = Number(videoEl?.duration);
  if (Number.isFinite(fromVideo) && fromVideo > 0) {
    return fromVideo;
  }
  return 0;
}

/**
 * 打开独立收银台或老友领礼页（携带一次性 bind_code 与当前 B 站页面回跳地址）。
 * @param {"pay"|"gift"} pageType
 */
async function openIndewWebPage(pageType) {
  try {
    const targetUrl = await adskipStorage.buildWebPageUrl(pageType, {
      withBindCode: true,
      returnUrl: window.location.href,
    });
    window.open(targetUrl, "_blank", "noopener");
  } catch (err) {
    console.warn("[AdSkip] 跳转收银台/领礼页失败:", err);
    showSubtitleToast("无法打开页面，请稍后再试", "warning");
  }
}

/**
 * 确保前置余额预检前已拿到晨露状态快照（先读本地，若空再向后端静默拉取一次）。
 * @returns {Promise<Object|null>}
 */
async function ensureDewStatusSnapshotLoaded() {
  bindSessionStatusStorageSyncOnce();
  try {
    const sess = await adskipStorage.getSessionStatus();
    activeSessionStatus = sess?.status || "active";
    if (activeSessionStatus !== "active") {
      activeDewStatusSnapshot = null;
      syncDewFooterForSessionStatus(activeSessionStatus);
      return null;
    }
  } catch (_err) {
    // 忽略状态读取异常，继续读取快照
  }
  if (activeDewStatusSnapshot && typeof activeDewStatusSnapshot === "object") {
    return activeDewStatusSnapshot;
  }
  const cached = await adskipStorage.getLatestDewStatus();
  if (cached && typeof cached === "object") {
    activeDewStatusSnapshot = cached;
    syncDewFooter(cached);
    return cached;
  }
  try {
    const res = await adskipStorage.fetchDewStatus();
    if (res?.restricted) {
      activeSessionStatus = "restricted";
      activeDewStatusSnapshot = null;
      syncDewFooterForSessionStatus("restricted");
      return null;
    }
    if (res?.unauthorized) {
      activeSessionStatus = "expired";
      activeDewStatusSnapshot = null;
      syncDewFooterForSessionStatus("expired");
      return null;
    }
    if (res?.ok && res.data?.dew_status) {
      activeSessionStatus = "active";
      activeDewStatusSnapshot = res.data.dew_status;
      syncDewFooter(res.data.dew_status);
      return res.data.dew_status;
    }
  } catch (_err) {
    // 无会话或网络异常时留给后端作最终 SSOT 校验
  }
  return null;
}

/**
 * 临时展开侧栏切至笔记区（不改写 savedCollapsedPreference 默认收起偏好）。
 */
async function revealDockTemporarilyForNotes() {
  if (!document.getElementById("adskip-subtitle-panel")) {
    await ensureSubtitleTimelineUI();
  }
  userManualCollapseState = false;
  applyDockCollapseDOM(false);
  switchDockTab("notes");
}

/**
 * 同步底栏晨露三态微条（静默余额 / <75 暖色提醒 / 0 晨露柔和提示）。
 * @param {Object|null} dewStatus
 */
function syncDewFooter(dewStatus = null) {
  bindSessionStatusStorageSyncOnce();
  if (dewStatus && typeof dewStatus === "object") {
    activeSessionStatus = "active";
    activeDewStatusSnapshot = dewStatus;
  }
  if (activeSessionStatus !== "active") {
    syncDewFooterForSessionStatus(activeSessionStatus);
    return;
  }
  const bar = document.getElementById("adskip-dew-footer-bar");
  const snapshot = activeDewStatusSnapshot;

  if (!snapshot) {
    if (!dewFooterFetchInFlight) {
      dewFooterFetchInFlight = true;
      ensureDewStatusSnapshotLoaded()
        .catch(() => {})
        .finally(() => {
          dewFooterFetchInFlight = false;
        });
    }
    if (bar) {
      bar.textContent = "添置晨露";
      bar.className = "indew-dew-footer-bar";
      bar.title = "点击查看晨露与套餐";
    }
    return;
  }

  if (!bar) return;

  const totalAvail = resolveAvailableDewCount(snapshot) ?? 0;
  const hasFreeSkip = Boolean(snapshot.has_ad_skip_free);
  bar.className = "indew-dew-footer-bar";

  if (totalAvail <= 0) {
    bar.classList.add("is-exhausted");
    bar.textContent = "晨露已用完 · 添置晨露";
    bar.title = "已有广告标记与核心结论预览仍免费可用，点击添置晨露";
  } else if (totalAvail < LOW_DEW_REMINDER_THRESHOLD) {
    bar.classList.add("is-low");
    bar.textContent = `余量 ${totalAvail} 晨露 · 补给`;
    bar.title = hasFreeSkip
      ? "畅享权益生效中；点击随时添置晨露"
      : "每日 0 点重置免费额度；点击随时添置晨露";
  } else {
    bar.innerHTML = hasFreeSkip
      ? `<span>晨露 ${totalAvail}</span><span class="indew-dew-footer-badge">畅享中</span>`
      : `<span>晨露 ${totalAvail}</span>`;
    bar.title = hasFreeSkip
      ? "畅享权益生效中，可直看全站已有完整笔记"
      : "点击添置晨露或查看套餐";
  }
}

/**
 * 构建温和的原位余额不足引导卡（替代旧版大红弹窗）。
 */
function buildInsufficientDewCard(info, options = {}) {
  const card = document.createElement("div");
  card.className = "indew-dew-guide-card";
  if (options.compact) {
    card.classList.add("is-compact");
  }

  const snapshot = activeDewStatusSnapshot;
  const totalAvail = resolveAvailableDewCount(snapshot);
  const needCost = Number(info?.dew_cost) || 0;
  const shortfall = Number(info?.shortfall) || 0;

  const headerEl = document.createElement("div");
  headerEl.className = "indew-dew-guide-header";

  const titleEl = document.createElement("div");
  titleEl.className = "indew-dew-guide-title";
  titleEl.textContent = options.compact
    ? "晨露暂不足以解锁本篇"
    : "当前晨露不足";
  headerEl.appendChild(titleEl);

  if (options.dismissible) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "indew-dew-guide-close";
    closeBtn.title = "关闭提示";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => {
      const btn = document.getElementById("adskip-button");
      if (btn) {
        delete btn.dataset.insufficientDew;
      }
      renderSubtitleTimelinePanel(false);
    });
    headerEl.appendChild(closeBtn);
  }
  card.appendChild(headerEl);

  const descEl = document.createElement("div");
  descEl.className = "indew-dew-guide-desc";
  const parts = [];
  if (totalAvail !== null) {
    parts.push(`当前可用 ${totalAvail} 晨露`);
  }
  if (needCost > 0) {
    parts.push(`本次需 ${needCost}`);
  }
  if (shortfall > 0) {
    parts.push(`还差 ${shortfall}`);
  }
  descEl.textContent =
    parts.length > 0
      ? `${parts.join("，")}。已有广告标记与核心结论预览仍可免费查看。`
      : String(
          info?.message ||
            "当前晨露余额不足。已有广告标记与核心结论预览仍可免费查看。",
        );
  card.appendChild(descEl);

  const actions = document.createElement("div");
  actions.className = "indew-wall-actions";

  const payBtn = document.createElement("button");
  payBtn.type = "button";
  payBtn.className = "indew-wall-btn indew-wall-btn-primary";
  payBtn.textContent = "添置晨露";
  payBtn.addEventListener("click", () => {
    openIndewWebPage("pay");
  });
  actions.appendChild(payBtn);

  const giftBtn = document.createElement("button");
  giftBtn.type = "button";
  giftBtn.className = "indew-wall-btn indew-wall-btn-secondary";
  giftBtn.textContent = "老友领礼";
  giftBtn.addEventListener("click", () => {
    openIndewWebPage("gift");
  });
  actions.appendChild(giftBtn);

  if (
    options.allowAdOnlyFallback &&
    info?.action_mode === "full" &&
    totalAvail !== null &&
    totalAvail >= 1
  ) {
    const adOnlyBtn = document.createElement("button");
    adOnlyBtn.type = "button";
    adOnlyBtn.className = "indew-wall-btn indew-wall-btn-ghost";
    adOnlyBtn.textContent = "用 1 晨露仅识别广告";
    adOnlyBtn.addEventListener("click", () => {
      triggerManualVideoAnalysis("auto_passive");
    });
    actions.appendChild(adOnlyBtn);
  }

  card.appendChild(actions);
  return card;
}

/**
 * 构建非畅享权益期已有笔记的温和裁剪墙与解锁引导卡。
 */
function buildTruncatedWallCard(insightData) {
  const wrap = document.createElement("div");
  wrap.className = "indew-truncated-wall";

  const timelineLen = Array.isArray(insightData?.timeline)
    ? insightData.timeline.length
    : 0;
  const totalCount = Math.max(
    timelineLen,
    Number(insightData?.timeline_total_count) || 0,
  );
  const remainingCount = Math.max(0, totalCount - timelineLen);
  const videoDuration = resolveCurrentVideoDurationSeconds(insightData);
  const unlockCost = adskipStorage.calculateEstimatedAnalyzeDew(
    "full",
    videoDuration,
  );
  const insufficient = insightData?.insufficient_dew?.keep_preview
    ? insightData.insufficient_dew
    : null;

  const hint = document.createElement("div");
  hint.className = "indew-truncated-wall-hint";
  const actions = document.createElement("div");
  actions.className = "indew-wall-actions";

  if (insufficient) {
    // 余额不足时属地原地替换为单一引导态，不再叠罗汉追加黄卡或重复按钮
    const avail = resolveAvailableDewCount(activeDewStatusSnapshot);
    const needCost = Number(insufficient.dew_cost) || unlockCost;
    const shortfall =
      Number(insufficient.shortfall) ||
      (avail !== null ? Math.max(0, needCost - avail) : 0);
    const prefix =
      remainingCount > 0
        ? `以上为免费预览，还余 ${remainingCount} 段内容 · `
        : "以上为免费预览 · ";
    hint.textContent =
      avail !== null
        ? `${prefix}解锁需 ${needCost} 晨露（当前可用 ${avail} 晨露，还差 ${shortfall} 晨露）`
        : `${prefix}解锁需 ${needCost} 晨露，当前余额不足`;
    wrap.appendChild(hint);

    const payBtn = document.createElement("button");
    payBtn.type = "button";
    payBtn.className = "indew-wall-btn indew-wall-btn-primary";
    payBtn.textContent = "添置晨露";
    payBtn.addEventListener("click", () => {
      openIndewWebPage("pay");
    });
    actions.appendChild(payBtn);

    const giftBtn = document.createElement("button");
    giftBtn.type = "button";
    giftBtn.className = "indew-wall-btn indew-wall-btn-secondary";
    giftBtn.textContent = "老友领礼";
    giftBtn.addEventListener("click", () => {
      openIndewWebPage("gift");
    });
    actions.appendChild(giftBtn);

    wrap.appendChild(actions);
    return wrap;
  }

  const hasLoginIdentity = Boolean(activeDewStatusSnapshot?.has_login_identity);
  const incentiveShortTip = String(
    activeDewStatusSnapshot?.login_incentive?.short_tip || "",
  ).trim();
  const baseHint =
    remainingCount > 0
      ? `以上为免费预览，还余 ${remainingCount} 段内容尚未展开`
      : "以上为免费预览，解锁可查看完整笔记";
  hint.textContent =
    !hasLoginIdentity && incentiveShortTip
      ? `${baseHint} · ${incentiveShortTip}`
      : baseHint;
  wrap.appendChild(hint);

  if (!hasLoginIdentity) {
    const loginWallBtn = document.createElement("button");
    loginWallBtn.type = "button";
    loginWallBtn.className = "indew-wall-btn indew-wall-btn-primary";
    loginWallBtn.textContent = "登录免费看全文";
    loginWallBtn.addEventListener("click", () => {
      openIndewWebPage("login");
    });
    actions.appendChild(loginWallBtn);
  }

  const unlockBtn = document.createElement("button");
  unlockBtn.type = "button";
  unlockBtn.className = hasLoginIdentity
    ? "indew-wall-btn indew-wall-btn-primary"
    : "indew-wall-btn indew-wall-btn-secondary";
  unlockBtn.textContent = `用 ${unlockCost} 晨露永久解锁本篇`;
  unlockBtn.addEventListener("click", async () => {
    if (unlockBtn.disabled) return;
    await requestActionWithAccessCheck("unlock_cached", async () => {
      const origText = unlockBtn.textContent;
      unlockBtn.disabled = true;
      unlockBtn.textContent = "解锁中…";
      try {
        await adskipAdDetection.unlockCachedNoteForCurrentVideo();
      } catch (err) {
        console.warn("[AdSkip] 按篇解锁失败:", err);
        showSubtitleToast(err?.message || "解锁失败，请稍后重试", "warning");
      } finally {
        if (unlockBtn.isConnected) {
          unlockBtn.disabled = false;
          unlockBtn.textContent = origText;
        }
      }
    });
  });
  actions.appendChild(unlockBtn);

  const payBtn = document.createElement("button");
  payBtn.type = "button";
  payBtn.className = "indew-wall-btn indew-wall-btn-secondary";
  payBtn.textContent = "添置晨露 · 享畅享权益直看全站";
  payBtn.addEventListener("click", () => {
    openIndewWebPage("pay");
  });
  actions.appendChild(payBtn);

  wrap.appendChild(actions);
  return wrap;
}

const ACTION_ACCESS_RULES = {
  analyze_full: {
    actionMode: "full",
    needConfirm: false,
    unlockCached: false,
    keepPreview: false,
  },
  unlock_cached: {
    actionMode: "full",
    needConfirm: false,
    unlockCached: true,
    keepPreview: true,
  },
  reanalyze: {
    actionMode: "full",
    needConfirm: true,
    unlockCached: false,
    keepPreview: false,
    confirmTitle: "重新生成完整笔记与独立审阅",
    confirmNote: "复用当前字幕",
    confirmOkLabel: "确认",
  },
  transcribe: {
    actionMode: "transcribe",
    needConfirm: true,
    unlockCached: false,
    keepPreview: false,
    confirmTitle: "无字幕语音转录并生成笔记",
    confirmNote: "",
    confirmOkLabel: "确认转录",
  },
  retranscribe: {
    actionMode: "transcribe",
    needConfirm: true,
    unlockCached: false,
    keepPreview: false,
    confirmTitle: "重新听译并分析",
    confirmNote: "",
    confirmOkLabel: "确认重新听译",
  },
};

/**
 * 统一动作访问决策（纯函数，零 UI 副作用）：
 * 按「余额预检 -> 二次确认 -> 放行」返回唯一信号对象，未来接 Logto 只需在此补充 need_login。
 * @param {"analyze_full"|"unlock_cached"|"reanalyze"|"transcribe"|"retranscribe"} actionType
 * @param {{duration?: number, confirmed?: boolean}} [context]
 */
function evaluateActionAccess(actionType, context = {}) {
  const rule = ACTION_ACCESS_RULES[actionType] || ACTION_ACCESS_RULES.analyze_full;
  const duration =
    Number(context.duration) > 0
      ? Number(context.duration)
      : resolveCurrentVideoDurationSeconds(getTimelineInsightData());
  const fullCost = adskipStorage.calculateEstimatedAnalyzeDew("full", duration);
  const transcribeCost =
    rule.actionMode === "transcribe"
      ? adskipStorage.calculateEstimatedTranscribeDew(duration)
      : 0;
  const estimatedCost =
    rule.actionMode === "transcribe" ? transcribeCost + fullCost : fullCost;
  const available = resolveAvailableDewCount(activeDewStatusSnapshot);

  if (available !== null && estimatedCost > 0 && available < estimatedCost) {
    return {
      status: "insufficient_dew",
      actionType,
      actionMode: rule.actionMode,
      estimatedCost,
      available,
      shortfall: estimatedCost - available,
      breakdown: { transcribeCost, fullCost },
      unlockCached: rule.unlockCached,
      keepPreview: rule.keepPreview,
    };
  }
  if (rule.needConfirm && !context.confirmed) {
    return {
      status: "need_confirm",
      actionType,
      actionMode: rule.actionMode,
      estimatedCost,
      available,
      breakdown: { transcribeCost, fullCost },
      confirmTitle: rule.confirmTitle,
      confirmNote: rule.confirmNote,
      confirmOkLabel: rule.confirmOkLabel,
    };
  }
  return {
    status: "allow",
    actionType,
    actionMode: rule.actionMode,
    estimatedCost,
    available,
    breakdown: { transcribeCost, fullCost },
  };
}

/**
 * 侧栏顶部统一内嵌二次确认条（零浏览器原生 confirm）。
 */
function showInlineActionConfirmBar(signal, onConfirm) {
  const signalBar = document.getElementById("adskip-dock-signal-bar");
  const dockBody = document.querySelector(".indew-dock-body");
  if (!dockBody) return;

  const existing = document.getElementById("adskip-inline-action-confirm");
  if (existing) {
    const prevAction = existing.dataset.actionType;
    existing.remove();
    if (prevAction === signal.actionType) {
      return;
    }
  }

  const confirmBar = document.createElement("div");
  confirmBar.id = "adskip-inline-action-confirm";
  confirmBar.dataset.actionType = signal.actionType;
  confirmBar.className = "indew-inline-confirm";

  const textEl = document.createElement("div");
  textEl.className = "indew-inline-confirm-text";
  textEl.textContent =
    signal.actionMode === "transcribe"
      ? `${signal.confirmTitle}，预计消耗 ${signal.estimatedCost} 晨露（听译 ${signal.breakdown.transcribeCost} + 笔记 ${signal.breakdown.fullCost}）`
      : `${signal.confirmTitle}，预计消耗 ${signal.estimatedCost} 晨露（${signal.confirmNote}）`;
  confirmBar.appendChild(textEl);

  const btnRow = document.createElement("div");
  btnRow.className = "indew-inline-confirm-actions";

  const okBtn = document.createElement("button");
  okBtn.type = "button";
  okBtn.className = "indew-wall-btn indew-wall-btn-primary";
  okBtn.textContent = `${signal.confirmOkLabel}（${signal.estimatedCost} 晨露）`;
  okBtn.addEventListener("click", () => {
    confirmBar.remove();
    onConfirm();
  });

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "indew-wall-btn indew-wall-btn-ghost";
  cancelBtn.textContent = "取消";
  cancelBtn.addEventListener("click", () => {
    confirmBar.remove();
  });

  btnRow.appendChild(okBtn);
  btnRow.appendChild(cancelBtn);
  confirmBar.appendChild(btnRow);

  if (signalBar && signalBar.parentNode) {
    signalBar.parentNode.insertBefore(confirmBar, signalBar.nextSibling);
  } else {
    dockBody.prepend(confirmBar);
  }
}

/**
 * 统一动作调度与属地呈现入口：
 * - insufficient_dew：统一移除确认条、关闭设置抽屉、保留原广告态/预览并在笔记区原位展示温和引导卡；
 * - need_confirm：优先调用属地 renderConfirm，否则统一收起设置抽屉并在笔记区顶部弹内嵌确认条；
 * - allow：直接放行执行 onAllow。
 */
async function requestActionWithAccessCheck(actionType, onAllow, options = {}) {
  await ensureDewStatusSnapshotLoaded();
  const signal = evaluateActionAccess(actionType, options);

  if (signal.status === "insufficient_dew") {
    document.getElementById("adskip-inline-action-confirm")?.remove();
    if (window.adskipUIOpsPanel.isOpen()) {
      window.adskipUIOpsPanel.closeOpsDrawer();
    }
    const insufficientInfo = {
      dew_cost: signal.estimatedCost,
      shortfall: signal.shortfall,
      message: "晨露余额不足",
      action_mode: signal.actionMode,
      unlock_cached: signal.unlockCached,
      keep_preview: signal.keepPreview,
    };
    const btn = document.getElementById("adskip-button");
    if (btn) {
      btn.dataset.insufficientDew = JSON.stringify(insufficientInfo);
    }
    await revealDockTemporarilyForNotes();
    await renderSubtitleTimelinePanel(false);
    return { allowed: false, signal };
  }

  if (signal.status === "need_confirm") {
    const proceed = () =>
      requestActionWithAccessCheck(actionType, onAllow, {
        ...options,
        confirmed: true,
      });
    if (typeof options.renderConfirm === "function") {
      options.renderConfirm(signal, proceed);
    } else {
      if (window.adskipUIOpsPanel.isOpen()) {
        window.adskipUIOpsPanel.closeOpsDrawer();
      }
      await revealDockTemporarilyForNotes();
      showInlineActionConfirmBar(signal, proceed);
    }
    return { allowed: false, signal };
  }

  if (typeof onAllow === "function") {
    await onAllow(signal);
  }
  return { allowed: true, signal };
}

/**
 * 展开侧栏并弹出语音转录耗点确认条（供胶囊与外侧耳标统一调用）。
 */
async function requestTranscribeConfirm() {
  await requestActionWithAccessCheck("transcribe", () =>
    adskipAdDetection.triggerTranscribeForCurrentVideoWithToast(),
  );
}

// 双向关联后端策略真相源：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
// 中间「立即分析」默认传 manual_upgrade（遇 v0_legacy_ad / v1_ad_only / v1_no_ad_skip 原地升级为 v1，复用 decision 缓存）
async function triggerManualVideoAnalysis(
  analysisMode = "manual_upgrade",
  options = {},
) {
  if (analysisMode !== "auto_passive" && !options.skipAccessCheck) {
    const actionType =
      analysisMode === "force_reanalyze" ? "reanalyze" : "analyze_full";
    await requestActionWithAccessCheck(
      actionType,
      () => triggerManualVideoAnalysis(analysisMode, { skipAccessCheck: true }),
    );
    return;
  }
  const subtitleData = await adskipAdDetection.getVideoSubtitleData(false);
  if (!subtitleData || !subtitleData.hasSubtitle) {
    showSubtitleToast("当前视频无原生字幕，请点击上方按钮语音转录", "warning");
    return;
  }
  subtitleData.analysisMode = analysisMode;
  await adskipAdDetection.sendDetectionRequest(subtitleData);
}

function appendTimelineEntry(parent, entry, fallbackTime) {
  const entryType = entry.type === "practice" ? "practice" : "takeaway";
  const itemRow = document.createElement("div");
  itemRow.className = `adskip-timeline-item type-${entryType}`;

  const iconSpan = document.createElement("span");
  iconSpan.className = "adskip-item-icon";
  iconSpan.innerHTML = IconManager.render(
    entryType === "practice" ? "insight_practice" : "insight_idea",
    "",
  );
  iconSpan.title = entryType === "practice" ? "实操做法" : "观点结论";
  itemRow.appendChild(iconSpan);

  const textSpan = document.createElement("span");
  textSpan.className = "adskip-item-text";
  textSpan.textContent = entry.text ?? "";
  itemRow.appendChild(textSpan);

  if (typeof entry.score === "number") {
    const itemScoreClass =
      entry.score >= 8 ? "high" : entry.score >= 5 ? "mid" : "low";
    const scoreSpan = document.createElement("span");
    scoreSpan.className = `adskip-item-score score-${itemScoreClass}`;
    scoreSpan.textContent = entry.score;
    scoreSpan.title = `条目评分: ${entry.score}/10`;
    itemRow.appendChild(scoreSpan);
  }

  const reasonMeta = resolveReasonMeta(entry);
  if (reasonMeta) {
    const bubbleSpan = document.createElement("span");
    bubbleSpan.className = `adskip-item-reason-bubble ${reasonMeta.stateClass}`;
    bubbleSpan.innerHTML = IconManager.render(reasonMeta.iconKey, "sm");
    bindHoverTip(bubbleSpan, reasonMeta.text);
    itemRow.appendChild(bubbleSpan);
  }

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "adskip-item-copy-btn";
  copyBtn.title = "复制此条内容";
  copyBtn.innerHTML = IconManager.render("copy", "xs");
  const jumpTime = Number(entry.start_time ?? fallbackTime ?? 0);
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const kind = entryType === "practice" ? "🛠️" : "💡";
    const copyContent = `[${formatSubtitleTime(jumpTime)}] ${kind} ${entry.text || ""}`;
    copyTextWithToast(copyContent, "已复制此条要点");
  });
  itemRow.appendChild(copyBtn);
  itemRow.addEventListener("click", (e) => {
    if (e.target.closest(".adskip-item-copy-btn")) return;
    jumpToPlayerTime(jumpTime);
  });
  parent.appendChild(itemRow);
}

function appendAnchorChips(parent, anchors) {
  if (!anchors.length) return;
  const chipRow = document.createElement("div");
  chipRow.className = "adskip-anchor-chips";
  anchors.forEach((anchor) => {
    const startTime = Number(anchor.start_time);
    const chip = document.createElement("span");
    chip.className = "adskip-anchor-chip";
    chip.innerHTML = `${IconManager.render("eye", "xs indew-icon-inline")}${formatSubtitleTime(startTime)} (${Math.round(Number(anchor.duration))}s)`;
    bindHoverTip(chip, anchorNoteTitle(anchor));
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      jumpToPlayerTime(startTime);
    });
    chipRow.appendChild(chip);
  });
  parent.appendChild(chipRow);
}

function appendTimelineGap(parent, gap) {
  const startTime = Number(gap.start_time);
  const gapRow = document.createElement("div");
  gapRow.className = "adskip-timeline-gap";
  gapRow.title = "点击跳转至该区间起点";
  gapRow.textContent = `⋯ ${formatSubtitleTime(startTime)} - ${formatSubtitleTime(Number(gap.end_time))} 未归入章节（${Math.round(Number(gap.duration))}秒）`;
  gapRow.addEventListener("click", () => jumpToPlayerTime(startTime));
  parent.appendChild(gapRow);
}

function appendAnchorDivider(parent, anchor) {
  const startTime = Number(anchor.start_time);
  const divider = document.createElement("div");
  divider.className = "adskip-subtitle-gap-divider";
  divider.dataset.time = String(startTime);
  bindHoverTip(divider, anchorNoteTitle(anchor));

  const leftLine = document.createElement("span");
  leftLine.className = "adskip-gap-line";
  const pill = document.createElement("span");
  pill.className = "adskip-gap-pill";
  pill.innerHTML = `${IconManager.render("eye", "xs indew-icon-inline")}${formatSubtitleTime(startTime)} - ${formatSubtitleTime(Number(anchor.end_time))} · ${Math.round(Number(anchor.duration))}s`;
  const rightLine = document.createElement("span");
  rightLine.className = "adskip-gap-line";

  divider.appendChild(leftLine);
  divider.appendChild(pill);
  divider.appendChild(rightLine);
  divider.addEventListener("click", () => jumpToPlayerTime(startTime));
  parent.appendChild(divider);
}

function isPlayerFullscreenMode() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    return true;
  }
  const playerContainer = document.querySelector(".bpx-player-container");
  if (!playerContainer) return false;
  const screenMode = playerContainer.getAttribute("data-screen");
  return screenMode === "full" || screenMode === "web";
}

function syncDockFullscreenVisibility() {
  const isFullscreen = isPlayerFullscreenMode();
  const panel = document.getElementById("adskip-subtitle-panel");
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  const peekZone = document.getElementById("adskip-edge-peek-zone");
  if (panel) {
    panel.classList.toggle("is-fullscreen-hidden", isFullscreen);
  }
  if (toggleBtn) {
    toggleBtn.classList.toggle("is-fullscreen-hidden", isFullscreen);
  }
  if (peekZone) {
    peekZone.classList.toggle("is-fullscreen-hidden", isFullscreen);
  }
}

function setupDockFullscreenAutoHide() {
  const playerContainer = document.querySelector(".bpx-player-container");
  if (playerContainer && !dockFullscreenObserver) {
    dockFullscreenObserver = new MutationObserver(() => {
      syncDockFullscreenVisibility();
    });
    dockFullscreenObserver.observe(playerContainer, {
      attributes: true,
      attributeFilter: ["data-screen"],
    });
  }

  if (!fullscreenWatcherBound) {
    fullscreenWatcherBound = true;
    document.addEventListener("fullscreenchange", syncDockFullscreenVisibility);
    document.addEventListener(
      "webkitfullscreenchange",
      syncDockFullscreenVisibility,
    );
  }
  syncDockFullscreenVisibility();
}

function resolveStatusKeyFromButton(button) {
  if (!button) return "prepare";
  const code = button.dataset.status;
  if (code === undefined && button.dataset.hydrated === "0") {
    return "prepare";
  }
  const statusMap = {
    "0": "no-subtitle",
    "1": "no-ads",
    "2": "has-ads",
    "3": "undetected",
    "4": "detecting",
    "5": "prepare",
    "6": "quota-exhausted",
    "7": "content-blocked",
    "8": "account-restricted",
  };
  if (code !== undefined && statusMap[code]) {
    return statusMap[code];
  }
  const classes = [
    "account-restricted",
    "quota-exhausted",
    "content-blocked",
    "detecting",
    "has-ads",
    "no-ads",
    "no-subtitle",
    "prepare",
    "undetected",
  ];
  return classes.find((cls) => button.classList.contains(cls)) || "undetected";
}

function syncDockHydratingClass() {
  const button = document.getElementById("adskip-button");
  const isHydratingSilent = Boolean(
    button && button.dataset.hydrated === "0" && !dockHydrateFallbackTriggered,
  );
  if (!isHydratingSilent && dockHydrateFallbackTimerId) {
    clearTimeout(dockHydrateFallbackTimerId);
    dockHydrateFallbackTimerId = null;
  }
  ["adskip-subtitle-panel", "adskip-subtitle-toggle", "adskip-edge-peek-zone"].forEach(
    (id) => {
      const el = document.getElementById(id);
      if (el) {
        el.classList.toggle("is-hydrating", isHydratingSilent);
      }
    },
  );
}

function syncToggleStatusDot() {
  renderCollapsedToggleCard(getTimelineInsightData());
}

function mountStatusButtonIntoDock() {
  const slot = document.getElementById("adskip-dock-status-slot");
  const button = document.getElementById("adskip-button");
  if (slot && button && button.parentElement !== slot) {
    slot.appendChild(button);
    syncToggleStatusDot();
  }
}

/**
 * 解析耳标/卡片签名共用的状态文案：暂停跳过、处理阶段文案优先于默认文案
 */
function resolveDockStatusLabel(statusKey, button) {
  const statusMeta = DOCK_STATUS_META[statusKey] || DOCK_STATUS_META.undetected;
  const isAutoSkipPaused =
    !currentExceptionState.globalEnabled ||
    currentExceptionState.whitelistEnabled;
  if (statusKey === "has-ads" && isAutoSkipPaused) {
    return statusMeta.pausedLabel;
  }
  if (statusKey === "detecting" && button?.dataset.phaseLabel) {
    return button.dataset.phaseLabel;
  }
  if (statusKey === "content-blocked" && button?.dataset.blockedUiLabel) {
    return button.dataset.blockedUiLabel;
  }
  return statusMeta.label;
}

function buildCollapsedCardSignature(insightData) {
  const button = document.getElementById("adskip-button");
  const statusKey = resolveStatusKeyFromButton(button);
  const statusLabel = resolveDockStatusLabel(statusKey, button);
  const valueScore =
    typeof insightData?.value_score === "number"
      ? insightData.value_score
      : "";
  const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
  const staleSig = staleInfo ? `${staleInfo.label}:${staleInfo.title}` : "";
  return `${activeSessionStatus}|${statusKey}|${statusLabel}|${valueScore}|${staleSig}|${currentExceptionState.globalEnabled ? 1 : 0}|${currentExceptionState.whitelistEnabled ? 1 : 0}|${currentExceptionState.upName || ""}`;
}

function buildExceptionStateKey(state) {
  const io = state.introOutro;
  const ioKey =
    io && io.enabled
      ? `${io.skipIntro ? 1 : 0}:${io.introDuration || 0}:${io.skipOutro ? 1 : 0}:${io.outroDuration || 0}`
      : "0";
  return `${state.globalEnabled !== false ? 1 : 0}|${state.whitelistEnabled ? 1 : 0}|${state.upName || ""}|${ioKey}`;
}

function updateEarPrimaryStatusLabel() {
  const button = document.getElementById("adskip-button");
  const statusKey = resolveStatusKeyFromButton(button);
  if (statusKey !== "has-ads") return;
  const labelSpan = document.querySelector(
    "#adskip-subtitle-toggle .indew-ear-status-text",
  );
  if (!labelSpan) return;
  const statusMeta = DOCK_STATUS_META["has-ads"];
  const isPaused =
    !currentExceptionState.globalEnabled ||
    currentExceptionState.whitelistEnabled;
  labelSpan.textContent = isPaused ? statusMeta.pausedLabel : statusMeta.label;
}

function removeOptimisticAlertPills(kindClass, clickedBtn) {
  if (clickedBtn) {
    clickedBtn.remove();
  }
  document
    .querySelectorAll(
      `#adskip-dock-signal-bar .indew-signal-pill.${kindClass}, #adskip-subtitle-toggle .indew-ear-alert.${kindClass}`,
    )
    .forEach((el) => el.remove());

  const signalBar = document.getElementById("adskip-dock-signal-bar");
  if (signalBar) {
    signalBar.hidden = signalBar.childElementCount === 0;
  }
  const alertsRow = document.querySelector(
    "#adskip-subtitle-toggle .indew-ear-alerts",
  );
  if (alertsRow && alertsRow.childElementCount === 0) {
    alertsRow.remove();
  }
  updateEarPrimaryStatusLabel();
  lastCollapsedCardSignature = buildCollapsedCardSignature(
    getTimelineInsightData(),
  );
}

async function restoreAutoSkipFromSignal(clickedBtn = null) {
  currentExceptionState.globalEnabled = true;
  lastExceptionStateKey = buildExceptionStateKey(currentExceptionState);
  removeOptimisticAlertPills("is-warn", clickedBtn);

  const checkbox = document.getElementById("adskip-toggle");
  if (checkbox) checkbox.checked = true;

  const desc = document.querySelector(".adskip-toggle-desc");
  if (desc) {
    desc.innerHTML = currentExceptionState.whitelistEnabled
      ? `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`
      : `${IconManager.render("check", "sm indew-icon-inline")}自动跳过已启用`;
  }

  try {
    await adskipStorage.setEnabled(true);
    if (currentAdTimestamps.length > 0) {
      adskipVideoMonitor.setupAdSkipMonitor(currentAdTimestamps);
    }
    await adskipAdDetection.syncExceptionBadges();
    showSubtitleToast("已恢复自动跳过", "success");
  } catch (error) {
    lastExceptionStateKey = "";
    lastCollapsedCardSignature = "";
    currentExceptionState.globalEnabled = false;
    if (checkbox) checkbox.checked = false;
    if (desc) {
      desc.innerHTML = `${IconManager.render("pause", "sm indew-icon-inline")}手动模式，可以点击广告区域手动跳过`;
    }
    renderDockHeaderMeta(getTimelineInsightData());
    await adskipAdDetection.syncExceptionBadges().catch(() => {});
    showSubtitleToast(`恢复自动跳过失败：${error?.message || "存储异常"}`, "error");
  }
}

async function disableWhitelistFromSignal(upName, clickedBtn = null) {
  if (!upName) return;
  currentExceptionState.whitelistEnabled = false;
  lastExceptionStateKey = buildExceptionStateKey(currentExceptionState);
  removeOptimisticAlertPills("is-info", clickedBtn);

  const checkbox = document.getElementById("adskip-whitelist-toggle");
  if (checkbox) checkbox.checked = false;

  const desc = document.querySelector(".adskip-toggle-desc");
  if (desc && currentExceptionState.globalEnabled) {
    desc.innerHTML = `${IconManager.render("check", "sm indew-icon-inline")}自动跳过已启用`;
  }

  try {
    await adskipStorage.disableUploaderInWhitelist(upName);
    await adskipAdDetection.syncExceptionBadges();
    showSubtitleToast(`已取消 ${upName} 的白名单`, "info");
  } catch (error) {
    lastExceptionStateKey = "";
    lastCollapsedCardSignature = "";
    currentExceptionState.whitelistEnabled = true;
    if (checkbox) checkbox.checked = true;
    if (desc && currentExceptionState.globalEnabled) {
      desc.innerHTML = `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`;
    }
    renderDockHeaderMeta(getTimelineInsightData());
    await adskipAdDetection.syncExceptionBadges().catch(() => {});
    showSubtitleToast(`取消白名单失败：${error?.message || "存储异常"}`, "error");
  }
}

function clearDockPeekTimers() {
  if (dockPeekOpenTimerId) {
    clearTimeout(dockPeekOpenTimerId);
    dockPeekOpenTimerId = null;
  }
  if (dockPeekCloseTimerId) {
    clearTimeout(dockPeekCloseTimerId);
    dockPeekCloseTimerId = null;
  }
}

function enterDockPeek() {
  clearDockPeekTimers();
  if (isPlayerFullscreenMode()) return;
  const panel = document.getElementById("adskip-subtitle-panel");
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  const peekZone = document.getElementById("adskip-edge-peek-zone");
  if (!panel || !toggleBtn || panel.style.display !== "none") return;

  isDockPeeking = true;
  panel.classList.add("is-peeking");
  panel.style.display = "flex";
  toggleBtn.style.display = "none";
  if (peekZone) peekZone.style.display = "none";
  renderSubtitleTimelinePanel(false).then(() => {
    syncSubtitleTimelineCurrentLine(true);
  });
  syncDockFullscreenVisibility();
}

function exitDockPeek() {
  clearDockPeekTimers();
  if (!isDockPeeking) return;
  const panel = document.getElementById("adskip-subtitle-panel");
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  const peekZone = document.getElementById("adskip-edge-peek-zone");
  isDockPeeking = false;
  if (panel) {
    panel.classList.remove("is-peeking");
    panel.style.display = "none";
  }
  if (toggleBtn) {
    toggleBtn.style.display = "flex";
  }
  if (peekZone) {
    peekZone.style.display = "block";
  }
  window.adskipUIOpsPanel.closeOpsDrawer();
  if (userManualCollapseState === null && !savedCollapsedPreference) {
    applySmartDockCollapse(
      resolveStatusKeyFromButton(document.getElementById("adskip-button")),
    );
    return;
  }
  syncDockFullscreenVisibility();
}

function scheduleDockPeekClose() {
  if (dockPeekCloseTimerId) {
    clearTimeout(dockPeekCloseTimerId);
    dockPeekCloseTimerId = null;
  }
  if (!isDockPeeking || window.adskipUIOpsPanel.isOpen() || isSplitResizing)
    return;
  const copyMenu = document.getElementById("adskip-copy-menu");
  if (copyMenu && copyMenu.classList.contains("open")) return;

  dockPeekCloseTimerId = setTimeout(() => {
    dockPeekCloseTimerId = null;
    if (
      !isDockPeeking ||
      window.adskipUIOpsPanel.isOpen() ||
      isSplitResizing
    )
      return;
    const activeCopyMenu = document.getElementById("adskip-copy-menu");
    if (activeCopyMenu && activeCopyMenu.classList.contains("open")) return;
    exitDockPeek();
  }, 260);
}

function applyDockCollapseDOM(collapsed) {
  clearDockPeekTimers();
  isDockPeeking = false;
  syncDockHydratingClass();
  const panel = document.getElementById("adskip-subtitle-panel");
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  const peekZone = document.getElementById("adskip-edge-peek-zone");
  if (!panel || !toggleBtn) return;
  panel.classList.remove("is-peeking");
  panel.style.display = collapsed ? "none" : "flex";
  toggleBtn.style.display = collapsed ? "flex" : "none";
  if (peekZone) {
    peekZone.style.display = collapsed ? "block" : "none";
  }
  if (collapsed) {
    window.adskipUIOpsPanel.closeOpsDrawer();
  }
  syncDockFullscreenVisibility();
}

function applySmartDockCollapse(statusKey) {
  if (isDockPeeking) return;
  const currentVid = adskipUtils.getCurrentVideoId().id || "";
  if (smartCollapseVideoId !== currentVid) {
    smartCollapseVideoId = currentVid;
    userManualCollapseState = null;
  }

  let shouldCollapse = false;
  if (userManualCollapseState !== null) {
    shouldCollapse = userManualCollapseState;
  } else if (savedCollapsedPreference === true) {
    shouldCollapse = true;
  } else {
    const isStillHydrating =
      document.getElementById("adskip-button")?.dataset.hydrated === "0";
    shouldCollapse =
      isStillHydrating ||
      statusKey === "undetected" ||
      statusKey === "no-subtitle";
  }

  applyDockCollapseDOM(shouldCollapse);
}

function renderDockSignalBar() {
  const signalBar = document.getElementById("adskip-dock-signal-bar");
  if (!signalBar) return;

  signalBar.innerHTML = "";

  if (!currentExceptionState.globalEnabled) {
    const pausePill = document.createElement("button");
    pausePill.type = "button";
    pausePill.className = "indew-signal-pill is-warn";
    pausePill.title = "自动跳过已暂停，点击恢复自动跳过";
    pausePill.innerHTML = `${IconManager.render("pause", "xs indew-icon-inline")}<span>暂停跳过</span>${IconManager.render("close", "xs indew-pill-close")}`;
    pausePill.addEventListener("click", (e) => {
      e.stopPropagation();
      restoreAutoSkipFromSignal(pausePill);
    });
    signalBar.appendChild(pausePill);
  }

  if (currentExceptionState.whitelistEnabled && currentExceptionState.upName) {
    const wlPill = document.createElement("button");
    wlPill.type = "button";
    wlPill.className = "indew-signal-pill is-info";
    wlPill.title = `UP主 ${currentExceptionState.upName} 在白名单中（仅手动跳过），点击取消`;
    wlPill.innerHTML = `${IconManager.render("dot_whitelist", "xs indew-icon-inline")}<span>白名单</span>${IconManager.render("close", "xs indew-pill-close")}`;
    wlPill.addEventListener("click", (e) => {
      e.stopPropagation();
      disableWhitelistFromSignal(currentExceptionState.upName, wlPill);
    });
    signalBar.appendChild(wlPill);
  }

  const io = currentExceptionState.introOutro;
  if (io && io.enabled) {
    const parts = [];
    if (io.skipIntro && io.introDuration > 0) {
      parts.push(`片头${io.introDuration}s`);
    }
    if (io.skipOutro && io.outroDuration > 0) {
      parts.push(`片尾${io.outroDuration}s`);
    }
    if (parts.length > 0) {
      const ioPill = document.createElement("button");
      ioPill.type = "button";
      ioPill.className = "indew-signal-pill is-subtle";
      ioPill.title = `当前 UP 主已启用跳过${parts.join("、")}，点击打开设置`;
      ioPill.innerHTML = `${IconManager.render("ad_skip", "xs indew-icon-inline")}<span>已跳过 ${parts.join(" / ")}</span>`;
      ioPill.addEventListener("click", (e) => {
        e.stopPropagation();
        window.adskipUIOpsPanel.openOpsDrawer();
      });
      signalBar.appendChild(ioPill);
    }
  }

  signalBar.hidden = signalBar.childElementCount === 0;
}

function renderCollapsedToggleCard(insightData) {
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  if (!toggleBtn) return;
  syncDockHydratingClass();

  const cardSignature = buildCollapsedCardSignature(insightData);
  if (
    toggleBtn.childElementCount > 0 &&
    cardSignature === lastCollapsedCardSignature
  ) {
    return;
  }
  lastCollapsedCardSignature = cardSignature;

  const button = document.getElementById("adskip-button");
  const statusKey = resolveStatusKeyFromButton(button);
  const statusMeta = DOCK_STATUS_META[statusKey] || DOCK_STATUS_META.undetected;
  const isUnconnectedSession =
    (activeSessionStatus === "expired" ||
      activeSessionStatus === "manual_logout") &&
    (statusKey === "undetected" || statusKey === "prepare");
  const statusLabel = isUnconnectedSession
    ? activeSessionStatus === "expired"
      ? "连接已失效"
      : "已退出"
    : resolveDockStatusLabel(statusKey, button);
  const displayIconKey = isUnconnectedSession ? "btn_ban" : statusMeta.iconKey;

  toggleBtn.innerHTML = "";

  const mainRow = document.createElement("div");
  mainRow.className = "indew-ear-main";

  const iconBadge = document.createElement("span");
  iconBadge.className = `indew-ear-status-icon status-${statusKey}`;
  iconBadge.innerHTML = IconManager.render(displayIconKey, "xs");
  mainRow.appendChild(iconBadge);

  const labelSpan = document.createElement("span");
  labelSpan.className = "indew-ear-status-text";
  labelSpan.textContent = statusLabel;
  mainRow.appendChild(labelSpan);

  const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
  if (staleInfo) {
    const staleTag = document.createElement("span");
    staleTag.className = "indew-ear-alert is-stale";
    const lagDays = Number(insightData?.time_context?.["发布滞后天数"] ?? NaN);
    const shortStale = Number.isFinite(lagDays) && lagDays >= 14 ? "冷饭" : "旧闻";
    staleTag.title = staleInfo.title;
    staleTag.innerHTML = `${IconManager.render("stale_news", "xs indew-icon-inline")}<span>${shortStale}</span>`;
    mainRow.appendChild(staleTag);
  }

  const valueScore =
    typeof insightData?.value_score === "number"
      ? insightData.value_score
      : null;
  if (valueScore !== null) {
    const scoreClass =
      valueScore >= 8 ? "high" : valueScore >= 5 ? "mid" : "low";
    const scoreBadge = document.createElement("span");
    scoreBadge.className = `adskip-badge-score score-${scoreClass}`;
    scoreBadge.textContent = `${valueScore}分`;
    scoreBadge.title = `内容评分：${valueScore}/10（点击展开手书详情）`;
    mainRow.appendChild(scoreBadge);
  }

  toggleBtn.appendChild(mainRow);

  const alertsRow = document.createElement("div");
  alertsRow.className = "indew-ear-alerts";

  if (isUnconnectedSession) {
    const loginBtn = document.createElement("button");
    loginBtn.type = "button";
    loginBtn.className = "indew-ear-action-btn";
    loginBtn.title = "点击前往登录页重新连接账号";
    loginBtn.textContent = "去登录";
    loginBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      loginBtn.blur();
      try {
        const targetUrl = await adskipStorage.buildWebPageUrl("login", {
          withBindCode: false,
          returnUrl: window.location.href,
        });
        window.open(targetUrl, "_blank", "noopener");
      } catch (_err) {
        await ensureDockReadyForOps();
        showSubtitleToast("请打开插件弹窗重新登录或连接账号", "warning");
      }
    });
    alertsRow.appendChild(loginBtn);
  } else if (statusKey === "undetected") {
    const detectBtn = document.createElement("button");
    detectBtn.type = "button";
    detectBtn.className = "indew-ear-action-btn";
    detectBtn.title = "点击直接分析本片广告与要点";
    detectBtn.textContent = "立即检测";
    detectBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      detectBtn.blur();
      adskipAdDetection.triggerManualDetectionForCurrentVideo();
    });
    alertsRow.appendChild(detectBtn);
  } else if (statusKey === "no-subtitle") {
    const transcribeBtn = document.createElement("button");
    transcribeBtn.type = "button";
    transcribeBtn.className = "indew-ear-action-btn";
    transcribeBtn.title = "无原生字幕，点击查看转录消耗并确认";
    transcribeBtn.textContent = "语音转录";
    transcribeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      transcribeBtn.blur();
      requestTranscribeConfirm();
    });
    alertsRow.appendChild(transcribeBtn);
  } else if (statusKey === "quota-exhausted") {
    const topupBtn = document.createElement("button");
    topupBtn.type = "button";
    topupBtn.className = "indew-ear-action-btn";
    topupBtn.title = "晨露不足已暂停自动识别广告，点击展开侧栏补给";
    topupBtn.textContent = "去补给";
    topupBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      topupBtn.blur();
      await ensureDockReadyForOps();
      switchDockTab("notes");
      await renderSubtitleTimelinePanel(false);
    });
    alertsRow.appendChild(topupBtn);
  }

  if (!currentExceptionState.globalEnabled) {
    const pauseBtn = document.createElement("button");
    pauseBtn.type = "button";
    pauseBtn.className = "indew-ear-alert is-warn";
    pauseBtn.title = "已暂停自动跳过，点击恢复自动跳过";
    pauseBtn.innerHTML = `${IconManager.render("pause", "xs indew-icon-inline")}<span>暂停跳过</span>${IconManager.render("close", "xs indew-pill-close")}`;
    pauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      pauseBtn.blur();
      restoreAutoSkipFromSignal(pauseBtn);
    });
    alertsRow.appendChild(pauseBtn);
  }

  if (currentExceptionState.whitelistEnabled && currentExceptionState.upName) {
    const wlBtn = document.createElement("button");
    wlBtn.type = "button";
    wlBtn.className = "indew-ear-alert is-info";
    wlBtn.title = `当前 UP 主（${currentExceptionState.upName}）在白名单免跳，点击取消`;
    wlBtn.innerHTML = `${IconManager.render("dot_whitelist", "xs indew-icon-inline")}<span>白名单</span>${IconManager.render("close", "xs indew-pill-close")}`;
    wlBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      wlBtn.blur();
      disableWhitelistFromSignal(currentExceptionState.upName, wlBtn);
    });
    alertsRow.appendChild(wlBtn);
  }

  if (alertsRow.childElementCount > 0) {
    toggleBtn.appendChild(alertsRow);
  }
}

function syncExceptionState(state) {
  const nextState = {
    globalEnabled: state.globalEnabled !== false,
    whitelistEnabled: Boolean(state.whitelistEnabled),
    upName: String(state.upName || ""),
    introOutro: state.introOutro || null,
  };
  const nextKey = buildExceptionStateKey(nextState);
  if (nextKey === lastExceptionStateKey) {
    return;
  }
  lastExceptionStateKey = nextKey;
  currentExceptionState = nextState;
  renderDockHeaderMeta(getTimelineInsightData());
}

function applyNotesSplitLayout() {
  const insightPane = document.getElementById("adskip-pane-insight");
  const subtitlesPane = document.getElementById("adskip-pane-subtitles");
  const resizer = document.getElementById("adskip-split-resizer");
  const insightToggle = document.getElementById("adskip-pane-insight-toggle");
  const subtitlesToggle = document.getElementById(
    "adskip-pane-subtitles-toggle",
  );

  if (insightPane) {
    insightPane.classList.toggle("is-collapsed", insightPaneCollapsed);
    if (insightPaneCollapsed) {
      insightPane.style.flex = "0 0 auto";
    } else if (subtitlesPaneCollapsed) {
      insightPane.style.flex = "1 1 auto";
    } else {
      insightPane.style.flex = `0 0 ${insightSplitRatio}%`;
    }
  }
  if (subtitlesPane) {
    subtitlesPane.classList.toggle("is-collapsed", subtitlesPaneCollapsed);
    if (subtitlesPaneCollapsed) {
      subtitlesPane.style.flex = "0 0 auto";
    } else {
      subtitlesPane.style.flex = "1 1 0%";
    }
  }
  if (resizer) {
    resizer.hidden = insightPaneCollapsed || subtitlesPaneCollapsed;
  }
  if (insightToggle) {
    insightToggle.textContent = insightPaneCollapsed ? "展开 ▾" : "收起 ▴";
  }
  if (subtitlesToggle) {
    subtitlesToggle.textContent = subtitlesPaneCollapsed ? "展开 ▾" : "收起 ▴";
  }
}

function switchDockTab(tabName) {
  const validTabs = ["notes", "journal"];
  const targetTab = validTabs.includes(tabName) ? tabName : "notes";
  currentDockTab = targetTab;

  const tablist = document.getElementById("adskip-dock-tablist");
  if (tablist) {
    tablist.querySelectorAll('[role="tab"]').forEach((tabBtn) => {
      const selected = tabBtn.dataset.tab === targetTab;
      tabBtn.setAttribute("aria-selected", selected ? "true" : "false");
    });
  }

  validTabs.forEach((name) => {
    const tabPanel = document.getElementById(`adskip-tab-panel-${name}`);
    if (tabPanel) {
      tabPanel.hidden = name !== targetTab;
    }
  });

  if (targetTab === "notes") {
    syncSubtitleTimelineCurrentLine();
  }
}

function renderDockHeaderMeta(insightData) {
  mountStatusButtonIntoDock();
  syncToggleStatusDot();
  renderDockSignalBar();
  renderCollapsedToggleCard(insightData);
  applySmartDockCollapse(
    resolveStatusKeyFromButton(document.getElementById("adskip-button")),
  );

  const reanalyzeBtn = document.getElementById("adskip-dock-reanalyze-btn");

  if (reanalyzeBtn) {
    const videoStatus = insightData?.video_status ?? null;
    const showReanalyzeBtn =
      videoStatus === null ||
      videoStatus === 1 ||
      videoStatus === 2 ||
      videoStatus === 3;
    reanalyzeBtn.style.display = showReanalyzeBtn ? "inline-flex" : "none";
    const videoDuration = resolveCurrentVideoDurationSeconds(insightData);
    const estCost = adskipStorage.calculateEstimatedAnalyzeDew(
      "full",
      videoDuration,
    );
    reanalyzeBtn.title = `重新生成完整笔记与独立审阅（预计消耗 ${estCost} 晨露，复用当前字幕）`;
  }
}

function renderSubtitleInsightPanel(insightData) {
  const panel = document.getElementById("adskip-subtitle-insight");
  if (!panel) return;

  const timeline = Array.isArray(insightData?.timeline)
    ? insightData.timeline
    : [];
  const timelineGaps = Array.isArray(insightData?.timeline_gaps)
    ? insightData.timeline_gaps
    : [];
  const visualAnchors = Array.isArray(insightData?.visual_anchors)
    ? insightData.visual_anchors
    : [];
  const valueScore =
    typeof insightData?.value_score === "number"
      ? insightData.value_score
      : null;
  const recommendationReason =
    typeof insightData?.recommendation_reason === "string"
      ? insightData.recommendation_reason.trim()
      : "";
  const mainPoint =
    typeof insightData?.main_point === "string"
      ? insightData.main_point.trim()
      : "";

  const highlightAds = getCurrentAdRanges().filter(shouldDisplayAdHighlight);
  const hasTimeline = timeline.length > 0 || highlightAds.length > 0;
  const videoStatus = insightData?.video_status ?? null;

  panel.innerHTML = "";
  panel.style.display = "flex";

  const bodyWrap = document.createElement("div");
  bodyWrap.className = "adskip-subtitle-insight-body";
  bodyWrap.addEventListener(
    "scroll",
    () => {
      if (!insightOutlineProgrammaticScroll) {
        insightOutlineManualLock = true;
      }
    },
    { passive: true },
  );
  bodyWrap.addEventListener(
    "wheel",
    () => {
      insightOutlineManualLock = true;
    },
    { passive: true },
  );

  // 余额不足原位引导卡（独立于空态，覆盖「已处理广告」「已有全文」「重跑/重听译不足」全场景；
  // 若是裁剪墙按篇解锁不足，则交由 buildTruncatedWallCard 原地替换，避免叠双卡片）
  const showStandaloneInsufficientCard =
    Boolean(insightData?.insufficient_dew) &&
    !(insightData.truncated && insightData.insufficient_dew.keep_preview);
  if (showStandaloneInsufficientCard) {
    const alreadyDetectedAds = videoStatus === 1 || videoStatus === 2;
    const hasExistingContent =
      hasTimeline || Boolean(mainPoint) || Boolean(recommendationReason);
    bodyWrap.appendChild(
      buildInsufficientDewCard(insightData.insufficient_dew, {
        allowAdOnlyFallback: !alreadyDetectedAds,
        dismissible: hasExistingContent,
      }),
    );
  }

  const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
  const needStandaloneScore = valueScore !== null && !recommendationReason;
  if (staleInfo || needStandaloneScore) {
    const metaRow = document.createElement("div");
    metaRow.className = "indew-content-meta-row";
    if (needStandaloneScore) {
      const scoreClass =
        valueScore >= 8 ? "high" : valueScore >= 5 ? "mid" : "low";
      const scoreBadge = document.createElement("span");
      scoreBadge.className = `adskip-badge-score score-${scoreClass}`;
      scoreBadge.textContent = `内容评分 ${valueScore}/10`;
      scoreBadge.title = `大模型综合内容评价评分：${valueScore}/10`;
      metaRow.appendChild(scoreBadge);
    }
    if (staleInfo) {
      const staleBadge = document.createElement("span");
      staleBadge.className = "adskip-stale-badge";
      staleBadge.innerHTML = `${IconManager.render("stale_news", "xs indew-icon-inline")}${staleInfo.label}`;
      staleBadge.title = staleInfo.title;
      metaRow.appendChild(staleBadge);
    }
    bodyWrap.appendChild(metaRow);
  }

  // 【第一层：讲了什么】全片核心结论
  if (mainPoint) {
    const pointSection = document.createElement("div");
    pointSection.className =
      "adskip-subtitle-insight-section adskip-summary-section";

    const pointTitle = document.createElement("div");
    pointTitle.className = "adskip-subtitle-insight-title";
    pointTitle.textContent = "核心结论";

    const pointText = document.createElement("div");
    pointText.className = "adskip-subtitle-insight-reason";
    pointText.textContent = mainPoint;

    pointSection.appendChild(pointTitle);
    pointSection.appendChild(pointText);
    bodyWrap.appendChild(pointSection);
  }

  // 【第二层：值不值得看】审阅评价，默认收起，低分时默认展开
  if (recommendationReason) {
    const verdictSection = document.createElement("details");
    verdictSection.className =
      "adskip-subtitle-insight-section adskip-verdict-section";
    verdictSection.open = valueScore !== null && valueScore < 5;

    const verdictTitle = document.createElement("summary");
    verdictTitle.className =
      "adskip-subtitle-insight-title adskip-verdict-title";

    const verdictLabel = document.createElement("span");
    verdictLabel.textContent = "审阅评价";
    verdictTitle.appendChild(verdictLabel);

    if (valueScore !== null) {
      const scoreClass =
        valueScore >= 8 ? "high" : valueScore >= 5 ? "mid" : "low";
      const scoreBadge = document.createElement("span");
      scoreBadge.className = `adskip-badge-score score-${scoreClass}`;
      scoreBadge.textContent = `内容评分 ${valueScore}/10`;
      scoreBadge.title = `大模型综合内容评价评分：${valueScore}/10`;
      verdictTitle.appendChild(scoreBadge);
    }

    const verdictText = document.createElement("div");
    verdictText.className = "adskip-verdict-text";
    verdictText.textContent = recommendationReason;

    verdictSection.appendChild(verdictTitle);
    verdictSection.appendChild(verdictText);
    bodyWrap.appendChild(verdictSection);
  }

  // 【第三层：挑着看】新版 Timeline 树状骨架
  if (hasTimeline) {
    const timelineSection = document.createElement("div");
    timelineSection.className =
      "adskip-subtitle-insight-section adskip-timeline-section";

    const navTitleWrap = document.createElement("div");
    navTitleWrap.className = "adskip-timeline-title-wrap";

    const navTitle = document.createElement("div");
    navTitle.className = "adskip-subtitle-insight-title";
    navTitle.textContent = "全片时间轴大纲";
    navTitleWrap.appendChild(navTitle);

    timelineSection.appendChild(navTitleWrap);

    const timelineContainer = document.createElement("div");
    timelineContainer.className = "adskip-timeline-container";

    const renderNodes = [];
    timeline.forEach((segment) => {
      renderNodes.push({
        kind: "segment",
        start: Number(segment.start_time ?? 0),
        order: 0,
        segment,
      });
    });
    highlightAds.forEach((ad) => {
      renderNodes.push({
        kind: "ad_highlight",
        start: ad.start,
        order: 0,
        ad,
      });
    });
    timelineGaps.forEach((gap) => {
      renderNodes.push({
        kind: "gap",
        start: Number(gap.start_time ?? 0),
        order: 1,
        gap,
      });
    });
    renderNodes.sort((a, b) => a.start - b.start || a.order - b.order);

    renderNodes.forEach((node) => {
      if (node.kind === "gap") {
        appendTimelineGap(timelineContainer, node.gap);
        return;
      }
      if (node.kind === "ad_highlight") {
        const ad = node.ad;
        const segBox = document.createElement("div");
        segBox.className =
          "adskip-timeline-segment is-single type-takeaway adskip-timeline-ad-highlight";
        segBox.dataset.startTime = String(ad.start);
        segBox.dataset.endTime = String(ad.end);

        const segHeader = document.createElement("div");
        segHeader.className = "adskip-timeline-seg-header";
        segHeader.title = "点击跳转至本段起始";

        const segTopRow = document.createElement("div");
        segTopRow.className = "adskip-timeline-seg-top";

        const timeSpan = document.createElement("span");
        timeSpan.className = "adskip-seg-time";
        timeSpan.textContent = `${formatSubtitleTime(ad.start)} - ${formatSubtitleTime(ad.end)}`;
        segTopRow.appendChild(timeSpan);

        const adBadge = document.createElement("span");
        adBadge.className = "adskip-seg-ad-note-badge";
        adBadge.textContent = "广告时段";
        segTopRow.appendChild(adBadge);

        const segCopyBtn = document.createElement("button");
        segCopyBtn.type = "button";
        segCopyBtn.className = "adskip-seg-copy-btn";
        segCopyBtn.title = "复制本段 Markdown";
        segCopyBtn.innerHTML = `${IconManager.render("copy", "xs indew-icon-inline")}复制本段`;
        segCopyBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          copyTextWithToast(formatAdHighlightMarkdown(ad), "已复制本段内容");
        });
        segTopRow.appendChild(segCopyBtn);
        segHeader.appendChild(segTopRow);
        segHeader.addEventListener("click", (e) => {
          if (e.target.closest(".adskip-seg-copy-btn")) return;
          jumpToPlayerTime(ad.start);
        });
        segBox.appendChild(segHeader);

        const itemsList = document.createElement("div");
        itemsList.className = "adskip-timeline-items-list";
        appendTimelineEntry(
          itemsList,
          {
            type: "takeaway",
            text: ad.non_ad_content,
            score: ad.score,
            reason: ad.reason,
            start_time: ad.start,
          },
          ad.start,
        );
        segBox.appendChild(itemsList);
        timelineContainer.appendChild(segBox);
        return;
      }

      const segment = node.segment;
      const segBox = document.createElement("div");
      const items = Array.isArray(segment.items) ? segment.items : [];
      const grouped = items.length >= 2;
      segBox.className = grouped
        ? "adskip-timeline-segment is-group"
        : `adskip-timeline-segment is-single type-${segment.type === "practice" ? "practice" : "takeaway"}`;

      const segHeader = document.createElement("div");
      segHeader.className = "adskip-timeline-seg-header";
      segHeader.title = "点击跳转至本段起始";

      const segTopRow = document.createElement("div");
      segTopRow.className = "adskip-timeline-seg-top";

      const startTimeSec = Number(segment.start_time ?? 0);
      const endTimeSec = Number(segment.end_time ?? 0);
      segBox.dataset.startTime = String(startTimeSec);
      segBox.dataset.endTime = String(endTimeSec);
      const timeSpan = document.createElement("span");
      timeSpan.className = "adskip-seg-time";
      timeSpan.textContent = `${formatSubtitleTime(startTimeSec)} - ${formatSubtitleTime(endTimeSec)}`;
      segTopRow.appendChild(timeSpan);

      const segCopyBtn = document.createElement("button");
      segCopyBtn.type = "button";
      segCopyBtn.className = "adskip-seg-copy-btn";
      segCopyBtn.title = "复制本段 Markdown";
      segCopyBtn.innerHTML = `${IconManager.render("copy", "xs indew-icon-inline")}复制本段`;
      segCopyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const md = formatSegmentMarkdown(segment, visualAnchors);
        copyTextWithToast(md, "已复制本段内容");
      });
      segTopRow.appendChild(segCopyBtn);
      segHeader.appendChild(segTopRow);

      if (grouped) {
        const summarySpan = document.createElement("span");
        summarySpan.className = "adskip-seg-statement";
        summarySpan.textContent = segment.summary || "";
        segHeader.appendChild(summarySpan);
      }
      segHeader.addEventListener("click", (e) => {
        if (e.target.closest(".adskip-seg-copy-btn")) return;
        jumpToPlayerTime(startTimeSec);
      });
      segBox.appendChild(segHeader);

      const itemsList = document.createElement("div");
      itemsList.className = "adskip-timeline-items-list";
      if (grouped) {
        items.forEach((item, index) => {
          appendTimelineEntry(itemsList, item, startTimeSec);
          const itemStart = Number(item.start_time ?? startTimeSec);
          const itemEnd =
            index + 1 < items.length
              ? Number(items[index + 1].start_time)
              : endTimeSec;
          appendAnchorChips(
            itemsList,
            anchorsWithin(visualAnchors, itemStart, itemEnd),
          );
        });
      } else {
        appendTimelineEntry(itemsList, segment, startTimeSec);
        appendAnchorChips(
          itemsList,
          anchorsWithin(visualAnchors, startTimeSec, endTimeSec),
        );
      }
      segBox.appendChild(itemsList);
      timelineContainer.appendChild(segBox);
    });

    timelineSection.appendChild(timelineContainer);
    bodyWrap.appendChild(timelineSection);
  }

  // 非畅享权益期已有笔记：在已展示的核心结论与前 3 条大纲下方落位柔和裁剪墙与双入口引导
  if (insightData?.truncated && (mainPoint || timeline.length > 0)) {
    bodyWrap.appendChild(buildTruncatedWallCard(insightData));
  }

  // 按当前视频真实状态展示空状态提示，避免无字幕或分析中出现误导按钮
  if (!hasTimeline && !mainPoint && !recommendationReason) {
    const emptySection = document.createElement("div");
    emptySection.className =
      "adskip-subtitle-insight-section adskip-insight-empty-section";
    if (showStandaloneInsufficientCard) {
      // 已在面板顶部渲染原位余额不足引导卡，空态不再重复渲染
    } else if (videoStatus === 6) {
      emptySection.appendChild(
        buildInsufficientDewCard(insightData?.insufficient_dew, {
          allowAdOnlyFallback: true,
        }),
      );
      bodyWrap.appendChild(emptySection);
    } else {
      let emptyHint = "暂无当前视频的大纲与评价数据";
      let showAnalyzeBtn = true;
      if (activeSessionStatus === "restricted") {
        emptyHint =
          "当前账号已被限制使用，暂无法自动识别广告或生成新笔记（请打开插件弹窗查看详情）";
        showAnalyzeBtn = false;
      } else if (activeSessionStatus === "expired") {
        emptyHint =
          "当前设备连接已失效，请打开插件弹窗重新登录或连接账号";
        showAnalyzeBtn = false;
      } else if (activeSessionStatus === "manual_logout") {
        emptyHint =
          "已退出当前账号，请打开插件弹窗重新登录后继续使用";
        showAnalyzeBtn = false;
      } else if (videoStatus === 5) {
        emptyHint =
          "准备中，即将自动识别广告（如需完整笔记可稍后点击生成）";
        showAnalyzeBtn = false;
      } else if (videoStatus === 4) {
        emptyHint = "正在提取视频结构与要点，请稍候…";
        showAnalyzeBtn = false;
      } else if (videoStatus === 0) {
        emptyHint = "当前视频无原生字幕，可点击上方按钮进行语音转录";
        showAnalyzeBtn = false;
      } else if (videoStatus === 7) {
        emptyHint =
          insightData?.blocked_user_message ||
          "因涉及敏感内容，受安全规范限制，无法生成手书大纲与广告标记。（未消耗晨露）";
        showAnalyzeBtn = false;
      } else if (insightData?.failure_message) {
        emptyHint = insightData.failure_message;
      }

      const videoDuration = resolveCurrentVideoDurationSeconds(insightData);
      const estAnalyzeCost = adskipStorage.calculateEstimatedAnalyzeDew(
        "full",
        videoDuration,
      );

      if (videoStatus === 0) {
        const tCost = adskipStorage.calculateEstimatedTranscribeDew(videoDuration);
        const totalTranscribeCost = tCost + estAnalyzeCost;
        emptyHint = "当前视频无原生字幕，可语音转录并生成完整笔记";
        emptySection.innerHTML = `
          <div class="adskip-insight-empty-box">
            <span>${emptyHint}</span>
            <button type="button" class="adskip-trigger-analyze-btn">语音转录并生成笔记（消耗 ${totalTranscribeCost} 晨露）</button>
          </div>
        `;
        const transcribeEmptyBtn = emptySection.querySelector(
          ".adskip-trigger-analyze-btn",
        );
        if (transcribeEmptyBtn) {
          transcribeEmptyBtn.addEventListener("click", () => {
            requestTranscribeConfirm();
          });
        }
        bodyWrap.appendChild(emptySection);
      } else {
        emptySection.innerHTML = `
          <div class="adskip-insight-empty-box">
            <span>${emptyHint}</span>
            ${showAnalyzeBtn ? `<button type="button" class="adskip-trigger-analyze-btn">生成完整笔记（消耗 ${estAnalyzeCost} 晨露）</button>` : ""}
          </div>
        `;
        const triggerBtn = emptySection.querySelector(
          ".adskip-trigger-analyze-btn",
        );
        if (triggerBtn) {
          triggerBtn.addEventListener("click", () => {
            triggerManualVideoAnalysis("manual_upgrade");
          });
        }
        bodyWrap.appendChild(emptySection);
      }
    }
  }

  panel.appendChild(bodyWrap);
}

function isRowVisibleInList(row, list) {
  if (!row || !list) return false;
  const rowRect = row.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  return rowRect.top >= listRect.top && rowRect.bottom <= listRect.bottom;
}

function getVisibleTimeRange(list) {
  if (!list) return null;
  const rows = Array.from(list.querySelectorAll(".adskip-subtitle-item"));
  if (!rows.length) return null;

  const listRect = list.getBoundingClientRect();
  const visible = rows.filter((row) => {
    const rect = row.getBoundingClientRect();
    return rect.bottom >= listRect.top && rect.top <= listRect.bottom;
  });
  if (!visible.length) return null;
  const times = visible
    .map((row) => Number(row.dataset.time || 0))
    .filter((v) => !Number.isNaN(v));
  if (!times.length) return null;
  return {
    startTime: Math.min(...times),
    endTime: Math.max(...times),
  };
}

async function renderSubtitleTimelinePanel(forceRefresh = false) {
  const panel = document.getElementById("adskip-subtitle-panel");
  const list = document.getElementById("adskip-subtitle-list");
  if (!panel || !list) return;

  mountStatusButtonIntoDock();
  syncToggleStatusDot();

  const currentVideoId = adskipUtils.getCurrentVideoId().id || "";
  const adRanges = getCurrentAdRanges();
  const insightData = getTimelineInsightData();
  const adHash = adRanges
    .map(
      (item) =>
        `${item.start}-${item.end}:${item.integration}:${item.non_ad_content}:${item.score ?? ""}:${item.reason}`,
    )
    .join("|");
  const insightHash = buildInsightHash(insightData);

  if (
    !forceRefresh &&
    subtitleTimelineVideoId === currentVideoId &&
    subtitleTimelineLastAdHash === adHash &&
    subtitleTimelineLastInsightHash === insightHash
  ) {
    return;
  }

  const subtitleData = await adskipAdDetection
    .getVideoSubtitleData(forceRefresh)
    .catch(() => null);
  const subtitles = subtitleData?.subtitle_contents?.[0] || [];
  const subtitleHash = subtitles.length
    ? `${subtitles.length}_${subtitles[0]?.from || 0}_${subtitles[subtitles.length - 1]?.from || 0}`
    : "0";

  if (
    !forceRefresh &&
    subtitleTimelineVideoId === currentVideoId &&
    subtitleTimelineLastSubtitleHash === subtitleHash &&
    subtitleTimelineLastAdHash === adHash &&
    subtitleTimelineLastInsightHash === insightHash
  ) {
    return;
  }

  if (subtitleTimelineVideoId !== currentVideoId || adRanges.length === 0) {
    revealedAdRangeKeys.clear();
  }
  subtitleTimelineVideoId = currentVideoId;
  subtitleTimelineLastSubtitleHash = subtitleHash;
  subtitleTimelineLastAdHash = adHash;
  subtitleTimelineLastInsightHash = insightHash;
  subtitleTimelineLastSubtitles = subtitles;
  subtitleTimelineLastMeta = {
    title: subtitleData?.title || document.title || "",
    bvid: subtitleData?.bvid || currentVideoId || "",
    adRanges,
  };
  list.innerHTML = "";
  // 数据更新导致的重渲染，重置手动滚动锁
  subtitleTimelineManualLock = false;
  subtitleTimelineLockedRange = null;
  insightOutlineManualLock = false;
  renderDockHeaderMeta(insightData);
  renderSubtitleInsightPanel(insightData);
  syncDewFooter();
  updateSubtitleExportButtonState();

  const countEl = document.getElementById("adskip-subtitle-count");
  if (countEl) {
    countEl.textContent = subtitles.length ? `共 ${subtitles.length} 句` : "";
  }

  if (!subtitles.length) {
    list.innerHTML =
      '<div class="adskip-subtitle-empty">暂无可展示字幕</div>';
    return;
  }

  const maskGroupByIndex = [];
  let groupId = 0;
  for (let i = 0; i < subtitles.length; i++) {
    const isMasked = isSubtitleInAdRange(
      Number(subtitles[i].from || 0),
      adRanges,
    );
    if (!isMasked) continue;
    const prevMasked =
      i > 0 &&
      isSubtitleInAdRange(Number(subtitles[i - 1].from || 0), adRanges);
    if (!prevMasked) {
      groupId++;
    }
    maskGroupByIndex[i] = `ad-group-${groupId}`;
  }

  const maskGroupEls = new Map();
  const visualAnchors = insightData.visual_anchors;
  let anchorIndex = 0;
  let currentAdGroupEl = null;
  let currentAdMaskGroup = null;

  subtitles.forEach((item, index) => {
    const subtitleTime = Number(item.from || 0);
    while (
      anchorIndex < visualAnchors.length &&
      Number(visualAnchors[anchorIndex].start_time) <= subtitleTime
    ) {
      currentAdGroupEl = null;
      currentAdMaskGroup = null;
      appendAnchorDivider(list, visualAnchors[anchorIndex]);
      anchorIndex++;
    }

    const row = document.createElement("div");
    row.className = "adskip-subtitle-item";
    row.dataset.time = String(subtitleTime || 0);

    const timeEl = document.createElement("div");
    timeEl.className = "adskip-subtitle-time";
    timeEl.textContent = formatSubtitleTime(subtitleTime || 0);

    const textEl = document.createElement("div");
    textEl.className = "adskip-subtitle-text";
    textEl.textContent = item.content || "";
    const maskGroup = maskGroupByIndex[index];
    if (maskGroup) {
      const matchedAd = findMatchingAdRange(subtitleTime, adRanges);
      const adRangeKey = getAdRangeKey(matchedAd);
      row.classList.add("ad-segment");
      row.dataset.maskGroup = maskGroup;
      row.dataset.adRangeKey = adRangeKey;
      textEl.classList.add("ad-mask");
      textEl.dataset.maskGroup = maskGroup;
      if (revealedAdRangeKeys.has(adRangeKey)) {
        textEl.classList.add("reveal");
      }
      if (!maskGroupEls.has(maskGroup)) {
        maskGroupEls.set(maskGroup, { textEls: [], rowEls: [] });
      }
      maskGroupEls.get(maskGroup).textEls.push(textEl);
      maskGroupEls.get(maskGroup).rowEls.push(row);

      if (currentAdMaskGroup !== maskGroup || !currentAdGroupEl) {
        currentAdMaskGroup = maskGroup;
        currentAdGroupEl = document.createElement("div");
        currentAdGroupEl.className = "adskip-ad-group";
        currentAdGroupEl.dataset.maskGroup = maskGroup;

        const stampRail = document.createElement("div");
        stampRail.className = "adskip-ad-group-stamp-rail";
        const stampEl = document.createElement("span");
        stampEl.className = "adskip-ad-group-stamp";
        stampEl.setAttribute("aria-hidden", "true");
        stampEl.title = "商业广告片段（悬停可查看原文）";
        stampRail.appendChild(stampEl);
        currentAdGroupEl.appendChild(stampRail);

        list.appendChild(currentAdGroupEl);
      }
      row.appendChild(timeEl);
      row.appendChild(textEl);
      row.addEventListener("click", () => jumpToPlayerTime(subtitleTime));
      currentAdGroupEl.appendChild(row);
    } else {
      currentAdGroupEl = null;
      currentAdMaskGroup = null;
      row.appendChild(timeEl);
      row.appendChild(textEl);
      row.addEventListener("click", () => jumpToPlayerTime(subtitleTime));
      list.appendChild(row);
    }
  });
  visualAnchors
    .slice(anchorIndex)
    .forEach((anchor) => appendAnchorDivider(list, anchor));

  maskGroupEls.forEach((group, groupKey) => {
    let isGroupHovered = false;
    let revealTimer = null;
    let hideTimer = null;
    const revealAll = () =>
      group.textEls.forEach((el) => el.classList.add("reveal-group"));
    const hideAll = () =>
      group.textEls.forEach((el) => el.classList.remove("reveal-group"));
    const isRelatedTargetInSameGroup = (relatedTarget) => {
      if (!relatedTarget || typeof relatedTarget.closest !== "function") {
        return false;
      }
      const row = relatedTarget.closest(".adskip-subtitle-item");
      return !!row && row.dataset.maskGroup === groupKey;
    };

    const scheduleReveal = () => {
      if (revealTimer) return;
      clearTimeout(hideTimer);
      revealTimer = setTimeout(() => {
        revealTimer = null;
        if (isGroupHovered) {
          revealAll();
        }
      }, 1000);
    };

    const scheduleHide = () => {
      clearTimeout(revealTimer);
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!isGroupHovered) {
          hideAll();
        }
      }, 150);
    };

    group.rowEls.forEach((row) => {
      row.addEventListener("mouseenter", (event) => {
        if (isRelatedTargetInSameGroup(event.relatedTarget)) {
          return;
        }
        isGroupHovered = true;
        scheduleReveal();
      });
      row.addEventListener("mouseleave", (event) => {
        if (isRelatedTargetInSameGroup(event.relatedTarget)) {
          return;
        }
        isGroupHovered = false;
        scheduleHide();
      });
    });
  });
}

function isElementVisibleInContainer(el, container) {
  if (!el || !container) return false;
  const elRect = el.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  return (
    elRect.top >= containerRect.top && elRect.bottom <= containerRect.bottom
  );
}

function syncInsightOutlineCurrentSegment(currentTime, instant = false) {
  const dock = document.getElementById("adskip-subtitle-panel");
  const panel = document.getElementById("adskip-subtitle-insight");
  if (!panel) return;
  const body = panel.querySelector(".adskip-subtitle-insight-body");
  if (!body) return;

  const segments = body.querySelectorAll(".adskip-timeline-segment");
  if (!segments.length) return;

  let activeSeg = null;
  let fallbackSeg = null;
  segments.forEach((seg) => {
    seg.classList.remove("current");
    const start = Number(seg.dataset.startTime || 0);
    const end = Number(seg.dataset.endTime || 0);
    if (start <= currentTime && currentTime < end) {
      activeSeg = seg;
    }
    if (start <= currentTime) {
      fallbackSeg = seg;
    }
  });
  activeSeg = activeSeg || fallbackSeg;
  if (!activeSeg) return;

  activeSeg.classList.add("current");
  if (
    !dock ||
    dock.style.display === "none" ||
    currentDockTab !== "notes" ||
    insightPaneCollapsed
  ) {
    return;
  }
  if (insightOutlineManualLock) {
    if (isElementVisibleInContainer(activeSeg, body)) {
      insightOutlineManualLock = false;
    } else {
      return;
    }
  }

  if (!isElementVisibleInContainer(activeSeg, body)) {
    const elRect = activeSeg.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const targetTop =
      body.scrollTop +
      (elRect.top - bodyRect.top) -
      (body.clientHeight - elRect.height) / 2;
    insightOutlineProgrammaticScroll = true;
    if (instant) {
      body.scrollTop = Math.max(0, targetTop);
      setTimeout(() => {
        insightOutlineProgrammaticScroll = false;
      }, 60);
    } else {
      body.scrollTo({
        top: Math.max(0, targetTop),
        behavior: "smooth",
      });
      setTimeout(() => {
        insightOutlineProgrammaticScroll = false;
      }, 450);
    }
  }
}

function syncSubtitleTimelineCurrentLine(instant = false) {
  const player = adskipUtils.findVideoPlayer();
  if (!player) return;
  const currentTime = player.currentTime || 0;
  syncInsightOutlineCurrentSegment(currentTime, instant);

  const dock = document.getElementById("adskip-subtitle-panel");
  const list = document.getElementById("adskip-subtitle-list");
  if (!list) return;
  const rows = list.querySelectorAll(".adskip-subtitle-item");
  let activeRow = null;
  rows.forEach((row) => {
    const rowTime = Number(row.dataset.time || 0);
    if (rowTime <= currentTime) {
      activeRow = row;
    }
    row.classList.remove("current");
  });
  if (activeRow) {
    activeRow.classList.add("current");
    if (
      !dock ||
      dock.style.display === "none" ||
      currentDockTab !== "notes" ||
      subtitlesPaneCollapsed
    ) {
      return;
    }
    if (subtitleTimelineManualLock) {
      if (isRowVisibleInList(activeRow, list)) {
        subtitleTimelineManualLock = false;
        subtitleTimelineLockedRange = null;
      } else if (
        subtitleTimelineLockedRange &&
        currentTime >= subtitleTimelineLockedRange.startTime &&
        currentTime <= subtitleTimelineLockedRange.endTime
      ) {
        subtitleTimelineManualLock = false;
        subtitleTimelineLockedRange = null;
      } else {
        return;
      }
    }

    if (!isRowVisibleInList(activeRow, list)) {
      subtitleTimelineProgrammaticScroll = true;
      const rowRect = activeRow.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        list.scrollTop +
          (rowRect.top - listRect.top) -
          (list.clientHeight - rowRect.height) / 2,
      );
      if (instant) {
        list.scrollTop = targetTop;
      } else {
        list.scrollTo({
          top: targetTop,
          behavior: "smooth",
        });
      }
      setTimeout(
        () => {
          subtitleTimelineProgrammaticScroll = false;
        },
        instant ? 60 : 450,
      );
    }
  }
}

function updateSubtitleExportButtonState() {
  const primaryBtn = document.getElementById("adskip-copy-primary-btn");
  const menuBtn = document.getElementById("adskip-copy-menu-btn");
  const menuItems = document.querySelectorAll(".adskip-copy-menu-item");
  const hasAds =
    Array.isArray(subtitleTimelineLastMeta.adRanges) &&
    subtitleTimelineLastMeta.adRanges.length > 0;
  const effectiveMode =
    currentSubtitleCopyMode === "all_no_ad" && !hasAds
      ? "all"
      : currentSubtitleCopyMode;
  const modeInfo =
    SUBTITLE_COPY_MODE_META[effectiveMode] || SUBTITLE_COPY_MODE_META.all;

  if (primaryBtn) {
    primaryBtn.innerHTML = `${IconManager.render(modeInfo.iconKey, "sm indew-icon-inline")}${modeInfo.label}`;
    primaryBtn.title = modeInfo.tip;
    const insightData = getTimelineInsightData();
    const hasAnyContent =
      subtitleTimelineLastSubtitles.length > 0 ||
      Boolean(insightData.main_point) ||
      Boolean(insightData.recommendation_reason) ||
      insightData.timeline.length > 0;
    primaryBtn.disabled = !hasAnyContent;
    if (menuBtn) {
      menuBtn.disabled = !hasAnyContent;
    }
  }

  menuItems.forEach((item) => {
    const itemMeta = SUBTITLE_COPY_MODE_META[item.dataset.mode];
    const isNoAdMode = item.dataset.mode === "all_no_ad";
    if (isNoAdMode) {
      item.disabled = !hasAds;
      item.title = hasAds ? itemMeta.tip : "当前视频无广告";
    } else if (itemMeta) {
      item.title = itemMeta.tip;
    }
    item.classList.toggle("active", item.dataset.mode === effectiveMode);
  });
}

function executeSubtitleCopy(mode) {
  const hasAds =
    Array.isArray(subtitleTimelineLastMeta.adRanges) &&
    subtitleTimelineLastMeta.adRanges.length > 0;
  let targetMode = SUBTITLE_COPY_MODE_META[mode] ? mode : "all";
  if (targetMode === "all_no_ad" && !hasAds) {
    targetMode = "all";
  }
  const insightData = getTimelineInsightData();
  const { text, omittedCount } = buildCopyResult(
    targetMode,
    subtitleTimelineLastMeta,
    insightData,
    subtitleTimelineLastSubtitles,
    subtitleTimelineLastMeta.adRanges,
  );
  let toastMsg = "已复制要点与字幕";
  if (targetMode === "all") {
    toastMsg =
      omittedCount > 0
        ? `已复制，略去 ${omittedCount} 段广告`
        : "已复制要点与字幕";
  } else if (targetMode === "all_no_ad") {
    toastMsg = "已复制，已略去全部广告";
  } else if (targetMode === "summary") {
    toastMsg = "已复制视频要点";
  } else if (targetMode === "subtitles") {
    toastMsg = "已复制完整字幕";
  }
  copyTextWithToast(text, toastMsg);
}

/**
 * 向手书 Dock、外侧耳标或独立浮窗根节点注入「晨露手账」原子层图片资产变量（chrome-extension:// URL）
 * @param {HTMLElement | null} targetEl
 */
function applyStationeryAssetVars(targetEl) {
  if (
    !targetEl ||
    typeof chrome === "undefined" ||
    !chrome.runtime ||
    !chrome.runtime.id ||
    typeof chrome.runtime.getURL !== "function"
  ) {
    return;
  }
  const assetMap = {
    "--indew-layer-paper": "assets/stationery/paper_tile.webp",
    "--indew-layer-spine": "assets/stationery/spine_edge.webp",
    "--indew-layer-tab-active": "assets/stationery/tab_active.webp",
    "--indew-layer-tab-inactive": "assets/stationery/tab_inactive.webp",
    "--indew-layer-card-9slice": "assets/stationery/card_torn_paper.webp",
    "--indew-layer-note-9slice": "assets/stationery/card_timeline_note.webp",
    "--indew-layer-bar-9slice": "assets/stationery/btn_export_bar.webp",
    "--indew-layer-highlight-bg": "assets/stationery/highlight_current_row.webp",
    "--indew-layer-paperclip": "assets/stationery/deco_paperclip.webp",
    "--indew-layer-ribbon": "assets/stationery/deco_ribbon.webp",
    "--indew-layer-wood-capsule": "assets/stationery/wood_capsule_9slice.webp",
    "--indew-layer-switch-off": "assets/stationery/switch_off.webp",
    "--indew-layer-switch-on": "assets/stationery/switch_on.webp",
    "--indew-layer-btn-secondary": "assets/stationery/btn_secondary_9slice.webp",
    "--indew-layer-btn-danger": "assets/stationery/btn_danger_9slice.webp",
    "--indew-layer-stale-flag": "assets/stationery/dock_stale_flag.webp",
    "--indew-layer-ad-note-tag": "assets/stationery/dock_ad_note_tag.webp",
    "--indew-layer-ad-stamp": "assets/stationery/dock_ad_stamp.webp",
    "--indew-layer-illus-journal": "assets/stationery/illus_journal_empty.webp",
    "--indew-layer-slider-track": "assets/stationery/slider_track.webp",
    "--indew-layer-slider-thumb": "assets/stationery/slider_thumb.webp",
    "--indew-layer-illus-analyzing": "assets/stationery/illus_analyzing.webp",
    "--indew-layer-score-ribbon": "assets/stationery/dock_score_ribbon.webp",
    "--indew-layer-brush-highlight": "assets/stationery/brush_highlight_sakura.webp",
    "--indew-layer-ad-stamp-vermilion": "assets/stationery/stamp_ad_vermilion.webp",
  };
  Object.entries(assetMap).forEach(([cssVar, relPath]) => {
    const val = `url("${chrome.runtime.getURL(relPath)}")`;
    targetEl.style.setProperty(cssVar, val);
  });
}

async function ensureSubtitleTimelineUI() {
  let toggleBtn = document.getElementById("adskip-subtitle-toggle");
  let panel = document.getElementById("adskip-subtitle-panel");
  let peekZone = document.getElementById("adskip-edge-peek-zone");

  if (!peekZone) {
    peekZone = document.createElement("div");
    peekZone.id = "adskip-edge-peek-zone";
    peekZone.className = "indew-edge-peek-zone";
    peekZone.setAttribute("aria-hidden", "true");
    peekZone.style.display = "none";
    document.body.appendChild(peekZone);
  }

  if (!toggleBtn) {
    toggleBtn = document.createElement("div");
    toggleBtn.id = "adskip-subtitle-toggle";
    toggleBtn.className = "adskip-subtitle-toggle";
    toggleBtn.setAttribute("role", "button");
    toggleBtn.tabIndex = 0;
    toggleBtn.title = "点击固定展开未晞手书（屏幕右缘悬停预览 / Alt+` 切换）";
    toggleBtn.style.display = "none";
    document.body.appendChild(toggleBtn);
  }
  applyStationeryAssetVars(toggleBtn);

  if (!panel) {
    panel = document.createElement("aside");
    panel.id = "adskip-subtitle-panel";
    panel.className = "adskip-subtitle-panel";
    panel.style.display = "none";
    panel.setAttribute("aria-label", "未晞手书阅读面板");
    panel.innerHTML = `
            <header class="indew-dock-header">
                <div class="indew-dock-identity">
                    <div id="adskip-dock-status-slot" class="indew-dock-status-slot"></div>
                </div>
                <div class="indew-dock-actions">
                    <button id="adskip-dock-reanalyze-btn" class="indew-icon-btn" type="button" title="重新生成大纲与评分（复用当前字幕）">${IconManager.render("refresh", "xs")}</button>
                    <button id="adskip-ops-toggle-btn" class="indew-icon-btn" type="button" aria-expanded="false" aria-controls="adskip-ops-drawer" title="跳过与分析设置">${IconManager.render("settings", "xs")}</button>
                    <button id="adskip-subtitle-collapse-btn" class="indew-icon-btn" type="button" title="收起侧栏">»</button>
                </div>
            </header>
            <div id="adskip-dock-signal-bar" class="indew-dock-signal-bar" hidden></div>
            <div class="indew-dock-body">
                <div id="adskip-dock-tablist" class="indew-dock-tablist" role="tablist" aria-label="笔记视图切换">
                    <button id="adskip-tab-notes" class="indew-dock-tab" type="button" role="tab" data-tab="notes" aria-selected="true">
                        ${IconManager.render("tab_notes", "sm indew-icon-inline")}<span>笔记</span>
                    </button>
                    <button id="adskip-tab-journal" class="indew-dock-tab" type="button" role="tab" data-tab="journal" aria-selected="false">
                        ${IconManager.render("tab_journal", "sm indew-icon-inline")}<span>记录</span>
                    </button>
                </div>
                <div class="indew-dock-stage">
                    <div id="adskip-tab-panel-notes" class="indew-tab-panel" role="tabpanel" aria-labelledby="adskip-tab-notes">
                        <div id="adskip-notes-split" class="indew-notes-split">
                            <section id="adskip-pane-insight" class="indew-split-pane indew-split-pane-insight">
                                <div class="indew-pane-bar">
                                    <span class="indew-pane-title">要点大纲</span>
                                    <button id="adskip-pane-insight-toggle" class="indew-pane-toggle-btn" type="button">收起 ▴</button>
                                </div>
                                <div id="adskip-subtitle-insight" class="adskip-subtitle-insight"></div>
                            </section>
                            <div id="adskip-split-resizer" class="indew-split-resizer" title="拖动调节要点与字幕高度比例"></div>
                            <section id="adskip-pane-subtitles" class="indew-split-pane indew-split-pane-subtitles">
                                <div class="indew-pane-bar">
                                    <span class="indew-pane-title">实时字幕 <span id="adskip-subtitle-count" class="indew-pane-count"></span></span>
                                    <button id="adskip-pane-subtitles-toggle" class="indew-pane-toggle-btn" type="button">收起 ▴</button>
                                </div>
                                <div id="adskip-subtitle-list" class="adskip-subtitle-list"></div>
                            </section>
                        </div>
                    </div>
                    <div id="adskip-tab-panel-journal" class="indew-tab-panel" role="tabpanel" aria-labelledby="adskip-tab-journal" hidden>
                        <div class="indew-journal-empty">
                            <div class="indew-journal-empty-illus" aria-hidden="true"></div>
                            <div class="indew-journal-empty-title">个人记录与偏好沉淀即将上线</div>
                            <div class="indew-journal-empty-desc">后续可在此查看 UP 主口碑标记与本片随手批注，当前笔记导出仍可在底部一键复制。</div>
                        </div>
                    </div>
                </div>
                <div id="adskip-ops-drawer" class="indew-ops-drawer" hidden></div>
            </div>
            <footer class="adskip-subtitle-export">
                <button id="adskip-dew-footer-bar" class="indew-dew-footer-bar" type="button" title="点击查看晨露与套餐">添置晨露</button>
                <div class="adskip-split-copy" id="adskip-split-copy">
                    <button id="adskip-copy-primary-btn" class="adskip-copy-primary-btn" type="button">${IconManager.render("export_md", "sm indew-icon-inline")}复制全部</button>
                    <button id="adskip-copy-menu-btn" class="adskip-copy-menu-btn" type="button" title="选择复制模式">▾</button>
                    <div id="adskip-copy-menu" class="adskip-copy-menu">
                        <button type="button" class="adskip-copy-menu-item" data-mode="all">
                            <span class="mode-title">${IconManager.render("export_md", "sm indew-icon-inline")}复制全部</span>
                            <span class="mode-desc">要点与字幕，略去纯广告</span>
                        </button>
                        <button type="button" class="adskip-copy-menu-item" data-mode="all_no_ad">
                            <span class="mode-title">${IconManager.render("ad_skip", "sm indew-icon-inline")}不含广告</span>
                            <span class="mode-desc">正片要点与字幕，全去广告</span>
                        </button>
                        <button type="button" class="adskip-copy-menu-item" data-mode="summary">
                            <span class="mode-title">${IconManager.render("tab_notes", "sm indew-icon-inline")}仅要点</span>
                            <span class="mode-desc">结论、评分与时间轴</span>
                        </button>
                        <button type="button" class="adskip-copy-menu-item" data-mode="subtitles">
                            <span class="mode-title">${IconManager.render("tab_subtitles", "sm indew-icon-inline")}完整字幕</span>
                            <span class="mode-desc">未删减原文（含广告）</span>
                        </button>
                    </div>
                </div>
            </footer>
        `;
    document.body.appendChild(panel);
  }
  applyStationeryAssetVars(panel);

  mountStatusButtonIntoDock();
  syncToggleStatusDot();
  syncDockHydratingClass();

  if (
    document.getElementById("adskip-button")?.dataset.hydrated === "0" &&
    !dockHydrateFallbackTriggered &&
    !dockHydrateFallbackTimerId
  ) {
    dockHydrateFallbackTimerId = setTimeout(() => {
      dockHydrateFallbackTimerId = null;
      dockHydrateFallbackTriggered = true;
      syncDockHydratingClass();
    }, 600);
  }

  const [defaultCollapsed, savedCopyMode, savedSplitRatio] = await Promise.all([
    adskipStorage.getSubtitleTimelineDefaultCollapsed(),
    adskipStorage.getSubtitleCopyMode(),
    adskipStorage.getNotesSplitRatio(),
  ]);
  currentSubtitleCopyMode = SUBTITLE_COPY_MODE_META[savedCopyMode]
    ? savedCopyMode
    : "all";
  insightSplitRatio = savedSplitRatio;
  savedCollapsedPreference = defaultCollapsed === true;

  switchDockTab(currentDockTab);
  applyNotesSplitLayout();
  setupDockFullscreenAutoHide();
  renderDockHeaderMeta(getTimelineInsightData());
  adskipAdDetection.syncExceptionBadges();

  toggleBtn.onclick = async (e) => {
    if (
      e &&
      e.target &&
      e.target.closest("button.indew-ear-alert, .indew-ear-action-btn")
    ) {
      return;
    }
    clearDockPeekTimers();
    suppressPeekUntilLeave = false;
    suppressPeekUntilTs = 0;
    userManualCollapseState = false;
    savedCollapsedPreference = false;
    applyDockCollapseDOM(false);
    toggleBtn.blur();
    switchDockTab("notes");
    await adskipStorage.setSubtitleTimelineDefaultCollapsed(false);
    await renderSubtitleTimelinePanel(false);
    syncSubtitleTimelineCurrentLine(true);
  };

  if (!peekZone.dataset.peekBound) {
    peekZone.dataset.peekBound = "1";
    peekZone.addEventListener("mouseenter", () => {
      if (dockPeekCloseTimerId) {
        clearTimeout(dockPeekCloseTimerId);
        dockPeekCloseTimerId = null;
      }
      if (suppressPeekUntilLeave || Date.now() < suppressPeekUntilTs) return;
      if (isPlayerFullscreenMode() || panel.style.display !== "none") return;
      if (dockPeekOpenTimerId) clearTimeout(dockPeekOpenTimerId);
      dockPeekOpenTimerId = setTimeout(() => {
        dockPeekOpenTimerId = null;
        enterDockPeek();
      }, 180);
    });
    peekZone.addEventListener("mouseleave", () => {
      if (dockPeekOpenTimerId) {
        clearTimeout(dockPeekOpenTimerId);
        dockPeekOpenTimerId = null;
      }
      suppressPeekUntilLeave = false;
      suppressPeekUntilTs = 0;
    });
  }

  if (!panel.dataset.peekBound) {
    panel.dataset.peekBound = "1";
    panel.addEventListener("mouseenter", () => {
      if (dockPeekCloseTimerId) {
        clearTimeout(dockPeekCloseTimerId);
        dockPeekCloseTimerId = null;
      }
    });
    panel.addEventListener("mouseleave", () => {
      if (isDockPeeking) {
        scheduleDockPeekClose();
      }
    });
  }
  const collapseBtn = document.getElementById("adskip-subtitle-collapse-btn");
  if (collapseBtn && !collapseBtn.dataset.bound) {
    collapseBtn.dataset.bound = "1";
    collapseBtn.addEventListener("click", async () => {
      clearDockPeekTimers();
      isDockPeeking = false;
      suppressPeekUntilLeave = true;
      suppressPeekUntilTs = Date.now() + 800;
      userManualCollapseState = true;
      savedCollapsedPreference = true;
      applyDockCollapseDOM(true);
      await adskipStorage.setSubtitleTimelineDefaultCollapsed(true);
    });
  }

  const headerReanalyzeBtn = document.getElementById(
    "adskip-dock-reanalyze-btn",
  );
  if (headerReanalyzeBtn && !headerReanalyzeBtn.dataset.bound) {
    headerReanalyzeBtn.dataset.bound = "1";
    // 右上角 ↻ 按钮 → 展开轻量内嵌耗点确认条，确认后传 force_reanalyze
    // 双向关联后端策略真相源：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
    headerReanalyzeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      requestActionWithAccessCheck("reanalyze", () =>
        triggerManualVideoAnalysis("force_reanalyze", {
          skipAccessCheck: true,
        }),
      );
    });
  }

  const opsToggleBtn = document.getElementById("adskip-ops-toggle-btn");
  if (opsToggleBtn && !opsToggleBtn.dataset.bound) {
    opsToggleBtn.dataset.bound = "1";
    opsToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.adskipUIOpsPanel.toggleOpsDrawer();
    });
  }

  const opsDrawer = document.getElementById("adskip-ops-drawer");
  if (opsDrawer && !opsDrawer.dataset.bound) {
    opsDrawer.dataset.bound = "1";
    opsDrawer.addEventListener("click", (e) => {
      if (e.target === opsDrawer) {
        window.adskipUIOpsPanel.closeOpsDrawer();
      }
    });
  }

  if (!document.body.dataset.adskipOpsEscapeBound) {
    document.body.dataset.adskipOpsEscapeBound = "1";
    const isEditableTarget = (target) => {
      if (!target || typeof target.closest !== "function") return false;
      if (target.isContentEditable) return true;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };

    document.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") {
        if (window.adskipUIOpsPanel.isOpen()) {
          window.adskipUIOpsPanel.closeOpsDrawer();
          return;
        }
        const activeCopyMenu = document.getElementById("adskip-copy-menu");
        if (activeCopyMenu && activeCopyMenu.classList.contains("open")) {
          activeCopyMenu.classList.remove("open");
          return;
        }
        if (isEditableTarget(e.target) || isPlayerFullscreenMode()) {
          return;
        }
        const dockPanel = document.getElementById("adskip-subtitle-panel");
        if (dockPanel && dockPanel.style.display !== "none") {
          if (isDockPeeking) {
            exitDockPeek();
          } else {
            userManualCollapseState = true;
            savedCollapsedPreference = true;
            applyDockCollapseDOM(true);
            await adskipStorage.setSubtitleTimelineDefaultCollapsed(true);
          }
        }
        return;
      }

      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        e.code === "Backquote"
      ) {
        if (isEditableTarget(e.target) || isPlayerFullscreenMode()) {
          return;
        }
        const dockPanel = document.getElementById("adskip-subtitle-panel");
        if (!dockPanel) return;
        e.preventDefault();
        const shouldExpand = dockPanel.style.display === "none" || isDockPeeking;
        userManualCollapseState = !shouldExpand;
        savedCollapsedPreference = !shouldExpand;
        applyDockCollapseDOM(!shouldExpand);
        await adskipStorage.setSubtitleTimelineDefaultCollapsed(!shouldExpand);
        if (shouldExpand) {
          await renderSubtitleTimelinePanel(false);
          syncSubtitleTimelineCurrentLine(true);
        }
      }
    });
  }

  const tablist = document.getElementById("adskip-dock-tablist");
  if (tablist && !tablist.dataset.bound) {
    tablist.dataset.bound = "1";
    tablist.querySelectorAll('[role="tab"]').forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        switchDockTab(tabBtn.dataset.tab || "notes");
        // 释放焦点，避免拦截 B 站播放器左右方向键快进/快退
        tabBtn.blur();
      });
    });
  }

  const insightPaneToggle = document.getElementById(
    "adskip-pane-insight-toggle",
  );
  if (insightPaneToggle && !insightPaneToggle.dataset.bound) {
    insightPaneToggle.dataset.bound = "1";
    insightPaneToggle.addEventListener("click", () => {
      insightPaneCollapsed = !insightPaneCollapsed;
      if (insightPaneCollapsed && subtitlesPaneCollapsed) {
        subtitlesPaneCollapsed = false;
      }
      applyNotesSplitLayout();
    });
  }

  const subtitlesPaneToggle = document.getElementById(
    "adskip-pane-subtitles-toggle",
  );
  if (subtitlesPaneToggle && !subtitlesPaneToggle.dataset.bound) {
    subtitlesPaneToggle.dataset.bound = "1";
    subtitlesPaneToggle.addEventListener("click", () => {
      subtitlesPaneCollapsed = !subtitlesPaneCollapsed;
      if (subtitlesPaneCollapsed && insightPaneCollapsed) {
        insightPaneCollapsed = false;
      }
      applyNotesSplitLayout();
    });
  }

  const splitResizer = document.getElementById("adskip-split-resizer");
  const splitContainer = document.getElementById("adskip-notes-split");
  if (splitResizer && splitContainer && !splitResizer.dataset.bound) {
    splitResizer.dataset.bound = "1";
    splitResizer.addEventListener("pointerdown", (e) => {
      if (insightPaneCollapsed || subtitlesPaneCollapsed) return;
      e.preventDefault();
      const startY = e.clientY;
      const startRatio = insightSplitRatio;
      const totalHeight = splitContainer.getBoundingClientRect().height || 1;
      splitResizer.classList.add("is-dragging");
      isSplitResizing = true;

      const onMove = (moveEvent) => {
        const deltaRatio = ((moveEvent.clientY - startY) / totalHeight) * 100;
        insightSplitRatio = Math.max(
          20,
          Math.min(80, Math.round(startRatio + deltaRatio)),
        );
        applyNotesSplitLayout();
      };
      const onUp = () => {
        isSplitResizing = false;
        splitResizer.classList.remove("is-dragging");
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        adskipStorage.setNotesSplitRatio(insightSplitRatio);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    });
  }

  const primaryBtn = document.getElementById("adskip-copy-primary-btn");
  const menuBtn = document.getElementById("adskip-copy-menu-btn");
  const copyMenu = document.getElementById("adskip-copy-menu");
  const splitWrap = document.getElementById("adskip-split-copy");

  if (primaryBtn && !primaryBtn.dataset.bound) {
    primaryBtn.dataset.bound = "1";
    primaryBtn.addEventListener("click", () => {
      if (copyMenu) copyMenu.classList.remove("open");
      executeSubtitleCopy(currentSubtitleCopyMode);
    });
  }

  if (menuBtn && copyMenu && !menuBtn.dataset.bound) {
    menuBtn.dataset.bound = "1";
    menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      copyMenu.classList.toggle("open");
    });

    copyMenu.querySelectorAll(".adskip-copy-menu-item").forEach((item) => {
      item.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (item.disabled) return;
        const chosenMode = item.dataset.mode || "all";
        currentSubtitleCopyMode = SUBTITLE_COPY_MODE_META[chosenMode]
          ? chosenMode
          : "all";
        copyMenu.classList.remove("open");
        updateSubtitleExportButtonState();
        await adskipStorage.setSubtitleCopyMode(currentSubtitleCopyMode);
        executeSubtitleCopy(currentSubtitleCopyMode);
      });
    });

    if (!document.body.dataset.adskipCopyMenuOutsideBound) {
      document.body.dataset.adskipCopyMenuOutsideBound = "1";
      document.addEventListener("click", (e) => {
        const activeMenu = document.getElementById("adskip-copy-menu");
        if (
          activeMenu &&
          activeMenu.classList.contains("open") &&
          (!splitWrap || !splitWrap.contains(e.target))
        ) {
          activeMenu.classList.remove("open");
        }
      });
    }
  }

  const dewFooterBar = document.getElementById("adskip-dew-footer-bar");
  if (dewFooterBar && !dewFooterBar.dataset.bound) {
    dewFooterBar.dataset.bound = "1";
    dewFooterBar.addEventListener("click", () => {
      openIndewWebPage("pay");
    });
  }
  syncDewFooter();

  updateSubtitleExportButtonState();

  await renderSubtitleTimelinePanel(true);
  const list = document.getElementById("adskip-subtitle-list");
  if (list && !list.dataset.boundScroll) {
    list.dataset.boundScroll = "1";
    list.addEventListener(
      "scroll",
      () => {
        if (subtitleTimelineProgrammaticScroll) {
          return;
        }
        subtitleTimelineManualLock = true;
        subtitleTimelineLockedRange = getVisibleTimeRange(list);
      },
      { passive: true },
    );
    list.addEventListener(
      "wheel",
      () => {
        subtitleTimelineManualLock = true;
        subtitleTimelineLockedRange = getVisibleTimeRange(list);
      },
      { passive: true },
    );
  }
  if (subtitleTimelineSyncTimerId) {
    clearInterval(subtitleTimelineSyncTimerId);
  }
  subtitleTimelineSyncTimerId = setInterval(async () => {
    await renderSubtitleTimelinePanel(false);
    syncSubtitleTimelineCurrentLine();
  }, 700);
}

/**
 * 确保手书 Dock 与运维抽屉容器已挂载并展开，供 uiOpsPanel.js 调用
 * @returns {Promise<HTMLElement|null>}
 */
async function ensureDockReadyForOps() {
  if (!document.getElementById("adskip-ops-drawer")) {
    await ensureSubtitleTimelineUI();
  }

  const dockPanel = document.getElementById("adskip-subtitle-panel");
  const drawer = document.getElementById("adskip-ops-drawer");
  if (!drawer) return null;

  if ((dockPanel && dockPanel.style.display === "none") || isDockPeeking) {
    userManualCollapseState = false;
    savedCollapsedPreference = false;
    applyDockCollapseDOM(false);
    await adskipStorage.setSubtitleTimelineDefaultCollapsed(false);
    await renderSubtitleTimelinePanel(false);
    syncSubtitleTimelineCurrentLine(true);
  }
  return drawer;
}

/**
 * 创建链接生成器UI（绑定播放器状态胶囊入口并初始化右侧手书 Dock）
 */
function createLinkGenerator() {
  const button = adskipAdDetection.createAdSkipButton();
  adskipUtils.logDebug("[AdSkip] 使用广告检测模块的按钮");

  if (!button.dataset.opsBound) {
    button.dataset.opsBound = "1";
    button.addEventListener("click", async function () {
      if (button.dataset.hydrated === "0") {
        adskipUtils.logDebug("[AdSkip] 视频状态尚未加载完成，暂不响应点击");
        return;
      }

      if (button.classList.contains("detecting")) {
        adskipUtils.logDebug("[AdSkip] 按钮处于检测中状态，不响应点击");
        return;
      }

      const isFromManualSetup = button.dataset.triggerSource === "manual-setup";
      const existingFloatPanel = document.getElementById("adskip-panel");
      if (
        existingFloatPanel &&
        existingFloatPanel.classList.contains("quota-exhausted-panel")
      ) {
        existingFloatPanel.remove();
        if (!isFromManualSetup) {
          return;
        }
      }

      const isQuotaExhausted = button.classList.contains("quota-exhausted");
      if (isQuotaExhausted && !isFromManualSetup) {
        await ensureDockReadyForOps();
        switchDockTab("notes");
        await renderSubtitleTimelinePanel(false);
        return;
      }

      if (
        !isFromManualSetup &&
        (button.classList.contains("undetected") ||
          button.classList.contains("no-subtitle") ||
          button.classList.contains("prepare"))
      ) {
        // 未检测、无字幕或准备中时不额外弹出设置页
        return;
      }

      if (isFromManualSetup) {
        await window.adskipUIOpsPanel.openOpsDrawer();
      } else {
        await window.adskipUIOpsPanel.toggleOpsDrawer();
      }
    });
  }

  ensureSubtitleTimelineUI()
    .then(() => {
      mountStatusButtonIntoDock();
      syncToggleStatusDot();
    })
    .catch((error) => {
      adskipUtils.logDebug(`[AdSkip] 初始化字幕动态轴失败: ${error.message}`);
    });
}

// 导出函数到全局（保持对外契约兼容）
window.adskipUI = {
  updateStatusDisplay: (...args) =>
    window.adskipUIOpsPanel.updateStatusDisplay(...args),
  createLinkGenerator,
  openOpsDrawer: (...args) => window.adskipUIOpsPanel.openOpsDrawer(...args),
  closeOpsDrawer: (...args) =>
    window.adskipUIOpsPanel.closeOpsDrawer(...args),
  syncExceptionState,
  ensureDockReadyForOps,
  applyStationeryAssetVars,
  syncDewFooter,
  notifyDewFeedback: (msg, type = "success") =>
    showSubtitleToast(msg, type, 2600),
  openIndewWebPage,
  requestTranscribeConfirm,
  evaluateActionAccess,
  requestActionWithAccessCheck,
  maybeRevealDockOnDewExhaustedOncePerDay,
  refreshSubtitlePanel: (force = false) => renderSubtitleTimelinePanel(force),
};
