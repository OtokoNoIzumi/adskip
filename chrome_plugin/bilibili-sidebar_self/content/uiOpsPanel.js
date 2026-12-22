/**
 * uiOpsPanel.js - 广告跳过与运维二级设置抽屉及额度耗尽引导模块
 *
 * 双向关联（策略真相源与协议）：
 * - 后端 SSOT：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
 * - 接口契约：Project_BILI_Tools/adskip_frontend_contract.md
 * - 本文件入口：抽屉「重新听译分析」（#adskip-reanalyze）→ analysisMode: "force_retranscribe"
 */

(function () {
  "use strict";

  const TRANSCRIBE_ESTIMATE_FACTOR = 5;

  let statusMessageTimerId = null;
  let isOpsDrawerOpen = false;

  /**
   * 更新主状态显示元素并自动淡出
   * @param {string} message 状态信息
   * @param {string} type 消息类型: 'success', 'warning', 'error', 'info'
   * @param {number} duration 显示持续时间（毫秒）
   */
  function updateStatusDisplay(message, type = "success", duration = 3000) {
    const statusElement = document.getElementById("adskip-status");
    if (!statusElement) {
      console.log("未找到状态显示元素");
      return;
    }

    if (statusMessageTimerId) {
      clearTimeout(statusMessageTimerId);
      statusMessageTimerId = null;
    }

    statusElement.classList.remove(
      "status-success",
      "status-warning",
      "status-error",
      "status-info",
    );

    statusElement.classList.add(`status-${type}`);
    statusElement.textContent = message;
    statusElement.style.opacity = "1";
    statusElement.style.display = "block";
    statusElement.classList.remove("fade-out");

    statusMessageTimerId = setTimeout(() => {
      statusElement.classList.add("fade-out");
      setTimeout(() => {
        statusElement.style.display = "none";
        statusElement.classList.remove("fade-out");
      }, 500);
      statusMessageTimerId = null;
    }, duration);
  }

  async function submitProUpdateAds(inputValue) {
    const quota = await adskipStorage.getQuotaEntitlement(
      "ad_correction",
      true,
    );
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

    const userInfo = await adskipCredentialService
      .getBilibiliLoginStatus()
      .catch(() => null);

    let payload = adskipAdDetection.signRequest({
      bvid,
      ad_timestamps: inputValue || "",
      uid: String(userInfo?.uid || 0),
      clientVersion: chrome.runtime.getManifest().version,
    });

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
    const drawer = await window.adskipUI.ensureDockReadyForOps();
    if (!drawer) return;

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

    const currentTimeString =
      adskipUtils.timestampsToString(currentAdTimestamps);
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
      <h3 class="adskip-title">跳过与分析设置</h3>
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

    const percentageSlider = document.getElementById(
      "adskip-percentage-slider",
    );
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

    // 抽屉「重新听译分析」按钮 → 传 force_retranscribe（三步全重跑，含重新调用 gemini-decision-2）
    // 双向关联后端策略真相源：Project_BILI_Tools/apps/video_insight/pipeline_policy.py
    document
      .getElementById("adskip-reanalyze")
      .addEventListener("click", async function () {
        try {
          const result = await adskipAdDetection.reanalyzeCurrentVideo();
          if (result && result.suppressToast) {
            return;
          }
          updateStatusDisplay(
            result.message || "已触发重新分析",
            result.success ? "success" : "warning",
          );
        } catch (e) {
          console.warn("[AdSkip运维] 重新分析失败:", e);
          updateStatusDisplay("分析未完成，请稍后重试", "error");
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
          await window.adskipUI.refreshSubtitlePanel(true);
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

    panel.addEventListener("click", function (e) {
      if (e.target.id === "open-extension-popup") {
        if (chrome.runtime && chrome.runtime.openOptionsPage) {
          chrome.runtime.openOptionsPage();
        } else {
          alert('请在浏览器右上角扩展图标中找到"B站 切片广告之友"并点击查看');
        }
      } else if (e.target.id === "manual-setup") {
        panel.remove();
        openOpsDrawer();
      }
    });

    document.body.appendChild(panel);
  }

  // 同步本地存储变更至运维设置控件与状态角标
  chrome.storage.onChanged.addListener(function (changes, namespace) {
    if (namespace !== "local") return;

    if (changes[adskipStorage.KEYS.ENABLED] !== undefined) {
      const globalSkipEnabled =
        changes[adskipStorage.KEYS.ENABLED].newValue !== false;
      const toggleButton = document.getElementById("adskip-toggle");
      if (toggleButton) {
        toggleButton.checked = globalSkipEnabled;
      }
      adskipAdDetection.syncExceptionBadges();
    }

    if (changes[adskipStorage.KEYS.PERCENTAGE] !== undefined) {
      const newPercentage = changes[adskipStorage.KEYS.PERCENTAGE].newValue;
      const percentageSlider = document.getElementById(
        "adskip-percentage-slider",
      );
      const percentageValue = document.getElementById(
        "adskip-percentage-value",
      );
      if (percentageSlider && percentageValue) {
        percentageSlider.value = newPercentage;
        percentageValue.textContent = newPercentage;
      }
    }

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

  window.adskipUIOpsPanel = {
    updateStatusDisplay,
    openOpsDrawer,
    closeOpsDrawer,
    toggleOpsDrawer,
    createQuotaExhaustedPanel,
    isOpen: () => isOpsDrawerOpen,
  };
})();
