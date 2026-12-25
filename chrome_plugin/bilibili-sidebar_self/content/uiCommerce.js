/**
 * uiCommerce.js - 晨露余额微条、访问门控、原位引导卡与裁剪墙模块
 * 对外唯一入口为 window.adskipUICommerce；与 window.adskipUIDockStatus / window.adskipUI 运行时协作
 */

(function () {
  "use strict";

  const {
    SESSION_STATE,
    resolveFooterSessionState: smResolveFooterSessionState,
    evaluateSessionAccess: smEvaluateSessionAccess,
  } = window.adskipStateMachine;

  const LOW_DEW_REMINDER_THRESHOLD = 75;
  const DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY = "indew_exhausted_auto_open_date";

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

  let activeDewStatusSnapshot = null;
  let dewFooterFetchInFlight = false;

  function getActiveDewStatusSnapshot() {
    return activeDewStatusSnapshot;
  }

  function setActiveDewStatusSnapshot(val) {
    activeDewStatusSnapshot = val && typeof val === "object" ? val : null;
  }

  function syncDewFooterForSessionStatus(status = SESSION_STATE.ACTIVE) {
    const bar = document.getElementById("adskip-dew-footer-bar");
    if (!bar) return false;
    const footerState = smResolveFooterSessionState(status);
    if (!footerState) return false;
    bar.className = footerState.className;
    bar.textContent = footerState.text;
    bar.title = footerState.title;
    return true;
  }

  /**
   * 连 1 晨露跳广都不足且侧栏收起时，按东八区每日仅自动展开提醒一次（不改写用户默认收起偏好）。
   */
  function maybeRevealDockOnDewExhaustedOncePerDay() {
    if (window.adskipUI._internal.isPlayerFullscreenMode()) return;
    const dockPanel = document.getElementById("adskip-subtitle-panel");
    if (dockPanel && dockPanel.style.display !== "none") return;

    const today = adskipUtils.getTodayInEast8();

    try {
      chrome.storage.local.get(DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY, (result) => {
        if (result?.[DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY] === today) {
          return;
        }
        chrome.storage.local.set({ [DEW_EXHAUSTED_AUTO_OPEN_DATE_KEY]: today });
        if (window.adskipUI._internal.isPlayerFullscreenMode()) return;
        window.adskipUI._internal.revealDockNowForNotes();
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
   * 打开独立收银台、老友领礼页或通行证登录页。
   * @param {"pay"|"gift"|"login"} pageType
   * @param {{withBindCode?: boolean}} [options]
   */
  async function openIndewWebPage(pageType, options = {}) {
    try {
      const targetUrl = await adskipStorage.buildWebPageUrl(pageType, {
        withBindCode: options.withBindCode !== false,
        returnUrl: window.location.href,
      });
      window.open(targetUrl, "_blank", "noopener");
    } catch (err) {
      console.warn("[AdSkip] 跳转收银台/领礼页失败:", err);
      window.adskipUI._internal.showSubtitleToast(
        "无法打开页面，请稍后再试",
        "warning",
      );
    }
  }

  /**
   * 侧栏底栏微条点击分流：失效/退出直达登录页，受限仅提示，正常态打开收银台。
   */
  async function handleDewFooterClick() {
    const status = window.adskipUIDockStatus.getActiveSessionStatus();
    if (status === SESSION_STATE.RESTRICTED) {
      window.adskipUI._internal.showSubtitleToast(
        "当前账号已被限制使用，请打开插件弹窗查看详情",
        "warning",
        2800,
      );
      return;
    }
    if (
      status === SESSION_STATE.EXPIRED ||
      status === SESSION_STATE.MANUAL_LOGOUT
    ) {
      await openIndewWebPage("login", { withBindCode: false });
      return;
    }
    await openIndewWebPage("pay", { withBindCode: true });
  }

  /**
   * 确保前置余额预检前已拿到晨露状态快照（先读本地，若空再向后端静默拉取一次）。
   * @returns {Promise<Object|null>}
   */
  async function ensureDewStatusSnapshotLoaded() {
    window.adskipUIDockStatus.bindSessionStatusStorageSyncOnce();
    try {
      const sess = await adskipStorage.getSessionStatus();
      const nextStatus = sess?.status || "active";
      window.adskipUIDockStatus.setActiveSessionStatus(nextStatus);
      if (nextStatus !== "active") {
        activeDewStatusSnapshot = null;
        syncDewFooterForSessionStatus(nextStatus);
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
        window.adskipUIDockStatus.setActiveSessionStatus("restricted");
        activeDewStatusSnapshot = null;
        syncDewFooterForSessionStatus("restricted");
        return null;
      }
      if (res?.unauthorized) {
        window.adskipUIDockStatus.setActiveSessionStatus("expired");
        activeDewStatusSnapshot = null;
        syncDewFooterForSessionStatus("expired");
        return null;
      }
      if (res?.ok && res.data?.dew_status) {
        window.adskipUIDockStatus.setActiveSessionStatus("active");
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
   * 同步底栏晨露三态微条（静默余额 / <75 暖色提醒 / 0 晨露柔和提示）。
   * @param {Object|null} dewStatus
   */
  function syncDewFooter(dewStatus = null) {
    window.adskipUIDockStatus.bindSessionStatusStorageSyncOnce();
    if (dewStatus && typeof dewStatus === "object") {
      window.adskipUIDockStatus.setActiveSessionStatus("active");
      activeDewStatusSnapshot = dewStatus;
    }
    const currentSessionStatus =
      window.adskipUIDockStatus.getActiveSessionStatus();
    if (currentSessionStatus !== "active") {
      syncDewFooterForSessionStatus(currentSessionStatus);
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
        window.adskipUI.refreshSubtitlePanel(false);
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
        window.adskipUI._internal.triggerManualVideoAnalysis("auto_passive");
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
          window.adskipUI._internal.showSubtitleToast(
            err?.message || "解锁失败，请稍后重试",
            "warning",
          );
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

  /**
   * 统一动作访问决策（纯函数，零 UI 副作用）：
   * 按「余额预检 -> 二次确认 -> 放行」返回唯一信号对象。
   * @param {"analyze_full"|"unlock_cached"|"reanalyze"|"transcribe"|"retranscribe"} actionType
   * @param {{duration?: number, confirmed?: boolean}} [context]
   */
  function evaluateActionAccess(actionType, context = {}) {
    const sessionBlock = smEvaluateSessionAccess(
      window.adskipUIDockStatus.getActiveSessionStatus(),
    );
    if (sessionBlock) {
      return sessionBlock;
    }
    const rule = ACTION_ACCESS_RULES[actionType] || ACTION_ACCESS_RULES.analyze_full;
    const duration =
      Number(context.duration) > 0
        ? Number(context.duration)
        : resolveCurrentVideoDurationSeconds(
            window.adskipUI._internal.getTimelineInsightData(),
          );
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

    if (
      signal.status === "account_restricted" ||
      signal.status === "need_reconnect" ||
      signal.status === "need_login"
    ) {
      window.adskipUI._internal.showSubtitleToast(
        signal.message,
        "warning",
        2800,
      );
      return { allowed: false, signal };
    }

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
      await window.adskipUI._internal.revealDockTemporarilyForNotes();
      await window.adskipUI.refreshSubtitlePanel(false);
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
        await window.adskipUI._internal.revealDockTemporarilyForNotes();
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

  window.adskipUICommerce = {
    ACTION_ACCESS_RULES,
    getActiveDewStatusSnapshot,
    setActiveDewStatusSnapshot,
    syncDewFooterForSessionStatus,
    maybeRevealDockOnDewExhaustedOncePerDay,
    resolveAvailableDewCount,
    resolveCurrentVideoDurationSeconds,
    openIndewWebPage,
    handleDewFooterClick,
    ensureDewStatusSnapshotLoaded,
    syncDewFooter,
    buildInsufficientDewCard,
    buildTruncatedWallCard,
    evaluateActionAccess,
    showInlineActionConfirmBar,
    requestActionWithAccessCheck,
    requestTranscribeConfirm,
  };
})();
