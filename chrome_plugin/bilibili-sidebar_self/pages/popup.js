/**
 * popup.js - 未晞手书 2.0 晨露账号台与全局配置面板
 * 职责：晨露账本展示、补给晨露与老友领礼跳转、跨设备绑定码签发/换票、个人省时账本、全局开关与分享海报。
 */

document.addEventListener("DOMContentLoaded", function () {
  incrementPopupOpenCount();

  const goToOptionsBtn = document.getElementById("go-to-options");
  if (goToOptionsBtn) {
    goToOptionsBtn.addEventListener("click", function () {
      if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        chrome.tabs.create({ url: chrome.runtime.getURL("pages/options.html") });
      }
    });
  }

  // 页脚版本与作者外链
  const manifestData = chrome.runtime.getManifest();
  const version = manifestData.version || "2.0.0";
  const author = "Izumi.屈源";
  const footer = document.querySelector("#footer-version");
  if (footer) {
    footer.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; gap: 6px;">
        <span>版本 ${escapeHtml(version)} · ${author}</span>
        <a href="https://space.bilibili.com/82205" target="_blank" title="B站主页" style="display: flex; align-items: center; line-height: 1; color: #8c6a64;">
          ${IconManager.render("brand_bilibili", "sm")}
        </a>
        <a href="https://otokonoizumi.github.io" target="_blank" title="GitHub" style="display: flex; align-items: center; line-height: 1; color: #5c4d49;">
          ${IconManager.render("brand_github", "sm")}
        </a>
      </div>
    `;
  }

  const userStatsArea = document.getElementById("user-stats-area");
  const legacyGiftBanner = document.getElementById("legacy-gift-banner");

  // 分享海报区挂载在页脚之后
  const shareContainer = document.createElement("div");
  shareContainer.id = "share-container";
  shareContainer.style.marginTop = "12px";
  shareContainer.style.textAlign = "center";

  const shareButton = document.createElement("button");
  shareButton.className = "indew-popup-share-btn";
  shareButton.textContent = "分享给朋友";

  const shareStatus = document.createElement("div");
  shareStatus.id = "share-status";
  shareStatus.className = "share-status-box";
  shareStatus.style.display = "none";

  shareContainer.appendChild(shareButton);
  shareContainer.appendChild(shareStatus);

  if (footer) {
    footer.insertAdjacentElement("afterend", shareContainer);
  }

  // region 工具函数
  function escapeHtml(raw) {
    return String(raw === null || raw === undefined ? "" : raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateOnly(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso).slice(0, 10);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function formatSkippedMinutesHtml(minutes) {
    const num = Number(minutes || 0);
    if (!Number.isFinite(num) || num <= 0) {
      return '<span class="indew-hero-num">0</span><span class="indew-hero-unit">分钟</span>';
    }
    if (num < 60) {
      return `<span class="indew-hero-num">${escapeHtml(num.toFixed(num < 10 ? 1 : 0))}</span><span class="indew-hero-unit">分钟</span>`;
    }
    const hours = Math.floor(num / 60);
    const remain = Math.round(num % 60);
    if (remain > 0) {
      return `<span class="indew-hero-num">${hours}</span><span class="indew-hero-unit">小时</span><span class="indew-hero-num">${remain}</span><span class="indew-hero-unit">分钟</span>`;
    }
    return `<span class="indew-hero-num">${hours}</span><span class="indew-hero-unit">小时</span>`;
  }

  function isBiliUid(uid) {
    return /^\d+$/.test(String(uid || "").trim());
  }

  /**
   * 将底层异常转换为面向消费者的中文提示，原始异常仅输出到 console。
   */
  function toFriendlyErrorMessage(err, fallback) {
    console.warn("[未晞手书] 账户台请求异常:", err);
    const raw =
      typeof err === "string"
        ? err.trim()
        : String((err && err.message) || "").trim();
    if (!raw) {
      return fallback || "暂时连不上服务器，请稍后再试";
    }
    const isTechnical =
      /failed to fetch|networkerror|load failed|aborterror|timeout|typeerror|http\s*\d{3}|internal server error|初始化会话失败\s*\(/i.test(
        raw,
      );
    if (isTechnical) {
      return "暂时连不上服务器，请稍后再试";
    }
    return raw;
  }

  async function getActiveTabUrl() {
    try {
      const tabs = await new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, resolve);
      });
      return (tabs && tabs[0] && tabs[0].url) || "";
    } catch (_err) {
      return "";
    }
  }

  function extractBiliReturnUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === "https:" &&
        (host === "www.bilibili.com" || host === "bilibili.com") &&
        (parsed.pathname.startsWith("/video/") ||
          parsed.pathname.startsWith("/bangumi/play/"))
      ) {
        return parsed.toString();
      }
      return "";
    } catch (_err) {
      return "";
    }
  }

  async function copyText(text) {
    const value = String(text || "");
    if (!value) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_err) {
      // 回退到临时输入框复制
    }
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_err) {
      ok = false;
    }
    document.body.removeChild(textarea);
    return ok;
  }

  async function incrementPopupOpenCount() {
    try {
      await adskipStorage.incrementPopupOpenCount();
    } catch (_err) {
      // 忽略本地统计写入失败
    }
  }

  /**
   * 获取当前 B 站登录信息（供分享海报与档案静默同步使用）。
   */
  async function getUserPayload() {
    let payload = {
      username: "guest",
      uid: 0,
      level: 0,
      vipType: 0,
      fromLiveBili: false,
    };
    try {
      const tabs = await new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, resolve);
      });
      const currentTab = tabs && tabs[0];
      const isBilibili =
        currentTab && currentTab.url && currentTab.url.includes("bilibili.com");

      if (isBilibili) {
        try {
          const response = await chrome.tabs.sendMessage(currentTab.id, {
            action: "getBilibiliUser",
            target: "content",
          });
          if (response && response.isLoggedIn && response.uid) {
            payload = {
              username: response.username || "guest",
              uid: response.uid,
              level: response.level || 0,
              vipType: response.vipType || 0,
              fromLiveBili: true,
            };
            await adskipStorage.saveUserUID(response.uid);
            await adskipStorage.saveUserUsername(response.username);
            return payload;
          }
        } catch (_contentErr) {
          try {
            const biliUser = await chrome.runtime.sendMessage({
              action: "getBilibiliUser",
              target: "background",
            });
            if (biliUser && biliUser.uid) {
              payload = {
                username: biliUser.username || "guest",
                uid: biliUser.uid,
                level: biliUser.level || 0,
                vipType: biliUser.vipType || 0,
                fromLiveBili: true,
              };
              await adskipStorage.saveUserUID(biliUser.uid);
              await adskipStorage.saveUserUsername(biliUser.username);
              return payload;
            }
          } catch (_bgErr) {
            // 忽略后台拉取异常，继续回退本地缓存
          }
        }
      }

      const storedUid = await adskipStorage.getUserUID();
      const storedUsername = await adskipStorage.getUserUsername();
      if (storedUid) payload.uid = storedUid;
      if (storedUsername) payload.username = storedUsername;
    } catch (_err) {
      // 忽略异常，返回默认占位
    }
    return payload;
  }
  // endregion

  // region 绑定面板
  function bindPairingControls(container, options = {}) {
    const genBtn = container.querySelector('[data-role="gen-bind-code"]');
    const pairToggleBtn = container.querySelector('[data-role="open-pair-panel"]');
    const genPanel = container.querySelector('[data-role="gen-code-panel"]');
    const pairPanel = container.querySelector('[data-role="pair-code-panel"]');
    const statusEl = container.querySelector('[data-role="account-inline-status"]');

    function setInlineStatus(message, type) {
      if (!statusEl) return;
      if (!message) {
        statusEl.style.display = "none";
        statusEl.textContent = "";
        statusEl.className = "indew-inline-status";
        return;
      }
      statusEl.style.display = "block";
      statusEl.textContent = message;
      statusEl.className = `indew-inline-status ${type ? `is-${type}` : ""}`;
    }

    if (genBtn && genPanel) {
      genBtn.addEventListener("click", async function () {
        if (pairPanel) pairPanel.style.display = "none";
        genBtn.disabled = true;
        setInlineStatus("正在生成绑定码…", "loading");
        try {
          const issued = await adskipStorage.issuePairingCode();
          const code = String(issued.pairing_code || "");
          genPanel.style.display = "block";
          genPanel.innerHTML = `
            <div class="indew-code-row">
              <code class="indew-code-mono" data-role="issued-code">${escapeHtml(code)}</code>
              <button type="button" class="indew-mini-btn" data-role="copy-issued-code">复制</button>
            </div>
            <p class="indew-panel-tip">5 分钟内有效，可在另一台设备或网页端粘贴「连接已有账号」。</p>
          `;
          const copyBtn = genPanel.querySelector('[data-role="copy-issued-code"]');
          if (copyBtn) {
            copyBtn.addEventListener("click", async function () {
              const ok = await copyText(code);
              setInlineStatus(
                ok ? "绑定码已复制到剪贴板" : "请手动选中绑定码复制",
                ok ? "success" : "error",
              );
            });
          }
          setInlineStatus("", "");
        } catch (err) {
          setInlineStatus(
            toFriendlyErrorMessage(err, "生成绑定码失败，请稍后重试"),
            "error",
          );
        } finally {
          genBtn.disabled = false;
        }
      });
    }

    if (pairToggleBtn && pairPanel) {
      pairToggleBtn.addEventListener("click", function () {
        if (genPanel) genPanel.style.display = "none";
        const willOpen = pairPanel.style.display === "none" || !pairPanel.style.display;
        pairPanel.style.display = willOpen ? "block" : "none";
        setInlineStatus("", "");
        if (willOpen) {
          const input = pairPanel.querySelector('[data-role="pair-code-input"]');
          if (input) input.focus();
        }
      });

      const submitBtn = pairPanel.querySelector('[data-role="submit-pair-code"]');
      const inputEl = pairPanel.querySelector('[data-role="pair-code-input"]');
      if (submitBtn && inputEl) {
        submitBtn.addEventListener("click", async function () {
          const code = inputEl.value.trim();
          if (!code) {
            setInlineStatus("请输入 5 分钟内有效的绑定码", "error");
            inputEl.focus();
            return;
          }
          submitBtn.disabled = true;
          setInlineStatus("正在连接账号…", "loading");
          try {
            const result = await adskipStorage.exchangePairingCode(code);
            inputEl.value = "";
            setInlineStatus(
              isBiliUid(result.uid)
                ? `已连接账号（UID ${result.uid}）`
                : "已连接账号",
              "success",
            );
            setTimeout(function () {
              loadAccountDashboard();
            }, 600);
          } catch (err) {
            setInlineStatus(
              toFriendlyErrorMessage(err, "绑定码无效或已过期，请重新生成"),
              "error",
            );
          } finally {
            submitBtn.disabled = false;
          }
        });

        inputEl.addEventListener("keypress", function (event) {
          if (event.key === "Enter") {
            submitBtn.click();
          }
        });
      }

      if (options.openPairPanelByDefault) {
        pairPanel.style.display = "block";
      }
    }
  }
  // endregion

  // region 账号台渲染
  function renderRestrictedCard(message = "", uid = "") {
    if (!userStatsArea) return;
    const cleanUid = String(uid || "").trim();
    const uidLabel = cleanUid
      ? isBiliUid(cleanUid)
        ? `UID ${cleanUid}`
        : cleanUid
      : "";
    const accountLineHtml = uidLabel
      ? `<p class="indew-panel-tip" style="margin: 4px 0 2px; font-weight: 600;">当前账号：${escapeHtml(uidLabel)}</p>`
      : "";
    const cardState = window.adskipStateMachine.resolvePopupSessionCard(
      window.adskipStateMachine.SESSION_STATE.RESTRICTED,
      { message },
    );
    userStatsArea.innerHTML = `
      <div class="indew-session-card is-restricted indew-popup-session-card">
        <img class="indew-session-illus" src="../assets/stationery/illus_account_restricted.webp" alt="" />
        <div class="indew-session-title">${escapeHtml(cardState.title)}</div>
        ${accountLineHtml}
        <p class="indew-panel-tip indew-session-desc">
          ${escapeHtml(cardState.desc)}
        </p>
        <button type="button" class="indew-popup-primary-btn indew-btn-full" data-role="contact-author-restricted">
          ${escapeHtml(cardState.primaryLabel)}
        </button>
        <button type="button" class="indew-popup-secondary-btn indew-btn-full" data-role="switch-account-restricted">
          ${escapeHtml(cardState.secondaryLabel)}
        </button>
        <div class="indew-inline-status" data-role="account-inline-status" style="display: none;"></div>
      </div>
    `;

    const contactBtn = userStatsArea.querySelector(
      '[data-role="contact-author-restricted"]',
    );
    if (contactBtn) {
      contactBtn.addEventListener("click", function () {
        chrome.tabs.create({ url: "https://space.bilibili.com/82205" });
      });
    }

    const switchBtn = userStatsArea.querySelector(
      '[data-role="switch-account-restricted"]',
    );
    if (switchBtn) {
      switchBtn.addEventListener("click", async function () {
        switchBtn.disabled = true;
        try {
          await adskipStorage.clearSessionToken({ markManualLogout: true });
          const activeUrl = await getActiveTabUrl();
          const returnUrl = extractBiliReturnUrl(activeUrl);
          const targetUrl = await adskipStorage.buildWebPageUrl("login", {
            withBindCode: false,
            returnUrl,
          });
          chrome.tabs.create({ url: targetUrl });
          renderUnauthorizedCard({ isManualLogout: true });
        } catch (err) {
          const statusEl = userStatsArea.querySelector(
            '[data-role="account-inline-status"]',
          );
          if (statusEl) {
            statusEl.style.display = "block";
            statusEl.className = "indew-inline-status is-error";
            statusEl.textContent = toFriendlyErrorMessage(
              err,
              "暂时无法打开登录页，请稍后再试",
            );
          }
        } finally {
          switchBtn.disabled = false;
        }
      });
    }
    if (legacyGiftBanner) legacyGiftBanner.style.display = "none";
  }

  function renderUnauthorizedCard(options = {}) {
    if (!userStatsArea) return;
    const isManualLogout = Boolean(options.isManualLogout);
    const cardState = window.adskipStateMachine.resolvePopupSessionCard(
      isManualLogout ? "manual_logout" : "expired",
    );

    userStatsArea.innerHTML = `
      <div class="indew-session-card ${isManualLogout ? "is-logout" : "is-expired"} indew-popup-session-card">
        <img class="indew-session-illus" src="../assets/stationery/illus_session_disconnected.webp" alt="" />
        <div class="indew-session-title">${escapeHtml(cardState.title)}</div>
        <p class="indew-panel-tip indew-session-desc">
          ${escapeHtml(cardState.desc)}
        </p>
        <button type="button" class="indew-popup-primary-btn indew-btn-full" data-role="login-after-logout">
          ${escapeHtml(cardState.primaryLabel)}
        </button>
        <div class="indew-account-actions indew-btn-full">
          <button type="button" class="indew-popup-secondary-btn${cardState.showGuestRestart ? "" : " indew-btn-full"}" data-role="open-pair-panel">${escapeHtml(cardState.secondaryLabel)}</button>
          ${
            cardState.showGuestRestart
              ? `<button type="button" class="indew-popup-secondary-btn" data-role="restart-guest">${escapeHtml(cardState.guestRestartLabel)}</button>`
              : ""
          }
        </div>
        <div class="indew-inline-panel indew-btn-full" data-role="pair-code-panel" style="display: none;">
          <div class="indew-code-row">
            <input type="text" class="indew-code-input" data-role="pair-code-input" placeholder="粘贴绑定码" />
            <button type="button" class="indew-mini-btn is-primary" data-role="submit-pair-code">确认连接</button>
          </div>
        </div>
        <div class="indew-inline-status" data-role="account-inline-status" style="display: none;"></div>
      </div>
    `;
    bindPairingControls(userStatsArea, { openPairPanelByDefault: false });

    const loginAfterBtn = userStatsArea.querySelector(
      '[data-role="login-after-logout"]',
    );
    if (loginAfterBtn) {
      loginAfterBtn.addEventListener("click", async function () {
        loginAfterBtn.disabled = true;
        try {
          const activeUrl = await getActiveTabUrl();
          const returnUrl = extractBiliReturnUrl(activeUrl);
          const targetUrl = await adskipStorage.buildWebPageUrl("login", {
            withBindCode: false,
            returnUrl,
          });
          chrome.tabs.create({ url: targetUrl });
        } catch (err) {
          const statusEl = userStatsArea.querySelector(
            '[data-role="account-inline-status"]',
          );
          if (statusEl) {
            statusEl.style.display = "block";
            statusEl.className = "indew-inline-status is-error";
            statusEl.textContent = toFriendlyErrorMessage(
              err,
              "暂时无法打开登录页，请稍后再试",
            );
          }
        } finally {
          loginAfterBtn.disabled = false;
        }
      });
    }

    const restartBtn = userStatsArea.querySelector('[data-role="restart-guest"]');
    if (restartBtn) {
      restartBtn.addEventListener("click", async function () {
        restartBtn.disabled = true;
        try {
          await adskipStorage.ensureSessionToken({
            forceRefresh: true,
            allowExitManualLogout: true,
          });
          await loadAccountDashboard();
        } catch (err) {
          const statusEl = userStatsArea.querySelector(
            '[data-role="account-inline-status"]',
          );
          if (statusEl) {
            statusEl.style.display = "block";
            statusEl.className = "indew-inline-status is-error";
            statusEl.textContent = toFriendlyErrorMessage(
              err,
              "暂时无法初始化账号，请稍后再试",
            );
          }
        } finally {
          restartBtn.disabled = false;
        }
      });
    }
    if (legacyGiftBanner) legacyGiftBanner.style.display = "none";
  }

  function renderDewAccountCard(dewStatus, achievements) {
    if (!userStatsArea) return;
    const uid = String(dewStatus.uid || "").trim();
    const biliUidFlag = isBiliUid(uid);
    if (uid && !biliUidFlag && typeof adskipUtils !== "undefined" && adskipUtils.logDebug) {
      adskipUtils.logDebug("[未晞手书] 当前会话账号:", uid);
    }
    const hasLogto = Boolean(dewStatus.has_login_identity);
    const logtoName =
      (dewStatus.login_identity &&
        String(dewStatus.login_identity.display_name || "").trim()) ||
      "";
    const loginIncentive =
      dewStatus.login_incentive && typeof dewStatus.login_incentive === "object"
        ? dewStatus.login_incentive
        : null;
    const incentiveHeadline =
      loginIncentive && loginIncentive.headline
        ? String(loginIncentive.headline).trim()
        : "";
    const welcomeBonus =
      dewStatus.welcome_bonus && typeof dewStatus.welcome_bonus === "object"
        ? dewStatus.welcome_bonus
        : null;
    const incentiveHtml = incentiveHeadline
      ? `<p class="indew-panel-tip" style="margin: 6px 2px 0; text-align: center;">${escapeHtml(incentiveHeadline)}</p>`
      : "";

    const rawLogtoAvatar =
      (dewStatus.login_identity &&
        String(dewStatus.login_identity.avatar_url || "").trim()) ||
      "";
    const safeAvatarUrl = /^https:\/\//i.test(rawLogtoAvatar)
      ? rawLogtoAvatar
      : "";
    const avatarHtml = safeAvatarUrl
      ? `<img class="indew-popup-avatar" src="${escapeHtml(safeAvatarUrl)}" alt="" referrerpolicy="no-referrer" />`
      : "";
    const displayName =
      dewStatus.bili_username ||
      logtoName ||
      (biliUidFlag ? `UID ${uid}` : hasLogto ? "已登录用户" : "未晞用户");
    const uidHtml = biliUidFlag
      ? `<span class="indew-popup-update-time">UID ${escapeHtml(uid)}</span>`
      : hasLogto
        ? '<span class="indew-popup-update-time">已登录 · 已有笔记直看</span>'
        : "";
    const totalBalance = Number(dewStatus.total_balance || 0);
    const dailyRemaining = Number(dewStatus.daily_remaining || 0);
    const dailyLimit = Number(dewStatus.daily_limit || 0);
    const hasFreeSkip = Boolean(dewStatus.has_ad_skip_free);
    const freeSkipUsed = Number(dewStatus.free_ad_skip_used || 0);
    const freeSkipLimit = Number(dewStatus.free_ad_skip_daily_limit || 50);
    const freeSkipUntil = formatDateOnly(dewStatus.ad_skip_free_until);

    const skippedMinutes = achievements
      ? Number(achievements.total_ad_minutes_skipped || 0)
      : 0;
    const activeDays = achievements ? Number(achievements.active_days_30d || 0) : 0;
    const badges =
      achievements && Array.isArray(achievements.unlocked_badges)
        ? achievements.unlocked_badges
        : [];
    const badgeDefs = [
      {
        key: "founder_note_keeper",
        icon: "badge_founder",
        label: "创世手书人",
        desc: "感谢早期一路相伴，老友专属纪念印记",
        lockedHint: "老用户凭码领礼点亮",
      },
      {
        key: "regular_reader_30d",
        icon: "badge_regular",
        label: "手书常客",
        desc: "近 30 天持续阅读手书笔记的常驻读者",
        lockedHint: "近 30 天活跃达标点亮",
      },
      {
        key: "ads_skip_180m",
        icon: "badge_ad_hunter",
        label: "避坑达人",
        desc: "累计自动跳过广告满 180 分钟",
        lockedHint: "累计跳过广告满 180 分钟点亮",
      },
    ];

    const unlockedCount = badgeDefs.filter((item) =>
      badges.includes(item.key),
    ).length;
    const defaultBadge =
      badgeDefs.find((item) => badges.includes(item.key)) || badgeDefs[0];
    const defaultBadgeUnlocked = badges.includes(defaultBadge.key);

    const badgeShelfHtml = `
      <div class="indew-badge-shelf" data-role="badge-shelf">
        <button type="button" class="indew-badge-shelf-head" data-role="toggle-badge-shelf" aria-expanded="false">
          <div class="indew-badge-shelf-top">
            <span class="indew-badge-shelf-title">手书印记 (${unlockedCount}/${badgeDefs.length})</span>
            <span class="indew-badge-shelf-meta" data-role="badge-shelf-meta">已点亮 ${unlockedCount} 枚 ▾</span>
          </div>
          <div class="indew-badge-mini-strip">
            ${badgeDefs
              .map((item) => {
                const unlocked = badges.includes(item.key);
                return `<span class="indew-badge-mini-icon${unlocked ? "" : " is-locked"}" title="${escapeHtml(item.label)}">${IconManager.render(item.icon, "xs")}</span>`;
              })
              .join("")}
          </div>
        </button>
        <div class="indew-badge-shelf-body" data-role="badge-shelf-body" hidden>
          <div class="indew-badge-grid">
            ${badgeDefs
              .map((item) => {
                const unlocked = badges.includes(item.key);
                const selected = item.key === defaultBadge.key;
                return `
                  <button
                    type="button"
                    class="indew-badge-tile${unlocked ? "" : " is-locked"}${selected ? " is-selected" : ""}"
                    data-badge-key="${escapeHtml(item.key)}"
                  >
                    <span class="indew-badge-tile-box">${IconManager.render(item.icon, "md")}</span>
                    <span class="indew-badge-tile-name">${escapeHtml(item.label)}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
          <div class="indew-badge-detail" data-role="badge-detail">
            <div class="indew-badge-detail-head">
              <span class="indew-badge-detail-name" data-role="badge-detail-name">${escapeHtml(defaultBadge.label)}</span>
              <span class="indew-pill ${defaultBadgeUnlocked ? "is-ok" : "is-subtle"}" data-role="badge-detail-status">${defaultBadgeUnlocked ? "已点亮" : "待解锁"}</span>
            </div>
            <p class="indew-badge-detail-desc" data-role="badge-detail-desc">${escapeHtml(defaultBadgeUnlocked ? defaultBadge.desc : defaultBadge.lockedHint)}</p>
          </div>
        </div>
      </div>
    `;

    userStatsArea.innerHTML = `
      <div class="indew-popup-card-head">
        <div class="indew-popup-user-row">
          ${avatarHtml}
          <span title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
        </div>
        ${uidHtml}
      </div>

      <div class="indew-dew-grid">
        <div class="indew-dew-cell">
          <span class="indew-dew-label">晨露余额</span>
          <strong class="indew-dew-value is-accent">${totalBalance}</strong>
          <span class="indew-dew-sub">永不过期</span>
        </div>
        <div class="indew-dew-cell">
          <span class="indew-dew-label">今日免费</span>
          <strong class="indew-dew-value">${dailyRemaining}<span class="indew-dew-denom"> / ${dailyLimit}</span></strong>
          <span class="indew-dew-sub">每日 0 点重置</span>
        </div>
        <div class="indew-dew-cell">
          <span class="indew-dew-label">畅享权益</span>
          <strong class="indew-dew-value is-text">${hasFreeSkip ? `至 ${escapeHtml(freeSkipUntil)}` : "未开通"}</strong>
          <span class="indew-dew-sub">${hasFreeSkip ? `今日 ${freeSkipUsed}/${freeSkipLimit}` : "购套餐附赠"}</span>
        </div>
      </div>

      <button type="button" class="indew-popup-primary-btn indew-btn-full" data-role="open-pay-page">
        晨露补给
      </button>
      ${
        hasLogto
          ? ""
          : `<button type="button" class="indew-popup-secondary-btn indew-btn-full" data-role="open-logto-login" style="margin-top: 6px;">登录 / 同步账号（直看已有笔记）</button>`
      }
      ${incentiveHtml}

      <div class="indew-popup-hero-stat">
        <div class="indew-popup-hero-label">累计为你省下广告时间</div>
        <div class="indew-popup-hero-time">${formatSkippedMinutesHtml(skippedMinutes)}</div>
        <div class="indew-popup-hero-sub">近 30 天活跃 ${activeDays} 天</div>
      </div>

      ${badgeShelfHtml}

      <div class="indew-inline-status" data-role="account-inline-status" style="display: none;"></div>

      <div class="indew-manage-account-wrap">
        <button type="button" class="indew-manage-account-link" data-role="manage-account-devices">
          ${IconManager.render("account_device", "xs indew-icon-inline")}
          <span>管理账号与设备 →</span>
        </button>
      </div>
    `;

    const avatarImg = userStatsArea.querySelector(".indew-popup-avatar");
    if (avatarImg) {
      avatarImg.addEventListener("error", function () {
        avatarImg.remove();
      });
    }

    const payBtn = userStatsArea.querySelector('[data-role="open-pay-page"]');
    if (payBtn) {
      payBtn.addEventListener("click", async function () {
        payBtn.disabled = true;
        try {
          const activeUrl = await getActiveTabUrl();
          const returnUrl = extractBiliReturnUrl(activeUrl);
          const targetUrl = await adskipStorage.buildWebPageUrl("pay", {
            withBindCode: true,
            returnUrl,
          });
          chrome.tabs.create({ url: targetUrl });
        } catch (err) {
          const statusEl = userStatsArea.querySelector(
            '[data-role="account-inline-status"]',
          );
          if (statusEl) {
            statusEl.style.display = "block";
            statusEl.className = "indew-inline-status is-error";
            statusEl.textContent = toFriendlyErrorMessage(
              err,
              "暂时无法打开补给页，请稍后再试",
            );
          }
        } finally {
          payBtn.disabled = false;
        }
      });
    }

    const loginBtn = userStatsArea.querySelector('[data-role="open-logto-login"]');
    if (loginBtn) {
      loginBtn.addEventListener("click", async function () {
        loginBtn.disabled = true;
        try {
          const activeUrl = await getActiveTabUrl();
          const returnUrl = extractBiliReturnUrl(activeUrl);
          const targetUrl = await adskipStorage.buildWebPageUrl("login", {
            withBindCode: true,
            returnUrl,
          });
          chrome.tabs.create({ url: targetUrl });
        } catch (err) {
          const statusEl = userStatsArea.querySelector(
            '[data-role="account-inline-status"]',
          );
          if (statusEl) {
            statusEl.style.display = "block";
            statusEl.className = "indew-inline-status is-error";
            statusEl.textContent = toFriendlyErrorMessage(
              err,
              "暂时无法打开登录页，请稍后再试",
            );
          }
        } finally {
          loginBtn.disabled = false;
        }
      });
    }

    const badgeToggleBtn = userStatsArea.querySelector(
      '[data-role="toggle-badge-shelf"]',
    );
    const badgeShelfBody = userStatsArea.querySelector(
      '[data-role="badge-shelf-body"]',
    );
    const badgeShelfMeta = userStatsArea.querySelector(
      '[data-role="badge-shelf-meta"]',
    );
    if (badgeToggleBtn && badgeShelfBody) {
      badgeToggleBtn.addEventListener("click", function () {
        const willExpand = badgeShelfBody.hidden;
        badgeShelfBody.hidden = !willExpand;
        badgeToggleBtn.setAttribute(
          "aria-expanded",
          willExpand ? "true" : "false",
        );
        if (badgeShelfMeta) {
          badgeShelfMeta.textContent = willExpand
            ? "收起 ▴"
            : `已点亮 ${unlockedCount} 枚 ▾`;
        }
      });
    }

    const badgeTiles = userStatsArea.querySelectorAll(".indew-badge-tile");
    const detailNameEl = userStatsArea.querySelector(
      '[data-role="badge-detail-name"]',
    );
    const detailStatusEl = userStatsArea.querySelector(
      '[data-role="badge-detail-status"]',
    );
    const detailDescEl = userStatsArea.querySelector(
      '[data-role="badge-detail-desc"]',
    );
    badgeTiles.forEach(function (tile) {
      tile.addEventListener("click", function () {
        const key = tile.getAttribute("data-badge-key");
        const def = badgeDefs.find((item) => item.key === key);
        if (!def) return;
        const isUnlocked = badges.includes(def.key);
        badgeTiles.forEach((btn) =>
          btn.classList.toggle("is-selected", btn === tile),
        );
        if (detailNameEl) detailNameEl.textContent = def.label;
        if (detailStatusEl) {
          detailStatusEl.className = `indew-pill ${isUnlocked ? "is-ok" : "is-subtle"}`;
          detailStatusEl.textContent = isUnlocked ? "已点亮" : "待解锁";
        }
        if (detailDescEl) {
          detailDescEl.textContent = isUnlocked ? def.desc : def.lockedHint;
        }
      });
    });

    const manageAccountBtn = userStatsArea.querySelector(
      '[data-role="manage-account-devices"]',
    );
    if (manageAccountBtn) {
      manageAccountBtn.addEventListener("click", function () {
        chrome.tabs.create({
          url: chrome.runtime.getURL("pages/options.html#account"),
        });
      });
    }

    renderLegacyGiftBanner(achievements);
  }

  function renderLegacyGiftBanner(achievements) {
    if (!legacyGiftBanner) return;
    const badges =
      achievements && Array.isArray(achievements.unlocked_badges)
        ? achievements.unlocked_badges
        : [];
    if (badges.includes("founder_note_keeper")) {
      legacyGiftBanner.style.display = "none";
      legacyGiftBanner.innerHTML = "";
      return;
    }
    legacyGiftBanner.style.display = "block";
    legacyGiftBanner.innerHTML = `
      <div class="indew-gift-banner">
        <div class="indew-gift-banner-text">
          ${IconManager.render("achievement_gift", "sm indew-icon-inline")}
          <span>老用户专享 · 凭码领 <strong>300 晨露</strong></span>
        </div>
        <button type="button" class="indew-gift-banner-btn" data-role="open-gift-page">老友领礼</button>
      </div>
    `;
    const giftBtn = legacyGiftBanner.querySelector('[data-role="open-gift-page"]');
    if (giftBtn) {
      giftBtn.addEventListener("click", async function () {
        giftBtn.disabled = true;
        try {
          const activeUrl = await getActiveTabUrl();
          const returnUrl = extractBiliReturnUrl(activeUrl);
          const targetUrl = await adskipStorage.buildWebPageUrl("gift", {
            withBindCode: true,
            returnUrl,
          });
          chrome.tabs.create({ url: targetUrl });
        } finally {
          giftBtn.disabled = false;
        }
      });
    }
  }

  function renderErrorCard(message) {
    if (!userStatsArea) return;
    userStatsArea.innerHTML = `
      <div class="indew-popup-card-head">
        <div class="indew-popup-user-row">
          <span>暂时无法读取账户信息</span>
        </div>
      </div>
      <p class="indew-panel-tip" style="margin: 6px 0 10px; color: #9e2d2d;">${escapeHtml(message || "请检查网络或服务器设置后重试")}</p>
      <div class="indew-account-actions">
        <button type="button" class="indew-popup-secondary-btn" data-role="retry-dashboard">重新加载</button>
        <button type="button" class="indew-popup-secondary-btn" data-role="open-pair-panel">连接已有账号</button>
      </div>
      <div class="indew-inline-panel" data-role="pair-code-panel" style="display: none;">
        <div class="indew-code-row">
          <input type="text" class="indew-code-input" data-role="pair-code-input" placeholder="粘贴绑定码" />
          <button type="button" class="indew-mini-btn is-primary" data-role="submit-pair-code">确认连接</button>
        </div>
      </div>
      <div class="indew-inline-status" data-role="account-inline-status" style="display: none;"></div>
    `;
    const retryBtn = userStatsArea.querySelector('[data-role="retry-dashboard"]');
    if (retryBtn) {
      retryBtn.addEventListener("click", function () {
        loadAccountDashboard();
      });
    }
    bindPairingControls(userStatsArea);
  }

  async function loadAccountDashboard() {
    if (!userStatsArea) return;
    userStatsArea.innerHTML = `<p class="indew-panel-tip" style="margin: 8px 2px;">正在读取晨露账户…</p>`;

    try {
      const sessionInfo = await adskipStorage.getSessionInfo();
      if (!sessionInfo.sessionToken) {
        const sessStatus = await adskipStorage.getSessionStatus();
        if (sessStatus.status === "restricted") {
          renderRestrictedCard(sessStatus.message, sessionInfo.uid || "");
          return;
        }
        const isManualLogout = await adskipStorage.isManualLogoutActive();
        if (isManualLogout) {
          // 用户主动退出后重开 Popup 严禁自动新建游客号刷免费额度
          renderUnauthorizedCard({ isManualLogout: true });
          return;
        }
        await adskipStorage.ensureSessionToken();
      }

      // 仅在 B 站页面实时获取到登录态时静默同步等级与大会员，避免回退缓存时用 0 覆写后端
      getUserPayload().then(function (payload) {
        if (payload && payload.fromLiveBili && payload.uid) {
          adskipStorage.syncUserProfileToServer(payload);
        }
      });

      const [dewRes, achRes] = await Promise.all([
        adskipStorage.fetchDewStatus(),
        adskipStorage.fetchUserAchievements(),
      ]);

      if (dewRes.restricted || achRes.restricted) {
        renderRestrictedCard(
          dewRes.error || achRes.error,
          sessionInfo.uid || "",
        );
        return;
      }

      if (dewRes.unauthorized || achRes.unauthorized) {
        renderUnauthorizedCard();
        return;
      }

      if (!dewRes.ok || !dewRes.data || !dewRes.data.dew_status) {
        renderErrorCard(
          toFriendlyErrorMessage(dewRes.error, "暂时连不上服务器，请稍后再试"),
        );
        return;
      }

      renderDewAccountCard(
        dewRes.data.dew_status,
        achRes.ok ? achRes.data : null,
      );
    } catch (err) {
      renderErrorCard(
        toFriendlyErrorMessage(err, "暂时连不上服务器，请稍后再试"),
      );
    }
  }
  // endregion

  // 启动加载
  loadAccountDashboard();

  // 挂载独立分享海报模块（sharePoster.js）
  if (
    window.IndewSharePoster &&
    typeof window.IndewSharePoster.mount === "function"
  ) {
    window.IndewSharePoster.mount({
      shareButton,
      shareStatus,
      getUserPayload,
    });
  }
});
