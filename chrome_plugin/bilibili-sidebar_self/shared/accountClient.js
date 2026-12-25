/**
 * accountClient.js - 未晞手书（InDew）2.0 会话鉴权与商业化 API 客户端
 *
 * 职责：从 shared/storage.js 拆出的独立能力层，统一管理：
 * - device_id、session_token、session_status 与 manual_logout（按服务器 origin 隔离）；
 * - 跨设备 pairing_code 签发/换票、晨露余额/成就查询、lookup 纯查询、档案静默同步；
 * - 晨露耗点估算与独立网页（/pay、/gift、/auth/login）跳转构建。
 *
 * 兼容约定：加载顺序位于 shared/storage.js 之后，启动时通过 Object.assign 回挂至
 * window.adskipStorage，保持全仓既有调用点 100% 向下兼容。
 */
(function (globalScope) {
  "use strict";

  const DEVICE_ID_STORAGE_KEY = "indew_device_id";
  const SESSIONS_BY_ORIGIN_STORAGE_KEY = "indew_sessions_by_origin";
  const MANUAL_LOGOUT_BY_ORIGIN_KEY = "indew_manual_logout_by_origin";
  const SESSION_STATUS_BY_ORIGIN_KEY = "indew_session_status_by_origin";
  const LATEST_DEW_STATUS_KEY = "indew_latest_dew_status";

  let latestDewStatusCache = null;

  function getEffectiveBaseUrl() {
    return globalScope.adskipStorage.getEffectiveBaseUrl();
  }

  function getApiUrls() {
    return globalScope.adskipStorage.getApiUrls();
  }

  function logDebug(...args) {
    globalScope.adskipUtils.logDebug(...args);
  }

  /**
   * 将服务器地址归一化为小写 origin，避免末尾斜杠或路径差异产生重复槽位。
   */
  function normalizeServerOrigin(rawUrl) {
    const value = String(rawUrl || "").trim();
    if (!value) return "default";
    try {
      return new URL(value).origin.toLowerCase();
    } catch (_err) {
      return "default";
    }
  }

  /**
   * 解析当前会话归属的服务器 origin（优先使用显式覆盖地址）。
   */
  async function resolveSessionOrigin(baseUrlOverride = "") {
    const override = String(baseUrlOverride || "").trim();
    if (override) {
      return normalizeServerOrigin(override);
    }
    const effectiveBaseUrl = await getEffectiveBaseUrl();
    return normalizeServerOrigin(effectiveBaseUrl);
  }

  /**
   * 校验当前扩展运行上下文是否仍然有效（扩展热重载后旧内容脚本需提示刷新页面）。
   */
  function assertExtensionContextValid() {
    if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) {
      throw new Error("扩展刚刚更新，请刷新当前页面后重试");
    }
  }

  /**
   * 识别当前浏览器扩展展示名。
   */
  function getExtensionDeviceName() {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
    return /Edg\//i.test(ua) ? "Edge 扩展" : "Chrome 扩展";
  }

  /**
   * 获取或生成当前扩展的持久化设备标识。
   */
  async function getOrCreateDeviceId() {
    assertExtensionContextValid();
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([DEVICE_ID_STORAGE_KEY], resolve);
    });
    let deviceId = stored[DEVICE_ID_STORAGE_KEY];
    if (!deviceId) {
      let rand = "";
      if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        const buf = new Uint8Array(16);
        crypto.getRandomValues(buf);
        rand = Array.from(buf)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } else {
        rand = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
      }
      deviceId = `ext_${rand}`;
      await new Promise((resolve) => {
        chrome.storage.local.set({ [DEVICE_ID_STORAGE_KEY]: deviceId }, resolve);
      });
    }
    return deviceId;
  }

  /**
   * 只读获取当前服务器 origin 对应的 2.0 会话信息（不触发任何网络请求）。
   */
  async function getSessionInfo(options = {}) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get(
        [SESSIONS_BY_ORIGIN_STORAGE_KEY, DEVICE_ID_STORAGE_KEY],
        resolve,
      );
    });
    const deviceId = String(stored[DEVICE_ID_STORAGE_KEY] || "");
    const rawMap = stored[SESSIONS_BY_ORIGIN_STORAGE_KEY];
    const entry =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? rawMap[origin]
        : null;

    return {
      sessionToken: String((entry && entry.sessionToken) || ""),
      uid: String((entry && entry.uid) || ""),
      deviceId,
    };
  }

  /**
   * 读取当前服务器 origin 是否处于用户主动退出状态（防止重开 Popup 自动新建游客号）。
   */
  async function isManualLogoutActive(options = {}) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([MANUAL_LOGOUT_BY_ORIGIN_KEY], resolve);
    });
    const rawMap = stored[MANUAL_LOGOUT_BY_ORIGIN_KEY];
    if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
      return false;
    }
    return Boolean(rawMap[origin]);
  }

  /**
   * 写入或清除当前服务器 origin 的主动退出标记。
   */
  async function setManualLogoutFlag(loggedOut, options = {}) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([MANUAL_LOGOUT_BY_ORIGIN_KEY], resolve);
    });
    const rawMap = stored[MANUAL_LOGOUT_BY_ORIGIN_KEY];
    const nextMap =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? { ...rawMap }
        : {};
    if (loggedOut) {
      nextMap[origin] = true;
    } else {
      delete nextMap[origin];
    }
    await new Promise((resolve) => {
      chrome.storage.local.set({ [MANUAL_LOGOUT_BY_ORIGIN_KEY]: nextMap }, resolve);
    });
  }

  /**
   * 按服务器 origin 持久化写入 2.0 会话信息，避免切换服务器时互相覆盖或串用令牌。
   */
  async function saveSessionInfo({
    sessionToken,
    uid = "",
    deviceId = "",
    baseUrlOverride = "",
  }) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get(
        [SESSIONS_BY_ORIGIN_STORAGE_KEY, MANUAL_LOGOUT_BY_ORIGIN_KEY],
        resolve,
      );
    });
    const rawMap = stored[SESSIONS_BY_ORIGIN_STORAGE_KEY];
    const sessionsMap =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? { ...rawMap }
        : {};
    sessionsMap[origin] = {
      sessionToken: String(sessionToken || ""),
      uid: String(uid || ""),
      updatedAt: Date.now(),
    };

    const rawLogoutMap = stored[MANUAL_LOGOUT_BY_ORIGIN_KEY];
    const nextLogoutMap =
      rawLogoutMap && typeof rawLogoutMap === "object" && !Array.isArray(rawLogoutMap)
        ? { ...rawLogoutMap }
        : {};
    delete nextLogoutMap[origin];

    const updates = {
      [SESSIONS_BY_ORIGIN_STORAGE_KEY]: sessionsMap,
      [MANUAL_LOGOUT_BY_ORIGIN_KEY]: nextLogoutMap,
    };
    if (deviceId) {
      updates[DEVICE_ID_STORAGE_KEY] = String(deviceId);
    }
    await new Promise((resolve) => {
      chrome.storage.local.set(updates, resolve);
    });
    await setSessionStatus("active", "", { baseUrlOverride });
  }

  /**
   * 清空最新晨露状态快照（内存 + chrome.storage.local），防止退出/失效/受限后侧栏残留旧余量。
   */
  function clearLatestDewStatus() {
    latestDewStatusCache = null;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove([LATEST_DEW_STATUS_KEY], () => resolve());
      } catch (_err) {
        resolve();
      }
    });
  }

  /**
   * 读取当前服务器 origin 的会话状态（active / manual_logout / expired / restricted）。
   */
  async function getSessionStatus(options = {}) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([SESSION_STATUS_BY_ORIGIN_KEY], resolve);
    });
    const rawMap = stored[SESSION_STATUS_BY_ORIGIN_KEY];
    const entry =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? rawMap[origin]
        : null;
    if (!entry || typeof entry !== "object") {
      return { status: "active", message: "", updatedAt: 0 };
    }
    return {
      status: String(entry.status || "active"),
      message: String(entry.message || ""),
      updatedAt: Number(entry.updatedAt || 0),
    };
  }

  /**
   * 写入当前服务器 origin 的会话状态；非 active 时同步清空晨露快照，供同屏侧栏即时联动。
   */
  async function setSessionStatus(status, message = "", options = {}) {
    assertExtensionContextValid();
    const cleanStatus = String(status || "active");
    const cleanMessage = String(message || "");
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([SESSION_STATUS_BY_ORIGIN_KEY], resolve);
    });
    const rawMap = stored[SESSION_STATUS_BY_ORIGIN_KEY];
    const nextMap =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? { ...rawMap }
        : {};
    nextMap[origin] = {
      status: cleanStatus,
      message: cleanMessage,
      updatedAt: Date.now(),
    };
    await new Promise((resolve) => {
      chrome.storage.local.set({ [SESSION_STATUS_BY_ORIGIN_KEY]: nextMap }, resolve);
    });
    if (cleanStatus !== "active") {
      await clearLatestDewStatus();
    }
  }

  /**
   * 清除当前服务器 origin 缓存的 2.0 会话令牌与 UID（不影响其他服务器 origin）。
   */
  async function clearSessionToken(options = {}) {
    assertExtensionContextValid();
    const origin = await resolveSessionOrigin(options?.baseUrlOverride);
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get([SESSIONS_BY_ORIGIN_STORAGE_KEY], resolve);
    });
    const rawMap = stored[SESSIONS_BY_ORIGIN_STORAGE_KEY];
    const sessionsMap =
      rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)
        ? { ...rawMap }
        : {};
    if (Object.prototype.hasOwnProperty.call(sessionsMap, origin)) {
      delete sessionsMap[origin];
      await new Promise((resolve) => {
        chrome.storage.local.set(
          { [SESSIONS_BY_ORIGIN_STORAGE_KEY]: sessionsMap },
          resolve,
        );
      });
    }
    await clearLatestDewStatus();
    if (options?.markManualLogout) {
      await setManualLogoutFlag(true, options);
      await setSessionStatus("manual_logout", "", options);
    }
  }

  /**
   * 获取或无感创建当前扩展的 2.0 独立会话令牌（Bearer session_token）。
   */
  async function ensureSessionToken(options = {}) {
    assertExtensionContextValid();
    const forceRefresh = Boolean(options && options.forceRefresh);
    const allowExitManualLogout = Boolean(options && options.allowExitManualLogout);
    const info = await getSessionInfo();

    if (!forceRefresh && info.sessionToken) {
      return info.sessionToken;
    }

    if (!allowExitManualLogout) {
      const sessStatus = await getSessionStatus();
      if (sessStatus.status === "restricted") {
        const err = new Error(
          sessStatus.message || "该账号已被限制使用，如有误判请联系作者核实",
        );
        err.code = "ACCOUNT_RESTRICTED";
        throw err;
      }
      if (await isManualLogoutActive()) {
        const err = new Error("已退出当前账号，请重新登录或以新游客继续");
        err.code = "MANUAL_LOGOUT_ACTIVE";
        throw err;
      }
    }

    const deviceId = await getOrCreateDeviceId();
    const apiUrls = await getApiUrls();
    const resp = await fetch(apiUrls.authGuest, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        device_name: getExtensionDeviceName(),
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`初始化会话失败 (${resp.status}): ${errText}`);
    }
    const data = await resp.json();
    if (!data || !data.session_token) {
      throw new Error("初始化会话未返回有效 session_token");
    }

    await saveSessionInfo({
      sessionToken: data.session_token,
      uid: data.uid || "",
      deviceId,
    });
    logDebug("[AdSkip会话] 已初始化 2.0 无感会话:", data.uid || "");
    return data.session_token;
  }

  /**
   * 主动退出当前扩展设备会话：尝试吊销服务端令牌，清空本地会话并写入主动退出标记。
   */
  async function logoutCurrentSession(options = {}) {
    assertExtensionContextValid();
    const info = await getSessionInfo(options);
    if (info && info.sessionToken && info.deviceId) {
      const baseOverride = String(options?.baseUrlOverride || "")
        .trim()
        .replace(/\/+$/, "");
      const baseUrl =
        baseOverride || (await getEffectiveBaseUrl()).replace(/\/+$/, "");
      await fetch(`${baseUrl}/api/auth/sessions/revoke`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${info.sessionToken}`,
        },
        body: JSON.stringify({
          device_id: info.deviceId,
          revoke_all: false,
        }),
      }).catch(() => {});
    }
    await clearSessionToken({ ...options, markManualLogout: true });
  }

  /**
   * 使用 5 分钟单次 pairing_code 换取并保存 2.0 会话令牌。
   */
  async function exchangePairingCode(pairingCode, options = {}) {
    assertExtensionContextValid();
    const code = String(pairingCode || "").trim();
    if (!code) {
      throw new Error("请输入有效的绑定码");
    }
    const baseOverride = String(options?.baseUrlOverride || "")
      .trim()
      .replace(/\/+$/, "");
    const pairUrl = baseOverride
      ? `${baseOverride}/api/auth/pair`
      : (await getApiUrls()).authPair;
    const deviceId = await getOrCreateDeviceId();
    const resp = await fetch(pairUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pairing_code: code,
        device_id: deviceId,
        device_name: getExtensionDeviceName(),
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      throw new Error(
        data?.detail || data?.message || "绑定码无效或已过期，请重新生成",
      );
    }
    if (!data || !data.session_token) {
      throw new Error("连接账号未返回有效会话令牌");
    }
    const uid = String(data.uid || "");
    await saveSessionInfo({
      sessionToken: data.session_token,
      uid,
      deviceId,
      baseUrlOverride: baseOverride,
    });
    logDebug("[AdSkip会话] 已通过绑定码连接账号:", uid);
    return {
      success: true,
      uid,
      session_token: data.session_token,
      device_id: deviceId,
    };
  }

  /**
   * 已登录扩展主动签发 5 分钟单次跨设备绑定码。
   */
  async function issuePairingCode() {
    assertExtensionContextValid();
    const info = await getSessionInfo();
    const token = info.sessionToken || (await ensureSessionToken());
    const apiUrls = await getApiUrls();
    const resp = await fetch(apiUrls.authPairingCode, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (resp.status === 401) {
      throw new Error("当前登录状态已失效，请重新连接已有账号");
    }
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      throw new Error(data?.detail || data?.message || "生成绑定码失败，请稍后重试");
    }
    return {
      pairing_code: data.pairing_code,
      expires_at: data.expires_at,
      ttl_seconds: data.ttl_seconds || 300,
    };
  }

  /**
   * 与后端 apps/rights/policy.py 对齐的预计分析耗点计算（仅用于前端文案明示）。
   */
  function calculateEstimatedAnalyzeDew(mode, durationSeconds = 0) {
    if (mode === "ad_only") {
      return 1;
    }
    const dur = Number(durationSeconds) || 0;
    if (dur <= 3600) return 5;
    if (dur <= 10800) return 10;
    if (dur <= 21600) return 15;
    return 25;
  }

  /**
   * 与后端 apps/rights/policy.py 对齐的无字幕语音转录增量耗点（每 15 分钟 +10 晨露）。
   */
  function calculateEstimatedTranscribeDew(durationSeconds = 0) {
    const dur = Number(durationSeconds) || 0;
    if (dur <= 0) return 10;
    return Math.ceil(dur / 900) * 10;
  }

  /**
   * 保存最新晨露状态快照（内存 + chrome.storage.local），供底栏微条与余额不足引导卡读取。
   */
  function saveLatestDewStatus(dewStatus) {
    if (!dewStatus || typeof dewStatus !== "object") {
      return Promise.resolve(latestDewStatusCache);
    }
    latestDewStatusCache = {
      ...dewStatus,
      updatedAt: Date.now(),
    };
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(
          { [LATEST_DEW_STATUS_KEY]: latestDewStatusCache },
          () => resolve(latestDewStatusCache),
        );
      } catch (_err) {
        resolve(latestDewStatusCache);
      }
    });
  }

  /**
   * 读取最新晨露状态快照（优先内存，其次本地存储）。
   */
  function getLatestDewStatus() {
    if (latestDewStatusCache && typeof latestDewStatusCache === "object") {
      return Promise.resolve(latestDewStatusCache);
    }
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(LATEST_DEW_STATUS_KEY, (result) => {
          const stored = result?.[LATEST_DEW_STATUS_KEY] || null;
          if (stored && typeof stored === "object") {
            latestDewStatusCache = stored;
          }
          resolve(stored);
        });
      } catch (_err) {
        resolve(null);
      }
    });
  }

  /**
   * 0 晨露纯查询公共库缓存（支持可选 Bearer 会话，未登录 B 站或游客态均可调用）。
   */
  async function lookupVideoInsight(bvid, mid = null) {
    const cleanBvid = String(bvid || "").split("_")[0].trim();
    if (!cleanBvid) {
      return { ok: false, data: null, error: "缺少视频 BV 号" };
    }
    try {
      const apiUrls = await getApiUrls();
      const url = new URL(apiUrls.insightLookup);
      url.searchParams.set("bvid", cleanBvid);
      const numMid = Number(mid);
      if (Number.isFinite(numMid) && numMid > 0) {
        url.searchParams.set("mid", String(Math.trunc(numMid)));
      }
      const headers = {};
      const info = await getSessionInfo().catch(() => null);
      if (info?.sessionToken) {
        headers.Authorization = `Bearer ${info.sessionToken}`;
      }
      const resp = await fetch(url.toString(), { method: "GET", headers });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.success === false) {
        return {
          ok: false,
          data: null,
          error: data?.detail || data?.message || "查询笔记失败",
        };
      }
      if (data.dew_status && typeof data.dew_status === "object") {
        await saveLatestDewStatus(data.dew_status);
      }
      return { ok: true, data };
    } catch (e) {
      logDebug("[AdSkip会话] lookup 查询失败:", e?.message || e);
      return { ok: false, data: null, error: e?.message || "查询网络异常" };
    }
  }

  /**
   * 查询当前会话用户的晨露余额与权益状态。
   */
  async function fetchDewStatus() {
    assertExtensionContextValid();
    const info = await getSessionInfo();
    if (!info.sessionToken) {
      return { ok: false, unauthorized: true, data: null };
    }
    const apiUrls = await getApiUrls();
    const resp = await fetch(apiUrls.userDewStatus, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${info.sessionToken}`,
      },
    });
    if (resp.status === 403) {
      const errData = await resp.json().catch(() => null);
      const restrictedMsg =
        errData?.detail || "该账号已被限制使用，如有误判请联系作者核实";
      await setSessionStatus("restricted", restrictedMsg);
      return {
        ok: false,
        unauthorized: false,
        restricted: true,
        error: restrictedMsg,
        data: null,
      };
    }
    if (resp.status === 401) {
      await setSessionStatus("expired");
      return { ok: false, unauthorized: true, restricted: false, data: null };
    }
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      return {
        ok: false,
        unauthorized: false,
        restricted: false,
        error: data?.detail || data?.message || "查询晨露状态失败",
        data: null,
      };
    }
    await setSessionStatus("active");
    if (data?.dew_status && typeof data.dew_status === "object") {
      await saveLatestDewStatus(data.dew_status);
    }
    return { ok: true, unauthorized: false, restricted: false, data };
  }

  /**
   * 获取当前账号下全部活跃设备会话列表。
   */
  async function fetchAuthSessions() {
    assertExtensionContextValid();
    const info = await getSessionInfo();
    if (!info.sessionToken) {
      return { ok: false, unauthorized: true, restricted: false, data: null };
    }
    const apiUrls = await getApiUrls();
    const resp = await fetch(apiUrls.authSessions, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${info.sessionToken}`,
      },
    });
    if (resp.status === 403) {
      const errData = await resp.json().catch(() => null);
      const restrictedMsg =
        errData?.detail || "该账号已被限制使用，如有误判请联系作者核实";
      await setSessionStatus("restricted", restrictedMsg);
      return {
        ok: false,
        unauthorized: false,
        restricted: true,
        error: restrictedMsg,
        data: null,
      };
    }
    if (resp.status === 401) {
      await setSessionStatus("expired");
      return { ok: false, unauthorized: true, restricted: false, data: null };
    }
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      return {
        ok: false,
        unauthorized: false,
        restricted: false,
        error: data?.detail || data?.message || "获取登录设备列表失败",
        data: null,
      };
    }
    return {
      ok: true,
      unauthorized: false,
      restricted: false,
      data: {
        sessions: Array.isArray(data?.sessions) ? data.sessions : [],
        current_device_id: String(data?.current_device_id || info.deviceId || ""),
      },
    };
  }

  /**
   * 吊销指定设备或全部设备会话；若目标包含当前设备则同步清空本地会话并标记主动退出。
   */
  async function revokeAuthSession({ deviceId = "", revokeAll = false } = {}) {
    assertExtensionContextValid();
    const info = await getSessionInfo();
    if (!info.sessionToken) {
      return { ok: false, unauthorized: true, restricted: false, error: "当前未登录" };
    }
    const baseUrl = (await getEffectiveBaseUrl()).replace(/\/+$/, "");
    const payload = revokeAll
      ? { revoke_all: true }
      : { device_id: String(deviceId || ""), revoke_all: false };
    const resp = await fetch(`${baseUrl}/api/auth/sessions/revoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${info.sessionToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (resp.status === 403) {
      const errData = await resp.json().catch(() => null);
      const restrictedMsg =
        errData?.detail || "该账号已被限制使用，如有误判请联系作者核实";
      await setSessionStatus("restricted", restrictedMsg);
      return { ok: false, unauthorized: false, restricted: true, error: restrictedMsg };
    }
    if (resp.status === 401) {
      await setSessionStatus("expired");
      return { ok: false, unauthorized: true, restricted: false, error: "登录已失效" };
    }
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      return {
        ok: false,
        unauthorized: false,
        restricted: false,
        error: data?.detail || data?.message || "下线设备失败，请稍后重试",
      };
    }
    const revokedCurrent =
      revokeAll || (deviceId && String(deviceId) === String(info.deviceId || ""));
    if (revokedCurrent) {
      await clearSessionToken({ markManualLogout: true });
    }
    return { ok: true, revokedCurrent, data };
  }

  /**
   * 查询当前会话用户的成就进度、省时统计与已解锁徽章。
   */
  async function fetchUserAchievements() {
    assertExtensionContextValid();
    const info = await getSessionInfo();
    if (!info.sessionToken) {
      return { ok: false, unauthorized: true, data: null };
    }
    const apiUrls = await getApiUrls();
    const resp = await fetch(apiUrls.userAchievements, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${info.sessionToken}`,
      },
    });
    if (resp.status === 403) {
      const errData = await resp.json().catch(() => null);
      const restrictedMsg =
        errData?.detail || "该账号已被限制使用，如有误判请联系作者核实";
      await setSessionStatus("restricted", restrictedMsg);
      return {
        ok: false,
        unauthorized: false,
        restricted: true,
        error: restrictedMsg,
        data: null,
      };
    }
    if (resp.status === 401) {
      await setSessionStatus("expired");
      return { ok: false, unauthorized: true, restricted: false, data: null };
    }
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      return {
        ok: false,
        unauthorized: false,
        restricted: false,
        error: data?.detail || data?.message || "查询成就信息失败",
        data: null,
      };
    }
    return { ok: true, unauthorized: false, restricted: false, data };
  }

  /**
   * 构建独立收银台、老友领礼页或登录页跳转地址（可选附带一次性 bind_code 与 B 站 return_url）。
   */
  async function buildWebPageUrl(pageType, options = {}) {
    const baseURL = (await getEffectiveBaseUrl()).replace(/\/+$/, "");
    const pagePath =
      pageType === "gift"
        ? "gift"
        : pageType === "login"
          ? "auth/login"
          : "pay";
    const url = new URL(`${baseURL}/${pagePath}`);
    if (options?.withBindCode) {
      const manualLoggedOut = await isManualLogoutActive();
      if (!manualLoggedOut) {
        try {
          const issued = await issuePairingCode();
          if (issued?.pairing_code) {
            url.searchParams.set("bind_code", issued.pairing_code);
          }
        } catch (e) {
          logDebug("[AdSkip会话] 签发跳转绑定码失败，降级无码跳转:", e?.message || e);
        }
      }
    }
    if (options?.returnUrl) {
      try {
        const parsed = new URL(String(options.returnUrl).trim());
        const host = parsed.hostname.toLowerCase();
        if (
          parsed.protocol === "https:" &&
          (host === "www.bilibili.com" || host === "bilibili.com")
        ) {
          url.searchParams.set("return_url", parsed.toString());
        }
      } catch (_err) {
        // 忽略非法 returnUrl
      }
    }
    return url.toString();
  }

  /**
   * 静默同步当前 B 站等级与大会员状态到 2.0 后端（失败仅记日志，不阻塞主流程）。
   */
  async function syncUserProfileToServer(userInfo) {
    if (!userInfo) return;
    try {
      const token = await ensureSessionToken();
      const apiUrls = await getApiUrls();
      const rawLevel = Number(userInfo.level);
      const rawVip = Number(userInfo.vipType);
      const body = {
        bili_level: Number.isFinite(rawLevel) ? Math.min(6, Math.max(0, Math.trunc(rawLevel))) : 0,
        vip_type: Number.isFinite(rawVip) ? Math.min(2, Math.max(0, Math.trunc(rawVip))) : 0,
      };
      const username = String(userInfo.username || "").trim();
      if (username) {
        body.bili_username = username;
      }
      const rawBiliUid = String(userInfo.uid || "").trim();
      if (/^\d+$/.test(rawBiliUid) && Number(rawBiliUid) > 0) {
        body.claimed_bili_uid = rawBiliUid;
      }
      try {
        const manifestVersion = chrome.runtime.getManifest()?.version;
        if (manifestVersion) {
          body.client_version = String(manifestVersion);
        }
      } catch (_err) {
        // 忽略版本读取异常
      }
      await fetch(apiUrls.profileSync, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      logDebug("[AdSkip会话] 静默同步用户档案失败:", e?.message || e);
    }
  }

  const api = {
    getOrCreateDeviceId,
    getSessionInfo,
    saveSessionInfo,
    ensureSessionToken,
    clearSessionToken,
    logoutCurrentSession,
    isManualLogoutActive,
    setManualLogoutFlag,
    exchangePairingCode,
    issuePairingCode,
    fetchDewStatus,
    fetchAuthSessions,
    revokeAuthSession,
    fetchUserAchievements,
    buildWebPageUrl,
    syncUserProfileToServer,
    calculateEstimatedAnalyzeDew,
    calculateEstimatedTranscribeDew,
    saveLatestDewStatus,
    getLatestDewStatus,
    clearLatestDewStatus,
    getSessionStatus,
    setSessionStatus,
    SESSION_STATUS_BY_ORIGIN_KEY,
    LATEST_DEW_STATUS_KEY,
    lookupVideoInsight,
  };

  globalScope.adskipAccountClient = api;
  if (globalScope.adskipStorage && typeof globalScope.adskipStorage === "object") {
    Object.assign(globalScope.adskipStorage, api);
  }
})(typeof window !== "undefined" ? window : globalThis);
