/**
 * stateMachine.js - 未晞手书（InDew）会话态 × 视频态单一状态机真源（SSOT）
 *
 * 职责：纯函数、零 DOM/网络副作用，统一「账号态 × 视频态」→ 顶栏胶囊/外侧耳标/空态/底栏/动作门控/Popup 异常卡。
 * 例外备忘（已拍板）：顶栏胶囊「少女准备中...」（长）与外侧耳标「准备中」（短）为有意长短区分设计，予以保留。
 */
(function (globalScope) {
  "use strict";

  const SESSION_STATE = Object.freeze({
    ACTIVE: "active",
    MANUAL_LOGOUT: "manual_logout",
    EXPIRED: "expired",
    RESTRICTED: "restricted",
  });

  const VIDEO_STATUS = Object.freeze({
    NO_SUBTITLE: 0,
    NO_ADS: 1,
    HAS_ADS: 2,
    UNDETECTED: 3,
    DETECTING: 4,
    PREPARE: 5,
    QUOTA_EXHAUSTED: 6,
    CONTENT_BLOCKED: 7,
    ACCOUNT_RESTRICTED: 8,
  });

  const VIDEO_STATUS_KEY_BY_CODE = Object.freeze({
    0: "no-subtitle",
    1: "no-ads",
    2: "has-ads",
    3: "undetected",
    4: "detecting",
    5: "prepare",
    6: "quota-exhausted",
    7: "content-blocked",
    8: "account-restricted",
  });

  const VIDEO_KEY_FALLBACK_CLASSES = [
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

  const VIDEO_STATUS_META = Object.freeze({
    "no-subtitle": {
      iconKey: "btn_ban",
      buttonLabel: "无字幕（点我转录）",
      earLabel: "无字幕",
      emptyHint: "当前视频无原生字幕，可语音转录并生成完整笔记",
      showAnalyzeBtn: false,
    },
    "no-ads": {
      iconKey: "btn_check",
      buttonLabel: "没有广告",
      earLabel: "无广告",
      emptyHint: "暂无当前视频的大纲与评价数据",
      showAnalyzeBtn: true,
    },
    "has-ads": {
      iconKey: "btn_skip",
      buttonLabel: "已处理广告",
      earLabel: "已跳广告",
      pausedEarLabel: "发现广告",
      emptyHint: "暂无当前视频的大纲与评价数据",
      showAnalyzeBtn: true,
    },
    undetected: {
      iconKey: "btn_question",
      buttonLabel: "点击检测广告",
      earLabel: "未检测",
      emptyHint: "暂无当前视频的大纲与评价数据",
      showAnalyzeBtn: true,
    },
    detecting: {
      iconKey: "btn_hourglass",
      buttonLabel: "在检测啦！",
      earLabel: "分析中",
      emptyHint: "正在提取视频结构与要点，请稍候…",
      showAnalyzeBtn: false,
    },
    prepare: {
      iconKey: "btn_hourglass",
      buttonLabel: "少女准备中...",
      buttonTitle: "点击立即开始分析",
      earLabel: "准备中",
      emptyHint: "准备中，即将自动识别广告（如需完整笔记可稍后点击生成）",
      showAnalyzeBtn: false,
    },
    "quota-exhausted": {
      iconKey: "btn_ban",
      buttonLabel: "晨露不足",
      earLabel: "晨露已尽",
      emptyHint: "晨露余额不足",
      showAnalyzeBtn: false,
    },
    "content-blocked": {
      iconKey: "btn_ban",
      buttonLabel: "受限未分析",
      earLabel: "受限未分析",
      disabled: true,
      emptyHint: "因涉及敏感内容，受安全规范限制，无法生成手书大纲与广告标记。（未消耗晨露）",
      showAnalyzeBtn: false,
    },
    "account-restricted": {
      iconKey: "btn_ban",
      buttonLabel: "账号受限",
      buttonTitle: "当前账号已被限制使用，请打开插件弹窗查看详情",
      earLabel: "账号受限",
      disabled: true,
      emptyHint: "当前账号已被限制使用，暂无法自动识别广告或生成新笔记（请打开插件弹窗查看详情）",
      showAnalyzeBtn: false,
    },
  });

  function normalizeSessionState(raw) {
    const s = String(raw || SESSION_STATE.ACTIVE).trim();
    if (
      s === SESSION_STATE.RESTRICTED ||
      s === SESSION_STATE.EXPIRED ||
      s === SESSION_STATE.MANUAL_LOGOUT
    ) {
      return s;
    }
    return SESSION_STATE.ACTIVE;
  }

  function statusCodeToKey(codeOrKey) {
    if (codeOrKey === null || codeOrKey === undefined || codeOrKey === "") {
      return "undetected";
    }
    const asStr = String(codeOrKey);
    if (VIDEO_STATUS_KEY_BY_CODE[asStr]) {
      return VIDEO_STATUS_KEY_BY_CODE[asStr];
    }
    if (VIDEO_STATUS_META[asStr]) {
      return asStr;
    }
    return "undetected";
  }

  function resolveStatusKeyFromButton(button) {
    if (!button) return "prepare";
    const code = button.dataset.status;
    if (code === undefined && button.dataset.hydrated === "0") {
      return "prepare";
    }
    if (code !== undefined && VIDEO_STATUS_KEY_BY_CODE[code]) {
      return VIDEO_STATUS_KEY_BY_CODE[code];
    }
    return (
      VIDEO_KEY_FALLBACK_CLASSES.find((cls) => button.classList.contains(cls)) ||
      "undetected"
    );
  }

  /**
   * 合并二维状态「会话态 × 视频态」输出全端唯一视图描述符。
   * 规则：
   * 1. 已有广告缓存结果（has-ads / no-ads）在失效/退出态下仍诚实展示视频状态；
   * 2. 受限态（restricted）对所有待机/未检/耗尽/受限态强制接管；
   * 3. 失效/主动退出态对无结果的待机/未检态强制接管耳标底色、图标、文案与空态。
   */
  function resolveViewState(sessionStateRaw, videoStatusOrKey, ctx = {}) {
    const sessionState = normalizeSessionState(sessionStateRaw);
    const videoKey = statusCodeToKey(videoStatusOrKey);
    const meta = VIDEO_STATUS_META[videoKey] || VIDEO_STATUS_META.undetected;

    let visualKey = videoKey;
    let iconKey = meta.iconKey;
    let buttonLabel = meta.buttonLabel;
    let buttonTitle = meta.buttonTitle || "";
    let earLabel = meta.earLabel;
    let disabled = Boolean(meta.disabled);
    let emptyHint = meta.emptyHint;
    let showAnalyzeBtn = Boolean(meta.showAnalyzeBtn);

    if (videoKey === "has-ads" && ctx.isAutoSkipPaused) {
      earLabel = meta.pausedEarLabel || earLabel;
    } else if (videoKey === "detecting" && ctx.phaseLabel) {
      buttonLabel = ctx.phaseLabel;
      earLabel = ctx.phaseLabel;
    } else if (videoKey === "content-blocked") {
      if (ctx.blockedUiLabel) {
        buttonLabel = ctx.blockedUiLabel;
        earLabel = ctx.blockedUiLabel;
      }
      if (ctx.blockedUserMessage) {
        emptyHint = ctx.blockedUserMessage;
      }
    } else if (ctx.failureMessage && showAnalyzeBtn) {
      emptyHint = ctx.failureMessage;
    }

    if (
      sessionState === SESSION_STATE.RESTRICTED &&
      (videoKey === "undetected" ||
        videoKey === "prepare" ||
        videoKey === "quota-exhausted" ||
        videoKey === "account-restricted" ||
        videoKey === "no-subtitle")
    ) {
      const restrictedMeta = VIDEO_STATUS_META["account-restricted"];
      visualKey = "account-restricted";
      iconKey = restrictedMeta.iconKey;
      buttonLabel = restrictedMeta.buttonLabel;
      buttonTitle = restrictedMeta.buttonTitle;
      earLabel = restrictedMeta.earLabel;
      disabled = true;
      emptyHint = restrictedMeta.emptyHint;
      showAnalyzeBtn = false;
    } else if (
      (sessionState === SESSION_STATE.EXPIRED ||
        sessionState === SESSION_STATE.MANUAL_LOGOUT) &&
      (videoKey === "undetected" || videoKey === "prepare")
    ) {
      const isExpired = sessionState === SESSION_STATE.EXPIRED;
      visualKey = isExpired ? "session-expired" : "session-logout";
      iconKey = "btn_ban";
      buttonLabel = isExpired ? "连接已失效" : "已退出账号";
      buttonTitle = isExpired
        ? "当前设备连接已失效，请打开插件弹窗重新连接"
        : "已退出当前账号，请打开插件弹窗重新登录";
      earLabel = isExpired ? "连接已失效" : "已退出";
      emptyHint = isExpired
        ? "当前设备连接已失效，请打开插件弹窗重新登录或连接账号"
        : "已退出当前账号，请打开插件弹窗重新登录后继续使用";
      showAnalyzeBtn = false;
    } else if (sessionState === SESSION_STATE.RESTRICTED) {
      emptyHint = VIDEO_STATUS_META["account-restricted"].emptyHint;
      showAnalyzeBtn = false;
    } else if (sessionState === SESSION_STATE.EXPIRED) {
      emptyHint = "当前设备连接已失效，请打开插件弹窗重新登录或连接账号";
      showAnalyzeBtn = false;
    } else if (sessionState === SESSION_STATE.MANUAL_LOGOUT) {
      emptyHint = "已退出当前账号，请打开插件弹窗重新登录后继续使用";
      showAnalyzeBtn = false;
    }

    return {
      sessionState,
      videoKey,
      visualKey,
      iconKey,
      buttonLabel,
      buttonTitle,
      earLabel,
      disabled,
      emptyHint,
      showAnalyzeBtn,
    };
  }

  function resolveFooterSessionState(sessionStateRaw) {
    const s = normalizeSessionState(sessionStateRaw);
    if (s === SESSION_STATE.RESTRICTED) {
      return {
        className: "indew-dew-footer-bar is-exhausted",
        text: "账号受限 · 暂不可用",
        title: "当前账号已被限制使用，请打开插件弹窗查看详情",
      };
    }
    if (s === SESSION_STATE.EXPIRED) {
      return {
        className: "indew-dew-footer-bar is-low",
        text: "连接已失效 · 点击重连",
        title: "当前设备连接已失效，请打开插件弹窗重新连接",
      };
    }
    if (s === SESSION_STATE.MANUAL_LOGOUT) {
      return {
        className: "indew-dew-footer-bar",
        text: "已退出 · 点击登录",
        title: "已退出当前账号，请打开插件弹窗重新登录",
      };
    }
    return null;
  }

  function evaluateSessionAccess(sessionStateRaw) {
    const s = normalizeSessionState(sessionStateRaw);
    if (s === SESSION_STATE.RESTRICTED) {
      return {
        status: "account_restricted",
        sessionState: s,
        message: "当前账号已被限制使用，暂无法发起新分析（请打开插件弹窗查看详情）",
      };
    }
    if (s === SESSION_STATE.EXPIRED) {
      return {
        status: "need_reconnect",
        sessionState: s,
        message: "当前设备连接已失效，请打开插件弹窗重新登录或连接账号",
      };
    }
    if (s === SESSION_STATE.MANUAL_LOGOUT) {
      return {
        status: "need_login",
        sessionState: s,
        message: "已退出当前账号，请打开插件弹窗重新登录后继续使用",
      };
    }
    return null;
  }

  function resolvePopupSessionCard(sessionStateRaw, options = {}) {
    const s = normalizeSessionState(sessionStateRaw);
    if (s === SESSION_STATE.RESTRICTED) {
      return {
        sessionState: s,
        title: "当前账号已被限制使用",
        desc:
          String(options.message || "").trim() ||
          "该账号已被限制使用，云端笔记与同步服务暂不可用。如有误判请联系作者核实，或切换其他通行证账号。",
        primaryLabel: "联系作者核实",
        secondaryLabel: "切换其他通行证账号",
        showGuestRestart: false,
        guestRestartLabel: "以新游客继续",
      };
    }
    if (s === SESSION_STATE.MANUAL_LOGOUT) {
      return {
        sessionState: s,
        title: "已退出当前账号",
        desc: "原有晨露与权益已安全保存在云端。你可以重新登录通行证（如需换用其他账号，可在网页退出通行证后重新登录），或粘贴绑定码连接已有账号。",
        primaryLabel: "登录通行证",
        secondaryLabel: "连接已有账号",
        showGuestRestart: false,
        guestRestartLabel: "以新游客继续",
      };
    }
    return {
      sessionState: SESSION_STATE.EXPIRED,
      title: "当前设备连接已失效",
      desc: "该设备可能已在网页端退出登录。为避免误建空账号，请重新登录通行证、连接已有账号，或以新游客身份开始。",
      primaryLabel: "登录通行证",
      secondaryLabel: "连接已有账号",
      showGuestRestart: true,
      guestRestartLabel: "以新游客继续",
    };
  }

  globalScope.adskipStateMachine = {
    SESSION_STATE,
    VIDEO_STATUS,
    VIDEO_STATUS_KEY_BY_CODE,
    normalizeSessionState,
    statusCodeToKey,
    resolveStatusKeyFromButton,
    resolveViewState,
    resolveFooterSessionState,
    evaluateSessionAccess,
    resolvePopupSessionCard,
  };
})(typeof window !== "undefined" ? window : globalThis);
