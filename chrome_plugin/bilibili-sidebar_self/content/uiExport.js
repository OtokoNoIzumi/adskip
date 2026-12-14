/**
 * uiExport.js - 笔记与字幕同构导出能力模块
 * 负责时间格式化、审阅批注/冷饭信号格式化与四档 Markdown/字幕导出拼接
 */

(function () {
  "use strict";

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

  function shouldDisplayAdHighlight(ad) {
    return Boolean(
      ad && ad.non_ad_content && typeof ad.score === "number" && ad.score >= 6,
    );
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

  function anchorsWithin(anchors, startTime, endTime) {
    return anchors.filter((anchor) => {
      const time = Number(anchor.start_time);
      return time >= startTime && time < endTime;
    });
  }

  function anchorNoteTitle(anchor) {
    return anchor.featured ? String(anchor.note || "") : "";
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

  window.adskipUIExport = {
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
  };
})();
