/**
 * ui.js - 用户界面模块
 * 处理所有UI相关的功能
 */

"use strict";

const TRANSCRIBE_ESTIMATE_FACTOR = 5;

// 状态消息的全局计时器
let statusMessageTimerId = null;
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
let isOpsDrawerOpen = false;
let fullscreenWatcherBound = false;
let dockFullscreenObserver = null;
let insightSplitRatio = 52;
let insightPaneCollapsed = false;
let subtitlesPaneCollapsed = false;
let userManualCollapseState = null;
let savedCollapsedPreference = false;
let smartCollapseVideoId = "";
let isDockPeeking = false;
let dockPeekOpenTimerId = null;
let dockPeekCloseTimerId = null;
let isSplitResizing = false;
let lastExceptionStateKey = "";
let lastCollapsedCardSignature = "";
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
  "quota-exhausted": { label: "次数已满", iconKey: "btn_ban" },
};
const SUBTITLE_COPY_MODE_META = {
  all: {
    label: "复制全部",
    iconKey: "export_md",
    desc: "要点与字幕，略去纯广告",
    tip: "复制要点与字幕，自动略去纯广告",
  },
  all_no_ad: {
    label: "不含广告",
    iconKey: "ad_skip",
    desc: "正片要点与字幕，全去广告",
    tip: "复制要点与字幕，略去全部广告时段",
  },
  summary: {
    label: "仅要点",
    iconKey: "tab_notes",
    desc: "结论、评分与时间轴",
    tip: "仅复制结论、评分与时间轴",
  },
  subtitles: {
    label: "完整字幕",
    iconKey: "tab_subtitles",
    desc: "未删减原文（含广告）",
    tip: "复制未删减的完整字幕，保留广告并标注起止",
  },
};

function formatSubtitleTime(seconds) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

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

function shouldDisplayAdHighlight(ad) {
  return Boolean(
    ad && ad.non_ad_content && typeof ad.score === "number" && ad.score >= 6,
  );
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

function buildStaleBadgeInfo(timeContext) {
  if (!timeContext || typeof timeContext !== "object") return null;
  const coef =
    typeof timeContext.time_sensitive_coefficient === "number"
      ? timeContext.time_sensitive_coefficient
      : null;
  const eventDate = String(timeContext["核心事件日期"] || "").trim();
  const pubDate = String(timeContext["视频发布日期"] || "").trim();
  const spanDays =
    typeof timeContext["事件跨度天数"] === "number"
      ? timeContext["事件跨度天数"]
      : null;
  const lagDays =
    typeof timeContext["发布滞后天数"] === "number"
      ? timeContext["发布滞后天数"]
      : null;
  const ageDays =
    typeof timeContext["事件距今天数"] === "number"
      ? timeContext["事件距今天数"]
      : null;

  if (!eventDate && (coef === null || coef < 60)) return null;

  let label = "";
  if (lagDays !== null && lagDays >= 14) {
    label = `冷饭·滞后${lagDays}天`;
  } else if (ageDays !== null && ageDays >= 60) {
    label = `旧闻·距今${ageDays}天`;
  }
  if (!label) return null;

  const details = [];
  if (eventDate) details.push(`事件：${eventDate}`);
  if (pubDate) details.push(`发布：${pubDate}`);
  if (spanDays !== null && spanDays > 0) details.push(`跨度：${spanDays}天`);
  if (lagDays !== null) details.push(`发布滞后：${lagDays}天`);
  if (ageDays !== null) details.push(`距今：${ageDays}天`);
  return { label, title: details.join(" | ") };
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

  return {
    timeline: parseDatasetList(button.dataset.timeline),
    timeline_gaps: parseDatasetList(button.dataset.timelineGaps),
    visual_anchors: parseDatasetList(button.dataset.visualAnchors),
    time_context: parseDatasetObject(button.dataset.timeContext),
    value_score: valueScore,
    recommendation_reason: recommendationReason,
    main_point: mainPoint,
    video_status: videoStatus,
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
      return `${item.start_time}-${item.end_time}:${label}:${grouped ? item.items.length : 0}`;
    })
    .join("|");
  const rangeHash = (ranges) =>
    (ranges || [])
      .map((item) => `${item.start_time}-${item.end_time}`)
      .join("|");
  return `${videoStatus}__${mainPoint}__${recommendationReason}__${valueScore}__${staleKey}__${timelineHash}__${rangeHash(insightData?.timeline_gaps)}__${rangeHash(insightData?.visual_anchors)}`;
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

function resolveReasonMeta(entry) {
  const text = typeof entry?.reason === "string" ? entry.reason.trim() : "";
  if (!text) return null;
  const isWarn = typeof entry?.score === "number" && entry.score <= 6;
  return {
    text,
    isWarn,
    icon: isWarn ? "⚠️" : "💬",
    iconKey: isWarn ? "alert_pitfall" : "comment_bubble",
    stateClass: isWarn ? "is-warn" : "is-note",
  };
}

function formatEntryMarkdownLine(entry, fallbackTime, includeTime = true) {
  const kindIcon = entry.type === "practice" ? "🛠️" : "💡";
  const timePrefix = includeTime
    ? `[${formatSubtitleTime(Number(entry.start_time ?? fallbackTime ?? 0))}] `
    : "";
  const scorePart =
    typeof entry.score === "number" ? `（${entry.score}/10）` : "";
  const lines = [`- ${timePrefix}${kindIcon}${scorePart} ${entry.text || ""}`];
  const reasonMeta = resolveReasonMeta(entry);
  if (reasonMeta) {
    lines.push(`  > ${reasonMeta.icon} 审阅批注：${reasonMeta.text}`);
  }
  return lines.join("\n");
}

function formatSegmentMarkdown(segment, visualAnchors) {
  const startSec = Number(segment.start_time ?? 0);
  const endSec = Number(segment.end_time ?? 0);
  const items = Array.isArray(segment.items) ? segment.items : [];
  const grouped = items.length >= 2;
  const rangeLabel = `[${formatSubtitleTime(startSec)} - ${formatSubtitleTime(endSec)}]`;
  const heading =
    grouped && segment.summary
      ? `### ${rangeLabel} ${segment.summary}`
      : `### ${rangeLabel}`;
  const lines = [heading];
  if (grouped) {
    items.forEach((item) => {
      lines.push(formatEntryMarkdownLine(item, startSec, true));
    });
  } else {
    lines.push(formatEntryMarkdownLine(segment, startSec, false));
  }
  const segAnchors = anchorsWithin(visualAnchors || [], startSec, endSec);
  segAnchors.forEach((anchor) => {
    const note = anchorNoteTitle(anchor);
    lines.push(
      `- 👁️ 画面锚点 [${formatSubtitleTime(Number(anchor.start_time))} · ${Math.round(Number(anchor.duration))}s]${note ? `：${note}` : ""}`,
    );
  });
  return lines.join("\n");
}

function formatAdHighlightMarkdown(ad) {
  const rangeLabel = `[${formatSubtitleTime(ad.start)} - ${formatSubtitleTime(ad.end)}]`;
  const entry = {
    type: "takeaway",
    text: ad.non_ad_content,
    score: ad.score,
    reason: ad.reason,
    start_time: ad.start,
  };
  return [
    `### ${rangeLabel}（广告时段）`,
    formatEntryMarkdownLine(entry, ad.start, false),
  ].join("\n");
}

function formatMarkdownSummary(meta, insightData, includeAdHighlights = true) {
  const timeline = Array.isArray(insightData?.timeline)
    ? insightData.timeline
    : [];
  const timelineGaps = Array.isArray(insightData?.timeline_gaps)
    ? insightData.timeline_gaps
    : [];
  const visualAnchors = Array.isArray(insightData?.visual_anchors)
    ? insightData.visual_anchors
    : [];
  const adRanges = Array.isArray(meta?.adRanges) ? meta.adRanges : [];
  const highlightAds = includeAdHighlights
    ? adRanges.filter(shouldDisplayAdHighlight)
    : [];
  const mainPoint = String(insightData?.main_point || "").trim();
  const recommendationReason = String(
    insightData?.recommendation_reason || "",
  ).trim();
  const valueScore =
    typeof insightData?.value_score === "number"
      ? insightData.value_score
      : null;

  if (
    !mainPoint &&
    !recommendationReason &&
    timeline.length === 0 &&
    highlightAds.length === 0
  ) {
    return "";
  }

  const lines = [];
  const cleanTitle = String(meta?.title || "")
    .replace(/_哔哩哔哩_bilibili$/i, "")
    .trim();
  lines.push(`# ${cleanTitle || meta?.bvid || "B站视频笔记"}`);
  if (meta?.bvid) {
    const cleanBv = String(meta.bvid).split("_p")[0];
    lines.push(`> 来源：https://www.bilibili.com/video/${cleanBv}`);
  }
  if (valueScore !== null) {
    lines.push(`> 综合评分：**${valueScore} / 10**`);
  }
  if (mainPoint) {
    lines.push("", "## 核心结论", mainPoint);
  }
  if (recommendationReason) {
    lines.push("", "## 审阅评价", recommendationReason);
  }
  if (timeline.length > 0 || highlightAds.length > 0) {
    lines.push("", "## 全片时间轴大纲");
    const blocks = [];
    timeline.forEach((seg) => {
      blocks.push({
        start: Number(seg.start_time ?? 0),
        order: 0,
        markdown: formatSegmentMarkdown(seg, visualAnchors),
      });
    });
    highlightAds.forEach((ad) => {
      blocks.push({
        start: ad.start,
        order: 0,
        markdown: formatAdHighlightMarkdown(ad),
      });
    });
    timelineGaps.forEach((gap) => {
      const startSec = Number(gap.start_time ?? 0);
      const endSec = Number(gap.end_time ?? 0);
      const durSec = Math.round(
        Number(gap.duration ?? Math.max(0, endSec - startSec)),
      );
      blocks.push({
        start: startSec,
        order: 1,
        markdown: `### [${formatSubtitleTime(startSec)} - ${formatSubtitleTime(endSec)}] ⋯ 未归入章节（${durSec}s）`,
      });
    });
    blocks.sort((a, b) => a.start - b.start || a.order - b.order);
    blocks.forEach((block) => {
      lines.push("", block.markdown);
    });
  }
  return lines.join("\n");
}

function formatSubtitlesText(
  meta,
  subtitles,
  adRanges,
  adFilterMode = "keep_all",
) {
  if (!Array.isArray(subtitles) || subtitles.length === 0) {
    return { text: "", omittedCount: 0 };
  }
  const cleanTitle = String(meta?.title || "")
    .replace(/_哔哩哔哩_bilibili$/i, "")
    .trim();
  const lines = [`## ${cleanTitle ? `${cleanTitle} - ` : ""}字幕时间轴`];
  const ranges = Array.isArray(adRanges) ? adRanges : [];
  let activeKeptAdRange = null;
  let lastOmittedAdRange = null;
  let omittedCount = 0;

  subtitles.forEach((item) => {
    const t = Number(item.from || 0);
    const matchedRange = findMatchingAdRange(t, ranges);
    const shouldOmit =
      Boolean(matchedRange) &&
      (adFilterMode === "omit_all" ||
        (adFilterMode === "omit_pure" &&
          !shouldDisplayAdHighlight(matchedRange)));

    if (
      activeKeptAdRange &&
      (activeKeptAdRange !== matchedRange || shouldOmit)
    ) {
      lines.push("<广告结束>");
      activeKeptAdRange = null;
    }

    if (shouldOmit) {
      if (lastOmittedAdRange !== matchedRange) {
        lines.push(
          `<${formatSubtitleTime(matchedRange.start)} - ${formatSubtitleTime(matchedRange.end)} 广告已省略>`,
        );
        lastOmittedAdRange = matchedRange;
        omittedCount += 1;
      }
      return;
    }

    lastOmittedAdRange = null;
    if (matchedRange && activeKeptAdRange !== matchedRange) {
      lines.push(
        `<广告开始 ${formatSubtitleTime(matchedRange.start)} - ${formatSubtitleTime(matchedRange.end)}>`,
      );
      activeKeptAdRange = matchedRange;
    }
    lines.push(`[${formatSubtitleTime(t)}] ${item.content || ""}`);
  });
  if (activeKeptAdRange) {
    lines.push("<广告结束>");
  }
  return { text: lines.join("\n"), omittedCount };
}

function buildCopyResult(mode, meta, insightData, subtitles, adRanges) {
  const includeAdHighlights = mode !== "all_no_ad";
  const summaryText = formatMarkdownSummary(
    meta,
    insightData,
    includeAdHighlights,
  );
  const adFilterMode =
    mode === "all_no_ad"
      ? "omit_all"
      : mode === "all"
        ? "omit_pure"
        : "keep_all";
  const subtitleRes = formatSubtitlesText(
    meta,
    subtitles,
    adRanges,
    adFilterMode,
  );
  if (mode === "summary") {
    return { text: summaryText, omittedCount: 0 };
  }
  if (mode === "subtitles") {
    return { text: subtitleRes.text, omittedCount: 0 };
  }
  if (summaryText && subtitleRes.text) {
    return {
      text: `${summaryText}\n\n---\n\n${subtitleRes.text}`,
      omittedCount: subtitleRes.omittedCount,
    };
  }
  return {
    text: summaryText || subtitleRes.text || "",
    omittedCount: subtitleRes.omittedCount,
  };
}

function formatCopyPayload(mode, meta, insightData, subtitles, adRanges) {
  return buildCopyResult(mode, meta, insightData, subtitles, adRanges).text;
}

async function triggerManualVideoAnalysis(analysisMode = "manual_upgrade") {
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

function anchorsWithin(anchors, startTime, endTime) {
  return anchors.filter((anchor) => {
    const time = Number(anchor.start_time);
    return time >= startTime && time < endTime;
  });
}

function anchorNoteTitle(anchor) {
  return anchor.featured ? String(anchor.note || "") : "";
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
  if (!button) return "undetected";
  const statusMap = {
    "0": "no-subtitle",
    "1": "no-ads",
    "2": "has-ads",
    "3": "undetected",
    "4": "detecting",
    "5": "prepare",
    "6": "quota-exhausted",
  };
  const code = button.dataset.status;
  if (code !== undefined && statusMap[code]) {
    return statusMap[code];
  }
  const classes = [
    "quota-exhausted",
    "detecting",
    "has-ads",
    "no-ads",
    "no-subtitle",
    "prepare",
    "undetected",
  ];
  return classes.find((cls) => button.classList.contains(cls)) || "undetected";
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

function buildCollapsedCardSignature(insightData) {
  const button = document.getElementById("adskip-button");
  const statusKey = resolveStatusKeyFromButton(button);
  const statusMeta = DOCK_STATUS_META[statusKey] || DOCK_STATUS_META.undetected;
  const isAutoSkipPaused =
    !currentExceptionState.globalEnabled ||
    currentExceptionState.whitelistEnabled;
  const statusLabel =
    statusKey === "has-ads" && isAutoSkipPaused
      ? statusMeta.pausedLabel
      : statusMeta.label;
  const valueScore =
    typeof insightData?.value_score === "number"
      ? insightData.value_score
      : "";
  const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
  const staleSig = staleInfo ? `${staleInfo.label}:${staleInfo.title}` : "";
  return `${statusKey}|${statusLabel}|${valueScore}|${staleSig}|${currentExceptionState.globalEnabled ? 1 : 0}|${currentExceptionState.whitelistEnabled ? 1 : 0}|${currentExceptionState.upName || ""}`;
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
  closeOpsDrawer();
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
  if (!isDockPeeking || isOpsDrawerOpen || isSplitResizing) return;
  const copyMenu = document.getElementById("adskip-copy-menu");
  if (copyMenu && copyMenu.classList.contains("open")) return;

  dockPeekCloseTimerId = setTimeout(() => {
    dockPeekCloseTimerId = null;
    if (!isDockPeeking || isOpsDrawerOpen || isSplitResizing) return;
    const activeCopyMenu = document.getElementById("adskip-copy-menu");
    if (activeCopyMenu && activeCopyMenu.classList.contains("open")) return;
    exitDockPeek();
  }, 260);
}

function applyDockCollapseDOM(collapsed) {
  clearDockPeekTimers();
  isDockPeeking = false;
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
    closeOpsDrawer();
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
    shouldCollapse =
      statusKey === "undetected" ||
      statusKey === "no-subtitle" ||
      statusKey === "quota-exhausted";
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
        openOpsDrawer();
      });
      signalBar.appendChild(ioPill);
    }
  }

  signalBar.hidden = signalBar.childElementCount === 0;
}

function renderCollapsedToggleCard(insightData) {
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  if (!toggleBtn) return;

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
  const isAutoSkipPaused =
    !currentExceptionState.globalEnabled ||
    currentExceptionState.whitelistEnabled;
  const statusLabel =
    statusKey === "has-ads" && isAutoSkipPaused
      ? statusMeta.pausedLabel
      : statusMeta.label;

  toggleBtn.innerHTML = "";

  const mainRow = document.createElement("div");
  mainRow.className = "indew-ear-main";

  const iconBadge = document.createElement("span");
  iconBadge.className = `indew-ear-status-icon status-${statusKey}`;
  iconBadge.innerHTML = IconManager.render(statusMeta.iconKey, "xs");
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

  if (statusKey === "undetected") {
    const detectBtn = document.createElement("button");
    detectBtn.type = "button";
    detectBtn.className = "indew-ear-action-btn";
    detectBtn.title = "点击直接分析本片广告与要点";
    detectBtn.textContent = "立即检测";
    detectBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      detectBtn.blur();
      document.getElementById("adskip-button")?.click();
    });
    alertsRow.appendChild(detectBtn);
  } else if (statusKey === "no-subtitle") {
    const transcribeBtn = document.createElement("button");
    transcribeBtn.type = "button";
    transcribeBtn.className = "indew-ear-action-btn";
    transcribeBtn.title = "无原生字幕，点击语音转录并分析";
    transcribeBtn.textContent = "语音转录";
    transcribeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      transcribeBtn.blur();
      document.getElementById("adskip-button")?.click();
    });
    alertsRow.appendChild(transcribeBtn);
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

  // 按当前视频真实状态展示空状态提示，避免无字幕或分析中出现误导按钮
  if (!hasTimeline && !mainPoint && !recommendationReason) {
    const emptySection = document.createElement("div");
    emptySection.className =
      "adskip-subtitle-insight-section adskip-insight-empty-section";
    let emptyHint = "暂无当前视频的大纲与评价数据";
    let showAnalyzeBtn = true;
    if (videoStatus === 5) {
      emptyHint = "准备中，即将自动提取要点（也可点击上方按钮立即开始）";
      showAnalyzeBtn = false;
    } else if (videoStatus === 4) {
      emptyHint = "正在提取视频结构与要点，请稍候…";
      showAnalyzeBtn = false;
    } else if (videoStatus === 0) {
      emptyHint = "当前视频无原生字幕，可点击上方按钮进行语音转录";
      showAnalyzeBtn = false;
    } else if (videoStatus === 6) {
      emptyHint = "今日分析次数已用完，点击上方按钮查看获取方式";
      showAnalyzeBtn = false;
    }

    emptySection.innerHTML = `
      <div class="adskip-insight-empty-box">
        <span>${emptyHint}</span>
        ${showAnalyzeBtn ? '<button type="button" class="adskip-trigger-analyze-btn">立即分析</button>' : ""}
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

  panel.appendChild(bodyWrap);
}

function findMatchingAdRange(timeSec, adRanges) {
  return (
    adRanges.find((range) =>
      range.end > range.start
        ? timeSec >= range.start && timeSec < range.end
        : timeSec === range.start,
    ) || null
  );
}

function isSubtitleInAdRange(timeSec, adRanges) {
  return Boolean(findMatchingAdRange(timeSec, adRanges));
}

function isRowVisibleInList(row, list) {
  if (!row || !list) return false;
  const rowTop = row.offsetTop - list.offsetTop;
  const rowBottom = rowTop + row.offsetHeight;
  const viewTop = list.scrollTop;
  const viewBottom = viewTop + list.clientHeight;
  return rowTop >= viewTop && rowBottom <= viewBottom;
}

function getVisibleTimeRange(list) {
  if (!list) return null;
  const rows = Array.from(list.querySelectorAll(".adskip-subtitle-item"));
  if (!rows.length) return null;

  const viewTop = list.scrollTop;
  const viewBottom = viewTop + list.clientHeight;
  const visible = rows.filter((row) => {
    const top = row.offsetTop - list.offsetTop;
    const bottom = top + row.offsetHeight;
    return bottom >= viewTop && top <= viewBottom;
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

async function submitProUpdateAds(inputValue) {
  const quota = await adskipStorage.getQuotaEntitlement("ad_correction", true);
  if (!quota.allowed) {
    updateStatusDisplay(quota.message || "今日提交修正次数已用完", "warning");
    return;
  }

  const currentVideoId = adskipUtils.getCurrentVideoId().id || "";
  const bvid = currentVideoId.split("_p")[0];
  if (!bvid.startsWith("BV")) {
    updateStatusDisplay("当前视频不是可提交修正的BV视频", "warning");
    return;
  }

  const apiUrls = await adskipStorage.getApiUrls();
  const adminSecret = await adskipStorage.getAdminUpdateAdsSecret();

  // 获取当前用户信息
  const userInfo =
    typeof adskipCredentialService !== "undefined"
      ? await adskipCredentialService.getBilibiliLoginStatus().catch(() => null)
      : null;

  let payload = {
    bvid,
    ad_timestamps: inputValue || "",
    uid: String(userInfo?.uid || 0),
    clientVersion: chrome.runtime.getManifest().version,
  };

  // 如果后端需要签名校验则保留，否则也可以移除
  if (
    typeof adskipAdDetection !== "undefined" &&
    typeof adskipAdDetection.signRequest === "function"
  ) {
    payload = adskipAdDetection.signRequest(payload);
  }

  const headers = { "Content-Type": "application/json" };
  if (adminSecret) {
    headers["X-Admin-Secret-Key"] = adminSecret;
  }

  const response = await fetch(apiUrls.updateAds, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (result?.success) {
    if (result.usage_deducted) {
      await window.adskipStorage
        .syncQuotaFromAPIResponse(result.usage_deducted)
        .catch((e) => {
          adskipUtils.logDebug("[AdSkip广告检测] - 同步修正额度扣减失败:", e);
        });
    }
    updateStatusDisplay("已提交广告片段修正", "success");
  } else {
    updateStatusDisplay(result?.message || "提交失败，请稍后重试", "error");
  }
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

  if (subtitleTimelineVideoId !== currentVideoId) {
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

  subtitles.forEach((item, index) => {
    const subtitleTime = Number(item.from || 0);
    while (
      anchorIndex < visualAnchors.length &&
      Number(visualAnchors[anchorIndex].start_time) <= subtitleTime
    ) {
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
    }

    row.appendChild(timeEl);
    row.appendChild(textEl);
    row.addEventListener("click", () => jumpToPlayerTime(subtitleTime));
    list.appendChild(row);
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
      activeRow.scrollIntoView({
        block: "center",
        behavior: instant ? "instant" : "smooth",
      });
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
                    <button id="adskip-ops-toggle-btn" class="indew-icon-btn" type="button" aria-expanded="false" aria-controls="adskip-ops-drawer" title="广告跳过与运维设置">${IconManager.render("settings", "xs")}</button>
                    <button id="adskip-subtitle-collapse-btn" class="indew-icon-btn" type="button" title="收起侧栏">»</button>
                </div>
            </header>
            <div id="adskip-dock-signal-bar" class="indew-dock-signal-bar" hidden></div>
            <div class="indew-dock-body">
                <div id="adskip-dock-tablist" class="indew-dock-tablist" role="tablist" aria-label="手书视图切换">
                    <button id="adskip-tab-notes" class="indew-dock-tab" type="button" role="tab" data-tab="notes" aria-selected="true">
                        ${IconManager.render("tab_notes", "sm indew-icon-inline")}<span>手书</span>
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
                            ${IconManager.render("tab_journal", "xl")}
                            <div class="indew-journal-empty-title">个人记录与偏好沉淀即将上线</div>
                            <div class="indew-journal-empty-desc">后续可在此查看 UP 主口碑标记与本片随手批注，当前笔记导出仍可在底部一键复制。</div>
                        </div>
                    </div>
                </div>
                <div id="adskip-ops-drawer" class="indew-ops-drawer" hidden></div>
            </div>
            <footer class="adskip-subtitle-export">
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

  mountStatusButtonIntoDock();
  syncToggleStatusDot();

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
    const button = document.getElementById("adskip-button");
    if (button && resolveStatusKeyFromButton(button) === "quota-exhausted") {
      toggleBtn.blur();
      createQuotaExhaustedPanel();
      return;
    }
    userManualCollapseState = false;
    savedCollapsedPreference = false;
    applyDockCollapseDOM(false);
    toggleBtn.blur();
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
    headerReanalyzeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerManualVideoAnalysis("force_reanalyze");
    });
  }

  const opsToggleBtn = document.getElementById("adskip-ops-toggle-btn");
  if (opsToggleBtn && !opsToggleBtn.dataset.bound) {
    opsToggleBtn.dataset.bound = "1";
    opsToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleOpsDrawer();
    });
  }

  const opsDrawer = document.getElementById("adskip-ops-drawer");
  if (opsDrawer && !opsDrawer.dataset.bound) {
    opsDrawer.dataset.bound = "1";
    opsDrawer.addEventListener("click", (e) => {
      if (e.target === opsDrawer) {
        closeOpsDrawer();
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
        if (isOpsDrawerOpen) {
          closeOpsDrawer();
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
 * 更新状态显示
 * @param {string} message 状态信息
 * @param {string} type 消息类型: 'success', 'warning', 'error', 'info'
 * @param {number} duration 显示持续时间（毫秒）
 */
function updateStatusDisplay(message, type = "success", duration = 3000) {
  // 找到主状态显示元素
  const statusElement = document.getElementById("adskip-status");
  if (!statusElement) {
    console.log("未找到状态显示元素");
    return;
  }

  // 清除之前的计时器
  if (statusMessageTimerId) {
    clearTimeout(statusMessageTimerId);
    statusMessageTimerId = null;
  }

  // 移除所有状态类
  statusElement.classList.remove(
    "status-success",
    "status-warning",
    "status-error",
    "status-info",
  );

  // 添加对应的状态类
  statusElement.classList.add(`status-${type}`);

  // 设置消息内容
  statusElement.textContent = message;

  // 确保元素显示
  statusElement.style.opacity = "1";
  statusElement.style.display = "block";

  // 添加即将淡出的类（用于CSS过渡效果）
  statusElement.classList.remove("fade-out");

  // 设置定时器准备淡出
  statusMessageTimerId = setTimeout(() => {
    // 添加淡出类
    statusElement.classList.add("fade-out");

    // 设置淡出后隐藏的计时器
    setTimeout(() => {
      statusElement.style.display = "none";
      statusElement.classList.remove("fade-out");
    }, 500); // 与CSS过渡时间一致

    statusMessageTimerId = null;
  }, duration);
}

function closeOpsDrawer() {
  isOpsDrawerOpen = false;
  const drawer = document.getElementById("adskip-ops-drawer");
  if (drawer) {
    drawer.hidden = true;
    drawer.innerHTML = "";
  }
  const opsToggleBtn = document.getElementById("adskip-ops-toggle-btn");
  if (opsToggleBtn) {
    opsToggleBtn.setAttribute("aria-expanded", "false");
  }
}

async function openOpsDrawer() {
  if (!document.getElementById("adskip-ops-drawer")) {
    await ensureSubtitleTimelineUI();
  }

  const dockPanel = document.getElementById("adskip-subtitle-panel");
  const toggleBtn = document.getElementById("adskip-subtitle-toggle");
  const drawer = document.getElementById("adskip-ops-drawer");
  if (!drawer) return;

  if ((dockPanel && dockPanel.style.display === "none") || isDockPeeking) {
    userManualCollapseState = false;
    savedCollapsedPreference = false;
    applyDockCollapseDOM(false);
    await adskipStorage.setSubtitleTimelineDefaultCollapsed(false);
    await renderSubtitleTimelinePanel(false);
    syncSubtitleTimelineCurrentLine(true);
  }

  const existingFloatPanel = document.getElementById("adskip-panel");
  if (existingFloatPanel) {
    existingFloatPanel.remove();
  }

  const currentVideoId = adskipUtils.getCurrentVideoId().id;
  const { uploader: currentUploader } =
    await adskipStorage.getCurrentVideoUploader();
  const [
    whitelistList,
    uploaderSkipSettings,
    gIntroEnabled,
    gIntroDuration,
    gOutroEnabled,
    gOutroDuration,
  ] = await Promise.all([
    adskipStorage.loadUploaderWhitelist(),
    currentUploader && currentUploader !== "未知UP主"
      ? adskipStorage.getUploaderSkipSettings(currentUploader)
      : Promise.resolve(null),
    adskipStorage.getSkipIntroEnabled(),
    adskipStorage.getSkipIntroDuration(),
    adskipStorage.getSkipOutroEnabled(),
    adskipStorage.getSkipOutroDuration(),
  ]);
  const whitelistItem = whitelistList.find(
    (item) => item.name === currentUploader,
  );
  const isInWhitelist = !!whitelistItem;
  const isWhitelistEnabled = whitelistItem && whitelistItem.enabled !== false;
  let hasUploaderSkipConfig = Boolean(uploaderSkipSettings);
  const uploaderSkipEnabled = Boolean(
    uploaderSkipSettings && uploaderSkipSettings.enabled !== false,
  );
  const uSkipIntro =
    uploaderSkipSettings?.skipIntro !== undefined
      ? uploaderSkipSettings.skipIntro
      : gIntroEnabled;
  const uIntroDur =
    uploaderSkipSettings?.introDuration !== undefined
      ? Number(uploaderSkipSettings.introDuration) || 0
      : Number(gIntroDuration) || 0;
  const uSkipOutro =
    uploaderSkipSettings?.skipOutro !== undefined
      ? uploaderSkipSettings.skipOutro
      : gOutroEnabled;
  const uOutroDur =
    uploaderSkipSettings?.outroDuration !== undefined
      ? Number(uploaderSkipSettings.outroDuration) || 0
      : Number(gOutroDuration) || 0;

  const currentTimeString = adskipUtils.timestampsToString(currentAdTimestamps);
  const isAdmin = await adskipStorage.checkAdminStatus();
  const subtitleDataForEstimate = await adskipAdDetection
    .getVideoSubtitleData(false)
    .catch(() => null);
  const videoDurationSeconds = Number(subtitleDataForEstimate?.duration || 0);
  const estimatedMinutes =
    videoDurationSeconds > 0
      ? Math.max(
          1,
          Math.ceil(videoDurationSeconds / 60 / TRANSCRIBE_ESTIMATE_FACTOR),
        )
      : 0;
  const estimateText =
    estimatedMinutes > 0
      ? `重新分析预计耗时约 ${estimatedMinutes} 分钟`
      : "预计耗时计算中";

  const globalSkipEnabled = await adskipStorage.getEnabled();

  const panel = document.createElement("div");
  panel.id = "adskip-panel";
  panel.className = "adskip-panel indew-ops-panel";

  let whitelistControls = "";
  if (currentUploader && currentUploader !== "未知UP主") {
    whitelistControls = `
      <div class="adskip-whitelist-container">
        <div class="adskip-uploader-info">
          <div class="adskip-uploader-name">
            <span>UP主：${currentUploader}</span>
            <label class="adskip-whitelist-label">
              <span>白名单</span>
              <label class="adskip-switch adskip-switch-small">
                <input type="checkbox" id="adskip-whitelist-toggle" ${isInWhitelist && isWhitelistEnabled ? "checked" : ""}>
                <span class="adskip-slider"></span>
              </label>
            </label>
          </div>
        </div>
      </div>
    `;
  }

  const getSkipModeDesc = () => {
    if (!globalSkipEnabled)
      return `${IconManager.render("pause", "sm indew-icon-inline")}手动模式，可以点击广告区域手动跳过`;
    if (isInWhitelist && isWhitelistEnabled)
      return `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`;
    return `${IconManager.render("check", "sm indew-icon-inline")}自动跳过已启用`;
  };

  let introOutroCardHtml = "";
  if (currentUploader && currentUploader !== "未知UP主") {
    introOutroCardHtml = `
    <details class="indew-ops-card indew-ops-collapsible"${uploaderSkipEnabled ? " open" : ""}>
      <summary class="indew-ops-collapsible-summary">
        <span>本 UP 主跳过开头 / 结尾</span>
        <span id="adskip-up-intro-outro-badge" class="indew-ops-summary-state">${uploaderSkipEnabled ? "已开启" : "未开启"}</span>
      </summary>
      <div class="indew-ops-collapsible-body">
        <div class="indew-ops-row">
          <span class="indew-ops-hint">对 ${currentUploader} 的视频自动生效</span>
          <label class="adskip-switch adskip-switch-small" title="启用该 UP 主片头/片尾跳过">
            <input type="checkbox" id="adskip-up-intro-outro-enabled" ${uploaderSkipEnabled ? "checked" : ""}>
            <span class="adskip-slider"></span>
          </label>
        </div>
        <div class="indew-intro-outro-grid">
          <div class="indew-intro-outro-item">
            <label class="indew-intro-outro-label">
              <label class="adskip-switch adskip-switch-small">
                <input type="checkbox" id="adskip-up-skip-intro" ${uSkipIntro ? "checked" : ""}>
                <span class="adskip-slider"></span>
              </label>
              <span>跳过开头</span>
            </label>
            <div class="indew-sec-wrap">
              <input type="number" id="adskip-up-intro-sec" class="indew-sec-input" min="0" max="3600" value="${uIntroDur}">
              <span>秒</span>
            </div>
          </div>
          <div class="indew-intro-outro-item">
            <label class="indew-intro-outro-label">
              <label class="adskip-switch adskip-switch-small">
                <input type="checkbox" id="adskip-up-skip-outro" ${uSkipOutro ? "checked" : ""}>
                <span class="adskip-slider"></span>
              </label>
              <span>跳过结尾</span>
            </label>
            <div class="indew-sec-wrap">
              <input type="number" id="adskip-up-outro-sec" class="indew-sec-input" min="0" max="3600" value="${uOutroDur}">
              <span>秒</span>
            </div>
          </div>
        </div>
      </div>
    </details>
    `;
  }

  panel.innerHTML = `
    <div class="adskip-panel-header indew-ops-page-header">
      <h3 class="adskip-title">广告跳过与运维设置</h3>
      <button id="adskip-ops-close-btn" class="indew-ops-back-btn" type="button" title="返回手书视图">${IconManager.render("close", "xs indew-icon-inline")}返回</button>
    </div>

    <section class="indew-ops-card">
      <div class="indew-ops-row">
        <span class="indew-ops-card-title">自动跳过广告</span>
        <label class="adskip-switch" title="自动跳过总开关">
          <input type="checkbox" id="adskip-toggle" ${globalSkipEnabled ? "checked" : ""}>
          <span class="adskip-slider"></span>
        </label>
      </div>
      <div class="adskip-toggle-desc">${getSkipModeDesc()}</div>
      ${whitelistControls}
      <div class="adskip-percentage-container">
        <div class="adskip-percentage-label">广告跳过触发范围：前 <span id="adskip-percentage-value">${adSkipPercentage}</span>%</div>
        <input type="range" id="adskip-percentage-slider" min="1" max="100" value="${adSkipPercentage}" class="adskip-percentage-slider">
        <div class="adskip-percentage-hints">
          <span class="adskip-percentage-preset" data-value="1">仅起始(1%)</span>
          <span class="adskip-percentage-preset" data-value="50">前半段(50%)</span>
          <span class="adskip-percentage-preset" data-value="100">全程(100%)</span>
        </div>
      </div>
    </section>

    <section class="indew-ops-card">
      <div class="indew-ops-row">
        <span class="indew-ops-card-title">本片广告时段</span>
        <span class="adskip-video-id">${currentVideoId || "未识别"}</span>
      </div>
      <div class="indew-ops-hint">格式：开始-结束,开始-结束（支持秒数或时:分:秒）</div>
      <input id="adskip-input" type="text" value="${currentTimeString}" placeholder="例如: 22-33,114-514 或 03:39-1:34:05">
      <button id="adskip-apply" class="adskip-btn adskip-btn-primary indew-btn-full">${IconManager.render("check", "sm indew-icon-inline on-solid")}更新跳过设置</button>
      <div class="indew-ops-grid-2">
        <button id="adskip-restore" class="adskip-btn adskip-btn-secondary">${IconManager.render("restore", "sm indew-icon-inline")}还原原始设置</button>
        <button id="adskip-submit-update" class="adskip-btn adskip-btn-secondary">${IconManager.render("wrench", "sm indew-icon-inline")}提交修正</button>
      </div>
    </section>

    <section class="indew-ops-card">
      <div class="indew-ops-card-title">分析与缓存</div>
      <div class="indew-ops-grid-2">
        <button id="adskip-reanalyze" class="adskip-btn adskip-btn-secondary">${IconManager.render("refresh", "sm indew-icon-inline")}重新听译分析</button>
        <button id="adskip-reset" class="adskip-btn adskip-btn-danger">${IconManager.render("trash", "sm indew-icon-inline")}清除本片缓存</button>
      </div>
      <div id="adskip-transcribe-estimate" class="adskip-transcribe-estimate">${estimateText}</div>
      <div id="adskip-status" class="adskip-status"></div>
      <div id="adskip-result" class="adskip-result"></div>
      ${
        isAdmin
          ? `
      <div class="adskip-admin-container">
        <button id="adskip-admin" class="adskip-admin-btn">${IconManager.render("settings", "sm indew-icon-inline")}管理员设置</button>
      </div>
      `
          : ""
      }
    </section>

    ${introOutroCardHtml}
  `;

  drawer.innerHTML = "";
  drawer.appendChild(panel);
  drawer.hidden = false;
  isOpsDrawerOpen = true;
  const opsToggleBtn = document.getElementById("adskip-ops-toggle-btn");
  if (opsToggleBtn) {
    opsToggleBtn.setAttribute("aria-expanded", "true");
  }

  document
    .getElementById("adskip-ops-close-btn")
    .addEventListener("click", () => {
      closeOpsDrawer();
    });

  document
    .getElementById("adskip-toggle")
    .addEventListener("change", function () {
      const isEnabled = this.checked;
      adskipStorage.setEnabled(isEnabled).then(() => {
        const toggleDesc = panel.querySelector(".adskip-toggle-desc");
        if (toggleDesc) {
          if (isEnabled && isInWhitelist && isWhitelistEnabled) {
            toggleDesc.innerHTML = `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`;
          } else if (isEnabled) {
            toggleDesc.innerHTML = `${IconManager.render("check", "sm indew-icon-inline")}自动跳过已启用`;
          } else {
            toggleDesc.innerHTML = `${IconManager.render("pause", "sm indew-icon-inline")}手动模式，可以点击广告区域手动跳过`;
          }
        }
        setTimeout(() => adskipAdDetection.syncExceptionBadges(), 50);
        if (!isEnabled && window.adSkipCheckInterval) {
          clearInterval(window.adSkipCheckInterval);
          window.adSkipCheckInterval = null;
          adskipUtils.logDebug("已临时禁用广告跳过功能");
          updateStatusDisplay("已临时禁用广告跳过功能", "warning");
        } else if (isEnabled) {
          if (currentAdTimestamps.length > 0) {
            adskipVideoMonitor.setupAdSkipMonitor(currentAdTimestamps);
            adskipUtils.logDebug("已重新启用广告跳过功能");
            updateStatusDisplay("已重新启用广告跳过功能", "success");
          }
        }
      });
    });

  if (currentUploader && currentUploader !== "未知UP主") {
    const upEnableToggle = document.getElementById(
      "adskip-up-intro-outro-enabled",
    );
    const upSkipIntro = document.getElementById("adskip-up-skip-intro");
    const upIntroSec = document.getElementById("adskip-up-intro-sec");
    const upSkipOutro = document.getElementById("adskip-up-skip-outro");
    const upOutroSec = document.getElementById("adskip-up-outro-sec");
    const upSummaryBadge = document.getElementById(
      "adskip-up-intro-outro-badge",
    );

    const clampSec = (el) => {
      const n = Math.max(0, Math.min(3600, parseInt(el.value, 10) || 0));
      if (String(n) !== String(el.value)) {
        el.value = String(n);
      }
      return n;
    };

    const readIntroOutroValues = () => ({
      skipIntro: Boolean(upSkipIntro.checked),
      introDuration: clampSec(upIntroSec),
      skipOutro: Boolean(upSkipOutro.checked),
      outroDuration: clampSec(upOutroSec),
    });

    const syncSummaryBadge = (enabled) => {
      if (upSummaryBadge) {
        upSummaryBadge.textContent = enabled ? "已开启" : "未开启";
      }
    };

    let introOutroSaveTimer = null;
    const persistUploaderIntroOutro = async (autoEnable = false) => {
      if (autoEnable && !upEnableToggle.checked) {
        upEnableToggle.checked = true;
      }
      const values = readIntroOutroValues();
      if (upEnableToggle.checked) {
        await adskipStorage.addUploaderToSkipIntroOutroList(currentUploader, {
          ...values,
          enabled: true,
        });
        hasUploaderSkipConfig = true;
        syncSummaryBadge(true);
      } else if (hasUploaderSkipConfig) {
        await adskipStorage.updateUploaderSkipSettings(currentUploader, {
          ...values,
          enabled: false,
        });
        syncSummaryBadge(false);
      }
      await adskipAdDetection.syncExceptionBadges();
    };

    upEnableToggle.addEventListener("change", async function () {
      const values = readIntroOutroValues();
      if (this.checked) {
        await adskipStorage.addUploaderToSkipIntroOutroList(currentUploader, {
          ...values,
          enabled: true,
        });
        hasUploaderSkipConfig = true;
        syncSummaryBadge(true);
        updateStatusDisplay("已开启该 UP 主片头/片尾跳过", "success");
      } else {
        if (hasUploaderSkipConfig) {
          await adskipStorage.disableUploaderInSkipIntroOutroList(
            currentUploader,
          );
        }
        syncSummaryBadge(false);
        updateStatusDisplay("已关闭该 UP 主片头/片尾跳过", "info");
      }
      await adskipAdDetection.syncExceptionBadges();
    });

    [upSkipIntro, upSkipOutro].forEach((el) => {
      el.addEventListener("change", () => persistUploaderIntroOutro(true));
    });

    [
      { secEl: upIntroSec, toggleEl: upSkipIntro },
      { secEl: upOutroSec, toggleEl: upSkipOutro },
    ].forEach(({ secEl, toggleEl }) => {
      const syncSecAutoEnable = () => {
        const val = parseInt(secEl.value, 10);
        const isPositive = Number.isFinite(val) && val > 0;
        if (isPositive && !toggleEl.checked) {
          toggleEl.checked = true;
        }
        return isPositive;
      };
      secEl.addEventListener("input", () => {
        if (introOutroSaveTimer) clearTimeout(introOutroSaveTimer);
        introOutroSaveTimer = setTimeout(() => {
          const autoEn = syncSecAutoEnable();
          persistUploaderIntroOutro(autoEn);
        }, 250);
      });
      secEl.addEventListener("change", () => {
        if (introOutroSaveTimer) {
          clearTimeout(introOutroSaveTimer);
          introOutroSaveTimer = null;
        }
        const autoEn = syncSecAutoEnable();
        persistUploaderIntroOutro(autoEn);
      });
    });

    document
      .getElementById("adskip-whitelist-toggle")
      .addEventListener("change", async function () {
        try {
          const isChecked = this.checked;
          const toggleDesc = panel.querySelector(".adskip-toggle-desc");
          let statusMessage = "";

          const freshWhitelistItem = await adskipStorage
            .loadUploaderWhitelist()
            .then((list) =>
              list.find((item) => item.name === currentUploader),
            );

          const freshIsInWhitelist = !!freshWhitelistItem;
          const freshIsWhitelistEnabled =
            freshWhitelistItem && freshWhitelistItem.enabled !== false;

          if (isChecked) {
            if (!freshIsInWhitelist) {
              await adskipStorage.addUploaderToWhitelist(currentUploader);
              statusMessage = `已将UP主 "${currentUploader}" 加入白名单`;
            } else if (!freshIsWhitelistEnabled) {
              await adskipStorage.enableUploaderInWhitelist(currentUploader);
              statusMessage = `已启用UP主 "${currentUploader}" 的白名单`;
            }
          } else if (freshIsInWhitelist && freshIsWhitelistEnabled) {
            await adskipStorage.disableUploaderInWhitelist(currentUploader);
            statusMessage = `已禁用UP主 "${currentUploader}" 的白名单`;
          }

          if (toggleDesc && globalSkipEnabled) {
            if (isChecked) {
              toggleDesc.innerHTML = `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`;
            } else {
              toggleDesc.innerHTML = `${IconManager.render("check", "sm indew-icon-inline")}自动跳过已启用`;
            }
          }

          setTimeout(() => adskipAdDetection.syncExceptionBadges(), 50);

          if (statusMessage) {
            updateStatusDisplay(statusMessage, "info");
          }
        } catch (error) {
          console.error("白名单操作失败:", error);
          updateStatusDisplay(`操作失败: ${error.message}`, "error");
          this.checked = !this.checked;
        }
      });
  }

  const percentageSlider = document.getElementById("adskip-percentage-slider");
  const percentageValue = document.getElementById("adskip-percentage-value");

  percentageSlider.addEventListener("input", function () {
    const newValue = parseInt(this.value, 10);
    percentageValue.textContent = newValue;
  });

  percentageSlider.addEventListener("change", function () {
    const newValue = parseInt(this.value, 10);
    adskipStorage.saveAdSkipPercentage(newValue);

    adskipStorage.getEnabled().then(function (enabled) {
      if (enabled && currentAdTimestamps.length > 0) {
        adskipVideoMonitor.setupAdSkipMonitor(currentAdTimestamps);
      }
      updateStatusDisplay(`已更新广告跳过范围为：前${newValue}%`, "success");
    });
  });

  panel.querySelectorAll(".adskip-percentage-preset").forEach((preset) => {
    preset.addEventListener("click", function () {
      const presetValue = parseInt(this.getAttribute("data-value"), 10);
      percentageSlider.value = presetValue;
      percentageValue.textContent = presetValue;
      adskipStorage.saveAdSkipPercentage(presetValue);

      adskipStorage.getEnabled().then(function (enabled) {
        if (enabled && currentAdTimestamps.length > 0) {
          adskipVideoMonitor.setupAdSkipMonitor(currentAdTimestamps);
        }
        updateStatusDisplay(
          `已更新广告跳过范围为：前${presetValue}%`,
          "success",
        );
      });
    });
  });

  document
    .getElementById("adskip-apply")
    .addEventListener("click", async function () {
      const input = document.getElementById("adskip-input").value.trim();

      if (!input) {
        adskipVideoMonitor.setupAdSkipMonitor([]);
        const vid = adskipUtils.getCurrentVideoId().id;
        if (vid) {
          await adskipStorage.removeKeys([
            `${adskipStorage.KEYS.VIDEO_PREFIX}${vid}`,
          ]);
          await adskipStorage.addVideoToNoAdsWhitelist(vid);
          adskipAdDetection.updateVideoStatus(
            adskipAdDetection.VIDEO_STATUS.NO_ADS,
            {},
            "Apply: 清空时间段",
          );
        }
        updateStatusDisplay(
          "设置已应用: 已清空所有时间段并加入无广告白名单",
          "info",
        );
        return;
      }

      try {
        const adTimestamps = input.split(",").map((segment) => {
          const [startStr, endStr] = segment.split("-");
          if (!startStr || !endStr) {
            throw new Error("时间段格式无效");
          }

          const start = adskipUtils.parseTimeString(startStr);
          const end = adskipUtils.parseTimeString(endStr);

          if (
            isNaN(start) ||
            isNaN(end) ||
            start >= end ||
            start < 0 ||
            end < 0
          ) {
            throw new Error("时间格式无效");
          }

          return {
            start_time: start,
            end_time: end,
            description: "",
          };
        });

        adskipVideoMonitor.setupAdSkipMonitor(adTimestamps);

        const vid = adskipUtils.getCurrentVideoId().id;
        if (vid) {
          await adskipStorage.saveAdTimestampsForVideo(vid, adTimestamps);
          const isInWl = await adskipStorage.checkVideoInNoAdsWhitelist(vid);
          if (isInWl) {
            await adskipStorage.removeVideoFromWhitelist(vid);
          }
          adskipAdDetection.updateVideoStatus(
            adskipAdDetection.VIDEO_STATUS.HAS_ADS,
            { ad_timestamps: adTimestamps },
            "Apply: 设置时间段",
          );
        }

        updateStatusDisplay("设置已应用: " + input, "success");
      } catch (e) {
        updateStatusDisplay(
          "格式错误，请使用正确的格式：开始-结束,开始-结束 (支持秒数或时:分:秒格式)",
          "error",
        );
      }
    });

  document
    .getElementById("adskip-restore")
    .addEventListener("click", function () {
      if (urlAdTimestamps.length > 0) {
        adskipVideoMonitor.setupAdSkipMonitor(urlAdTimestamps);
        document.getElementById("adskip-input").value =
          adskipUtils.timestampsToString(urlAdTimestamps);
        updateStatusDisplay("已还原为URL中的设置", "info");
      } else {
        adskipVideoMonitor.setupAdSkipMonitor([]);
        document.getElementById("adskip-input").value = "";
        updateStatusDisplay("已还原（清空所有设置）", "info");
      }
    });

  document
    .getElementById("adskip-reanalyze")
    .addEventListener("click", async function () {
      try {
        const result = await adskipAdDetection.reanalyzeCurrentVideo();
        updateStatusDisplay(
          result.message || "已触发重新分析",
          result.success ? "success" : "warning",
        );
      } catch (e) {
        updateStatusDisplay(`重新分析失败: ${e.message}`, "error");
      }
    });

  document
    .getElementById("adskip-submit-update")
    .addEventListener("click", async function () {
      const input = document.getElementById("adskip-input").value.trim();
      await submitProUpdateAds(input).catch((e) => {
        updateStatusDisplay(`提交修正失败: ${e.message}`, "error");
      });
    });

  if (isAdmin) {
    document
      .getElementById("adskip-admin")
      .addEventListener("click", function () {
        adskipAdmin.showAdminPanel();
      });
  }

  document
    .getElementById("adskip-reset")
    .addEventListener("click", async function () {
      const vid = adskipUtils.getCurrentVideoId().id || "";
      if (!vid) {
        updateStatusDisplay("未识别到当前视频 ID", "warning");
        return;
      }
      try {
        adskipAdDetection.clearForcedSubtitleCache(vid);
        await adskipStorage.removeVideoData(vid);
        currentAdTimestamps = [];
        urlAdTimestamps = [];
        if (window.adSkipCheckInterval) {
          clearInterval(window.adSkipCheckInterval);
          window.adSkipCheckInterval = null;
        }
        document.getElementById("adskip-input").value = "";
        const freshSubtitleData =
          await adskipAdDetection.getVideoSubtitleData(true);
        const resetStatus = freshSubtitleData?.hasSubtitle
          ? adskipAdDetection.VIDEO_STATUS.UNDETECTED
          : adskipAdDetection.VIDEO_STATUS.NO_SUBTITLE;
        adskipAdDetection.updateVideoStatus(
          resetStatus,
          {},
          "已清除本片本地缓存",
        );
        await renderSubtitleTimelinePanel(true);
        updateStatusDisplay("已清除当前视频本地缓存", "info");
        adskipUtils.logDebug(`已清除视频 ${vid} 本地缓存`);
      } catch (error) {
        updateStatusDisplay(`清除本片缓存失败: ${error.message}`, "warning");
        adskipUtils.logDebug(
          `清除视频 ${vid} 本地缓存失败: ${error.message}`,
        );
      }
    });
}

function toggleOpsDrawer() {
  const panelExists = Boolean(document.getElementById("adskip-panel"));
  if (isOpsDrawerOpen && panelExists) {
    closeOpsDrawer();
    return Promise.resolve();
  }
  return openOpsDrawer();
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
        createQuotaExhaustedPanel();
        return;
      }

      if (
        !isFromManualSetup &&
        (button.classList.contains("undetected") ||
          button.classList.contains("no-subtitle"))
      ) {
        // 未检测或无字幕时由 adDetection.js 触发检测/转录，不额外弹出设置页
        return;
      }

      if (isFromManualSetup) {
        await openOpsDrawer();
      } else {
        await toggleOpsDrawer();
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

/**
 * 创建次数耗尽状态的引导面板
 */
function createQuotaExhaustedPanel() {
  const panel = document.createElement("div");
  panel.id = "adskip-panel";
  panel.className = "adskip-panel quota-exhausted-panel";

  panel.innerHTML = `
        <div class="adskip-panel-header">
            <h3 class="adskip-title">${IconManager.render("quota_jar", "md indew-icon-inline")}AI识别次数已用完</h3>
        </div>

        <div class="quota-exhausted-content">
            <div class="quota-message">
                <p><strong>${IconManager.render("up_watch", "sm indew-icon-inline")}</strong>AI识别广告次数已达到每日限制</p>
                <p><strong>${IconManager.render("stale_news", "sm indew-icon-inline")}</strong>请明天再试，次数会在每日0点重置</p>
            </div>

            <div class="quota-tips">
                <h4>${IconManager.render("info", "sm indew-icon-inline")}使用建议：</h4>
                <ol>
                    <li><strong>查看次数使用情况：</strong>在浏览器插件管理页面，点击"B站 切片广告之友"图标，可以查看次数的构成和消耗情况</li>
                    <li><strong>碰碰运气：</strong>如果您查看的新视频在服务器已有识别记录，可以不消耗次数直接加载广告跳过信息</li>
                    <li><strong>提升B站等级：</strong>更高B站等级和年度大会员都会增加每日可用次数</li>
                    <li><strong>手动设置：</strong>您仍可以手动设置广告时间段来跳过广告</li>
                </ol>
            </div>

            <div class="quota-actions">
                <button id="open-extension-popup" class="adskip-btn quota-btn">${IconManager.render("quota_jar", "sm indew-icon-inline")}查看次数详情</button>
                <button id="manual-setup" class="adskip-btn quota-btn">${IconManager.render("settings", "sm indew-icon-inline")}手动设置广告</button>
            </div>
            
            <!-- 内嵌激活码兑换与补充组建 -->
            <div style="margin-top: 15px;">
                <button id="exhausted-activation-toggle" style="width: 100%; padding: 8px; background: #fff; border: 1px dashed #fe8585; border-radius: 6px; cursor: pointer; color: #ff6b6b; font-size: 13px; font-weight: bold; transition: 0.2s;">
                    ${IconManager.render("vip_crown", "sm indew-icon-inline")}获取额度 / 兑换激活码 ▼
                </button>
                <div id="exhausted-activation-panel" style="display: none; padding: 12px; background: #fff; border: 1px solid #ffeaea; border-radius: 6px; margin-top: 6px;">
                    <div style="display: flex; gap: 8px;">
                        <input type="text" id="exhausted-activation-input" placeholder="输入16位兑换码" style="flex: 1; padding: 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 13px; outline: none;">
                        <button id="exhausted-activation-btn" style="padding: 8px 16px; background-color: #ff6b6b; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">核销</button>
                    </div>
                    <div id="exhausted-activation-msg" style="margin-top: 8px; font-size: 12px; height: 16px; text-align: center;"></div>
                </div>
            </div>
        </div>
    `;

  setTimeout(() => {
    const toggleBtn = document.getElementById("exhausted-activation-toggle");
    const panelEl = document.getElementById("exhausted-activation-panel");
    const inputEl = document.getElementById("exhausted-activation-input");
    const btnEl = document.getElementById("exhausted-activation-btn");
    const msgEl = document.getElementById("exhausted-activation-msg");

    if (toggleBtn && panelEl) {
      toggleBtn.onclick = () => {
        const isHidden = panelEl.style.display === "none";
        panelEl.style.display = isHidden ? "block" : "none";
        toggleBtn.innerHTML = isHidden
          ? `${IconManager.render("vip_crown", "sm indew-icon-inline")}隐藏面板 ▲`
          : `${IconManager.render("vip_crown", "sm indew-icon-inline")}获取额度 / 兑换激活码 ▼`;
      };
    }
    if (btnEl && inputEl) {
      btnEl.onclick = async () => {
        const code = inputEl.value.trim();
        if (!code)
          return (
            (msgEl.textContent = "请输入兑换码"),
            (msgEl.style.color = "#dc3545")
          );
        btnEl.textContent = "验证中..";
        btnEl.disabled = true;
        msgEl.textContent = "正在与服务端通信..";
        msgEl.style.color = "#666";

        try {
          const res = await window.adskipStorage.redeemActivationCode(code);
          btnEl.disabled = false;
          btnEl.textContent = "核销";
          if (res.success) {
            msgEl.textContent = "核销成功！请重新触发按钮进行验证。";
            msgEl.style.color = "#28a745";
            inputEl.value = "";
            setTimeout(() => {
              document.getElementById("adskip-panel")?.remove();
            }, 2000);
          } else {
            msgEl.textContent = res.message || "核销失败，请重试";
            msgEl.style.color = "#dc3545";
          }
        } catch (e) {
          btnEl.disabled = false;
          btnEl.textContent = "核销";
          msgEl.textContent = "网络异常，请重试";
          msgEl.style.color = "#dc3545";
        }
      };
    }
  }, 50);

  // 添加特殊样式
  const style = document.createElement("style");
  style.textContent = `
        .quota-exhausted-panel {
            background: linear-gradient(135deg, #fff5f5 0%, #ffeaea 100%);
            border: 2px solid #ff6b6b;
            box-shadow: 0 4px 20px rgba(255, 107, 107, 0.15);
        }

        .quota-exhausted-content {
            padding: 10px 0;
        }

        .quota-message {
            background: rgba(255, 107, 107, 0.1);
            border-left: 4px solid #ff6b6b;
            padding: 12px;
            margin: 10px 0;
            border-radius: 4px;
        }

        .quota-message p {
            margin: 5px 0;
            color: #d63031;
            font-size: 14px;
        }

        .quota-tips {
            margin: 15px 0;
        }

        .quota-tips h4 {
            color: #e17055;
            margin: 8px 0;
            font-size: 14px;
        }

        .quota-tips ol {
            padding-left: 18px;
            color: #2d3436;
        }

        .quota-tips li {
            margin: 8px 0;
            line-height: 1.4;
            font-size: 13px;
        }

        .quota-actions {
            display: flex;
            gap: 10px;
            margin-top: 15px;
        }

        .quota-btn {
            flex: 1;
            background: linear-gradient(135deg, #ff6b6b 0%, #ff5252 100%);
            border: none;
            color: white;
            padding: 10px 15px;
            border-radius: 6px;
            font-size: 13px;
            cursor: pointer;
            transition: all 0.3s ease;
        }

        .quota-btn:hover {
            background: linear-gradient(135deg, #ff5252 0%, #ff3d3d 100%);
            transform: translateY(-1px);
            box-shadow: 0 3px 10px rgba(255, 107, 107, 0.3);
        }

        .quota-btn:active {
            transform: translateY(0);
        }
    `;

  if (!document.getElementById("quota-exhausted-styles")) {
    style.id = "quota-exhausted-styles";
    document.head.appendChild(style);
  }

  // 添加事件监听器
  panel.addEventListener("click", function (e) {
    if (e.target.id === "open-extension-popup") {
      // 尝试打开扩展弹窗
      if (chrome.runtime && chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        // 备用方案：提示用户手动操作
        alert('请在浏览器右上角扩展图标中找到"B站 切片广告之友"并点击查看');
      }
    } else if (e.target.id === "manual-setup") {
      // 切换到手动设置模式
      panel.remove();

      // 不修改按钮状态，直接创建正常面板
      // 复制正常面板创建逻辑，但不通过按钮点击触发
      const button = document.getElementById("adskip-button");
      if (button) {
        // 触发正常的面板创建逻辑，但标记为来自手动设置
        button.dataset.triggerSource = "manual-setup";
        button.click();
        delete button.dataset.triggerSource;
      }
    }
  });

  document.body.appendChild(panel);
}

// 添加存储变更监听器
chrome.storage.onChanged.addListener(function (changes, namespace) {
  if (namespace !== "local") return;

  // 监听广告跳过功能开关变化，使用adskipStorage.KEYS常量
  if (changes[adskipStorage.KEYS.ENABLED] !== undefined) {
    const globalSkipEnabled =
      changes[adskipStorage.KEYS.ENABLED].newValue !== false;
    const toggleButton = document.getElementById("adskip-toggle");
    if (toggleButton) {
      toggleButton.checked = globalSkipEnabled;
    }
    adskipAdDetection.syncExceptionBadges();
  }

  // 监听广告跳过百分比变化，使用adskipStorage.KEYS常量
  if (changes[adskipStorage.KEYS.PERCENTAGE] !== undefined) {
    const newPercentage = changes[adskipStorage.KEYS.PERCENTAGE].newValue;

    // 更新滑块和显示值
    const percentageSlider = document.getElementById(
      "adskip-percentage-slider",
    );
    const percentageValue = document.getElementById("adskip-percentage-value");

    if (percentageSlider && percentageValue) {
      percentageSlider.value = newPercentage;
      percentageValue.textContent = newPercentage;
    }
  }

  // 监听白名单变化，使用adskipStorage.KEYS常量
  if (changes[adskipStorage.KEYS.UPLOADER_WHITELIST] !== undefined) {
    adskipStorage
      .getCurrentVideoUploader()
      .then(({ uploader: currentUploader }) => {
        if (!currentUploader || currentUploader === "未知UP主") return;

        adskipStorage
          .checkUploaderInWhitelist(currentUploader)
          .then((isInWhitelist) => {
            const whitelistToggle = document.getElementById(
              "adskip-whitelist-toggle",
            );
            if (whitelistToggle) {
              whitelistToggle.checked = isInWhitelist;
            }
          });
      });
    adskipAdDetection.syncExceptionBadges();
  }

  if (
    changes[adskipStorage.KEYS.SKIP_INTRO_OUTRO_UPLOADER_LIST] !== undefined
  ) {
    adskipAdDetection.syncExceptionBadges();
  }
});

// 导出函数到全局
window.adskipUI = {
  updateStatusDisplay,
  createLinkGenerator,
  openOpsDrawer,
  closeOpsDrawer,
  syncExceptionState,
  refreshSubtitlePanel: (force = false) => renderSubtitleTimelinePanel(force),
};
