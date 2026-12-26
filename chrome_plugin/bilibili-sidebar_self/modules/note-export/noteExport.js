/**
 * modules/note-export/noteExport.js - 要点大纲与字幕导出模块（本仓唯一标杆样板）
 * 按 REFACTOR_STANDARD.md 与 FRONTEND_MODULE_SPEC.md 组织：
 * - 策略对象化（EXPORT_MODES）：四档导出文案与规则合并为单一真源，改动口径不动主干
 * - 符号表单一真源（EXPORT_SYMBOLS）：图标与图例统一维护，按已渲染正文动态生成图例
 * - 来源元信息统一归一化（normalizeExportMeta + buildSourceHeaderLines）：消除散落拼装补丁
 * - 全入口收口：整篇、单段、单条复制均走本模块，杜绝调用方残缺拼串
 * - 正交原始事实实时派生：事件距今天数由核心事件日期与当日实时计算，不消费缓存过期快照
 */

(function () {
  "use strict";

  // region 导出策略
  // 单一真源：合并四档导出文案与行为策略，避免两张表同 key 漏改
  const EXPORT_MODES = {
    all: {
      label: "复制全部",
      iconKey: "export_md",
      desc: "要点与正片字幕，略去纯广告",
      tip: "复制要点与字幕，自动略去纯广告",
      includeNote: true,
      includeSubtitles: true,
      includeAdHighlights: true,
      adFilterMode: "omit_pure",
      includeJumpLinks: false,
      includeLegend: true,
    },
    all_no_ad: {
      label: "不含广告",
      iconKey: "ad_skip",
      desc: "要点与字幕，剔除全部广告",
      tip: "复制要点与字幕，剔除全部广告时段",
      includeNote: true,
      includeSubtitles: true,
      includeAdHighlights: false,
      adFilterMode: "omit_all",
      includeJumpLinks: false,
      includeLegend: true,
    },
    summary: {
      label: "仅要点",
      iconKey: "tab_notes",
      desc: "结论、评分与大纲（含空降）",
      tip: "仅复制结论、评分与大纲（附空降链接与图例）",
      includeNote: true,
      includeSubtitles: false,
      includeAdHighlights: true,
      adFilterMode: "keep_all",
      includeJumpLinks: true,
      includeLegend: true,
    },
    subtitles: {
      label: "完整字幕",
      iconKey: "tab_subtitles",
      desc: "未删减原始字幕（含广告）",
      tip: "复制未删减的完整字幕，保留广告并标注起止",
      includeNote: false,
      includeSubtitles: true,
      includeAdHighlights: false,
      adFilterMode: "keep_all",
      includeJumpLinks: false,
      includeLegend: false,
    },
  };

  // 有序符号字典：正文字图标与图例共同消费，避免双处手写与可变集合透传
  const EXPORT_SYMBOLS = {
    takeaway: { icon: "💡", label: "认知/观点" },
    practice: { icon: "🛠️", label: "实操方法" },
    note: { icon: "💬", label: "常规批注" },
    warn: { icon: "⚠️", label: "避坑提醒" },
    anchor: { icon: "👁️", label: "画面锚点" },
  };
  // endregion

  // region 核心功能入口
  /**
   * 按导出档位构建最终交付文本与省略广告段数。
   * adRanges 统一从 meta.adRanges 读取，避免双源参数。
   */
  function buildCopyResult(mode, meta, insightData, subtitles) {
    // 1. 读取该导出档位的产品策略（不做静默回落，未知档位在访问策略字段时自然抛 TypeError）
    const policy = EXPORT_MODES[mode];
    const source = normalizeExportMeta(meta);

    // 2. 按策略组装要点大纲正文（仅要点开启空降链接，含要点三档均附动态图例）
    const noteText = policy.includeNote
      ? buildNoteMarkdown(source, insightData, policy)
      : "";

    // 3. 按策略组装字幕原文（与要点拼合时省略重复视频标题与来源头，保持平铺不折叠）
    const subtitleRes = policy.includeSubtitles
      ? buildSubtitlesMarkdown(source, subtitles, policy, !noteText)
      : { text: "", omittedCount: 0 };

    // 4. 合并交付结果
    return mergeExportSections(noteText, subtitleRes);
  }

  /**
   * 单段要点「复制本段」业务入口（统一来源摘录与空降链接）。
   */
  function buildSegmentCopyText(segment, visualAnchors, meta) {
    const source = normalizeExportMeta(meta);
    return wrapAsQuote(
      source,
      formatSegmentMarkdown(segment, visualAnchors, source.bvid),
    );
  }

  /**
   * 广告时段亮点「复制本段」业务入口（统一来源摘录与空降链接）。
   */
  function buildAdHighlightCopyText(ad, meta) {
    const source = normalizeExportMeta(meta);
    return wrapAsQuote(source, formatAdHighlightMarkdown(ad, source.bvid));
  }

  /**
   * 单条要点「复制此条内容」业务入口（含来源摘录、空降链接、分类、评分与审阅批注）。
   */
  function buildEntryCopyText(entry, fallbackTime, meta) {
    const source = normalizeExportMeta(meta);
    return wrapAsQuote(
      source,
      formatEntryMarkdownLine(entry, fallbackTime, true, source.bvid),
    );
  }
  // endregion

  // region 菜单渲染
  /**
   * 按 EXPORT_MODES 单一真源生成导出菜单项 HTML。
   * 菜单无上下方向键漫游焦点，遵循 WAI-ARIA APG 使用普通按钮 + aria-pressed，不挂半套 menu 角色。
   */
  function renderCopyMenuItemsHtml() {
    return Object.entries(EXPORT_MODES)
      .map(
        ([mode, meta]) => `
                        <button type="button" class="adskip-copy-menu-item" data-mode="${mode}" aria-pressed="false">
                            <span class="mode-title">${IconManager.render(meta.iconKey, "sm indew-icon-inline")}${meta.label}</span>
                            <span class="mode-desc">${meta.desc}</span>
                        </button>`,
      )
      .join("");
  }
  // endregion

  // region 笔记组装
  function buildNoteMarkdown(source, insightData, policy) {
    const timeline = Array.isArray(insightData?.timeline)
      ? insightData.timeline
      : [];
    const timelineGaps = Array.isArray(insightData?.timeline_gaps)
      ? insightData.timeline_gaps
      : [];
    const visualAnchors = Array.isArray(insightData?.visual_anchors)
      ? insightData.visual_anchors
      : [];
    const highlightAds = policy.includeAdHighlights
      ? source.adRanges.filter(shouldDisplayAdHighlight)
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

    const jumpVideoId = policy.includeJumpLinks ? source.bvid : "";
    const staleBadge = buildStaleBadgeInfo(insightData?.time_context);

    const lines = buildSourceHeaderLines(source, "document", {
      valueScore,
      staleBadge,
    });

    if (mainPoint) {
      lines.push("", "## 核心结论", mainPoint);
    }
    if (recommendationReason) {
      lines.push("", "## 审阅评价", recommendationReason);
    }

    if (timeline.length > 0 || highlightAds.length > 0) {
      const blocks = collectOutlineBlocks(
        timeline,
        highlightAds,
        timelineGaps,
        visualAnchors,
        jumpVideoId,
      );
      const outlineText = blocks.map((block) => block.markdown).join("\n\n");
      lines.push("", "## 全片时间轴大纲");
      if (policy.includeLegend) {
        const legendLine = buildDynamicLegend(outlineText);
        if (legendLine) {
          lines.push(legendLine);
        }
      }
      blocks.forEach((block) => {
        lines.push("", block.markdown);
      });
    }

    return lines.join("\n");
  }

  function collectOutlineBlocks(
    timeline,
    highlightAds,
    timelineGaps,
    visualAnchors,
    jumpVideoId,
  ) {
    const blocks = [];
    timeline.forEach((seg) => {
      blocks.push({
        start: Number(seg.start_time ?? 0),
        order: 0,
        markdown: formatSegmentMarkdown(seg, visualAnchors, jumpVideoId),
      });
    });
    highlightAds.forEach((ad) => {
      blocks.push({
        start: ad.start,
        order: 0,
        markdown: formatAdHighlightMarkdown(ad, jumpVideoId),
      });
    });
    timelineGaps.forEach((gap) => {
      const startSec = Number(gap.start_time ?? 0);
      const endSec = Number(gap.end_time ?? 0);
      const durSec = Math.round(
        Number(gap.duration ?? Math.max(0, endSec - startSec)),
      );
      const rangeText = formatRangeLink(startSec, endSec, jumpVideoId);
      blocks.push({
        start: startSec,
        order: 1,
        markdown: `### ${rangeText} ⋯ 未归入章节（${durSec}s）`,
      });
    });
    blocks.sort((a, b) => a.start - b.start || a.order - b.order);
    return blocks;
  }

  function buildDynamicLegend(outlineText) {
    const lines = outlineText.split("\n");
    const items = Object.values(EXPORT_SYMBOLS)
      .filter(({ icon }) =>
        lines.some(
          (line) =>
            line.startsWith(`- ${icon}`) || line.startsWith(`  > ${icon}`),
        ),
      )
      .map(({ icon, label }) => `${icon} ${label}`);
    return items.length > 0 ? `> 图例：${items.join(" · ")}` : "";
  }

  function formatSegmentMarkdown(segment, visualAnchors, jumpVideoId = "") {
    const startSec = Number(segment.start_time ?? 0);
    const endSec = Number(segment.end_time ?? 0);
    const items = Array.isArray(segment.items) ? segment.items : [];
    const grouped = items.length >= 2;
    const rangeText = formatRangeLink(startSec, endSec, jumpVideoId);
    const heading =
      grouped && segment.summary
        ? `### ${rangeText} ${segment.summary}`
        : `### ${rangeText}`;
    const lines = [heading];
    if (grouped) {
      items.forEach((item) => {
        lines.push(formatEntryMarkdownLine(item, startSec, true, jumpVideoId));
      });
    } else {
      lines.push(
        formatEntryMarkdownLine(segment, startSec, false, jumpVideoId),
      );
    }
    const segAnchors = anchorsWithin(visualAnchors || [], startSec, endSec);
    segAnchors.forEach((anchor) => {
      const note = anchorNoteTitle(anchor);
      const anchorTime = formatTimestampLink(anchor.start_time, jumpVideoId);
      lines.push(
        `- ${EXPORT_SYMBOLS.anchor.icon} 画面锚点 ${anchorTime} · ${Math.round(Number(anchor.duration))}s${note ? `：${note}` : ""}`,
      );
    });
    return lines.join("\n");
  }

  function formatAdHighlightMarkdown(ad, jumpVideoId = "") {
    const rangeText = formatRangeLink(ad.start, ad.end, jumpVideoId);
    const entry = {
      type: "takeaway",
      text: ad.non_ad_content,
      score: ad.score,
      reason: ad.reason,
      start_time: ad.start,
    };
    return [
      `### ${rangeText}（广告时段）`,
      formatEntryMarkdownLine(entry, ad.start, false, jumpVideoId),
    ].join("\n");
  }

  function formatEntryMarkdownLine(
    entry,
    fallbackTime,
    includeTime = true,
    jumpVideoId = "",
  ) {
    const kindIcon =
      entry.type === "practice"
        ? EXPORT_SYMBOLS.practice.icon
        : EXPORT_SYMBOLS.takeaway.icon;
    const startSec = Number(entry.start_time ?? fallbackTime ?? 0);
    const hasValidRange =
      entry.end_time !== undefined &&
      entry.end_time !== null &&
      Number(entry.end_time) > startSec;
    const timePart = includeTime
      ? ` ${hasValidRange ? formatRangeLink(startSec, entry.end_time, jumpVideoId) : formatTimestampLink(startSec, jumpVideoId)}`
      : "";
    const scorePart =
      typeof entry.score === "number" ? `(${entry.score}/10)` : "";
    // 分类图标与评分统一锁定在行首，避免被长空降 URL 顶到屏幕中间
    const lines = [`- ${kindIcon}${scorePart}${timePart} ${entry.text || ""}`];
    const reasonMeta = resolveReasonMeta(entry);
    if (reasonMeta) {
      lines.push(`  > ${reasonMeta.icon} 审阅批注：${reasonMeta.text}`);
    }
    return lines.join("\n");
  }
  // endregion

  // region 字幕组装
  function buildSubtitlesMarkdown(
    source,
    subtitles,
    policy,
    includeStandaloneHeader = true,
  ) {
    if (!Array.isArray(subtitles) || subtitles.length === 0) {
      return { text: "", omittedCount: 0 };
    }
    const lines = includeStandaloneHeader
      ? buildSourceHeaderLines(source, "subtitle")
      : ["## 字幕原文"];
    const ranges = source.adRanges;
    const adFilterMode = policy.adFilterMode;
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
  // endregion

  // region 信号判定
  function shouldDisplayAdHighlight(ad) {
    return Boolean(
      ad && ad.non_ad_content && typeof ad.score === "number" && ad.score >= 6,
    );
  }

  /**
   * 构建冷饭/旧闻时效提醒。
   * 遵循正交事实原则：距今天数唯一由原始「核心事件日期」与当日实时计算，
   * 不再消费本地缓存中可能过期的静态「事件距今天数」。
   */
  function buildStaleBadgeInfo(timeContext, now = new Date()) {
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
    const ageDays = computeDaysSinceEventDate(eventDate, now);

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
      icon: isWarn ? EXPORT_SYMBOLS.warn.icon : EXPORT_SYMBOLS.note.icon,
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
  // endregion

  // region 基础工具
  /**
   * 唯一入口：归一化导出所需的视频来源元信息，杜绝各子函数重复读取清洗。
   */
  function normalizeExportMeta(meta) {
    const raw = meta || {};
    const bvid = String(raw.bvid || "").trim();
    return {
      bvid,
      title: cleanBilibiliTitle(raw.title),
      uploader: String(raw.uploader || "").trim(),
      baseUrl: buildVideoUrl(bvid),
      adRanges: Array.isArray(raw.adRanges) ? raw.adRanges : [],
    };
  }

  /**
   * 唯一来源头渲染：按场景输出 document / subtitle / quote 三种统一头部。
   */
  function buildSourceHeaderLines(source, variant, extras = {}) {
    switch (variant) {
      case "document": {
        const lines = [`# ${source.title || source.bvid || "B站视频笔记"}`];
        if (source.baseUrl) {
          lines.push(`> 来源：${source.baseUrl}`);
        }
        if (source.uploader) {
          lines.push(`> UP 主：${source.uploader}`);
        }
        if (typeof extras.valueScore === "number") {
          lines.push(`> 综合评分：**${extras.valueScore}/10**`);
        }
        if (extras.staleBadge) {
          lines.push(
            `> 时效提醒：⏳ ${extras.staleBadge.label}${extras.staleBadge.title ? `（${extras.staleBadge.title}）` : ""}`,
          );
        }
        return lines;
      }
      case "subtitle": {
        const lines = [
          `## ${source.title ? `${source.title} - ` : ""}字幕原文`,
        ];
        if (source.baseUrl) {
          lines.push(`> 来源：${source.baseUrl}`);
        }
        if (source.uploader) {
          lines.push(`> UP 主：${source.uploader}`);
        }
        return lines;
      }
      case "quote": {
        const label = source.title || source.bvid;
        if (label) {
          return [
            `> 摘自《${label}》${source.uploader ? `（UP：${source.uploader}）` : ""}`,
          ];
        }
        return source.uploader ? [`> UP 主：${source.uploader}`] : [];
      }
      default:
        throw new Error(`未知来源头类型：${String(variant)}`);
    }
  }

  function wrapAsQuote(source, body) {
    const headerLines = buildSourceHeaderLines(source, "quote");
    return headerLines.length > 0
      ? `${headerLines.join("\n")}\n\n${body}`
      : body;
  }

  function cleanBilibiliTitle(rawTitle) {
    return String(rawTitle || "")
      .replace(/_哔哩哔哩_bilibili$/i, "")
      .trim();
  }

  function formatSubtitleTime(seconds) {
    const n = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${String(h).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  /**
   * 统一构建 B 站视频/番剧链接：使用标准 URL API，保留分 P 参数（p>1）与可选空降秒数（t）。
   */
  function buildVideoUrl(videoId, startSec = null) {
    const cleanId = String(videoId || "").trim();
    if (!cleanId) return "";
    let url;
    if (/^ep/i.test(cleanId)) {
      url = new URL(`https://www.bilibili.com/bangumi/play/${cleanId}`);
    } else {
      const match = cleanId.match(/^(.+?)(?:_p(\d+))?$/i);
      const id = match[1];
      const page = match[2] ? Number(match[2]) : 1;
      url = new URL(`https://www.bilibili.com/video/${id}`);
      if (page > 1) {
        url.searchParams.set("p", String(page));
      }
    }
    if (startSec !== null && startSec !== undefined) {
      url.searchParams.set(
        "t",
        String(Math.max(0, Math.floor(Number(startSec) || 0))),
      );
    }
    return url.toString();
  }

  function formatTimestampLink(seconds, videoId) {
    const sec = Math.max(0, Math.floor(Number(seconds) || 0));
    const label = formatSubtitleTime(sec);
    const url = buildVideoUrl(videoId, sec);
    // 单括号 Markdown 链接，避免与 Obsidian/Logseq 的 [[Wikilink]] 语法冲突
    return url ? `[${label}](${url})` : `[${label}]`;
  }

  function formatRangeLink(startSec, endSec, videoId) {
    const start = Math.max(0, Math.floor(Number(startSec) || 0));
    const end = Math.max(0, Math.floor(Number(endSec) || 0));
    const label = `${formatSubtitleTime(start)} - ${formatSubtitleTime(end)}`;
    const url = buildVideoUrl(videoId, start);
    return url ? `[${label}](${url})` : `[${label}]`;
  }

  /**
   * 从核心事件日期文本（单日或 "YYYY-MM-DD ~ YYYY-MM-DD" 区间）解析锚点日并实时计算距今天数。
   * 校验非法公历日期（如 2026-02-31 自动进位）并排除未来日期（返回 null）。
   */
  function computeDaysSinceEventDate(eventDateText, now = new Date()) {
    const matches = String(eventDateText || "").match(/\d{4}-\d{2}-\d{2}/g);
    if (!matches || matches.length === 0) return null;
    const anchorStr = matches[matches.length - 1];
    const [y, m, d] = anchorStr.split("-").map(Number);
    const anchorDate = new Date(Date.UTC(y, m - 1, d));
    if (
      anchorDate.getUTCFullYear() !== y ||
      anchorDate.getUTCMonth() !== m - 1 ||
      anchorDate.getUTCDate() !== d
    ) {
      return null;
    }
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((todayUtc - anchorDate.getTime()) / 86400000);
    return days < 0 ? null : days;
  }

  function mergeExportSections(noteText, subtitleRes) {
    if (noteText && subtitleRes.text) {
      return {
        text: `${noteText}\n\n---\n\n${subtitleRes.text}`,
        omittedCount: subtitleRes.omittedCount,
      };
    }
    return {
      text: noteText || subtitleRes.text || "",
      omittedCount: subtitleRes.omittedCount,
    };
  }
  // endregion

  window.adskipUIExport = {
    // 兼容别名：指向合并后的单一真源 EXPORT_MODES
    SUBTITLE_COPY_MODE_META: EXPORT_MODES,
    formatSubtitleTime,
    // 以下 7 个领域辅助函数因 ui.js / uiDockStatus.js 既有依赖暂留于此，待 MVP2 重构侧栏时一并抽离
    shouldDisplayAdHighlight,
    buildStaleBadgeInfo,
    findMatchingAdRange,
    isSubtitleInAdRange,
    resolveReasonMeta,
    anchorsWithin,
    anchorNoteTitle,
    // 导出业务唯一公开入口（已移除无外部调用的底层 formatSegmentMarkdown / formatAdHighlightMarkdown）
    buildSegmentCopyText,
    buildAdHighlightCopyText,
    buildEntryCopyText,
    renderCopyMenuItemsHtml,
    buildCopyResult,
  };
})();
