/**
 * adDetection.js - 广告检测模块
 * 实现基于字幕的广告检测和处理功能
 *
 * 双向关联（策略真相源与协议）：
 * - 后端 SSOT：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
 * - 接口契约：Project_BILI_Tools/adskip_frontend_contract.md
 * - 本文件入口：5s 定时自动检测 / 准备态状态胶囊 → analysisMode: "auto_passive"
 */

"use strict";

// 视频状态定义（唯一真源收口于 shared/stateMachine.js，此处保留全局常量别名兼容）
const VIDEO_STATUS = window.adskipStateMachine.VIDEO_STATUS;

const AD_DETECTION_BLOCKED_DEFAULT_LABEL = "受限未分析";
const AD_DETECTION_BLOCKED_DEFAULT_MESSAGE =
  "因涉及敏感内容，受安全规范限制，无法生成手书大纲与广告标记。（未消耗晨露）";
const BUSY_FAILURE_MESSAGE = "分析服务有点忙，请稍后再试";
const UNKNOWN_FAILURE_MESSAGE = "分析未完成，请稍后重试";

/**
 * 单一反馈文案策略 SSOT：严格按后端 access_source 枚举决定提示语，禁止业务分支散落硬编码。
 * @param {string} accessSource
 * @param {number} dewCost
 * @param {{analysisMode?: string, hasContent?: boolean}} [options]
 * @returns {{message: string, type: string}|null}
 */
function resolveAccessFeedback(accessSource, dewCost, options = {}) {
  const cost = Number(dewCost) || 0;
  const isPassive = options.analysisMode === "auto_passive";
  switch (accessSource) {
    case "unlock_paid":
      return cost > 0
        ? { message: `已永久解锁本篇笔记（-${cost} 晨露）`, type: "success" }
        : { message: "已永久解锁本篇笔记", type: "success" };
    case "live_generated":
      return !isPassive && cost > 0
        ? { message: `本次消耗 ${cost} 晨露`, type: "info" }
        : null;
    case "entitlement_cache":
      return !isPassive && options.hasContent
        ? { message: "同好已记 · 畅享直看", type: "success" }
        : null;
    case "self_unlocked":
      return !isPassive
        ? { message: "已加载您的笔记", type: "info" }
        : null;
    case "free_passthrough":
    case "preview_cache":
    default:
      return null;
  }
}

function isBusyFailureText(raw) {
  return /failed to fetch|networkerror|load failed|aborterror|timeout|timed out|502|503|429/i.test(
    String(raw || ""),
  );
}

function isTechnicalFailureText(raw) {
  return /failed to fetch|networkerror|load failed|aborterror|timeout|typeerror|http\s*\d{3}|internal server error|badrequesterror|服务器响应错误|prohibited_content|input blocked|429|500|502|503/i.test(
    String(raw || ""),
  );
}

function toUserFacingFailureMessage(raw, fallback) {
  console.warn("[AdSkip广告检测] 请求异常:", raw);
  const text = String(raw || "").trim();
  if (!text || isTechnicalFailureText(text)) {
    return fallback || UNKNOWN_FAILURE_MESSAGE;
  }
  return text;
}

function isContentBlockedPayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  return payload.code === "CONTENT_BLOCKED" || payload.retryable === false;
}

async function enterContentBlockedState(videoId, payload) {
  const uiLabel = String(
    payload?.ui_label || payload?.uiLabel || AD_DETECTION_BLOCKED_DEFAULT_LABEL,
  );
  const userMessage = String(
    payload?.user_message ||
      payload?.userMessage ||
      payload?.message ||
      AD_DETECTION_BLOCKED_DEFAULT_MESSAGE,
  );
  await adskipStorage.saveContentBlockedState(videoId, {
    code: payload?.code || "CONTENT_BLOCKED",
    uiLabel,
    userMessage,
  });
  updateVideoStatus(
    VIDEO_STATUS.CONTENT_BLOCKED,
    { ui_label: uiLabel, user_message: userMessage },
    "内容暂不支持分析",
  );
  return {
    success: false,
    code: "CONTENT_BLOCKED",
    retryable: false,
    ui_label: uiLabel,
    user_message: userMessage,
    message: userMessage,
    suppressToast: true,
  };
}

// 全局变量
window.adskipAdDetection = window.adskipAdDetection || {};
let autoDetectTimerId = null; // 用于存储自动检测的setTimeout ID
const forcedSubtitleCache = new Map(); // 强制转录结果缓存，按视频ID存储

/**
 * 清除指定视频在内存中的强制转录字幕缓存
 * @param {string} videoId 视频ID
 */
function clearForcedSubtitleCache(videoId) {
  if (!videoId) return;
  forcedSubtitleCache.delete(videoId);
}

/**
 * 获取视频字幕数据
 * 整合来自adskipSubtitleService的视频信息和字幕数据
 * @param {boolean} forceRefresh 是否强制刷新缓存
 * @returns {Promise<Object>} 完整的keyParams对象，包含视频元数据和字幕内容
 */
async function getVideoSubtitleData(forceRefresh = false) {
  try {
    adskipUtils.logDebug(
      "[AdSkip广告检测] 开始获取视频字幕数据...",
      {},
      { throttle: 5000 },
    );

    // 获取当前视频信息
    const videoData = await adskipSubtitleService.getVideoData(forceRefresh);
    if (!videoData || !videoData.bvid) {
      throw new Error("无法获取视频信息");
    }

    // 获取字幕信息
    const subtitleInfo = await adskipSubtitleService.getVideoSubtitles();
    const subtitlePreview = await adskipSubtitleService.getSubtitlePreview();

    const previewSubtitles = Array.isArray(subtitlePreview.rawSubtitleOriginal)
      ? subtitlePreview.rawSubtitleOriginal
      : Array.isArray(subtitlePreview.rawFullSubtitle?.subtitles)
        ? subtitlePreview.rawFullSubtitle.subtitles
        : [];

    // 准备重要参数信息对象 - 使用与adminPanel兼容的字段名
    const keyParams = {
      bvid: videoData.bvid || "",
      aid: videoData.aid || "",
      cid: videoData.cid || "",
      title: videoData.title || "",
      owner: videoData.owner || { name: "", mid: "" },
      mid: videoData.owner?.mid || "",
      desc: videoData.desc || "",
      dynamic: videoData.dynamic || "",
      duration: videoData.duration || 0,
      pages: videoData.pages || [],
      pubdate: videoData.pubdate || 0,
      pic: videoData.pic || "",
      dimension: videoData.dimension,
      subtitle: videoData.subtitle || {},
      hasSubtitle:
        (subtitleInfo.hasSubtitleFeature &&
          subtitleInfo.subtitles.length > 0) ||
        previewSubtitles.length > 0,
      epid: videoData.epid ? "ep" + videoData.epid : "",
    };

    // 添加字幕完整内容（如果有）
    if (keyParams.hasSubtitle) {
      try {
        // 找到默认字幕或第一个字幕
        const firstSubtitle =
          subtitleInfo.subtitles.find((sub) => sub.isDefault) ||
          subtitleInfo.subtitles[0];
        if (firstSubtitle) {
          // 使用已经处理过的字幕数据
          let subtitles = null;

          // 检查是否已经有预处理好的字幕内容
          if (
            subtitlePreview.rawSubtitleOriginal &&
            Array.isArray(subtitlePreview.rawSubtitleOriginal)
          ) {
            adskipUtils.logDebug("[AdSkip广告检测] 使用已有的处理后字幕内容");
            subtitles = subtitlePreview.rawSubtitleOriginal;
          }
          // 如果有完整的字幕处理结果
          else if (
            subtitlePreview.rawFullSubtitle &&
            subtitlePreview.rawFullSubtitle.subtitles
          ) {
            adskipUtils.logDebug("[AdSkip广告检测] 使用完整字幕处理结果");
            subtitles = subtitlePreview.rawFullSubtitle.subtitles;
          }
          // 如果需要重新获取字幕（极少情况）
          else if (!subtitles && firstSubtitle.url) {
            adskipUtils.logDebug(
              "[AdSkip广告检测] 需要重新获取字幕内容:",
              firstSubtitle.url,
            );
            const processedSubtitle =
              await adskipSubtitleService.downloadSubtitleFile(
                firstSubtitle.url,
              );
            if (processedSubtitle && processedSubtitle.subtitles) {
              subtitles = processedSubtitle.subtitles;
            }
          }

          // 保存字幕内容到keyParams，使用与adminPanel兼容的字段名
          if (subtitles && subtitles.length > 0) {
            keyParams.subtitle_contents = [subtitles];
            adskipUtils.logDebug(
              `[AdSkip广告检测] 成功获取${subtitles.length}条字幕内容`,
            );
          } else {
            keyParams.hasSubtitle = false;
            adskipUtils.logDebug("[AdSkip广告检测] 未获取到字幕内容");
          }
        } else if (previewSubtitles.length > 0) {
          keyParams.subtitle_contents = [previewSubtitles];
          adskipUtils.logDebug(
            `[AdSkip广告检测] 使用预览字幕兜底: ${previewSubtitles.length}条`,
          );
        }
      } catch (e) {
        keyParams.hasSubtitle = false;
        adskipUtils.logDebug("[AdSkip广告检测] 获取字幕内容失败:", e);
      }
    }

    const cacheKey = keyParams.bvid || keyParams.epid || "";
    let forcedSubtitles = forcedSubtitleCache.get(cacheKey);

    // 尝试从持久化存储中读取
    if (
      !forcedSubtitles &&
      cacheKey &&
      typeof adskipStorage !== "undefined" &&
      typeof adskipStorage.loadForcedTranscribedSubtitles === "function"
    ) {
      const storedSubtitles =
        await adskipStorage.loadForcedTranscribedSubtitles(cacheKey);
      if (storedSubtitles && storedSubtitles.length > 0) {
        forcedSubtitles = storedSubtitles;
        forcedSubtitleCache.set(cacheKey, forcedSubtitles); // 写回内存
      }
    }

    // 只要有强制转录字幕，就优先替代本地字幕来源
    if (forcedSubtitles && forcedSubtitles.length > 0) {
      keyParams.hasSubtitle = true;
      keyParams.subtitle_contents = [forcedSubtitles];
      keyParams.subtitle_source = "forced_transcribed";
      adskipUtils.logDebug(
        `[AdSkip广告检测] 优先使用强制转录字幕: ${forcedSubtitles.length}条`,
        {},
        { throttle: 5000 },
      );
    }

    adskipUtils.logDebug(
      "[AdSkip广告检测] 字幕数据获取完成:",
      {
        bvid: keyParams.bvid,
        epid: keyParams.epid,
        title: keyParams.title,
        hasSubtitle: keyParams.hasSubtitle,
        subtitlesCount: keyParams.subtitle_contents
          ? keyParams.subtitle_contents[0].length
          : 0,
        hasCoverPic: Boolean(keyParams.pic),
      },
      { throttle: 5000 },
    );

    return keyParams;
  } catch (error) {
    adskipUtils.logDebug("[AdSkip广告检测] 获取视频字幕数据失败:", error);
    return {
      hasSubtitle: false,
      error: error.message,
    };
  }
}

/**
 * 创建广告跳过按钮
 * @returns {HTMLElement} 创建的按钮元素
 */
function createAdSkipButton() {
  // 检查是否已存在
  let adskipButton = document.getElementById("adskip-button");
  if (adskipButton) {
    return adskipButton;
  }

  // 创建按钮（默认进入静默水合态，视觉复用唯一的 prepare 状态）
  adskipButton = document.createElement("div");
  adskipButton.id = "adskip-button";
  adskipButton.className = "adskip-button prepare";
  adskipButton.dataset.status = VIDEO_STATUS.PREPARE;
  adskipButton.dataset.hydrated = "0";
  adskipButton.innerHTML = `${IconManager.render("btn_hourglass", "sm indew-icon-inline")}准备中...`;

  // 优先挂载到 Dock 顶栏状态槽位；若 Dock 尚未初始化则暂挂 body，随后由 ui.js 接管
  const statusHost =
    document.getElementById("adskip-dock-status-slot") || document.body;
  statusHost.appendChild(adskipButton);

  // 设置点击事件监听器
  setupManualDetectionTrigger(adskipButton);

  adskipUtils.logDebug("[AdSkip广告检测] 创建广告跳过按钮完成");
  return adskipButton;
}

/**
 * 更新视频状态和按钮显示
 * @param {number} status - 视频状态，使用VIDEO_STATUS枚举值
 * @param {Object} data - 可选的附加数据，如广告时间戳等
 * @param {string} reason - 更新原因，用于日志记录
 */
function updateVideoStatus(status, data = {}, reason = "未知原因") {
  const button = createAdSkipButton(); // 获取或创建按钮

  adskipUtils.logDebug(
    `[AdSkip广告检测] 更新按钮状态 -> ${Object.keys(VIDEO_STATUS).find((key) => VIDEO_STATUS[key] === status)}(${status}), 原因: ${reason}, 数据:`,
    data,
  );

  if (Array.isArray(data.timeline) && data.timeline.length > 0) {
    button.dataset.timeline = JSON.stringify(data.timeline);
  } else {
    delete button.dataset.timeline;
  }

  if (Array.isArray(data.timeline_gaps) && data.timeline_gaps.length > 0) {
    button.dataset.timelineGaps = JSON.stringify(data.timeline_gaps);
  } else {
    delete button.dataset.timelineGaps;
  }

  if (Array.isArray(data.visual_anchors) && data.visual_anchors.length > 0) {
    button.dataset.visualAnchors = JSON.stringify(data.visual_anchors);
  } else {
    delete button.dataset.visualAnchors;
  }

  if (
    data.time_context &&
    typeof data.time_context === "object" &&
    !Array.isArray(data.time_context)
  ) {
    button.dataset.timeContext = JSON.stringify(data.time_context);
  } else {
    delete button.dataset.timeContext;
  }

  if (typeof data.value_score === "number") {
    button.dataset.valueScore = String(data.value_score);
  } else {
    delete button.dataset.valueScore;
  }

  if (
    data.recommendation_reason &&
    typeof data.recommendation_reason === "string"
  ) {
    button.dataset.recommendationReason = data.recommendation_reason;
  } else {
    delete button.dataset.recommendationReason;
  }

  if (data.phase_label && typeof data.phase_label === "string") {
    button.dataset.phaseLabel = data.phase_label;
  } else {
    delete button.dataset.phaseLabel;
  }

  if (data.main_point && typeof data.main_point === "string") {
    button.dataset.mainPoint = data.main_point;
  } else {
    delete button.dataset.mainPoint;
  }

  if (typeof data.ui_label === "string" && data.ui_label) {
    button.dataset.blockedUiLabel = data.ui_label;
  } else {
    delete button.dataset.blockedUiLabel;
  }

  if (typeof data.user_message === "string" && data.user_message) {
    button.dataset.blockedUserMessage = data.user_message;
  } else {
    delete button.dataset.blockedUserMessage;
  }

  if (typeof data.failure_message === "string" && data.failure_message) {
    button.dataset.failureMessage = data.failure_message;
  } else {
    delete button.dataset.failureMessage;
  }

  if (data.truncated === true) {
    button.dataset.truncated = "1";
  } else {
    delete button.dataset.truncated;
  }

  if (
    data.timeline_total_count !== undefined &&
    data.timeline_total_count !== null &&
    Number.isFinite(Number(data.timeline_total_count))
  ) {
    button.dataset.timelineTotalCount = String(
      Math.max(0, Math.trunc(Number(data.timeline_total_count))),
    );
  } else {
    delete button.dataset.timelineTotalCount;
  }

  if (data.from_cache === true) {
    button.dataset.fromCache = "1";
  } else {
    delete button.dataset.fromCache;
  }

  if (
    data.duration !== undefined &&
    data.duration !== null &&
    Number.isFinite(Number(data.duration)) &&
    Number(data.duration) > 0
  ) {
    button.dataset.insightDuration = String(Number(data.duration));
  } else {
    delete button.dataset.insightDuration;
  }

  if (data.insufficient_dew && typeof data.insufficient_dew === "object") {
    button.dataset.insufficientDew = JSON.stringify(data.insufficient_dew);
  } else {
    delete button.dataset.insufficientDew;
  }

  // 移除所有状态类
  button.classList.remove(
    "no-subtitle",
    "no-ads",
    "has-ads",
    "undetected",
    "detecting",
    "prepare",
    "quota-exhausted",
    "content-blocked",
    "account-restricted",
    "session-expired",
    "session-logout",
  );
  button.removeAttribute("aria-disabled");

  // 清除可能的动画类与准备态提示文案
  button.style.animation = "";
  button.removeAttribute("title");

  // 统一由 stateMachine 解析「会话态 × 视频态」→ 顶栏胶囊样式、图标、文案、提示与禁用态
  const sessionState = window.adskipUIDockStatus.getActiveSessionStatus();
  const viewState = window.adskipStateMachine.resolveViewState(
    sessionState,
    status,
    {
      phaseLabel: data.phase_label || "",
      blockedUiLabel:
        button.dataset.blockedUiLabel || AD_DETECTION_BLOCKED_DEFAULT_LABEL,
    },
  );

  if (status === VIDEO_STATUS.HAS_ADS && data.ad_timestamps) {
    button.dataset.adTimestamps = JSON.stringify(data.ad_timestamps);
  } else {
    delete button.dataset.adTimestamps;
  }

  button.classList.add(viewState.visualKey);
  button.innerHTML = `${IconManager.render(viewState.iconKey, "sm indew-icon-inline")}${viewState.buttonLabel}`;
  if (viewState.visualKey === "detecting") {
    button.style.animation = "adskip-pulse 1.5s infinite";
  }
  if (viewState.buttonTitle) {
    button.title = viewState.buttonTitle;
  }
  if (viewState.disabled) {
    button.setAttribute("aria-disabled", "true");
  }

  // 存储当前状态并标记已完成首次状态水合
  button.dataset.status = status;
  button.dataset.hydrated = "1";

  if (typeof syncExceptionBadges === "function") {
    setTimeout(() => syncExceptionBadges(), 50);
  }

  adskipUI.refreshSubtitlePanel(false);

  return button;
}

/**
 * 校验字幕数据是否与当前页面 videoId 匹配。
 * 独立校验 bvid（含多P _pN）与归一化 epid（忽略 ep 前缀），
 * 避免番剧页同时返回 bvid 和 epid 时因 if/else if 短路误判为视频已切换。
 * @param {string} videoId - 当前页面视频ID（可能为 BVxxx、BVxxx_p2 或 ep123456）
 * @param {Object} subtitleData - 字幕数据对象
 * @returns {boolean}
 */
function isSubtitleDataMatchingVideoId(videoId, subtitleData) {
  if (
    !videoId ||
    !subtitleData ||
    (!subtitleData.bvid && !subtitleData.epid)
  ) {
    return false;
  }

  if (subtitleData.bvid) {
    if (subtitleData.bvid === videoId) {
      return true;
    }
    if (videoId.includes("_p") && videoId.startsWith(subtitleData.bvid)) {
      adskipUtils.logDebug(
        `[AdSkip广告检测] 多P视频ID匹配成功: ${videoId} (基础BV: ${subtitleData.bvid})`,
      );
      return true;
    }
  }

  if (subtitleData.epid) {
    const normalizedVideoId = String(videoId).replace(/^ep/i, "");
    const normalizedEpid = String(subtitleData.epid).replace(/^ep/i, "");
    if (normalizedVideoId && normalizedVideoId === normalizedEpid) {
      return true;
    }
  }

  return false;
}

/**
 * 尝试通过 0 晨露公共库查询（/api/insight/lookup）命中已有分析记录（含历史 v0_legacy_ad 与完整手书）。
 * 用于无软字幕视频或番剧页在落入 NO_SUBTITLE 前优先恢复已有跳过段与笔记。
 * @param {string} videoId - 当前页面视频ID
 * @param {string} resolvedBvid - 归一化后的真实 BV 号
 * @param {Object} subtitleData - 字幕/元数据对象
 * @param {number} fallbackDuration - 兜底视频时长（秒）
 * @returns {Promise<Object|null>} 命中时返回状态摘要，未命中或受限时返回 null
 */
async function tryCloudLookupForVideo(
  videoId,
  resolvedBvid,
  subtitleData,
  fallbackDuration = 0,
) {
  if (!resolvedBvid || !/^BV/i.test(resolvedBvid)) {
    return null;
  }

  const sess = await adskipStorage.getSessionStatus().catch(() => null);
  if (
    sess?.status === "restricted" ||
    sess?.status === "expired" ||
    sess?.status === "manual_logout"
  ) {
    return null;
  }

  const lookupRes = await adskipStorage.lookupVideoInsight(
    resolvedBvid,
    subtitleData?.mid,
  );
  if (!lookupRes?.ok || !lookupRes.data) {
    return null;
  }

  const resData = lookupRes.data;
  if (resData.dew_status && typeof resData.dew_status === "object") {
    window.adskipUI?.syncDewFooter?.(resData.dew_status);
  }
  if (!resData.hit || !resData.data) {
    return null;
  }

  if (adskipUtils.getCurrentVideoId().id !== videoId) {
    return null;
  }

  const payload = resData.data;
  const adTimestamps = Array.isArray(payload.ad_timestamps)
    ? payload.ad_timestamps
    : [];
  const judgment =
    payload.judgment && typeof payload.judgment === "object"
      ? payload.judgment
      : {};
  const timeline = Array.isArray(payload.timeline) ? payload.timeline : [];
  const timelineGaps = Array.isArray(payload.timeline_gaps)
    ? payload.timeline_gaps
    : [];
  const visualAnchors = Array.isArray(payload.visual_anchors)
    ? payload.visual_anchors
    : [];
  const rawTimeContext = payload.time_context || payload.time_relevance;
  const timeContext =
    rawTimeContext &&
    typeof rawTimeContext === "object" &&
    !Array.isArray(rawTimeContext)
      ? rawTimeContext
      : null;
  const valueScore =
    typeof judgment.value_score === "number"
      ? judgment.value_score
      : typeof judgment.recommend_score === "number"
        ? judgment.recommend_score
        : typeof payload.value_score === "number"
          ? payload.value_score
          : null;
  const recommendationReason =
    typeof judgment.recommendation_reason === "string"
      ? judgment.recommendation_reason.trim()
      : typeof payload.recommendation_reason === "string"
        ? payload.recommendation_reason.trim()
        : "";
  const mainPoint =
    typeof payload.main_point === "string" ? payload.main_point.trim() : "";
  const isTruncated = Boolean(
    resData.truncated ?? payload.truncated ?? judgment.truncated,
  );
  const rawTotalCount = Number(payload.timeline_total_count);
  const timelineTotalCount = Number.isFinite(rawTotalCount)
    ? Math.max(timeline.length, Math.trunc(rawTotalCount))
    : timeline.length;
  const insightDuration = Number(payload.duration || fallbackDuration) || 0;

  const insightStatusData = {
    main_point: mainPoint,
    recommendation_reason: recommendationReason,
    timeline,
    timeline_gaps: timelineGaps,
    visual_anchors: visualAnchors,
    time_context: timeContext,
    value_score: valueScore,
    truncated: isTruncated,
    timeline_total_count: timelineTotalCount,
    from_cache: true,
    duration: insightDuration,
  };

  const hasInsightFields = Boolean(
    mainPoint || recommendationReason || timeline.length > 0 || isTruncated,
  );

  await applyAuthoritativeAdState(
    videoId,
    adTimestamps,
    "公共库缓存命中",
    insightStatusData,
  );
  if (hasInsightFields) {
    await adskipStorage.saveVideoInsightData(videoId, insightStatusData);
  }

  // 番剧页等 URL videoId 与真实 BV 不一致时，同步以 BV 键沉淀本地缓存，便于跨入口复用
  if (resolvedBvid !== videoId) {
    if (adTimestamps.length > 0) {
      await adskipStorage.saveAdTimestampsForVideo(resolvedBvid, adTimestamps);
    } else {
      await adskipStorage.addVideoToNoAdsWhitelist(resolvedBvid);
    }
    if (hasInsightFields) {
      await adskipStorage.saveVideoInsightData(resolvedBvid, insightStatusData);
    }
  }

  if (
    adTimestamps.length > 0 &&
    typeof adskipCore !== "undefined" &&
    adskipCore.applyNewAdTimestamps
  ) {
    adskipCore.applyNewAdTimestamps(adTimestamps);
  }

  return {
    status:
      adTimestamps.length > 0 ? VIDEO_STATUS.HAS_ADS : VIDEO_STATUS.NO_ADS,
    adTimestamps,
    insightStatusData,
  };
}

/**
 * 处理视频的广告状态（核心逻辑）- 重构版
 * 优先级: URL > Storage > Whitelist > Prepare/Detect
 * @param {string} videoId - 当前视频ID
 * @param {object} urlAdSkipResult - 从URL参数解析的结果对象 {type: string, timestamps: Array}
 * @param {boolean} isInitialLoad - 是否为页面首次加载或视频切换后的首次处理
 * @returns {Promise<Object>} 处理结果，包含状态来源、最终状态等
 */
async function processVideoAdStatus(
  videoId,
  urlAdSkipResult,
  isInitialLoad = false,
) {
  adskipUtils.logDebug(
    `[AdSkip广告检测] 开始处理视频状态. VideoID: ${videoId}, isInitialLoad: ${isInitialLoad}, URL Result Type: ${urlAdSkipResult.type}`,
  );
  // adskipUtils.logDebug(`[AdSkip广告检测] 开始处理视频状态. VideoID: ${videoId}, isInitialLoad: ${isInitialLoad}, URL Params Count: ${urlAdSkipResult.timestamps.length}`);

  // 保守策略：如果是多P视频的非第1P，直接返回无广告状态
  if (adskipUtils.isMultiPartVideoNonFirstPart()) {
    adskipUtils.logDebug(
      `[AdSkip广告检测] 检测到多P视频非第1P，根据保守策略直接返回无广告状态`,
    );

    const noAdsResult = {
      source: "multi_part_conservative",
      status: VIDEO_STATUS.NO_ADS,
      skipDataProcessing: true,
      currentAdTimestamps: [],
      urlAdTimestamps: [],
      statusData: {},
      hasSubtitle: true, // 假设有字幕，避免影响其他逻辑
      duration: 0,
    };

    updateVideoStatus(VIDEO_STATUS.NO_ADS, {}, "多P视频非第1P（保守策略）");
    return noAdsResult;
  }

  // 1. 清理工作：清除上一个视频的自动检测定时器
  if (autoDetectTimerId) {
    clearTimeout(autoDetectTimerId);
    autoDetectTimerId = null;
    adskipUtils.logDebug("[AdSkip广告检测] 清除了上一个视频的自动检测定时器");
  }

  // 2. 初始化结果对象
  let statusResult = {
    source: "error",
    status: VIDEO_STATUS.UNDETECTED, // 默认错误或回退状态
    skipDataProcessing: true, // 默认跳过后续处理，除非明确需要
    currentAdTimestamps: [],
    urlAdTimestamps: [],
    statusData: {},
    hasSubtitle: false,
    duration: 0,
  };

  statusResult.urlAdTimestamps = [];

  try {
    // URL 参数旁路入口已移除，统一走本地缓存与后端主链路

    // 5. 获取视频基础数据（提前到主干，避免重复获取）
    let basicVideoInfo = null;
    try {
      basicVideoInfo = await adskipSubtitleService.getVideoData(false);
    } catch (error) {
      adskipUtils.logDebug("[AdSkip广告检测] 获取基础视频数据失败:", error);
    }

    // 6. 检查"不检测自己视频"设置 (优先级 2)
    const skipOwnVideosEnabled = await adskipStorage.getSkipOwnVideos();
    if (skipOwnVideosEnabled && basicVideoInfo) {
      adskipUtils.logDebug('[AdSkip广告检测] "不检测自己视频"功能已启用');

      try {
        // 获取用户信息（已有1分钟缓存）
        const userInfo = await adskipCredentialService.getBilibiliLoginStatus();

        // 检查是否为自己的视频
        if (
          basicVideoInfo.owner?.mid &&
          userInfo?.uid &&
          basicVideoInfo.owner.mid === userInfo.uid
        ) {
          adskipUtils.logDebug(
            "[AdSkip广告检测] 检测到自己的视频，跳过自动检测（保留手动分析入口）",
          );
          statusResult.status = VIDEO_STATUS.UNDETECTED;
          statusResult.source = "own_video_skip";
          statusResult.currentAdTimestamps = [];
          statusResult.statusData = {
            duration: Number(basicVideoInfo?.duration) || 0,
          };
          adskipVideoMonitor.stopAdSkipMonitor();
          updateVideoStatus(
            statusResult.status,
            statusResult.statusData,
            "跳过自己视频的自动检测，可手动点击分析",
          );

          return statusResult;
        } else {
          adskipUtils.logDebug("[AdSkip广告检测] 视频检查完成，继续检测流程");
        }
      } catch (error) {
        adskipUtils.logDebug(
          "[AdSkip广告检测] 检查自己视频时出错，继续检测流程:",
          error,
        );
        // 出错时不影响后续检测流程
      }
    }

    // 7. 检查本地存储的广告时间戳 (优先级 3)
    let storedTimestamps = [];
    try {
      storedTimestamps = await adskipStorage.loadAdTimestampsForVideo(videoId);
    } catch (e) {
      adskipUtils.logDebug("[AdSkip广告检测] 检查时间戳数据时出错:", e);
    }

    if (storedTimestamps && storedTimestamps.length > 0) {
      adskipUtils.logDebug("[AdSkip广告检测] 从本地存储加载了广告时间戳.");
      statusResult.status = VIDEO_STATUS.HAS_ADS;
      statusResult.source = "storage";
      statusResult.currentAdTimestamps = storedTimestamps;
      statusResult.statusData.ad_timestamps = storedTimestamps;
      statusResult.statusData.duration = Number(basicVideoInfo?.duration) || 0;
      const cachedInsight = await adskipStorage.loadVideoInsightData(videoId);
      if (
        cachedInsight.main_point ||
        cachedInsight.recommendation_reason ||
        cachedInsight.timeline?.length > 0 ||
        cachedInsight.truncated
      ) {
        statusResult.statusData.main_point = cachedInsight.main_point;
        statusResult.statusData.recommendation_reason =
          cachedInsight.recommendation_reason;
        statusResult.statusData.timeline = cachedInsight.timeline || [];
        statusResult.statusData.timeline_gaps = cachedInsight.timeline_gaps;
        statusResult.statusData.visual_anchors = cachedInsight.visual_anchors;
        statusResult.statusData.value_score = cachedInsight.value_score ?? null;
        statusResult.statusData.time_context =
          cachedInsight.time_context || null;
        statusResult.statusData.truncated = Boolean(cachedInsight.truncated);
        statusResult.statusData.timeline_total_count =
          cachedInsight.timeline_total_count || 0;
        statusResult.statusData.from_cache = Boolean(cachedInsight.from_cache);
        statusResult.statusData.duration =
          cachedInsight.duration || basicVideoInfo?.duration || 0;
      }
      updateVideoStatus(
        statusResult.status,
        statusResult.statusData,
        `Source: ${statusResult.source}`,
      );
      if (cachedInsight.truncated) {
        refreshTruncatedCacheIfUnlocked(videoId, statusResult.status, statusResult.statusData);
      }
      return statusResult;
    }

    // 8. 检查本地储存的无广告白名单 (优先级 4)
    const isInWhitelist =
      await adskipStorage.checkVideoInNoAdsWhitelist(videoId);
    if (isInWhitelist) {
      adskipUtils.logDebug("[AdSkip广告检测] 视频在无广告白名单中.");
      statusResult.status = VIDEO_STATUS.NO_ADS;
      statusResult.source = "whitelist";
      statusResult.statusData.duration = Number(basicVideoInfo?.duration) || 0;
      const cachedInsight = await adskipStorage.loadVideoInsightData(videoId);
      if (
        cachedInsight.main_point ||
        cachedInsight.recommendation_reason ||
        cachedInsight.timeline?.length > 0 ||
        cachedInsight.truncated
      ) {
        statusResult.statusData.main_point = cachedInsight.main_point;
        statusResult.statusData.recommendation_reason =
          cachedInsight.recommendation_reason;
        statusResult.statusData.timeline = cachedInsight.timeline || [];
        statusResult.statusData.timeline_gaps = cachedInsight.timeline_gaps;
        statusResult.statusData.visual_anchors = cachedInsight.visual_anchors;
        statusResult.statusData.value_score = cachedInsight.value_score ?? null;
        statusResult.statusData.time_context =
          cachedInsight.time_context || null;
        statusResult.statusData.truncated = Boolean(cachedInsight.truncated);
        statusResult.statusData.timeline_total_count =
          cachedInsight.timeline_total_count || 0;
        statusResult.statusData.from_cache = Boolean(cachedInsight.from_cache);
        statusResult.statusData.duration =
          cachedInsight.duration || basicVideoInfo?.duration || 0;
      }
      updateVideoStatus(
        statusResult.status,
        statusResult.statusData,
        `Source: ${statusResult.source}`,
      );
      if (cachedInsight.truncated) {
        refreshTruncatedCacheIfUnlocked(videoId, statusResult.status, statusResult.statusData);
      }
      return statusResult;
    }

    // 9. 检查是否为内容拦截终态视频 (优先级 5)
    const blockedState = await adskipStorage.loadContentBlockedState(videoId);
    if (blockedState) {
      adskipUtils.logDebug(
        `[AdSkip广告检测] 视频 ${videoId} 命中内容拦截终态，跳过自动检测`,
      );
      statusResult.source = "content_blocked_cache";
      statusResult.status = VIDEO_STATUS.CONTENT_BLOCKED;
      statusResult.statusData = {
        ui_label: blockedState.uiLabel,
        user_message: blockedState.userMessage,
      };
      updateVideoStatus(
        statusResult.status,
        statusResult.statusData,
        "Source: content_blocked_cache",
      );
      return statusResult;
    }

    // 10. 检查基于视频时长的快速过滤条件
    if (basicVideoInfo?.duration && basicVideoInfo.duration < 30) {
      adskipUtils.logDebug(
        `[AdSkip广告检测] 视频时长过短 (${basicVideoInfo.duration}s < 30s)，跳过检测`,
      );
      statusResult.status = VIDEO_STATUS.UNDETECTED;
      statusResult.source = "short_duration";
      statusResult.duration = basicVideoInfo.duration;
      updateVideoStatus(
        statusResult.status,
        { duration: Number(basicVideoInfo.duration) || 0 },
        "视频时长过短，请手动检测",
      );
      return statusResult;
    }

    // 11. 尽早切入准备态并获取完整字幕数据（避免按钮长期停留在初始状态）
    updateVideoStatus(
      VIDEO_STATUS.PREPARE,
      { duration: Number(basicVideoInfo?.duration) || 0 },
      "准备获取字幕与分析",
    );
    const subtitleData = await getVideoSubtitleData(!isInitialLoad);

    const isVideoIdMatch = isSubtitleDataMatchingVideoId(videoId, subtitleData);

    if (
      !subtitleData ||
      (!subtitleData.bvid && !subtitleData.epid) ||
      !isVideoIdMatch
    ) {
      adskipUtils.logDebug(
        `[AdSkip广告检测] 获取字幕数据失败或视频已切换 (bvid: ${subtitleData?.bvid}, epid: ${subtitleData?.epid} vs videoId: ${videoId}). 中止处理.`,
      );
      // 视频已切换或数据错误，显示中性状态，避免误导
      updateVideoStatus(VIDEO_STATUS.UNDETECTED, {}, "视频已切换或数据错误");
      return statusResult; // 返回默认错误结果
    }

    // 解析真实 BV 号（番剧 ep 页场景下与 URL videoId 不同）
    const resolvedBvid = subtitleData.bvid
      ? String(subtitleData.bvid).split("_")[0].trim()
      : "";

    // 更新结果对象中的字幕信息
    statusResult.hasSubtitle = subtitleData.hasSubtitle;
    statusResult.duration =
      subtitleData.duration || basicVideoInfo?.duration || 0;

    // 当 URL videoId 为番剧 ep 等非 BV 标识时，先用真实 BV 回查一次本地缓存
    if (resolvedBvid && resolvedBvid !== videoId) {
      let bvidStoredTimestamps = [];
      try {
        bvidStoredTimestamps =
          await adskipStorage.loadAdTimestampsForVideo(resolvedBvid);
      } catch (e) {
        adskipUtils.logDebug(
          "[AdSkip广告检测] 按真实BV检查时间戳数据时出错:",
          e,
        );
      }

      if (bvidStoredTimestamps && bvidStoredTimestamps.length > 0) {
        adskipUtils.logDebug(
          `[AdSkip广告检测] 番剧页按真实BV(${resolvedBvid})命中本地广告时间戳.`,
        );
        statusResult.status = VIDEO_STATUS.HAS_ADS;
        statusResult.source = "storage_bvid";
        statusResult.currentAdTimestamps = bvidStoredTimestamps;
        statusResult.statusData.ad_timestamps = bvidStoredTimestamps;
        statusResult.statusData.duration = Number(statusResult.duration) || 0;
        const cachedInsight =
          await adskipStorage.loadVideoInsightData(resolvedBvid);
        if (
          cachedInsight.main_point ||
          cachedInsight.recommendation_reason ||
          cachedInsight.timeline?.length > 0 ||
          cachedInsight.truncated
        ) {
          statusResult.statusData.main_point = cachedInsight.main_point;
          statusResult.statusData.recommendation_reason =
            cachedInsight.recommendation_reason;
          statusResult.statusData.timeline = cachedInsight.timeline || [];
          statusResult.statusData.timeline_gaps = cachedInsight.timeline_gaps;
          statusResult.statusData.visual_anchors = cachedInsight.visual_anchors;
          statusResult.statusData.value_score =
            cachedInsight.value_score ?? null;
          statusResult.statusData.time_context =
            cachedInsight.time_context || null;
          statusResult.statusData.truncated = Boolean(cachedInsight.truncated);
          statusResult.statusData.timeline_total_count =
            cachedInsight.timeline_total_count || 0;
          statusResult.statusData.from_cache = Boolean(
            cachedInsight.from_cache,
          );
          statusResult.statusData.duration =
            cachedInsight.duration || statusResult.duration || 0;
        }
        updateVideoStatus(
          statusResult.status,
          statusResult.statusData,
          `Source: ${statusResult.source}`,
        );
        if (cachedInsight.truncated) {
          refreshTruncatedCacheIfUnlocked(
            videoId,
            statusResult.status,
            statusResult.statusData,
            resolvedBvid,
          );
        }
        return statusResult;
      }

      const bvidInWhitelist =
        await adskipStorage.checkVideoInNoAdsWhitelist(resolvedBvid);
      if (bvidInWhitelist) {
        adskipUtils.logDebug(
          `[AdSkip广告检测] 番剧页按真实BV(${resolvedBvid})命中无广告白名单.`,
        );
        statusResult.status = VIDEO_STATUS.NO_ADS;
        statusResult.source = "whitelist_bvid";
        statusResult.statusData.duration = Number(statusResult.duration) || 0;
        const cachedInsight =
          await adskipStorage.loadVideoInsightData(resolvedBvid);
        if (
          cachedInsight.main_point ||
          cachedInsight.recommendation_reason ||
          cachedInsight.timeline?.length > 0 ||
          cachedInsight.truncated
        ) {
          statusResult.statusData.main_point = cachedInsight.main_point;
          statusResult.statusData.recommendation_reason =
            cachedInsight.recommendation_reason;
          statusResult.statusData.timeline = cachedInsight.timeline || [];
          statusResult.statusData.timeline_gaps = cachedInsight.timeline_gaps;
          statusResult.statusData.visual_anchors = cachedInsight.visual_anchors;
          statusResult.statusData.value_score =
            cachedInsight.value_score ?? null;
          statusResult.statusData.time_context =
            cachedInsight.time_context || null;
          statusResult.statusData.truncated = Boolean(cachedInsight.truncated);
          statusResult.statusData.timeline_total_count =
            cachedInsight.timeline_total_count || 0;
          statusResult.statusData.from_cache = Boolean(
            cachedInsight.from_cache,
          );
          statusResult.statusData.duration =
            cachedInsight.duration || statusResult.duration || 0;
        }
        updateVideoStatus(
          statusResult.status,
          statusResult.statusData,
          `Source: ${statusResult.source}`,
        );
        if (cachedInsight.truncated) {
          refreshTruncatedCacheIfUnlocked(
            videoId,
            statusResult.status,
            statusResult.statusData,
            resolvedBvid,
          );
        }
        return statusResult;
      }

      const bvidBlockedState =
        await adskipStorage.loadContentBlockedState(resolvedBvid);
      if (bvidBlockedState) {
        adskipUtils.logDebug(
          `[AdSkip广告检测] 番剧页按真实BV(${resolvedBvid})命中内容拦截终态，跳过自动检测`,
        );
        statusResult.source = "content_blocked_cache_bvid";
        statusResult.status = VIDEO_STATUS.CONTENT_BLOCKED;
        statusResult.statusData = {
          ui_label: bvidBlockedState.uiLabel,
          user_message: bvidBlockedState.userMessage,
        };
        updateVideoStatus(
          statusResult.status,
          statusResult.statusData,
          "Source: content_blocked_cache_bvid",
        );
        return statusResult;
      }
    }

    // 12. 处理无字幕情况（落入无字幕前优先执行一次 0 晨露公共库回查，恢复已有记录）
    if (!statusResult.hasSubtitle) {
      if (resolvedBvid) {
        const cloudHit = await tryCloudLookupForVideo(
          videoId,
          resolvedBvid,
          subtitleData,
          statusResult.duration,
        );
        if (cloudHit) {
          adskipUtils.logDebug(
            `[AdSkip广告检测] 无软字幕视频(${resolvedBvid})命中公共库已有记录.`,
          );
          statusResult.status = cloudHit.status;
          statusResult.source = "cloud_lookup";
          statusResult.currentAdTimestamps = cloudHit.adTimestamps;
          statusResult.statusData = {
            ...cloudHit.insightStatusData,
            ad_timestamps: cloudHit.adTimestamps,
          };
          return statusResult;
        }
      }
      adskipUtils.logDebug("[AdSkip广告检测] 视频无字幕信息.");
      statusResult.status = VIDEO_STATUS.NO_SUBTITLE;
      statusResult.source = "no_subtitle";
      // skipDataProcessing 保持 true
      updateVideoStatus(
        statusResult.status,
        { duration: Number(statusResult.duration) || 0 },
        "无字幕",
      );
      return statusResult;
    }

    // --- 到达此处: 视频有字幕，满足时长要求，但无URL参数、无存储记录、不在白名单中 ---
    // 12.5 账号处于受限 / 失效 / 主动退出态时，绝不进入 PREPARE 或启动自动检测定时器
    const currentSessStatus = await adskipStorage
      .getSessionStatus()
      .catch(() => null);
    if (currentSessStatus?.status === "restricted") {
      updateVideoStatus(
        VIDEO_STATUS.ACCOUNT_RESTRICTED,
        { duration: Number(statusResult.duration) || 0 },
        "账号受限，跳过自动检测",
      );
      statusResult.status = VIDEO_STATUS.ACCOUNT_RESTRICTED;
      statusResult.source = "account_restricted";
      statusResult.skipDataProcessing = true;
      return statusResult;
    }
    if (
      currentSessStatus?.status === "expired" ||
      currentSessStatus?.status === "manual_logout"
    ) {
      updateVideoStatus(
        VIDEO_STATUS.UNDETECTED,
        { duration: Number(statusResult.duration) || 0 },
        "会话未连接，跳过自动检测",
      );
      statusResult.status = VIDEO_STATUS.UNDETECTED;
      statusResult.source = currentSessStatus.status;
      statusResult.skipDataProcessing = true;
      return statusResult;
    }

    // 13. 进入准备/自动检测阶段 (优先级 6)
    adskipUtils.logDebug("[AdSkip广告检测] 进入准备状态 (PREPARE).");
    updateVideoStatus(
      VIDEO_STATUS.PREPARE,
      { duration: Number(statusResult.duration) || 0 },
      "进入准备状态",
    );
    statusResult.status = VIDEO_STATUS.PREPARE;
    statusResult.source = "prepare";
    statusResult.skipDataProcessing = false; // 需要后续判断是否调度检测

    // 首先检查权限
    const hasAutoDetectPermission = true; // TODO: 替换为实际的权限检查逻辑

    if (!hasAutoDetectPermission) {
      // 没有权限，只能手动检测
      adskipUtils.logDebug(
        "[AdSkip广告检测] 用户无自动检测权限，切换到手动检测模式.",
      );
      statusResult.status = VIDEO_STATUS.UNDETECTED;
      statusResult.source = "no_permission";
      statusResult.skipDataProcessing = true; // 不再进行后续处理
      updateVideoStatus(statusResult.status, {}, "无权限，请手动检测");
      return statusResult;
    }

    // 时长检查已经在前面完成，这里直接准备自动检测
    adskipUtils.logDebug(`[AdSkip广告检测] 视频时长检查已通过，准备自动检测.`);
    statusResult.source = "prepare_scheduled"; // 更新来源

    autoDetectTimerId = setTimeout(async () => {
      adskipUtils.logDebug(
        "[AdSkip广告检测] 自动检测计时器触发，开始执行检测...",
      );
      autoDetectTimerId = null; // 清除 ID
      try {
        const currentVideoCheck = adskipUtils.getCurrentVideoId().id;
        // 再次确认视频未切换，支持bvid、epid和多P格式
        let isVideoIdStillMatch = false;
        if (currentVideoCheck === videoId) {
          isVideoIdStillMatch = true;
        } else {
          // videoId 可能是epid（不带ep前缀），currentVideoCheck可能是ep+数字
          // 允许epid和ep+epid互相匹配
          if (
            videoId &&
            currentVideoCheck &&
            ((videoId.startsWith("ep") &&
              currentVideoCheck === videoId.slice(2)) ||
              (currentVideoCheck.startsWith("ep") &&
                videoId === currentVideoCheck.slice(2)))
          ) {
            isVideoIdStillMatch = true;
          }
          // 支持多P视频检查：比较基础BV ID
          else if (videoId.includes("_p") && currentVideoCheck.includes("_p")) {
            const videoBaseBV = videoId.split("_p")[0];
            const currentBaseBV = currentVideoCheck.split("_p")[0];
            if (videoBaseBV === currentBaseBV) {
              // 基础BV相同但分P不同，说明切换了分P，不匹配
              adskipUtils.logDebug(
                `[AdSkip广告检测] 检测到分P切换: ${videoId} -> ${currentVideoCheck}`,
              );
            } else {
              // 不同的视频
              adskipUtils.logDebug(
                `[AdSkip广告检测] 检测到视频切换: ${videoId} -> ${currentVideoCheck}`,
              );
            }
          }
        }

        if (isVideoIdStillMatch) {
          // 优先复用已拉取的字幕数据，避免重复调用 B 站字幕接口
          const latestSubtitleData =
            subtitleData?.hasSubtitle &&
            Array.isArray(subtitleData.subtitle_contents?.[0]) &&
            subtitleData.subtitle_contents[0].length > 0
              ? subtitleData
              : await getVideoSubtitleData();
          if (
            latestSubtitleData.hasSubtitle &&
            (latestSubtitleData.bvid === videoId ||
              (latestSubtitleData.epid &&
                (videoId === latestSubtitleData.epid ||
                  (videoId.startsWith("ep") &&
                    latestSubtitleData.epid === videoId.slice(2)) ||
                  (latestSubtitleData.epid.startsWith("ep") &&
                    videoId === latestSubtitleData.epid.slice(2)))))
          ) {
            // 发送检测请求（内部会处理状态更新：DETECTING -> HAS_ADS/NO_ADS/UNDETECTED）
            await sendDetectionRequest(latestSubtitleData);
            adskipUtils.logDebug(
              "[AdSkip广告检测] 自动检测请求已发送 (或尝试发送).",
            );
          } else {
            adskipUtils.logDebug(
              "[AdSkip广告检测] 自动检测取消：执行前字幕信息丢失.",
            );
            if (isVideoIdStillMatch) {
              // 避免干扰新视频
              updateVideoStatus(
                VIDEO_STATUS.NO_SUBTITLE,
                {},
                "Subtitle lost before auto-detect",
              );
            }
          }
        } else {
          adskipUtils.logDebug(
            "[AdSkip广告检测] 自动检测取消：执行前视频已切换.",
          );
        }
      } catch (error) {
        adskipUtils.logDebug("[AdSkip广告检测] 自动检测执行失败:", error);
        const currentVideoCheck = adskipUtils.getCurrentVideoId().id;
        // 如果视频没变，恢复为可手动检测状态
        if (currentVideoCheck === videoId) {
          updateVideoStatus(VIDEO_STATUS.UNDETECTED, {}, "自动检测失败");
        }
      }
    }, 5000); // 5秒延迟（对应后端 pipeline_policy.py 的 auto_passive 分诊入口）

    adskipUtils.logDebug(
      `[AdSkip广告检测] 已设置自动检测定时器 (ID: ${autoDetectTimerId}). 状态保持 PREPARE.`,
    );
    // 此时 statusResult.status 保持 PREPARE

    // 最终日志，反映函数返回前的状态
    const finalStatusKey =
      Object.keys(VIDEO_STATUS).find(
        (key) => VIDEO_STATUS[key] === statusResult.status,
      ) || "Unknown";
    adskipUtils.logDebug(
      `[AdSkip广告检测] 处理完成. 最终状态: ${finalStatusKey}(${statusResult.status}), 来源: ${statusResult.source}`,
    );
    return statusResult;
  } catch (error) {
    adskipUtils.logDebug("[AdSkip广告检测] 处理视频状态时发生严重错误:", error);
    // 发生严重错误时，尝试将按钮重置为中性状态
    try {
      updateVideoStatus(VIDEO_STATUS.UNDETECTED, {}, "Processing error");
    } catch (updateError) {
      adskipUtils.logDebug(
        "[AdSkip广告检测] 发生严重错误后更新状态失败:",
        updateError,
      );
    }
    // 返回默认错误结果
    statusResult.status = VIDEO_STATUS.UNDETECTED;
    statusResult.source = "error";
    statusResult.skipDataProcessing = true;
    return statusResult;
  }
}

/**
 * 签名请求数据
 * @param {Object} data - 要签名的数据
 * @returns {Object} - 添加了签名的数据
 */
function signRequest(data) {
  // 添加时间戳
  data.timestamp = Date.now();

  // 创建用于签名的简化数据对象（只包含关键字段）
  const signatureData = {
    timestamp: data.timestamp,
    videoId: data.videoId,
    // 如果要添加其他小型关键字段用于签名，放在这里
    clientVersion: data.clientVersion,
  };

  // 准备要签名的字符串
  // 使用与Python的json.dumps(obj, sort_keys=True)完全一致的格式
  const sortedData = {};
  Object.keys(signatureData)
    .sort()
    .forEach((key) => {
      sortedData[key] = signatureData[key];
    });
  const dataString = JSON.stringify(sortedData);

  // 计算签名
  const SECRET_KEY = "adskip_plugin_2024_secure_key"; // 与服务器匹配
  const stringToEncode = dataString + SECRET_KEY;

  // 使用与Python base64.b64encode()兼容的编码方式
  const utf8Encoder = new TextEncoder();
  const utf8Bytes = utf8Encoder.encode(stringToEncode);
  const base64String = btoa(String.fromCharCode.apply(null, utf8Bytes));

  // 添加签名到原始数据
  data.signature = base64String;

  return data;
}

/**
 * 将后端返回的广告边界吸附至当前视频原生浮点字幕行（±toleranceSeconds 窗口内）。
 * 仅在回映后仍保持 end > start 时生效，无字幕时原样返回。
 */
function snapAdTimestampsToSubtitles(
  adTimestamps,
  subtitles,
  toleranceSeconds = 1.0,
) {
  if (!Array.isArray(adTimestamps) || adTimestamps.length === 0) {
    return [];
  }
  if (!Array.isArray(subtitles) || subtitles.length === 0) {
    return adTimestamps;
  }

  const validSubtitles = subtitles
    .map((item) => {
      const from = Number(item?.from);
      if (!Number.isFinite(from)) return null;
      const rawTo = Number(item?.to);
      const to = Number.isFinite(rawTo) && rawTo >= from ? rawTo : from;
      return { from, to };
    })
    .filter(Boolean);

  if (validSubtitles.length === 0) {
    return adTimestamps;
  }

  const findNearest = (target, field) => {
    let bestValue = target;
    let bestDiff = toleranceSeconds + 1e-9;
    for (const sub of validSubtitles) {
      const candidate = sub[field];
      const diff = Math.abs(candidate - target);
      if (diff <= toleranceSeconds && diff < bestDiff) {
        bestDiff = diff;
        bestValue = candidate;
      }
    }
    return bestValue;
  };

  return adTimestamps.map((seg) => {
    if (!seg || typeof seg !== "object") return seg;
    const start = Number(seg.start_time);
    const end = Number(seg.end_time);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return seg;

    const snappedStart = findNearest(start, "from");
    const snappedEnd = findNearest(end, "to");

    if (snappedEnd > snappedStart) {
      return {
        ...seg,
        start_time: snappedStart,
        end_time: snappedEnd,
      };
    }
    return seg;
  });
}

/**
 * 发送检测请求到服务端
 * @param {Object} subtitleData - 包含视频和字幕信息的数据对象
 * @returns {Promise<Object>} 广告检测结果
 */
async function sendDetectionRequest(subtitleData) {
  const videoId = subtitleData?.bvid;
  adskipUtils.logDebug(
    `[AdSkip广告检测] - 开始发送检测请求 for VideoID: ${videoId}`,
  );

  // 清除可能存在的自动检测定时器（如果手动触发时自动的还没执行）
  if (autoDetectTimerId) {
    clearTimeout(autoDetectTimerId);
    autoDetectTimerId = null;
    adskipUtils.logDebug("[AdSkip广告检测] - 清除了待执行的自动检测定时器");
  }

  const analysisMode = subtitleData?.analysisMode || "auto_passive";
  const isUnlockCached = Boolean(subtitleData?.unlockCached);
  const isForceAnalyze =
    analysisMode === "force_reanalyze" ||
    analysisMode === "force_retranscribe";

  // 记录发起请求前的广告识别状态，遇余额不足或异常时避免覆写已有的「没有广告 / 已处理广告」
  const btnBeforeRequest = document.getElementById("adskip-button");
  const prevStatusRaw = btnBeforeRequest?.dataset.status;
  const previousStatusBeforeRequest =
    prevStatusRaw !== undefined && prevStatusRaw !== ""
      ? Number(prevStatusRaw)
      : null;
  let previousAdTimestampsBeforeRequest = [];
  if (btnBeforeRequest?.dataset.adTimestamps) {
    try {
      const parsedAds = JSON.parse(btnBeforeRequest.dataset.adTimestamps);
      if (Array.isArray(parsedAds)) {
        previousAdTimestampsBeforeRequest = parsedAds;
      }
    } catch (_e) {
      previousAdTimestampsBeforeRequest = [];
    }
  }
  const hadResolvedAdState =
    previousStatusBeforeRequest === VIDEO_STATUS.HAS_ADS ||
    previousStatusBeforeRequest === VIDEO_STATUS.NO_ADS;

  // 按篇解锁已有裁剪笔记时保留现有预览 DOM，避免闪烁或丢失已展示的结论
  if (!isUnlockCached) {
    // 强制重检时仅停止监控并清空内存广告状态（不写空本地存储），随后交由 updateVideoStatus 统一刷新面板
    if (isForceAnalyze) {
      adskipVideoMonitor.stopAdSkipMonitor();
    }
    updateVideoStatus(VIDEO_STATUS.DETECTING, {}, "发送检测请求");
  }

  try {
    // 并行获取用户信息与按需拉取封面图（仅在真正发起检测请求时才下载封面）
    const userInfoPromise =
      typeof adskipCredentialService !== "undefined"
        ? adskipCredentialService
            .getBilibiliLoginStatus()
            .catch((error) => {
              adskipUtils.logDebug("[AdSkip广告检测] 获取用户信息失败:", error);
              return null;
            })
        : Promise.resolve(null);

    const coverPromise =
      !subtitleData.cover_image && subtitleData.pic
        ? adskipSubtitleService
            .downloadCoverImage(subtitleData.pic)
            .catch((error) => {
              adskipUtils.logDebug("[AdSkip广告检测] 获取封面图失败:", error);
              return null;
            })
        : Promise.resolve(subtitleData.cover_image || null);

    const [userInfo, coverImage] = await Promise.all([
      userInfoPromise,
      coverPromise,
    ]);
    if (coverImage && !subtitleData.cover_image) {
      subtitleData.cover_image = coverImage;
    }
    adskipUtils.logDebug("[AdSkip广告检测] - 用户信息:", userInfo);
    // 准备请求数据：统一透传唯一意图枚举 analysisMode（并附带兼容旧字段）
    // 双向关联后端策略真相源：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
    // 按钮映射：5s 定时/准备态胶囊 → auto_passive；ui.js「立即分析」→ manual_upgrade；
    //          ui.js 右上角 ↻ → force_reanalyze；uiOpsPanel.js「重新听译分析」→ force_retranscribe
    const requestData = {
      videoId: videoId,
      title: subtitleData.title || "",
      uploader: subtitleData.owner?.name || "",
      mid: subtitleData.mid || "",
      duration: subtitleData.duration || 0,
      // subtitles: subtitleData.subtitle_contents[0] || [],
      autoDetect: true,
      analysisMode: analysisMode,
      forceReanalyze: isForceAnalyze,
      clientVersion: chrome.runtime.getManifest().version, // 从manifest获取客户端版本
      videoData: subtitleData, // 保留完整原始数据，对服务器端处理很重要
      user: userInfo
        ? {
            username: userInfo.username || "",
            uid: userInfo.uid || "",
            level: userInfo.level || 0,
            vipType: userInfo.vipType || 0,
            vipDueDate: userInfo.vipDueDate || 0,
          }
        : null,
    };

    const signedData = signRequest(requestData);

    // 动态获取 API URL 与无感 2.0 会话令牌
    const apiUrls = await adskipStorage.getApiUrls();
    const apiUrl = apiUrls.insightAnalyze;
    let sessionToken = await adskipStorage.ensureSessionToken();

    // 后台静默同步 B 站等级与大会员状态（不阻塞分析主流程）
    if (userInfo) {
      adskipStorage.syncUserProfileToServer(userInfo).catch(() => {});
    }

    const cleanBvid = String(subtitleData?.bvid || videoId || "")
      .split("_")[0]
      .trim();
    const pageMatch = String(videoId || "").match(/_p(\d+)/i);
    const rawPage = pageMatch
      ? Number(pageMatch[1])
      : Number(subtitleData?.page || 1);
    const pageNumber =
      Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
    // 严格按触发意图映射 2.0 mode：自动进页仅走 ad_only（0 晨露命中 v0/v1 缓存，未命中仅扣 1 晨露）
    // 仅用户主动点击（manual_upgrade / force_reanalyze / force_retranscribe / unlockCached）才发 full
    const resolvedMode =
      !isUnlockCached && analysisMode === "auto_passive" ? "ad_only" : "full";
    const analyzePayload = {
      bvid: cleanBvid,
      page: pageNumber,
      mode: resolvedMode,
      duration_seconds: Number(requestData.duration) || 0,
      force_reanalyze: isForceAnalyze,
      unlock_cached: isUnlockCached,
      video_data: requestData.videoData,
    };

    adskipUtils.logDebug("[AdSkip广告检测] - 使用 2.0 API URL:", apiUrl);
    adskipUtils.logDebug("[AdSkip广告检测] - 发送 2.0 分析请求:", {
      bvid: cleanBvid,
      page: pageNumber,
      mode: analyzePayload.mode,
      duration_seconds: analyzePayload.duration_seconds,
      force_reanalyze: analyzePayload.force_reanalyze,
    });

    // --- 添加重试逻辑（仅对网络错误重试；401 不自动建新空号以免覆盖已购账户） ---
    const MAX_RETRIES = 3;
    const INITIAL_DELAY_MS = 1000; // 1秒
    let attempts = 0;
    let currentDelay = INITIAL_DELAY_MS;
    let response;
    let lastError;

    while (attempts < MAX_RETRIES) {
      try {
        response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(analyzePayload),
        });

        if (response.status === 403) {
          const errData = await response.json().catch(() => null);
          const restrictedMsg =
            errData?.detail || "该账号已被限制使用，如有误判请联系作者核实";
          await adskipStorage.setSessionStatus("restricted", restrictedMsg);
          const restrictedErr = new Error(restrictedMsg);
          restrictedErr.code = "ACCOUNT_RESTRICTED";
          throw restrictedErr;
        }

        if (response.status === 401) {
          await adskipStorage.setSessionStatus("expired");
          throw new Error("会话令牌已失效，请重新绑定设备后重试");
        }

        // 检查响应状态
        if (!response.ok) {
          const errorText = await response.text();
          let errorPayload = null;
          try {
            errorPayload = JSON.parse(errorText);
          } catch (_parseError) {
            errorPayload = null;
          }
          if (isContentBlockedPayload(errorPayload)) {
            return await enterContentBlockedState(videoId, errorPayload);
          }
          console.warn(
            "[AdSkip广告检测] 分析接口返回非成功状态:",
            response.status,
            errorText,
          );
          throw new Error(
            response.status === 429 ||
            response.status === 502 ||
            response.status === 503
              ? BUSY_FAILURE_MESSAGE
              : UNKNOWN_FAILURE_MESSAGE,
          );
        }
        // 如果fetch成功且response.ok，则跳出重试循环
        break;
      } catch (error) {
        lastError = error;
        adskipUtils.logDebug(
          `[AdSkip广告检测] - fetch尝试 #${attempts + 1} 失败:`,
          error.message,
        );

        // 只对网络相关的错误 (TypeError: Failed to fetch) 进行重试
        // 其他如 response.ok === false 的错误由上面的 if (!response.ok) 抛出，不会进入这里重试
        if (
          error.message.includes("Failed to fetch") ||
          error.message.includes("NetworkError")
        ) {
          // 增加对 NetworkError 的判断，以兼容不同浏览器
          attempts++;
          if (attempts < MAX_RETRIES) {
            adskipUtils.logDebug(
              `[AdSkip广告检测] - 等待 ${currentDelay / 1000}秒 后重试...`,
            );
            await new Promise((resolve) => setTimeout(resolve, currentDelay));
            currentDelay *= 2; // 指数退避
          } else {
            adskipUtils.logDebug(
              "[AdSkip广告检测] - 已达到最大重试次数，放弃请求。",
            );
            // 抛出最后一次的错误
            throw lastError;
          }
        } else {
          // 对于非预期的 fetch 错误 (非网络错误)，直接抛出，不重试
          throw error;
        }
      }
    }
    // --- 重试逻辑结束 ---

    const result = await response.json();
    adskipUtils.logDebug("[AdSkip广告检测] - 收到服务器响应JSON:", result);

    if (!result || typeof result.success !== "boolean") {
      throw new Error("服务器返回了无效的响应格式");
    }

    if (!result.success) {
      // 服务端明确告知失败，但不是网络或格式错误
      adskipUtils.logDebug(
        "[AdSkip广告检测] - 服务器返回失败消息:",
        result.message,
      );

      // 检查是否是晨露/配额不足错误（以服务端实时 dew_status 为准，不再写入本地按天锁死缓存）
      if (
        result.error_code === "INSUFFICIENT_DEW" ||
        (result.message &&
          (result.message.includes("已达到每日分析限制") ||
            result.message.includes("Gemini权限不足") ||
            result.message.includes("已达限制") ||
            result.message.includes("晨露")))
      ) {
        const today = adskipUtils.getTodayInEast8();
        const insufficientInfo = {
          dew_cost: Number(result.dew_cost) || 0,
          shortfall: Number(result.shortfall) || 0,
          message: result.message || "晨露余额不足",
          action_mode: resolvedMode,
          unlock_cached: isUnlockCached,
          keep_preview: isUnlockCached,
        };

        if (isUnlockCached) {
          // 在裁剪预览上点解锁遭遇余额不足：保留已有预览，仅原位切为温和余额不足提示
          const btn = document.getElementById("adskip-button");
          if (btn) {
            btn.dataset.insufficientDew = JSON.stringify(insufficientInfo);
          }
          window.adskipUI?.refreshSubtitlePanel?.(false);
        } else if (hadResolvedAdState) {
          // 广告已识别完毕：保留原广告状态，仅在笔记区原位展示温和余额不足引导卡
          updateVideoStatus(
            previousStatusBeforeRequest,
            {
              ad_timestamps: previousAdTimestampsBeforeRequest,
              duration: Number(requestData.duration) || 0,
              insufficient_dew: insufficientInfo,
            },
            `晨露不足(保留原广告态): ${result.message}`,
          );
        } else {
          // 更新状态为晨露不足（不锁死后续 0 晨露缓存命中与 1-4 晨露简易跳广）
          updateVideoStatus(
            VIDEO_STATUS.QUOTA_EXHAUSTED,
            {
              quotaDate: today,
              duration: Number(requestData.duration) || 0,
              insufficient_dew: insufficientInfo,
            },
            `晨露不足: ${result.message}`,
          );
          if (resolvedMode === "ad_only") {
            window.adskipUI?.maybeRevealDockOnDewExhaustedOncePerDay?.();
          }
        }

        // 后台刷新最新 dew_status（因 INSUFFICIENT_DEW 响应体不自带 dew_status）
        adskipStorage
          .fetchDewStatus()
          .then((res) => {
            if (res?.ok && res.data?.dew_status) {
              window.adskipUI?.syncDewFooter?.(res.data.dew_status);
              window.adskipUI?.refreshSubtitlePanel?.(false);
            }
          })
          .catch(() => {});

        return {
          success: false,
          hasAds: false,
          ad_timestamps: [],
          error_code: "INSUFFICIENT_DEW",
          dew_cost: insufficientInfo.dew_cost,
          shortfall: insufficientInfo.shortfall,
          message: insufficientInfo.message,
          quotaExhausted: true,
        };
      }

      // 根据服务器返回决定是否需要关闭免费体验 (未来实现)
      // if (result.disableTrial) { ... }

      if (isContentBlockedPayload(result)) {
        return await enterContentBlockedState(videoId, result);
      }

      const failureMessage = toUserFacingFailureMessage(
        result.message,
        isBusyFailureText(result.message)
          ? BUSY_FAILURE_MESSAGE
          : UNKNOWN_FAILURE_MESSAGE,
      );
      updateVideoStatus(
        VIDEO_STATUS.UNDETECTED,
        { failure_message: failureMessage },
        `检测失败: ${failureMessage}`,
      );
      return {
        success: false,
        hasAds: false,
        ad_timestamps: [],
        message: failureMessage,
      };
    }

    const payload =
      result.data && typeof result.data === "object" ? result.data : result;
    const judgment =
      payload.judgment && typeof payload.judgment === "object"
        ? payload.judgment
        : {};
    const rawAdTimestamps = Array.isArray(payload.ad_timestamps)
      ? payload.ad_timestamps
      : [];
    const activeSubtitles =
      Array.isArray(subtitleData?.subtitle_contents?.[0]) &&
      subtitleData.subtitle_contents[0].length > 0
        ? subtitleData.subtitle_contents[0]
        : forcedSubtitleCache.get(videoId) || [];
    const adTimestamps = snapAdTimestampsToSubtitles(
      rawAdTimestamps,
      activeSubtitles,
    );
    const timeline = Array.isArray(payload.timeline) ? payload.timeline : [];
    const timelineGaps = Array.isArray(payload.timeline_gaps)
      ? payload.timeline_gaps
      : [];
    const visualAnchors = Array.isArray(payload.visual_anchors)
      ? payload.visual_anchors
      : [];
    const rawTimeContext = payload.time_context || payload.time_relevance;
    const timeContext =
      rawTimeContext &&
      typeof rawTimeContext === "object" &&
      !Array.isArray(rawTimeContext)
        ? rawTimeContext
        : null;
    const valueScore =
      typeof judgment.value_score === "number"
        ? judgment.value_score
        : typeof judgment.recommend_score === "number"
          ? judgment.recommend_score
          : typeof payload.value_score === "number"
            ? payload.value_score
            : null;
    const recommendationReason =
      typeof judgment.recommendation_reason === "string"
        ? judgment.recommendation_reason.trim()
        : typeof payload.recommendation_reason === "string"
          ? payload.recommendation_reason.trim()
          : "";
    const mainPoint =
      typeof payload.main_point === "string" ? payload.main_point.trim() : "";
    const isTruncated = Boolean(
      result.truncated ?? payload.truncated ?? judgment.truncated,
    );
    const rawTotalCount = Number(payload.timeline_total_count);
    const timelineTotalCount = Number.isFinite(rawTotalCount)
      ? Math.max(timeline.length, Math.trunc(rawTotalCount))
      : timeline.length;
    const fromCache = Boolean(result.from_cache);
    const dewCost = Number(result.dew_cost) || 0;
    const insightDuration =
      Number(payload.duration || requestData.duration) || 0;

    if (result.dew_status && typeof result.dew_status === "object") {
      await adskipStorage.saveLatestDewStatus(result.dew_status);
      window.adskipUI?.syncDewFooter?.(result.dew_status);
    }

    const newStatus =
      adTimestamps.length > 0 ? VIDEO_STATUS.HAS_ADS : VIDEO_STATUS.NO_ADS;

    const insightStatusData = {
      timeline: timeline,
      timeline_gaps: timelineGaps,
      visual_anchors: visualAnchors,
      time_context: timeContext,
      value_score: valueScore,
      recommendation_reason: recommendationReason,
      main_point: mainPoint,
      truncated: isTruncated,
      timeline_total_count: timelineTotalCount,
      from_cache: fromCache,
      duration: insightDuration,
    };

    // 统一经由 applyAuthoritativeAdState 覆盖本地旧广告时间戳、无广告白名单、跳过监控与侧栏状态
    await applyAuthoritativeAdState(
      videoId,
      adTimestamps,
      "检测成功",
      insightStatusData,
    );

    const accessSource =
      result.access_source ||
      (isUnlockCached
        ? "unlock_paid"
        : fromCache
          ? isTruncated
            ? "preview_cache"
            : "free_passthrough"
          : "live_generated");
    const feedback = resolveAccessFeedback(accessSource, dewCost, {
      analysisMode,
      hasContent: Boolean(mainPoint || timeline.length > 0),
    });
    if (feedback) {
      window.adskipUI?.notifyDewFeedback?.(feedback.message, feedback.type);
    }

    await adskipStorage.saveVideoInsightData(videoId, {
      main_point: mainPoint,
      recommendation_reason: recommendationReason,
      timeline: timeline,
      timeline_gaps: timelineGaps,
      visual_anchors: visualAnchors,
      time_context: timeContext,
      value_score: valueScore,
      truncated: isTruncated,
      timeline_total_count: timelineTotalCount,
      from_cache: fromCache,
      duration: insightDuration,
    });

    // 无论检测到广告与否，都增加处理视频计数
    try {
      const newCount = await adskipStorage.incrementLocalVideosProcessedCount();
      adskipUtils.logDebug(
        `[AdSkip广告检测] - 本地处理视频计数已更新为 ${newCount}`,
      );
    } catch (countError) {
      adskipUtils.logDebug(
        "[AdSkip广告检测] - 更新本地处理视频计数失败:",
        countError,
      );
    }

    // 如果检测到广告，调用核心应用函数处理
    if (
      newStatus === VIDEO_STATUS.HAS_ADS &&
      typeof adskipCore !== "undefined" &&
      adskipCore.applyNewAdTimestamps
    ) {
      adskipUtils.logDebug(
        "[AdSkip广告检测] - 检测到广告，调用核心应用函数处理",
        adTimestamps,
      );
      adskipCore.applyNewAdTimestamps(adTimestamps);
    }

    return result; // 返回原始成功结果
  } catch (error) {
    adskipUtils.logDebug("[AdSkip广告检测] - 检测请求失败:", error);
    if (error && error.code === "ACCOUNT_RESTRICTED") {
      const restrictedMsg =
        error.message || "该账号已被限制使用，如有误判请联系作者核实";
      if (adskipUtils.getCurrentVideoId().id === videoId) {
        updateVideoStatus(
          VIDEO_STATUS.ACCOUNT_RESTRICTED,
          { duration: Number(requestData.duration) || 0 },
          "账号受限",
        );
      }
      return {
        success: false,
        hasAds: false,
        ad_timestamps: [],
        error_code: "ACCOUNT_RESTRICTED",
        message: restrictedMsg,
        suppressToast: true,
      };
    }
    const failureMessage = isBusyFailureText(error && error.message)
      ? BUSY_FAILURE_MESSAGE
      : toUserFacingFailureMessage(error && error.message, UNKNOWN_FAILURE_MESSAGE);
    const currentVideoCheck = adskipUtils.getCurrentVideoId().id;
    if (currentVideoCheck === videoId && !isUnlockCached) {
      if (hadResolvedAdState) {
        updateVideoStatus(
          previousStatusBeforeRequest,
          {
            ad_timestamps: previousAdTimestampsBeforeRequest,
            duration: Number(requestData.duration) || 0,
            failure_message: failureMessage,
          },
          "检测请求异常(保留原广告态)",
        );
      } else {
        updateVideoStatus(
          VIDEO_STATUS.UNDETECTED,
          { failure_message: failureMessage },
          "检测请求异常",
        );
      }
    } else if (currentVideoCheck === videoId && isUnlockCached) {
      window.adskipUI?.notifyDewFeedback?.(failureMessage, "error");
    }
    throw new Error(failureMessage);
  }
}

function normalizeTranscribedSubtitles(items) {
  if (!Array.isArray(items)) {
    return [];
  }
  return items
    .map((item) => {
      const from = Number(item.from ?? item.start ?? item.start_time ?? 0);
      const content = String(item.content ?? item.text ?? "").trim();
      if (!content || Number.isNaN(from) || from < 0) {
        return null;
      }
      const normalized = { from, content };
      const toValue = item.to ?? item.end ?? item.end_time;
      if (toValue != null && toValue !== "") {
        const to = Number(toValue);
        if (!Number.isNaN(to)) {
          normalized.to = to;
        }
      }
      return normalized;
    })
    .filter(Boolean);
}

async function reanalyzeCurrentVideo() {
  // 重新听译并分析：三步全强制重跑
  const result = await forceTranscribeForCurrentVideo({
    analysisMode: "force_retranscribe",
  });
  if (!result?.success) {
    return {
      success: false,
      message: result?.message || "重新分析失败",
      suppressToast: Boolean(result?.suppressToast),
      code: result?.code,
    };
  }
  return { success: true, message: "已完成重新听译并重新分析" };
}

/**
 * 为按钮设置手动触发检测的点击事件
 * @param {HTMLElement} button - 广告跳过按钮元素
 */
/**
 * 强制进行当前无字幕视频的音频提取与听译转录
 * @returns {Promise<{success: boolean, message: string}>}
 */
async function forceTranscribeForCurrentVideo(options = {}) {
  adskipUtils.logDebug("[AdSkip广告检测] 开始执行音频转录请求...");
  const button = document.getElementById("adskip-button");
  if (!button) return { success: false, message: "无可操作按钮" };
  const analysisMode = options?.analysisMode || "manual_upgrade";
  const forceTranscribe = analysisMode === "force_retranscribe";
  let transcribeSucceeded = false;

  try {
    // 切换全局状态，使外侧耳标与手书面板同步显示处理中（由后端实时校验晨露余额）
    updateVideoStatus(
      VIDEO_STATUS.DETECTING,
      { phase_label: "听译中" },
      "语音转录处理中",
    );

    // 先获取一次视频基础信息和权限
    const videoData = await adskipSubtitleService.getVideoData(false);
    if (!videoData || !videoData.bvid || !videoData.cid) {
      throw new Error("无法获取视频标识");
    }

    // 1. 获取带有鉴权的 B站 dash 音频源
    const playUrlRes = await fetch(
      `https://api.bilibili.com/x/player/playurl?fnval=16&bvid=${videoData.bvid}&cid=${videoData.cid}`,
    );
    const playUrlJson = await playUrlRes.json();
    let dashAudioUrl = "";

    if (
      playUrlJson.code === 0 &&
      playUrlJson.data &&
      playUrlJson.data.dash &&
      playUrlJson.data.dash.audio
    ) {
      dashAudioUrl = playUrlJson.data.dash.audio[0].baseUrl;
      adskipUtils.logDebug(
        `[AdSkip广告检测] 成功获取dash音频直链:${dashAudioUrl}`,
      );
    } else {
      throw new Error("无法从B站接口解析出音频源");
    }

    // 2. 将音频内容下载至缓存在本地内存的Blob对象
    const audioRes = await fetch(dashAudioUrl);
    if (!audioRes.ok)
      throw new Error(`音频流下载失败: HTTP ${audioRes.status}`);
    const audioBlob = await audioRes.blob();

    // 3. 构建表单发送到 2.0 转录接口（携带 Bearer session_token 与 bvid/durationSeconds）
    const cleanTranscribeBvid = String(videoData.bvid || "")
      .split("_")[0]
      .trim();
    const transcribePageMatch = String(videoData.bvid || "").match(/_p(\d+)/i);
    const rawTranscribePage = transcribePageMatch
      ? Number(transcribePageMatch[1])
      : Number(videoData.page || 1);
    const transcribePage =
      Number.isFinite(rawTranscribePage) && rawTranscribePage >= 1
        ? Math.trunc(rawTranscribePage)
        : 1;
    const formData = new FormData();
    formData.append("audioFile", audioBlob, "audio.m4s");
    formData.append("bvid", cleanTranscribeBvid);
    formData.append("page", String(transcribePage));
    formData.append("durationSeconds", String(Number(videoData.duration) || 0));
    formData.append("forceTranscribe", String(forceTranscribe));

    let userInfo = null;
    if (typeof adskipCredentialService !== "undefined") {
      userInfo = await adskipCredentialService
        .getBilibiliLoginStatus()
        .catch(() => null);
    }
    if (userInfo) {
      adskipStorage.syncUserProfileToServer(userInfo).catch(() => {});
    }

    const apiUrls = await adskipStorage.getApiUrls();
    const transcribeToken = await adskipStorage.ensureSessionToken();
    const transcribeRequest = await fetch(apiUrls.insightTranscribe, {
      method: "POST",
      // 注意不要手动设置 Content-Type，让浏览器自动设置 boundary
      headers: {
        Authorization: `Bearer ${transcribeToken}`,
      },
      body: formData,
    });
    if (transcribeRequest.status === 401) {
      throw new Error("会话令牌已失效，请重新绑定设备后重试");
    }

    const resultText = await transcribeRequest.text();
    let transcribeResult;
    try {
      transcribeResult = JSON.parse(resultText);
    } catch (e) {
      throw new Error(
        `服务器响应错误 (${transcribeRequest.status}): ` +
          resultText.substring(0, 50),
      );
    }

    if (!transcribeResult.success) {
      if (transcribeResult.error_code === "INSUFFICIENT_DEW") {
        const insufficientInfo = {
          dew_cost: Number(transcribeResult.dew_cost) || 0,
          shortfall: Number(transcribeResult.shortfall) || 0,
          message: transcribeResult.message || "晨露余额不足",
          action_mode: "transcribe",
          unlock_cached: false,
          keep_preview: false,
        };
        updateVideoStatus(
          VIDEO_STATUS.QUOTA_EXHAUSTED,
          { insufficient_dew: insufficientInfo },
          `转录晨露不足: ${insufficientInfo.message}`,
        );
        adskipStorage
          .fetchDewStatus()
          .then((res) => {
            if (res?.ok && res.data?.dew_status) {
              window.adskipUI?.syncDewFooter?.(res.data.dew_status);
              window.adskipUI?.refreshSubtitlePanel?.(false);
            }
          })
          .catch(() => {});
        return {
          success: false,
          suppressToast: true,
          quotaExhausted: true,
          message: insufficientInfo.message,
        };
      }
      throw new Error(transcribeResult.message || "转录过程发生错误");
    }

    if (
      transcribeResult.dew_status &&
      typeof transcribeResult.dew_status === "object"
    ) {
      await adskipStorage.saveLatestDewStatus(transcribeResult.dew_status);
      window.adskipUI?.syncDewFooter?.(transcribeResult.dew_status);
    }

    const normalizedSubtitles = normalizeTranscribedSubtitles(
      transcribeResult.subtitles || transcribeResult.subtitle_contents || [],
    );
    if (normalizedSubtitles.length > 0) {
      adskipUtils.logDebug(
        `[AdSkip广告检测] ASR听译成功，共返回 ${normalizedSubtitles.length} 条字幕轴`,
      );
      // 将获得的字幕强塞进缓存以支撑接下来的常规检测
      forcedSubtitleCache.set(
        videoData.bvid || videoData.epid,
        normalizedSubtitles,
      );

      // 同时持久化到本地存储
      if (typeof adskipStorage.saveForcedTranscribedSubtitles === "function") {
        await adskipStorage.saveForcedTranscribedSubtitles(
          videoData.bvid || videoData.epid,
          normalizedSubtitles,
        );
      }

      // 唯一意图推进：若本次产出了全新转录字幕且非三步全重跑，则升级检测意图为 force_reanalyze
      const subtitleData = await getVideoSubtitleData(true);
      const detectMode =
        transcribeResult.from_cache === false &&
        analysisMode !== "force_retranscribe"
          ? "force_reanalyze"
          : analysisMode;
      const mergedSubtitleData = {
        ...subtitleData,
        bvid: videoData.bvid || subtitleData?.bvid,
        hasSubtitle: true,
        subtitle_contents: [normalizedSubtitles],
        analysisMode: detectMode,
      };
      const detectResult = await sendDetectionRequest(mergedSubtitleData);
      transcribeSucceeded = true;
      if (detectResult && detectResult.code === "CONTENT_BLOCKED") {
        return {
          success: false,
          suppressToast: true,
          code: "CONTENT_BLOCKED",
          message: detectResult.message,
        };
      }
      return { success: true, message: "转录成功并已启动重检测" };
    } else {
      throw new Error("服务端返回了成功状态但并未包含有效的字幕内容");
    }
  } catch (e) {
    adskipUtils.logDebug("[AdSkip广告检测] 强制提取过程错误:", e);
    return { success: false, message: e.message || "操作失败" };
  } finally {
    // 成功路径的状态由 sendDetectionRequest 接管；未成功则恢复为无字幕
    if (!transcribeSucceeded && button?.dataset.status === String(VIDEO_STATUS.DETECTING)) {
      updateVideoStatus(VIDEO_STATUS.NO_SUBTITLE, {}, "恢复原样");
    }
  }
}

/**
 * 手动触发当前视频的广告与要点检测（供胶囊按钮与外侧耳标共用）
 */
async function triggerManualDetectionForCurrentVideo() {
  const sessStatus = await adskipStorage.getSessionStatus().catch(() => null);
  const sessionBlock = window.adskipStateMachine.evaluateSessionAccess(
    sessStatus?.status,
  );
  if (sessionBlock) {
    window.adskipUI.notifyDewFeedback(sessionBlock.message, "warning");
    return;
  }

  const button = document.getElementById("adskip-button");
  const currentStatus = parseInt(
    button?.dataset.status || VIDEO_STATUS.UNDETECTED,
  );
  if (
    currentStatus !== VIDEO_STATUS.UNDETECTED &&
    currentStatus !== VIDEO_STATUS.PREPARE
  ) {
    adskipUtils.logDebug(
      `[AdSkip广告检测] - 当前状态 (${currentStatus}) 非 UNDETECTED/PREPARE，跳过手动检测`,
    );
    return;
  }

  const isFromPrepare = currentStatus === VIDEO_STATUS.PREPARE;
  const videoId = adskipUtils.getCurrentVideoId().id;
  adskipUtils.logDebug(
    isFromPrepare
      ? "[AdSkip广告检测] - 状态为 PREPARE，取消自动倒计时并立即开始检测"
      : "[AdSkip广告检测] - 状态为 UNDETECTED，尝试手动检测",
  );

  if (autoDetectTimerId) {
    clearTimeout(autoDetectTimerId);
    autoDetectTimerId = null;
    adskipUtils.logDebug("[AdSkip广告检测] - 清除了待执行的自动检测定时器");
  }

  try {
    adskipUtils.logDebug("[AdSkip广告检测] - 获取字幕数据...");
    const subtitleData = await getVideoSubtitleData();

    if (!isSubtitleDataMatchingVideoId(videoId, subtitleData)) {
      adskipUtils.logDebug(
        "[AdSkip广告检测] - 获取字幕数据失败或视频已切换，取消手动检测",
      );
      return;
    }

    if (!subtitleData.hasSubtitle) {
      const resolvedBvid = subtitleData.bvid
        ? String(subtitleData.bvid).split("_")[0].trim()
        : "";
      if (resolvedBvid) {
        const cloudHit = await tryCloudLookupForVideo(
          videoId,
          resolvedBvid,
          subtitleData,
          subtitleData.duration || 0,
        );
        if (cloudHit) {
          return;
        }
      }
      adskipUtils.logDebug("[AdSkip广告检测] - 无法检测：该视频没有字幕");
      updateVideoStatus(
        VIDEO_STATUS.NO_SUBTITLE,
        {},
        "手动检测前发现无字幕",
      );
      return;
    }

    adskipUtils.logDebug(
      "[AdSkip广告检测] - 字幕数据获取成功，发送检测请求...",
    );
    // 胶囊「点击检测广告」与刷新页面保持一致，统一走 auto_passive（ad_only），
    // 优先 0 晨露命中已有缓存，未命中最多 1 晨露去广；完整手书仅由笔记区按钮或 ↻ 显式触发。
    subtitleData.analysisMode = "auto_passive";
    await sendDetectionRequest(subtitleData);
  } catch (error) {
    // sendDetectionRequest 内部已经处理了错误和状态恢复
    adskipUtils.logDebug(
      "[AdSkip广告检测] - 手动检测过程中发生错误 (已被sendDetectionRequest处理):",
      error.message,
    );
  }
}

/**
 * 触发当前无字幕视频的语音转录并统一反馈状态
 */
async function triggerTranscribeForCurrentVideoWithToast() {
  const button = document.getElementById("adskip-button");
  const currentStatus = parseInt(
    button?.dataset.status || VIDEO_STATUS.UNDETECTED,
  );
  if (currentStatus !== VIDEO_STATUS.NO_SUBTITLE) {
    adskipUtils.logDebug(
      `[AdSkip广告检测] - 当前状态 (${currentStatus}) 非 NO_SUBTITLE，跳过语音转录`,
    );
    return;
  }

  try {
    const transcribeResult = await forceTranscribeForCurrentVideo();
    if (!transcribeResult.success) {
      window.adskipUI.updateStatusDisplay(
        transcribeResult.message,
        "warning",
      );
    } else {
      window.adskipUI.updateStatusDisplay(
        transcribeResult.message,
        "success",
      );
    }
  } catch (error) {
    window.adskipUI.updateStatusDisplay(
      `强制转录失败: ${error.message}`,
      "error",
    );
  }
}

function setupManualDetectionTrigger(button) {
  if (!button) return;

  button.addEventListener("click", async function () {
    const videoId = adskipUtils.getCurrentVideoId().id;
    adskipUtils.logDebug(
      `[AdSkip广告检测] - 按钮被点击 for VideoID: ${videoId}`,
    );

    // 获取当前按钮状态
    const currentStatus = parseInt(
      button.dataset.status || VIDEO_STATUS.UNDETECTED,
    );
    adskipUtils.logDebug(
      "[AdSkip广告检测] - 当前按钮状态:",
      Object.keys(VIDEO_STATUS).find(
        (key) => VIDEO_STATUS[key] === currentStatus,
      ),
      `(${currentStatus})`,
    );

    if (currentStatus === VIDEO_STATUS.ACCOUNT_RESTRICTED) {
      window.adskipUI?.showSubtitleToast?.(
        "当前账号已被限制使用，请打开插件弹窗查看详情",
        "warning",
      );
      return;
    }

    if (
      currentStatus === VIDEO_STATUS.UNDETECTED ||
      currentStatus === VIDEO_STATUS.PREPARE
    ) {
      await triggerManualDetectionForCurrentVideo();
    } else if (currentStatus === VIDEO_STATUS.NO_SUBTITLE) {
      await window.adskipUI.requestTranscribeConfirm();
    } else {
      adskipUtils.logDebug(
        `[AdSkip广告检测] - 当前状态 (${currentStatus}) 非可触发检测态，不执行特殊操作`,
      );
    }
  });
  adskipUtils.logDebug("[AdSkip广告检测] - 手动触发检测监听器已设置");
}

/**
 * 同步广告跳过异常状态（统一交由 Dock 信号条与外侧耳标渲染，状态胶囊保持纯净）
 */
async function syncExceptionBadges() {
  const globalEnabled = await adskipStorage.getEnabled();
  const uploaderInfo = await adskipStorage.getCurrentVideoUploader();
  let whitelistEnabled = false;
  let upName = "";
  let introOutro = null;

  if (
    uploaderInfo &&
    uploaderInfo.uploader &&
    uploaderInfo.uploader !== "未知UP主"
  ) {
    upName = uploaderInfo.uploader;
    const [list, uploaderSkip] = await Promise.all([
      adskipStorage.loadUploaderWhitelist(),
      adskipStorage.getUploaderSkipSettings(upName),
    ]);
    const item = list.find((i) => i.name === upName);
    if (item && item.enabled !== false) {
      whitelistEnabled = true;
    }
    if (uploaderSkip && uploaderSkip.enabled !== false) {
      const [gIntroDur, gOutroDur] = await Promise.all([
        adskipStorage.getSkipIntroDuration(),
        adskipStorage.getSkipOutroDuration(),
      ]);
      introOutro = {
        enabled: true,
        skipIntro:
          uploaderSkip.skipIntro !== undefined ? uploaderSkip.skipIntro : true,
        introDuration:
          uploaderSkip.introDuration !== undefined
            ? Number(uploaderSkip.introDuration) || 0
            : Number(gIntroDur) || 0,
        skipOutro:
          uploaderSkip.skipOutro !== undefined ? uploaderSkip.skipOutro : true,
        outroDuration:
          uploaderSkip.outroDuration !== undefined
            ? Number(uploaderSkip.outroDuration) || 0
            : Number(gOutroDur) || 0,
      };
    }
  }

  window.adskipUI.syncExceptionState({
    globalEnabled,
    whitelistEnabled,
    upName,
    introOutro,
  });
}

/**
 * 按权威广告结果覆盖本机广告状态。
 * 有广告：写入时间戳、移出无广告白名单、重设监控、侧栏改为已处理广告。
 * 无广告：删除本地时间戳、写入无广告白名单、停止监控并清标记、侧栏改为没有广告。
 * @param {string} videoId 视频ID
 * @param {Array} adTimestamps 权威广告时间戳；空数组表示无广告
 * @param {string} [reason] 覆盖原因，用于日志
 * @returns {Promise<boolean>} 是否完成覆盖
 */
async function applyAuthoritativeAdState(
  videoId,
  adTimestamps,
  reason = "覆盖本机广告状态",
  extraStatusData = {},
) {
  if (!videoId) {
    adskipUtils.logDebug("[AdSkip广告检测] 视频ID为空，无法覆盖本机广告状态");
    return false;
  }

  const timestamps = Array.isArray(adTimestamps) ? adTimestamps : [];
  const mergedExtra =
    extraStatusData && typeof extraStatusData === "object"
      ? extraStatusData
      : {};

  if (timestamps.length === 0) {
    if (
      typeof adskipVideoMonitor !== "undefined" &&
      typeof adskipVideoMonitor.stopAdSkipMonitor === "function"
    ) {
      adskipVideoMonitor.stopAdSkipMonitor();
    }
    await adskipStorage.removeKeys([
      `${adskipStorage.KEYS.VIDEO_PREFIX}${videoId}`,
    ]);
    await adskipStorage.addVideoToNoAdsWhitelist(videoId);
    updateVideoStatus(
      VIDEO_STATUS.NO_ADS,
      { ...mergedExtra, ad_timestamps: [] },
      reason,
    );
    adskipUtils.logDebug(
      `[AdSkip广告检测] 已按无广告结果覆盖本机状态: ${videoId}`,
    );
    return true;
  }

  await adskipStorage.saveAdTimestampsForVideo(videoId, timestamps);
  const isInNoAdsWhitelist =
    await adskipStorage.checkVideoInNoAdsWhitelist(videoId);
  if (isInNoAdsWhitelist) {
    await adskipStorage.removeVideoFromWhitelist(videoId);
  }
  if (
    typeof adskipVideoMonitor !== "undefined" &&
    typeof adskipVideoMonitor.setupAdSkipMonitor === "function"
  ) {
    adskipVideoMonitor.setupAdSkipMonitor(timestamps);
  }
  updateVideoStatus(
    VIDEO_STATUS.HAS_ADS,
    { ...mergedExtra, ad_timestamps: timestamps },
    reason,
  );
  adskipUtils.logDebug(
    `[AdSkip广告检测] 已按有广告结果覆盖本机状态: ${videoId}`,
    timestamps,
  );
  return true;
}

/**
 * 进页命中本地裁剪缓存后，后台静默执行一次 0 晨露 lookup：
 * 若用户刚在收银台添置晨露获得畅享权益或已在别处解锁该篇，自动原地升级为完整笔记。
 */
async function refreshTruncatedCacheIfUnlocked(
  videoId,
  currentStatus,
  currentStatusData,
  overrideBvid = "",
) {
  try {
    const cleanBvid = String(overrideBvid || videoId || "").split("_")[0].trim();
    if (!cleanBvid || !/^BV/i.test(cleanBvid)) {
      return;
    }
    const lookupRes = await adskipStorage.lookupVideoInsight(cleanBvid);
    if (!lookupRes?.ok || !lookupRes.data) {
      return;
    }
    const resData = lookupRes.data;
    if (resData.dew_status && typeof resData.dew_status === "object") {
      window.adskipUI?.syncDewFooter?.(resData.dew_status);
    }
    if (!resData.hit || !resData.data || resData.truncated) {
      return;
    }
    const currentVideoCheck = adskipUtils.getCurrentVideoId().id;
    if (currentVideoCheck !== videoId) {
      return;
    }
    const payload = resData.data;
    const judgment =
      payload.judgment && typeof payload.judgment === "object"
        ? payload.judgment
        : {};
    const timeline = Array.isArray(payload.timeline) ? payload.timeline : [];
    const timelineGaps = Array.isArray(payload.timeline_gaps)
      ? payload.timeline_gaps
      : [];
    const visualAnchors = Array.isArray(payload.visual_anchors)
      ? payload.visual_anchors
      : [];
    const rawTimeContext = payload.time_context || payload.time_relevance;
    const timeContext =
      rawTimeContext &&
      typeof rawTimeContext === "object" &&
      !Array.isArray(rawTimeContext)
        ? rawTimeContext
        : null;
    const valueScore =
      typeof judgment.value_score === "number"
        ? judgment.value_score
        : typeof judgment.recommend_score === "number"
          ? judgment.recommend_score
          : typeof payload.value_score === "number"
            ? payload.value_score
            : null;
    const recommendationReason =
      typeof judgment.recommendation_reason === "string"
        ? judgment.recommendation_reason.trim()
        : typeof payload.recommendation_reason === "string"
          ? payload.recommendation_reason.trim()
          : "";
    const mainPoint =
      typeof payload.main_point === "string" ? payload.main_point.trim() : "";
    if (!mainPoint && !recommendationReason && timeline.length === 0) {
      return;
    }
    const insightDuration =
      Number(payload.duration || currentStatusData?.duration) || 0;

    const mergedStatusData = {
      ...currentStatusData,
      main_point: mainPoint,
      recommendation_reason: recommendationReason,
      timeline,
      timeline_gaps: timelineGaps,
      visual_anchors: visualAnchors,
      time_context: timeContext,
      value_score: valueScore,
      truncated: false,
      timeline_total_count: timeline.length,
      from_cache: true,
      duration: insightDuration,
    };

    updateVideoStatus(currentStatus, mergedStatusData, "权益生效，已自动展开完整笔记");
    await adskipStorage.saveVideoInsightData(videoId, mergedStatusData);
    const refreshFeedback = resolveAccessFeedback(
      resData.access_source || "free_passthrough",
      0,
      { analysisMode: "manual_upgrade", hasContent: true },
    );
    if (refreshFeedback) {
      window.adskipUI?.notifyDewFeedback?.(
        refreshFeedback.message,
        refreshFeedback.type,
      );
    }
  } catch (err) {
    adskipUtils.logDebug("[AdSkip广告检测] 静默刷新裁剪态失败:", err?.message || err);
  }
}

/**
 * 显式消耗晨露永久解锁当前视频的已有完整笔记（无需依赖字幕）。
 * @returns {Promise<Object>}
 */
async function unlockCachedNoteForCurrentVideo() {
  const videoId = adskipUtils.getCurrentVideoId().id;
  if (!videoId) {
    throw new Error("未识别到当前视频");
  }
  let subtitleData = await getVideoSubtitleData(false).catch(() => null);
  if (!subtitleData || !subtitleData.bvid) {
    const basicInfo = await adskipSubtitleService
      .getVideoData(false)
      .catch(() => null);
    const cleanBvid = String(basicInfo?.bvid || videoId).split("_")[0].trim();
    subtitleData = {
      bvid: cleanBvid,
      duration: Number(basicInfo?.duration || 0),
      title: basicInfo?.title || "",
      owner: basicInfo?.owner || { name: "", mid: "" },
      mid: basicInfo?.owner?.mid || "",
      hasSubtitle: false,
    };
  }
  subtitleData.analysisMode = "manual_upgrade";
  subtitleData.unlockCached = true;
  return await sendDetectionRequest(subtitleData);
}

// 导出函数到全局对象
window.adskipAdDetection = {
  getVideoSubtitleData,
  VIDEO_STATUS,
  updateVideoStatus,
  applyAuthoritativeAdState,
  createAdSkipButton,
  syncExceptionBadges,
  // cycleButtonStatus, // 保留测试函数
  // updateButtonStatusBasedOnSubtitle, // 保留辅助函数
  processVideoAdStatus, // 核心状态处理函数
  sendDetectionRequest, // API请求函数
  unlockCachedNoteForCurrentVideo,
  signRequest, // 签名函数
  setupManualDetectionTrigger, // 手动触发设置函数
  triggerManualDetectionForCurrentVideo,
  triggerTranscribeForCurrentVideoWithToast,
  forceTranscribeForCurrentVideo,
  reanalyzeCurrentVideo,
  clearForcedSubtitleCache,
  // 移除了 checkAutoDetectionEligibility, startAutoDetectionProcess, initAutoDetection, onVideoUrlChange
};

// 设置消息监听，用于响应popup请求
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "getBilibiliUser" && message.target === "content") {
    adskipUtils.logDebug("[AdSkip消息处理] - 收到获取用户信息请求");

    // 尝试获取B站用户信息
    if (typeof adskipCredentialService !== "undefined") {
      adskipCredentialService
        .getBilibiliLoginStatus()
        .then((userInfo) => {
          adskipUtils.logDebug("[AdSkip消息处理] - 用户信息获取成功", userInfo);
          sendResponse(userInfo);
        })
        .catch((error) => {
          adskipUtils.logDebug("[AdSkip消息处理] - 用户信息获取失败", error);
          sendResponse({
            isLoggedIn: false,
            username: "guest",
            uid: 0,
            level: 0,
            vipType: 0,
            vipDueDate: 0,
            error: error.message,
          });
        });

      // 返回true表示异步响应
      return true;
    } else {
      adskipUtils.logDebug("[AdSkip消息处理] - 凭证服务未定义");
      sendResponse({
        isLoggedIn: false,
        username: "guest",
        uid: 0,
        level: 0,
        vipType: 0,
        vipDueDate: 0,
        error: "凭证服务未定义",
      });
    }
  }
  // 不处理其他消息，让其他监听器处理
});
