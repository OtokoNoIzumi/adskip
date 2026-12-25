/**
 * optionsAccount.js - 未晞手书 Options「账号与设备」Tab 逻辑模块
 * 职责：承接从 Popup 下沉的低频账号管理能力（发码/绑定/退出/管理 10 台设备），
 *       并在受限/失效/退出态统一复用 stateMachine.resolvePopupSessionCard 与 .indew-session-card。
 */
(function (globalScope) {
  "use strict";

  let storageListenerBound = false;
  let loadSeq = 0;
  let isInternalFetching = false;
  let lastRenderedSessionState = "";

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

  function formatDateTime(iso) {
    if (!iso) return "未知时间";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso).slice(0, 16);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function isBiliUid(uid) {
    return /^\d+$/.test(String(uid || "").trim());
  }

  function toFriendlyErrorMessage(err, fallback) {
    console.warn("[未晞手书] 设置页账号操作异常:", err);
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

  function setInlineStatus(container, message, type) {
    const statusEl = container.querySelector('[data-role="opt-account-status"]');
    if (!statusEl) return;
    if (!message) {
      statusEl.hidden = true;
      statusEl.textContent = "";
      statusEl.className = "indew-opt-status";
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = message;
    statusEl.className = `indew-opt-status ${type ? `is-${type}` : ""}`;
  }

  function bindPairingControls(container) {
    const genBtn = container.querySelector('[data-role="opt-gen-code"]');
    const genResult = container.querySelector('[data-role="opt-gen-code-result"]');
    const pairInput = container.querySelector('[data-role="opt-pair-input"]');
    const pairSubmitBtn = container.querySelector('[data-role="opt-pair-submit"]');

    if (genBtn && genResult) {
      genBtn.addEventListener("click", async function () {
        genBtn.disabled = true;
        genBtn.setAttribute("aria-busy", "true");
        setInlineStatus(container, "正在生成绑定码…", "loading");
        try {
          const issued = await adskipStorage.issuePairingCode();
          const code = String(issued.pairing_code || "");
          genResult.hidden = false;
          genResult.innerHTML = `
            <div class="indew-opt-code-row">
              <code class="indew-opt-code-mono">${escapeHtml(code)}</code>
              <button type="button" class="indew-btn indew-btn--sm indew-btn--secondary" data-role="opt-copy-code">
                <span class="indew-btn__label">复制</span>
              </button>
            </div>
            <p class="indew-opt-hint">5 分钟内有效，可在另一台设备或网页端粘贴完成连接。</p>
          `;
          const copyBtn = genResult.querySelector('[data-role="opt-copy-code"]');
          if (copyBtn) {
            copyBtn.addEventListener("click", async function () {
              const ok = await copyText(code);
              setInlineStatus(
                container,
                ok ? "绑定码已复制到剪贴板" : "请手动选中绑定码复制",
                ok ? "success" : "error",
              );
            });
          }
          setInlineStatus(container, "", "");
        } catch (err) {
          setInlineStatus(
            container,
            toFriendlyErrorMessage(err, "生成绑定码失败，请稍后重试"),
            "error",
          );
        } finally {
          genBtn.disabled = false;
          genBtn.removeAttribute("aria-busy");
        }
      });
    }

    if (pairInput && pairSubmitBtn) {
      const submitPair = async function () {
        const code = pairInput.value.trim();
        if (!code) {
          setInlineStatus(container, "请输入 5 分钟内有效的绑定码", "error");
          pairInput.focus();
          return;
        }
        pairSubmitBtn.disabled = true;
        pairSubmitBtn.setAttribute("aria-busy", "true");
        setInlineStatus(container, "正在连接账号…", "loading");
        try {
          const result = await adskipStorage.exchangePairingCode(code);
          pairInput.value = "";
          setInlineStatus(
            container,
            isBiliUid(result.uid)
              ? `已连接账号（UID ${result.uid}）`
              : "已连接账号",
            "success",
          );
          setTimeout(function () {
            loadAccountTab();
          }, 500);
        } catch (err) {
          setInlineStatus(
            container,
            toFriendlyErrorMessage(err, "绑定码无效或已过期，请重新生成"),
            "error",
          );
        } finally {
          pairSubmitBtn.disabled = false;
          pairSubmitBtn.removeAttribute("aria-busy");
        }
      };

      pairSubmitBtn.addEventListener("click", submitPair);
      pairInput.addEventListener("keypress", function (event) {
        if (event.key === "Enter") {
          submitPair();
        }
      });
    }
  }

  function renderSessionExceptionView(root, sessionState, options = {}) {
    lastRenderedSessionState = sessionState;
    const sm = globalScope.adskipStateMachine;
    const isRestricted = sessionState === sm.SESSION_STATE.RESTRICTED;
    const isManualLogout = sessionState === sm.SESSION_STATE.MANUAL_LOGOUT;
    const cardState = sm.resolvePopupSessionCard(sessionState, {
      message: options.message || "",
    });
    const cardModifier = isRestricted
      ? "is-restricted"
      : isManualLogout
        ? "is-logout"
        : "is-expired";
    const illusSrc = isRestricted
      ? "../assets/stationery/illus_account_restricted.webp"
      : "../assets/stationery/illus_session_disconnected.webp";
    const cleanUid = String(options.uid || "").trim();
    const uidLine =
      isRestricted && cleanUid
        ? `<p class="indew-opt-hint">当前账号：${escapeHtml(isBiliUid(cleanUid) ? `UID ${cleanUid}` : cleanUid)}</p>`
        : "";

    const actionHtml = isRestricted
      ? `
        <div class="indew-opt-actions is-center">
          <button type="button" class="indew-btn indew-btn--md indew-btn--primary" data-role="opt-contact-author">
            <span class="indew-btn__label">${escapeHtml(cardState.primaryLabel)}</span>
          </button>
          <button type="button" class="indew-btn indew-btn--md indew-btn--secondary" data-role="opt-switch-restricted">
            <span class="indew-btn__label">${escapeHtml(cardState.secondaryLabel)}</span>
          </button>
        </div>
      `
      : `
        <div class="indew-opt-actions is-center">
          <button type="button" class="indew-btn indew-btn--md indew-btn--primary" data-role="opt-login-again">
            <span class="indew-btn__label">${escapeHtml(cardState.primaryLabel)}</span>
          </button>
          ${
            cardState.showGuestRestart
              ? `<button type="button" class="indew-btn indew-btn--md indew-btn--secondary" data-role="opt-restart-guest">
                  <span class="indew-btn__label">${escapeHtml(cardState.guestRestartLabel)}</span>
                </button>`
              : ""
          }
        </div>
        <div class="indew-opt-pair-card indew-opt-session-pair">
          <h3>${escapeHtml(cardState.secondaryLabel)}</h3>
          <div class="indew-opt-code-row">
            <input type="text" class="indew-input" data-role="opt-pair-input" placeholder="粘贴 5 分钟内有效的绑定码" />
            <button type="button" class="indew-btn indew-btn--sm indew-btn--primary" data-role="opt-pair-submit">
              <span class="indew-btn__label">确认连接</span>
            </button>
          </div>
        </div>
      `;

    root.innerHTML = `
      <div class="indew-session-card ${cardModifier} indew-opt-session-card">
        <img class="indew-opt-session-illus" src="${illusSrc}" alt="" />
        <h3 class="indew-opt-session-title">${escapeHtml(cardState.title)}</h3>
        ${uidLine}
        <p class="indew-opt-session-desc">${escapeHtml(cardState.desc)}</p>
        ${actionHtml}
        <div class="indew-opt-status" data-role="opt-account-status" hidden></div>
      </div>
    `;

    if (isRestricted) {
      const contactBtn = root.querySelector('[data-role="opt-contact-author"]');
      if (contactBtn) {
        contactBtn.addEventListener("click", function () {
          chrome.tabs.create({ url: "https://space.bilibili.com/82205" });
        });
      }
      const switchBtn = root.querySelector('[data-role="opt-switch-restricted"]');
      if (switchBtn) {
        switchBtn.addEventListener("click", async function () {
          switchBtn.disabled = true;
          try {
            await adskipStorage.clearSessionToken({ markManualLogout: true });
            const targetUrl = await adskipStorage.buildWebPageUrl("login", {
              withBindCode: false,
            });
            chrome.tabs.create({ url: targetUrl });
            renderSessionExceptionView(root, sm.SESSION_STATE.MANUAL_LOGOUT);
          } catch (err) {
            setInlineStatus(
              root,
              toFriendlyErrorMessage(err, "暂时无法打开登录页，请稍后再试"),
              "error",
            );
          } finally {
            switchBtn.disabled = false;
          }
        });
      }
      return;
    }

    const loginBtn = root.querySelector('[data-role="opt-login-again"]');
    if (loginBtn) {
      loginBtn.addEventListener("click", async function () {
        loginBtn.disabled = true;
        try {
          const targetUrl = await adskipStorage.buildWebPageUrl("login", {
            withBindCode: false,
          });
          chrome.tabs.create({ url: targetUrl });
        } catch (err) {
          setInlineStatus(
            root,
            toFriendlyErrorMessage(err, "暂时无法打开登录页，请稍后再试"),
            "error",
          );
        } finally {
          loginBtn.disabled = false;
        }
      });
    }

    const restartBtn = root.querySelector('[data-role="opt-restart-guest"]');
    if (restartBtn) {
      restartBtn.addEventListener("click", async function () {
        restartBtn.disabled = true;
        setInlineStatus(root, "正在初始化游客账号…", "loading");
        try {
          await adskipStorage.ensureSessionToken({
            forceRefresh: true,
            allowExitManualLogout: true,
          });
          await loadAccountTab();
        } catch (err) {
          setInlineStatus(
            root,
            toFriendlyErrorMessage(err, "暂时无法初始化账号，请稍后再试"),
            "error",
          );
        } finally {
          restartBtn.disabled = false;
        }
      });
    }

    bindPairingControls(root);
  }

  function renderActiveAccountView(root, dewStatus, sessionsData = null) {
    lastRenderedSessionState = globalScope.adskipStateMachine.SESSION_STATE.ACTIVE;
    const uid = String(dewStatus.uid || "").trim();
    const biliUidFlag = isBiliUid(uid);
    const hasLogto = Boolean(dewStatus.has_login_identity);
    const logtoName =
      (dewStatus.login_identity &&
        String(dewStatus.login_identity.display_name || "").trim()) ||
      "";
    const rawLogtoAvatar =
      (dewStatus.login_identity &&
        String(dewStatus.login_identity.avatar_url || "").trim()) ||
      "";
    const safeAvatarUrl = /^https:\/\//i.test(rawLogtoAvatar)
      ? rawLogtoAvatar
      : "";
    const avatarHtml = safeAvatarUrl
      ? `<img class="indew-opt-avatar" src="${escapeHtml(safeAvatarUrl)}" alt="" referrerpolicy="no-referrer" />`
      : `<span class="indew-opt-avatar-fallback">${IconManager.render("account_device", "md")}</span>`;
    const displayName =
      dewStatus.bili_username ||
      logtoName ||
      (biliUidFlag ? `UID ${uid}` : hasLogto ? "已登录用户" : "游客用户");
    const subIdentity = biliUidFlag
      ? `UID ${uid}`
      : hasLogto
        ? "已登录通行证 · 全站已有完整笔记免费直看"
        : "当前为游客设备 · 登录通行证可跨设备同步并免费直看已有笔记";

    const totalBalance = Number(dewStatus.total_balance || 0);
    const dailyRemaining = Number(dewStatus.daily_remaining || 0);
    const dailyLimit = Number(dewStatus.daily_limit || 0);
    const hasFreeSkip = Boolean(dewStatus.has_ad_skip_free);
    const freeSkipUsed = Number(dewStatus.free_ad_skip_used || 0);
    const freeSkipLimit = Number(dewStatus.free_ad_skip_daily_limit || 50);
    const freeSkipUntil = formatDateOnly(dewStatus.ad_skip_free_until);

    const sessionsList = Array.isArray(sessionsData?.sessions)
      ? sessionsData.sessions
      : [];
    const currentDeviceId = String(sessionsData?.current_device_id || "");

    const devicesRowsHtml = sessionsList.length
      ? sessionsList
          .map((dev) => {
            const devId = String(dev.device_id || "");
            const isCurrent = devId && devId === currentDeviceId;
            const title = String(dev.device_name || "活跃设备");
            const activeTime = formatDateTime(dev.last_used_at || dev.created_at);
            return `
              <div class="indew-opt-device-row" data-device-row="${escapeHtml(devId)}">
                <div class="indew-opt-device-main">
                  <div class="indew-opt-device-title">
                    <span>${escapeHtml(title)}</span>
                    ${isCurrent ? '<span class="indew-pill is-ok">当前设备</span>' : ""}
                  </div>
                  <div class="indew-opt-device-time">最近活跃：${escapeHtml(activeTime)}</div>
                </div>
                ${
                  isCurrent
                    ? ""
                    : `<div class="indew-opt-device-actions">
                        <button type="button" class="indew-btn indew-btn--sm indew-btn--ghost" data-role="opt-revoke-toggle" data-device-id="${escapeHtml(devId)}">
                          <span class="indew-btn__label">下线设备</span>
                        </button>
                      </div>
                      <div class="indew-opt-device-confirm" data-role="opt-revoke-confirm" data-device-id="${escapeHtml(devId)}" hidden>
                        <span>确认下线该设备？</span>
                        <button type="button" class="indew-btn indew-btn--sm indew-btn--ghost" data-role="opt-revoke-cancel">
                          <span class="indew-btn__label">取消</span>
                        </button>
                        <button type="button" class="indew-btn indew-btn--sm indew-btn--danger" data-role="opt-revoke-ok" data-device-id="${escapeHtml(devId)}">
                          <span class="indew-btn__label">确认下线</span>
                        </button>
                      </div>`
                }
              </div>
            `;
          })
          .join("")
      : `<p class="indew-opt-hint">暂无其他活跃设备。</p>`;

    root.innerHTML = `
      <div class="indew-opt-account-card">
        <div class="indew-opt-account-head">
          <div class="indew-opt-identity">
            ${avatarHtml}
            <div class="indew-opt-identity-text">
              <div class="indew-opt-display-name">${escapeHtml(displayName)}</div>
              <div class="indew-opt-sub-id">${escapeHtml(subIdentity)}</div>
            </div>
          </div>
          <div class="indew-opt-actions">
            <button type="button" class="indew-btn indew-btn--sm indew-btn--primary" data-role="opt-open-pay">
              <span class="indew-btn__label">晨露补给</span>
            </button>
            ${
              hasLogto
                ? ""
                : `<button type="button" class="indew-btn indew-btn--sm indew-btn--soft" data-role="opt-open-login">
                    <span class="indew-btn__label">登录 / 同步通行证</span>
                  </button>`
            }
          </div>
        </div>

        <div class="indew-opt-metrics">
          <div class="indew-opt-metric">
            <span class="indew-opt-metric-label">晨露余额</span>
            <strong class="indew-opt-metric-value is-accent">${totalBalance}</strong>
            <span class="indew-opt-metric-sub">永不过期</span>
          </div>
          <div class="indew-opt-metric">
            <span class="indew-opt-metric-label">今日免费</span>
            <strong class="indew-opt-metric-value">${dailyRemaining}<span class="indew-opt-metric-denom"> / ${dailyLimit}</span></strong>
            <span class="indew-opt-metric-sub">每日 0 点重置</span>
          </div>
          <div class="indew-opt-metric">
            <span class="indew-opt-metric-label">畅享权益</span>
            <strong class="indew-opt-metric-value is-text">${hasFreeSkip ? `至 ${escapeHtml(freeSkipUntil)}` : "未开通"}</strong>
            <span class="indew-opt-metric-sub">${hasFreeSkip ? `今日已用 ${freeSkipUsed}/${freeSkipLimit}` : "购套餐附赠"}</span>
          </div>
        </div>
      </div>

      <div class="indew-opt-pair-grid">
        <div class="indew-opt-pair-card">
          <h3>生成 5 分钟绑定码</h3>
          <p class="indew-opt-hint">在其他浏览器或网页端「连接已有账号」处粘贴，即可同步晨露与权益。</p>
          <button type="button" class="indew-btn indew-btn--sm indew-btn--secondary" data-role="opt-gen-code">
            <span class="indew-btn__label">生成绑定码</span>
          </button>
          <div class="indew-opt-gen-result" data-role="opt-gen-code-result" hidden></div>
        </div>

        <div class="indew-opt-pair-card">
          <h3>连接已有账号</h3>
          <p class="indew-opt-hint">输入另一台设备或网页端生成的 5 分钟绑定码，将当前扩展切换过去。</p>
          <div class="indew-opt-code-row">
            <input type="text" class="indew-input" data-role="opt-pair-input" placeholder="粘贴绑定码" />
            <button type="button" class="indew-btn indew-btn--sm indew-btn--primary" data-role="opt-pair-submit">
              <span class="indew-btn__label">确认连接</span>
            </button>
          </div>
        </div>
      </div>

      <div class="indew-opt-devices-card">
        <div class="indew-opt-devices-head">
          <div class="indew-opt-devices-meta">
            <h3>已登录设备（${sessionsList.length} / 10）</h3>
            <p class="indew-opt-hint">同一账号最多同时在线 10 台设备，超出后自动淘汰最久未用设备。</p>
          </div>
          ${
            sessionsList.length > 1
              ? `<button type="button" class="indew-btn indew-btn--sm indew-btn--danger-soft" data-role="opt-revoke-all-toggle">
                  <span class="indew-btn__label">下线全部设备</span>
                </button>`
              : ""
          }
        </div>
        <div class="indew-opt-inline-confirm" data-role="opt-revoke-all-confirm" hidden>
          <p class="indew-opt-confirm-text">确认下线当前账号下的全部设备（含本机）？下线后需重新登录或连接。</p>
          <div class="indew-opt-actions">
            <button type="button" class="indew-btn indew-btn--sm indew-btn--ghost" data-role="opt-revoke-all-cancel">
              <span class="indew-btn__label">取消</span>
            </button>
            <button type="button" class="indew-btn indew-btn--sm indew-btn--danger" data-role="opt-revoke-all-ok">
              <span class="indew-btn__label">确认全部下线</span>
            </button>
          </div>
        </div>
        <div class="indew-opt-device-list">
          ${devicesRowsHtml}
        </div>
      </div>

      <div class="indew-opt-status" data-role="opt-account-status" hidden></div>

      ${
        hasLogto
          ? `
        <div class="indew-opt-danger-zone">
          <div class="indew-opt-danger-meta">
            <h3>退出当前扩展设备</h3>
            <p class="indew-opt-hint">仅解除当前浏览器扩展的登录连接；原有晨露余额与权益均安全保存在云端，可随时重新登录找回。</p>
          </div>
          <button type="button" class="indew-btn indew-btn--sm indew-btn--danger-soft" data-role="opt-logout-btn">
            <span class="indew-btn__label">退出当前扩展设备</span>
          </button>
        </div>
        <div class="indew-opt-inline-confirm" data-role="opt-logout-confirm" hidden>
          <p class="indew-opt-confirm-text">确认退出当前扩展设备？退出后在重新登录前不会新建游客账号或自动消耗额度。</p>
          <div class="indew-opt-actions">
            <button type="button" class="indew-btn indew-btn--sm indew-btn--ghost" data-role="opt-cancel-logout">
              <span class="indew-btn__label">取消</span>
            </button>
            <button type="button" class="indew-btn indew-btn--sm indew-btn--danger" data-role="opt-confirm-logout">
              <span class="indew-btn__label">确认退出</span>
            </button>
          </div>
        </div>
      `
          : ""
      }
    `;

    const avatarImg = root.querySelector(".indew-opt-avatar");
    if (avatarImg) {
      avatarImg.addEventListener("error", function () {
        avatarImg.remove();
      });
    }

    const bindWebOpen = (selector, pageType, failMsg) => {
      const btn = root.querySelector(selector);
      if (!btn) return;
      btn.addEventListener("click", async function () {
        btn.disabled = true;
        try {
          const targetUrl = await adskipStorage.buildWebPageUrl(pageType, {
            withBindCode: true,
          });
          chrome.tabs.create({ url: targetUrl });
        } catch (err) {
          setInlineStatus(root, toFriendlyErrorMessage(err, failMsg), "error");
        } finally {
          btn.disabled = false;
        }
      });
    };

    bindWebOpen('[data-role="opt-open-pay"]', "pay", "暂时无法打开补给页，请稍后再试");
    bindWebOpen('[data-role="opt-open-login"]', "login", "暂时无法打开登录页，请稍后再试");

    // 绑定单台设备下线（原位二次确认）
    root.querySelectorAll('[data-role="opt-revoke-toggle"]').forEach((btn) => {
      btn.addEventListener("click", function () {
        const devId = btn.getAttribute("data-device-id");
        const row = btn.closest(".indew-opt-device-row");
        const confirmBox = row && row.querySelector('[data-role="opt-revoke-confirm"]');
        const actionsBox = row && row.querySelector(".indew-opt-device-actions");
        if (confirmBox && actionsBox && devId) {
          actionsBox.hidden = true;
          confirmBox.hidden = false;
        }
      });
    });

    root.querySelectorAll('[data-role="opt-revoke-cancel"]').forEach((btn) => {
      btn.addEventListener("click", function () {
        const row = btn.closest(".indew-opt-device-row");
        const confirmBox = row && row.querySelector('[data-role="opt-revoke-confirm"]');
        const actionsBox = row && row.querySelector(".indew-opt-device-actions");
        if (confirmBox && actionsBox) {
          confirmBox.hidden = true;
          actionsBox.hidden = false;
        }
      });
    });

    root.querySelectorAll('[data-role="opt-revoke-ok"]').forEach((btn) => {
      btn.addEventListener("click", async function () {
        const devId = btn.getAttribute("data-device-id");
        if (!devId) return;
        btn.disabled = true;
        btn.setAttribute("aria-busy", "true");
        try {
          const res = await adskipStorage.revokeAuthSession({
            deviceId: devId,
            revokeAll: false,
          });
          if (!res.ok) {
            setInlineStatus(root, res.error || "下线设备失败，请稍后重试", "error");
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
            return;
          }
          setInlineStatus(root, "该设备已下线", "success");
          await loadAccountTab();
        } catch (err) {
          btn.disabled = false;
          btn.removeAttribute("aria-busy");
          setInlineStatus(
            root,
            toFriendlyErrorMessage(err, "下线设备失败，请稍后重试"),
            "error",
          );
        }
      });
    });

    // 绑定下线全部设备（原位二次确认）
    const revokeAllToggle = root.querySelector('[data-role="opt-revoke-all-toggle"]');
    const revokeAllConfirm = root.querySelector('[data-role="opt-revoke-all-confirm"]');
    const revokeAllCancel = root.querySelector('[data-role="opt-revoke-all-cancel"]');
    const revokeAllOk = root.querySelector('[data-role="opt-revoke-all-ok"]');
    if (revokeAllToggle && revokeAllConfirm) {
      revokeAllToggle.addEventListener("click", function () {
        revokeAllConfirm.hidden = !revokeAllConfirm.hidden;
      });
    }
    if (revokeAllCancel && revokeAllConfirm) {
      revokeAllCancel.addEventListener("click", function () {
        revokeAllConfirm.hidden = true;
      });
    }
    if (revokeAllOk) {
      revokeAllOk.addEventListener("click", async function () {
        revokeAllOk.disabled = true;
        revokeAllOk.setAttribute("aria-busy", "true");
        try {
          const res = await adskipStorage.revokeAuthSession({ revokeAll: true });
          if (!res.ok) {
            revokeAllOk.disabled = false;
            revokeAllOk.removeAttribute("aria-busy");
            setInlineStatus(root, res.error || "下线全部设备失败，请稍后重试", "error");
            return;
          }
          renderSessionExceptionView(
            root,
            globalScope.adskipStateMachine.SESSION_STATE.MANUAL_LOGOUT,
          );
        } catch (err) {
          revokeAllOk.disabled = false;
          revokeAllOk.removeAttribute("aria-busy");
          setInlineStatus(
            root,
            toFriendlyErrorMessage(err, "下线全部设备失败，请稍后重试"),
            "error",
          );
        }
      });
    }

    const logoutBtn = root.querySelector('[data-role="opt-logout-btn"]');
    const logoutConfirm = root.querySelector('[data-role="opt-logout-confirm"]');
    const cancelLogoutBtn = root.querySelector('[data-role="opt-cancel-logout"]');
    const confirmLogoutBtn = root.querySelector('[data-role="opt-confirm-logout"]');
    if (logoutBtn && logoutConfirm) {
      logoutBtn.addEventListener("click", function () {
        logoutConfirm.hidden = !logoutConfirm.hidden;
      });
    }
    if (cancelLogoutBtn && logoutConfirm) {
      cancelLogoutBtn.addEventListener("click", function () {
        logoutConfirm.hidden = true;
      });
    }
    if (confirmLogoutBtn) {
      confirmLogoutBtn.addEventListener("click", async function () {
        confirmLogoutBtn.disabled = true;
        confirmLogoutBtn.setAttribute("aria-busy", "true");
        try {
          await adskipStorage.logoutCurrentSession();
          renderSessionExceptionView(
            root,
            globalScope.adskipStateMachine.SESSION_STATE.MANUAL_LOGOUT,
          );
        } catch (err) {
          confirmLogoutBtn.disabled = false;
          confirmLogoutBtn.removeAttribute("aria-busy");
          setInlineStatus(
            root,
            toFriendlyErrorMessage(err, "退出失败，请稍后重试"),
            "error",
          );
        }
      });
    }

    bindPairingControls(root);
  }

  function renderErrorView(root, message) {
    root.innerHTML = `
      <div class="indew-opt-account-card">
        <h3>暂时无法读取账号信息</h3>
        <p class="indew-opt-hint is-error">${escapeHtml(message || "请检查网络或服务器设置后重试")}</p>
        <div class="indew-opt-actions" style="margin-top: 10px;">
          <button type="button" class="indew-btn indew-btn--sm indew-btn--secondary" data-role="opt-retry">
            <span class="indew-btn__label">重新加载</span>
          </button>
        </div>
        <div class="indew-opt-pair-card" style="margin-top: 14px;">
          <h3>连接已有账号</h3>
          <div class="indew-opt-code-row">
            <input type="text" class="indew-input" data-role="opt-pair-input" placeholder="粘贴 5 分钟内有效的绑定码" />
            <button type="button" class="indew-btn indew-btn--sm indew-btn--primary" data-role="opt-pair-submit">
              <span class="indew-btn__label">确认连接</span>
            </button>
          </div>
        </div>
        <div class="indew-opt-status" data-role="opt-account-status" hidden></div>
      </div>
    `;
    const retryBtn = root.querySelector('[data-role="opt-retry"]');
    if (retryBtn) {
      retryBtn.addEventListener("click", function () {
        loadAccountTab();
      });
    }
    bindPairingControls(root);
  }

  function bindStorageSyncOnce() {
    if (storageListenerBound) return;
    if (
      typeof chrome === "undefined" ||
      !chrome.storage ||
      !chrome.storage.onChanged
    ) {
      return;
    }
    storageListenerBound = true;
    const statusKey = globalScope.adskipStorage.SESSION_STATUS_BY_ORIGIN_KEY;

    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== "local") return;
      if (isInternalFetching) return;
      if (!changes[statusKey]) return;
      const accountTab = document.getElementById("account-tab");
      if (!accountTab || !accountTab.classList.contains("active")) return;
      adskipStorage
        .getSessionStatus()
        .then(function (sess) {
          const sm = globalScope.adskipStateMachine;
          const nextState = (sess && sess.status) || sm.SESSION_STATE.ACTIVE;
          if (nextState !== lastRenderedSessionState) {
            loadAccountTab();
          }
        })
        .catch(function () {});
    });
  }

  async function loadAccountTab() {
    const root = document.getElementById("options-account-root");
    if (!root) return;
    bindStorageSyncOnce();

    const seq = ++loadSeq;
    isInternalFetching = true;
    root.innerHTML = `<p class="indew-opt-hint">正在读取账号与晨露状态…</p>`;

    const sm = globalScope.adskipStateMachine;
    try {
      const sessionInfo = await adskipStorage.getSessionInfo();
      if (seq !== loadSeq) return;

      if (!sessionInfo.sessionToken) {
        const sessStatus = await adskipStorage.getSessionStatus();
        if (seq !== loadSeq) return;
        if (sessStatus.status === sm.SESSION_STATE.RESTRICTED) {
          renderSessionExceptionView(root, sm.SESSION_STATE.RESTRICTED, {
            message: sessStatus.message,
            uid: sessionInfo.uid || "",
          });
          return;
        }
        const isManualLogout = await adskipStorage.isManualLogoutActive();
        if (seq !== loadSeq) return;
        if (isManualLogout) {
          renderSessionExceptionView(root, sm.SESSION_STATE.MANUAL_LOGOUT);
          return;
        }
        await adskipStorage.ensureSessionToken();
        if (seq !== loadSeq) return;
      }

      const [dewRes, sessionsRes] = await Promise.all([
        adskipStorage.fetchDewStatus(),
        adskipStorage.fetchAuthSessions().catch(() => ({ ok: false, data: null })),
      ]);
      if (seq !== loadSeq) return;

      if (dewRes.restricted || sessionsRes.restricted) {
        renderSessionExceptionView(root, sm.SESSION_STATE.RESTRICTED, {
          message: dewRes.error || sessionsRes.error,
          uid: sessionInfo.uid || "",
        });
        return;
      }
      if (dewRes.unauthorized || sessionsRes.unauthorized) {
        renderSessionExceptionView(root, sm.SESSION_STATE.EXPIRED);
        return;
      }
      if (!dewRes.ok || !dewRes.data || !dewRes.data.dew_status) {
        renderErrorView(
          root,
          toFriendlyErrorMessage(dewRes.error, "暂时连不上服务器，请稍后再试"),
        );
        return;
      }

      renderActiveAccountView(
        root,
        dewRes.data.dew_status,
        sessionsRes.ok ? sessionsRes.data : null,
      );
    } catch (err) {
      if (seq !== loadSeq) return;
      renderErrorView(
        root,
        toFriendlyErrorMessage(err, "暂时连不上服务器，请稍后再试"),
      );
    } finally {
      if (seq === loadSeq) {
        setTimeout(function () {
          if (seq === loadSeq) {
            isInternalFetching = false;
          }
        }, 150);
      }
    }
  }

  globalScope.IndewOptionsAccount = {
    loadAccountTab,
  };
})(typeof window !== "undefined" ? window : globalThis);
