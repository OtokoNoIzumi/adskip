/**
 * ui.js - 用户界面模块（主侧栏 Dock 骨架、分栏布局与同屏阅读器）
 * 对外唯一入口为 window.adskipUI；内部与 window.adskipUICommerce / window.adskipUIDockStatus / window.adskipUIOpsPanel 协作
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
  buildSegmentCopyText,
  buildAdHighlightCopyText,
  buildEntryCopyText,
  renderCopyMenuItemsHtml,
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
let subtitleTimelineLastMeta = {
  title: "",
  bvid: "",
  uploader: "",
  adRanges: [],
};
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
let dockHydrateFallbackTimerId = null;
let dockHydrateFallbackTriggered = false;
const {
  SESSION_STATE,
  VIDEO_STATUS: SM_VIDEO_STATUS,
  resolveStatusKeyFromButton: smResolveStatusKeyFromButton,
  resolveViewState: smResolveViewState,
} = window.adskipStateMachine;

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

// 双向关联后端策略真相源：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
// 中间「立即分析」默认传 manual_upgrade（遇 v0_legacy_ad / v1_ad_only / v1_no_ad_skip 原地升级为 v1，复用 decision 缓存）
async function triggerManualVideoAnalysis(
  analysisMode = "manual_upgrade",
  options = {},
) {
  if (analysisMode !== "auto_passive" && !options.skipAccessCheck) {
    const actionType =
      analysisMode === "force_reanalyze" ? "reanalyze" : "analyze_full";
    await window.adskipUICommerce.requestActionWithAccessCheck(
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
    const sourceMeta = {
      ...subtitleTimelineLastMeta,
      bvid:
        subtitleTimelineLastMeta?.bvid ||
        subtitleTimelineVideoId ||
        adskipUtils.getCurrentVideoId().id,
    };
    copyTextWithToast(
      buildEntryCopyText(entry, jumpTime, sourceMeta),
      "已复制此条要点",
    );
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
      smResolveStatusKeyFromButton(document.getElementById("adskip-button")),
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
      window.adskipUICommerce.buildInsufficientDewCard(
        insightData.insufficient_dew,
        {
          allowAdOnlyFallback: !alreadyDetectedAds,
          dismissible: hasExistingContent,
        },
      ),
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
          const sourceMeta = {
            ...subtitleTimelineLastMeta,
            bvid:
              subtitleTimelineLastMeta?.bvid ||
              subtitleTimelineVideoId ||
              adskipUtils.getCurrentVideoId().id,
          };
          copyTextWithToast(
            buildAdHighlightCopyText(ad, sourceMeta),
            "已复制本段内容",
          );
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
        const sourceMeta = {
          ...subtitleTimelineLastMeta,
          bvid:
            subtitleTimelineLastMeta?.bvid ||
            subtitleTimelineVideoId ||
            adskipUtils.getCurrentVideoId().id,
        };
        const md = buildSegmentCopyText(segment, visualAnchors, sourceMeta);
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
    bodyWrap.appendChild(
      window.adskipUICommerce.buildTruncatedWallCard(insightData),
    );
  }

  // 按当前视频真实状态展示空状态提示，避免无字幕或分析中出现误导按钮
  if (!hasTimeline && !mainPoint && !recommendationReason) {
    const emptySection = document.createElement("div");
    emptySection.className =
      "adskip-subtitle-insight-section adskip-insight-empty-section";
    if (showStandaloneInsufficientCard) {
      // 已在面板顶部渲染原位余额不足引导卡，空态不再重复渲染
    } else if (videoStatus === SM_VIDEO_STATUS.QUOTA_EXHAUSTED) {
      emptySection.appendChild(
        window.adskipUICommerce.buildInsufficientDewCard(
          insightData?.insufficient_dew,
          {
            allowAdOnlyFallback: true,
          },
        ),
      );
      bodyWrap.appendChild(emptySection);
    } else {
      const currentSessionStatus =
        window.adskipUIDockStatus.getActiveSessionStatus();
      const emptyView = smResolveViewState(currentSessionStatus, videoStatus, {
        blockedUserMessage: insightData?.blocked_user_message || "",
        failureMessage: insightData?.failure_message || "",
      });
      let emptyHint = emptyView.emptyHint;
      const showAnalyzeBtn = emptyView.showAnalyzeBtn;

      const videoDuration =
        window.adskipUICommerce.resolveCurrentVideoDurationSeconds(insightData);
      const estAnalyzeCost = adskipStorage.calculateEstimatedAnalyzeDew(
        "full",
        videoDuration,
      );

      if (
        videoStatus === SM_VIDEO_STATUS.NO_SUBTITLE &&
        currentSessionStatus === SESSION_STATE.ACTIVE
      ) {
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
            window.adskipUICommerce.requestTranscribeConfirm();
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

  window.adskipUIDockStatus.mountStatusButtonIntoDock();
  window.adskipUIDockStatus.syncToggleStatusDot();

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
    uploader: String(
      subtitleData?.owner?.name ||
        document.querySelector(".up-name")?.textContent ||
        "",
    ).trim(),
    adRanges,
  };
  list.innerHTML = "";
  // 数据更新导致的重渲染，重置手动滚动锁
  subtitleTimelineManualLock = false;
  subtitleTimelineLockedRange = null;
  insightOutlineManualLock = false;
  window.adskipUIDockStatus.renderDockHeaderMeta(insightData);
  renderSubtitleInsightPanel(insightData);
  window.adskipUICommerce.syncDewFooter();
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
    const isActive = item.dataset.mode === effectiveMode;
    item.classList.toggle("active", isActive);
    item.setAttribute("aria-pressed", isActive ? "true" : "false");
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
                    <button id="adskip-copy-menu-btn" class="adskip-copy-menu-btn" type="button" title="选择复制模式" aria-expanded="false" aria-controls="adskip-copy-menu">▾</button>
                    <div id="adskip-copy-menu" class="adskip-copy-menu" role="group" aria-label="导出模式">${renderCopyMenuItemsHtml()}
                    </div>
                </div>
            </footer>
        `;
    document.body.appendChild(panel);
  }
  applyStationeryAssetVars(panel);

  window.adskipUIDockStatus.mountStatusButtonIntoDock();
  window.adskipUIDockStatus.syncToggleStatusDot();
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
  window.adskipUIDockStatus.renderDockHeaderMeta(getTimelineInsightData());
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
      window.adskipUICommerce.requestActionWithAccessCheck("reanalyze", () =>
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
          document
            .getElementById("adskip-copy-menu-btn")
            ?.setAttribute("aria-expanded", "false");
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
      if (copyMenu) {
        copyMenu.classList.remove("open");
        menuBtn?.setAttribute("aria-expanded", "false");
      }
      executeSubtitleCopy(currentSubtitleCopyMode);
    });
  }

  if (menuBtn && copyMenu && !menuBtn.dataset.bound) {
    menuBtn.dataset.bound = "1";
    menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = copyMenu.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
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
        menuBtn.setAttribute("aria-expanded", "false");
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
          document
            .getElementById("adskip-copy-menu-btn")
            ?.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  const dewFooterBar = document.getElementById("adskip-dew-footer-bar");
  if (dewFooterBar && !dewFooterBar.dataset.bound) {
    dewFooterBar.dataset.bound = "1";
    dewFooterBar.addEventListener("click", () => {
      window.adskipUICommerce.handleDewFooterClick();
    });
  }
  window.adskipUICommerce.syncDewFooter();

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
      window.adskipUIDockStatus.mountStatusButtonIntoDock();
      window.adskipUIDockStatus.syncToggleStatusDot();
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
  syncExceptionState: (...args) =>
    window.adskipUIDockStatus.syncExceptionState(...args),
  ensureDockReadyForOps,
  applyStationeryAssetVars,
  syncDewFooter: (...args) => window.adskipUICommerce.syncDewFooter(...args),
  notifyDewFeedback: (msg, type = "success") =>
    showSubtitleToast(msg, type, 2600),
  openIndewWebPage: (...args) =>
    window.adskipUICommerce.openIndewWebPage(...args),
  requestTranscribeConfirm: (...args) =>
    window.adskipUICommerce.requestTranscribeConfirm(...args),
  evaluateActionAccess: (...args) =>
    window.adskipUICommerce.evaluateActionAccess(...args),
  requestActionWithAccessCheck: (...args) =>
    window.adskipUICommerce.requestActionWithAccessCheck(...args),
  maybeRevealDockOnDewExhaustedOncePerDay: (...args) =>
    window.adskipUICommerce.maybeRevealDockOnDewExhaustedOncePerDay(...args),
  refreshSubtitlePanel: (force = false) => renderSubtitleTimelinePanel(force),
  _internal: {
    getTimelineInsightData,
    showSubtitleToast: (...args) => showSubtitleToast(...args),
    isPlayerFullscreenMode,
    syncDockHydratingClass,
    applyDockCollapseDOM,
    applySmartDockCollapse,
    switchDockTab,
    revealDockTemporarilyForNotes,
    revealDockNowForNotes: () => {
      userManualCollapseState = false;
      applyDockCollapseDOM(false);
      switchDockTab("notes");
      renderSubtitleTimelinePanel(false);
    },
    triggerManualVideoAnalysis,
  },
};
