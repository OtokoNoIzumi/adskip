/**
 * uiDockStatus.js - 侧栏顶栏状态、信号胶囊、折叠耳标与会话异常同步模块
 * 对外唯一入口为 window.adskipUIDockStatus；与 window.adskipUICommerce / window.adskipUI 运行时协作
 */

(function () {
  "use strict";

  const {
    SESSION_STATE,
    VIDEO_STATUS: SM_VIDEO_STATUS,
    resolveStatusKeyFromButton: smResolveStatusKeyFromButton,
    resolveViewState: smResolveViewState,
  } = window.adskipStateMachine;

  const { buildStaleBadgeInfo } = window.adskipUIExport;

  let activeSessionStatus = SESSION_STATE.ACTIVE;
  let sessionStatusListenerBound = false;
  let lastExceptionStateKey = "";
  let lastCollapsedCardSignature = "";
  let currentExceptionState = {
    globalEnabled: true,
    whitelistEnabled: false,
    upName: "",
    introOutro: null,
  };

  function getActiveSessionStatus() {
    return activeSessionStatus;
  }

  function setActiveSessionStatus(status) {
    activeSessionStatus = String(status || SESSION_STATE.ACTIVE);
  }

  function getCurrentExceptionState() {
    return currentExceptionState;
  }

  function invalidateCollapsedCardSignature() {
    lastCollapsedCardSignature = "";
  }

  function resolveStatusKeyFromButton(button) {
    return smResolveStatusKeyFromButton(button);
  }

  function syncToggleStatusDot() {
    renderCollapsedToggleCard(
      window.adskipUI._internal.getTimelineInsightData(),
    );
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
    return smResolveViewState(activeSessionStatus, statusKey, {
      isAutoSkipPaused:
        !currentExceptionState.globalEnabled ||
        currentExceptionState.whitelistEnabled,
      phaseLabel: button?.dataset.phaseLabel || "",
      blockedUiLabel: button?.dataset.blockedUiLabel || "",
    }).earLabel;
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
    labelSpan.textContent = resolveDockStatusLabel(statusKey, button);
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
      window.adskipUI._internal.getTimelineInsightData(),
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
      window.adskipUI._internal.showSubtitleToast("已恢复自动跳过", "success");
    } catch (error) {
      lastExceptionStateKey = "";
      lastCollapsedCardSignature = "";
      currentExceptionState.globalEnabled = false;
      if (checkbox) checkbox.checked = false;
      if (desc) {
        desc.innerHTML = `${IconManager.render("pause", "sm indew-icon-inline")}手动模式，可以点击广告区域手动跳过`;
      }
      renderDockHeaderMeta(window.adskipUI._internal.getTimelineInsightData());
      await adskipAdDetection.syncExceptionBadges().catch(() => {});
      window.adskipUI._internal.showSubtitleToast(
        `恢复自动跳过失败：${error?.message || "存储异常"}`,
        "error",
      );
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
      window.adskipUI._internal.showSubtitleToast(
        `已取消 ${upName} 的白名单`,
        "info",
      );
    } catch (error) {
      lastExceptionStateKey = "";
      lastCollapsedCardSignature = "";
      currentExceptionState.whitelistEnabled = true;
      if (checkbox) checkbox.checked = true;
      if (desc && currentExceptionState.globalEnabled) {
        desc.innerHTML = `${IconManager.render("dot_whitelist", "sm indew-icon-inline")}白名单已启用，仅手动跳过`;
      }
      renderDockHeaderMeta(window.adskipUI._internal.getTimelineInsightData());
      await adskipAdDetection.syncExceptionBadges().catch(() => {});
      window.adskipUI._internal.showSubtitleToast(
        `取消白名单失败：${error?.message || "存储异常"}`,
        "error",
      );
    }
  }

  function applySessionStatusToDock(status = SESSION_STATE.ACTIVE) {
    activeSessionStatus = String(status || SESSION_STATE.ACTIVE);
    if (activeSessionStatus !== SESSION_STATE.ACTIVE) {
      window.adskipUICommerce.setActiveDewStatusSnapshot(null);
    }

    const button = document.getElementById("adskip-button");
    const curStatus = button ? Number(button.dataset.status) : NaN;
    const updateFn = window.adskipAdDetection?.updateVideoStatus;
    if (typeof updateFn === "function" && button) {
      if (
        activeSessionStatus === SESSION_STATE.RESTRICTED &&
        (curStatus === SM_VIDEO_STATUS.UNDETECTED ||
          curStatus === SM_VIDEO_STATUS.PREPARE ||
          curStatus === SM_VIDEO_STATUS.QUOTA_EXHAUSTED ||
          Number.isNaN(curStatus))
      ) {
        updateFn(SM_VIDEO_STATUS.ACCOUNT_RESTRICTED, {}, "同步账号受限态");
      } else if (
        activeSessionStatus !== SESSION_STATE.RESTRICTED &&
        (curStatus === SM_VIDEO_STATUS.ACCOUNT_RESTRICTED ||
          curStatus === SM_VIDEO_STATUS.PREPARE ||
          curStatus === SM_VIDEO_STATUS.UNDETECTED)
      ) {
        updateFn(
          curStatus === SM_VIDEO_STATUS.ACCOUNT_RESTRICTED
            ? SM_VIDEO_STATUS.UNDETECTED
            : curStatus,
          {},
          "同步会话状态",
        );
      }
    }

    window.adskipUICommerce.syncDewFooter();
    lastCollapsedCardSignature = "";
    syncToggleStatusDot();
    window.adskipUI.refreshSubtitlePanel(false);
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
    const statusKey = window.adskipStorage.SESSION_STATUS_BY_ORIGIN_KEY;
    const dewKey = window.adskipStorage.LATEST_DEW_STATUS_KEY;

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
        window.adskipUICommerce.setActiveDewStatusSnapshot(
          nextVal && typeof nextVal === "object" ? nextVal : null,
        );
        window.adskipUICommerce.syncDewFooter();
      }
    });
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
    window.adskipUI._internal.syncDockHydratingClass();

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
    const viewState = smResolveViewState(activeSessionStatus, statusKey, {
      isAutoSkipPaused:
        !currentExceptionState.globalEnabled ||
        currentExceptionState.whitelistEnabled,
      phaseLabel: button?.dataset.phaseLabel || "",
      blockedUiLabel: button?.dataset.blockedUiLabel || "",
    });

    toggleBtn.innerHTML = "";

    const mainRow = document.createElement("div");
    mainRow.className = "indew-ear-main";

    const iconBadge = document.createElement("span");
    iconBadge.className = `indew-ear-status-icon status-${viewState.visualKey}`;
    iconBadge.innerHTML = IconManager.render(viewState.iconKey, "xs");
    mainRow.appendChild(iconBadge);

    const labelSpan = document.createElement("span");
    labelSpan.className = "indew-ear-status-text";
    labelSpan.textContent = viewState.earLabel;
    mainRow.appendChild(labelSpan);

    const staleInfo = buildStaleBadgeInfo(insightData?.time_context);
    if (staleInfo) {
      const staleTag = document.createElement("span");
      staleTag.className = "indew-ear-alert is-stale";
      const lagDays = Number(insightData?.time_context?.["发布滞后天数"] ?? NaN);
      const shortStale =
        Number.isFinite(lagDays) && lagDays >= 14 ? "冷饭" : "旧闻";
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

    if (
      viewState.visualKey === "session-expired" ||
      viewState.visualKey === "session-logout"
    ) {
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
          await window.adskipUI.ensureDockReadyForOps();
          window.adskipUI._internal.showSubtitleToast(
            "请打开插件弹窗重新登录或连接账号",
            "warning",
          );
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
        window.adskipUICommerce.requestTranscribeConfirm();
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
        await window.adskipUI.ensureDockReadyForOps();
        window.adskipUI._internal.switchDockTab("notes");
        await window.adskipUI.refreshSubtitlePanel(false);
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
    renderDockHeaderMeta(window.adskipUI._internal.getTimelineInsightData());
  }

  function renderDockHeaderMeta(insightData) {
    mountStatusButtonIntoDock();
    syncToggleStatusDot();
    renderDockSignalBar();
    renderCollapsedToggleCard(insightData);
    window.adskipUI._internal.applySmartDockCollapse(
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
      const videoDuration =
        window.adskipUICommerce.resolveCurrentVideoDurationSeconds(insightData);
      const estCost = adskipStorage.calculateEstimatedAnalyzeDew(
        "full",
        videoDuration,
      );
      reanalyzeBtn.title = `重新生成完整笔记与独立审阅（预计消耗 ${estCost} 晨露，复用当前字幕）`;
    }
  }

  window.adskipUIDockStatus = {
    getActiveSessionStatus,
    setActiveSessionStatus,
    getCurrentExceptionState,
    invalidateCollapsedCardSignature,
    resolveStatusKeyFromButton,
    syncToggleStatusDot,
    mountStatusButtonIntoDock,
    resolveDockStatusLabel,
    buildCollapsedCardSignature,
    buildExceptionStateKey,
    updateEarPrimaryStatusLabel,
    removeOptimisticAlertPills,
    restoreAutoSkipFromSignal,
    disableWhitelistFromSignal,
    applySessionStatusToDock,
    bindSessionStatusStorageSyncOnce,
    renderDockSignalBar,
    renderCollapsedToggleCard,
    syncExceptionState,
    renderDockHeaderMeta,
  };
})();
