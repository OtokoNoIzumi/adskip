document.addEventListener("DOMContentLoaded", function () {
  // 简单统计：增加popup打开计数
  incrementPopupOpenCount();

  // 为选项按钮添加点击事件
  document
    .getElementById("go-to-options")
    .addEventListener("click", function () {
      // 打开选项页面
      if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        // 如果不支持openOptionsPage方法，则直接创建新标签页
        chrome.tabs.create({ url: chrome.runtime.getURL("pages/options.html") });
      }
    });

  // 显示管理员状态
  adskipStorage.checkAdminStatus().then(function (isAdmin) {
    if (isAdmin) {
      const adminInfo = document.createElement("div");
      adminInfo.className = "instructions";
      adminInfo.innerHTML = `
        <h2>管理员状态</h2>
        <p>已登录为管理员</p>
      `;
      document
        .querySelector(".feature-list")
        .insertAdjacentElement("afterend", adminInfo);
    }
  });

  // 获取manifest.json中的版本信息
  const manifestData = chrome.runtime.getManifest();
  const version = manifestData.version || "1.0";
  const author = "Izumi.屈源"; // 作者名称固定

  // 修改页脚，作者名后面添加"个人主页"文字和B站、GitHub图标跳转，整体竖直居中
  const footer = document.querySelector("#footer-version");
  if (footer) {
    footer.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; gap: 6px;">
        <span>版本 ${version} | 作者: ${author}</span>
        <span>个人主页</span>
        <a href="https://space.bilibili.com/82205" target="_blank" title="B站主页" style="display: flex; align-items: center; line-height: 1; color: #00a1d6;">
          ${IconManager.render("brand_bilibili", "sm")}
        </a>
        <a href="https://otokonoizumi.github.io" target="_blank" title="GitHub" style="display: flex; align-items: center; line-height: 1; color: #38312e;">
          ${IconManager.render("brand_github", "sm")}
        </a>
      </div>
    `;
  }

  // 添加版本提示区域（放在user-stats-area前面）
  const versionHintArea = document.createElement("div");
  versionHintArea.id = "version-hint-area";
  versionHintArea.style.display = "none";
  // 初始为空，等待加载后再填充内容
  versionHintArea.innerHTML = "";
  document
    .getElementById("user-stats-area")
    .insertAdjacentElement("beforebegin", versionHintArea);

  // 添加支持区域（初始完全隐藏，加载成功后再显示）
  const appreciateArea = document.createElement("div");
  appreciateArea.id = "appreciate-area";
  appreciateArea.style.display = "none";
  appreciateArea.style.textAlign = "center";
  appreciateArea.style.marginTop = "8px";
  // 初始为空，等待API加载后再填充内容
  appreciateArea.innerHTML = "";
  document
    .getElementById("footer-version")
    .insertAdjacentElement("beforebegin", appreciateArea);

  // API相关常量
  const SUPPORT_INFO_CACHE_KEY = "bilibili_adskip_support_cache";
  const SUPPORT_INFO_CACHE_DURATION = 48 * 60 * 60 * 1000; // 48小时

  // 注意：配置常量已移至 storage.js 中统一管理
  // 这里的常量仅用于备注，实际配置从 adskipStorage 获取

  // 获取缓存的支持信息
  async function getCachedSupportInfo() {
    try {
      // 清理旧的缓存键（如果存在）
      chrome.storage.local.remove("adskip_support_info_cache");

      const result = await new Promise((resolve) => {
        chrome.storage.local.get(SUPPORT_INFO_CACHE_KEY, resolve);
      });

      const cached = result[SUPPORT_INFO_CACHE_KEY];
      if (cached && cached.timestamp && cached.data) {
        const now = Date.now();
        if (now - cached.timestamp < SUPPORT_INFO_CACHE_DURATION) {
          console.log("使用缓存的支持信息");
          return cached.data;
        } else {
          console.log("支持信息缓存已过期");
        }
      }
      return null;
    } catch (error) {
      console.log("获取支持信息缓存失败:", error);
      return null;
    }
  }

  // 保存支持信息到缓存
  async function cacheSupportInfo(data) {
    try {
      const cacheData = {
        timestamp: Date.now(),
        data: data,
      };
      await new Promise((resolve) => {
        chrome.storage.local.set(
          { [SUPPORT_INFO_CACHE_KEY]: cacheData },
          resolve,
        );
      });
      console.log("支持信息已缓存");
    } catch (error) {
      console.log("缓存支持信息失败:", error);
    }
  }

  // 注意：外部配置缓存函数已移至 storage.js 中统一管理

  // 版本比较函数
  function compareVersions(version1, version2) {
    const v1Parts = version1.split(".").map(Number);
    const v2Parts = version2.split(".").map(Number);

    const maxLength = Math.max(v1Parts.length, v2Parts.length);

    for (let i = 0; i < maxLength; i++) {
      const v1Part = v1Parts[i] || 0;
      const v2Part = v2Parts[i] || 0;

      if (v1Part > v2Part) return 1;
      if (v1Part < v2Part) return -1;
    }

    return 0;
  }

  // 获取版本提示信息
  function getVersionHint(currentVersion, versionHints) {
    try {
      // 首先尝试完全匹配
      if (versionHints[currentVersion]) {
        console.log(`找到完全匹配的版本提示: ${currentVersion}`);
        return versionHints[currentVersion];
      }

      // 获取配置中所有版本号（排除 default 和 degrade）
      const configVersions = Object.keys(versionHints).filter(
        (v) => v !== "default" && v !== "degrade" && /^\d+\.\d+\.\d+$/.test(v),
      );

      if (configVersions.length === 0) {
        console.log("配置中没有版本号，使用 default");
        return versionHints.default || [];
      }

      // 比较当前版本与配置中的版本
      let isNewerThanAll = true;
      let isOlderThanAll = true;

      for (const configVersion of configVersions) {
        const comparison = compareVersions(currentVersion, configVersion);
        if (comparison <= 0) isNewerThanAll = false;
        if (comparison >= 0) isOlderThanAll = false;
      }

      if (isNewerThanAll) {
        console.log(
          `当前版本 ${currentVersion} 比配置中所有版本都新，使用 default`,
        );
        return versionHints.default || [];
      } else if (isOlderThanAll) {
        console.log(
          `当前版本 ${currentVersion} 比配置中所有版本都旧，使用 degrade`,
        );
        return versionHints.degrade || [];
      } else {
        console.log(
          `当前版本 ${currentVersion} 在配置版本范围内，使用 default`,
        );
        return versionHints.default || [];
      }
    } catch (error) {
      console.log("获取版本提示失败:", error);
      return versionHints.default || [];
    }
  }

  // 注意：外部配置和API URL管理函数已移至 storage.js 中统一管理

  // 加载版本提示信息
  async function loadVersionHint() {
    try {
      // 使用统一的外部配置加载函数
      const externalConfig = await adskipStorage.loadExternalConfig();
      let versionHintHTML = "";

      if (externalConfig && externalConfig.version_hint) {
        // 获取当前版本
        const manifestData = chrome.runtime.getManifest();
        const currentVersion = manifestData.version || "1.0.0";

        // 获取版本提示数组
        const versionHints = getVersionHint(
          currentVersion,
          externalConfig.version_hint,
        );

        if (versionHints && versionHints.length > 0) {
          // 从数组中随机选择一条
          const randomIndex = Math.floor(Math.random() * versionHints.length);
          const selectedHint = versionHints[randomIndex];

          console.log(
            `版本提示选择: 版本${currentVersion}, 提示: ${selectedHint}`,
          );

          // 构建版本提示HTML
          versionHintHTML = `
            <div style="margin: 8px 0; padding: 8px; background-color: rgba(255, 235, 59, 0.1); border-left: 3px solid #ffeb3b; border-radius: 4px;">
              <div style="font-size: 12px; color: #e65100; font-weight: bold; margin-bottom: 4px;">${IconManager.render("info", "indew-icon-inline")}使用提示</div>
              <div style="font-size: 12px; color: #333; line-height: 1.4;">${selectedHint}</div>
            </div>
          `;
        }
      }

      // 显示版本提示
      if (versionHintHTML) {
        versionHintArea.innerHTML = versionHintHTML;
        versionHintArea.style.display = "block";
      } else {
        versionHintArea.style.display = "none";
      }
    } catch (error) {
      console.log("加载版本提示失败:", error);
      versionHintArea.style.display = "none";
    }
  }

  // 加载支持信息
  async function loadSupportInfo() {
    try {
      // 使用统一的API URL获取函数
      const apiUrls = await adskipStorage.getApiUrls();

      // 先尝试使用缓存
      let data = await getCachedSupportInfo();

      if (!data) {
        // 缓存不存在或已过期，请求API
        console.log("请求支持信息API:", apiUrls.supportInfo);
        try {
          const response = await fetch(apiUrls.supportInfo, {
            signal: AbortSignal.timeout(10000), // 10秒超时
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          data = await response.json();

          // 缓存新数据
          await cacheSupportInfo(data);
        } catch (fetchError) {
          console.log("支持信息API请求失败:", fetchError.message);
          // 如果API请求失败，使用一个默认的禁用状态
          data = { enabled: false };
        }
      }

      // 添加调试信息
      console.log("支持信息API返回数据:", data);

      if (data.enabled) {
        // 构建支持信息内容
        let contentHTML = `<div style="margin: 8px 0 6px 0; font-size: 14px; color: #ffd700;">✨ ❤️ ✨</div>`;

        if (data.supportPicUrl) {
          console.log("显示图片模式, type:", data.supportType);
          contentHTML += `
            <h3 style="margin: 5px 0 3px 0; font-size: 14px;">${data.title}</h3>
            <p style="font-size: 12px; color: #666; margin: 2px 0;">${data.description}</p>
            ${data.supportType === "donate" ? '<p style="font-size: 12px; color: #666; margin: 2px 0 5px 0;">B站年度大会员每月可以领免费的5B币券用来赞赏充电~</p>' : ""}
            <img src="${data.supportPicUrl}" alt="${data.altText}" style="max-width: 180px; border-radius: 5px;">
          `;
        } else {
          console.log("显示纯文字模式, type:", data.supportType);
          contentHTML += `
            <h3 style="margin: 5px 0 3px 0; font-size: 14px;">${data.title}</h3>
            <p style="font-size: 12px; color: #666; margin: 2px 0 5px 0;">${data.description}</p>
            <p style="font-size: 12px; color: #999; margin: 2px 0;">点击下方"个人主页"了解更多项目信息</p>
          `;
        }

        // 设置内容并显示
        appreciateArea.innerHTML = contentHTML;
        appreciateArea.style.display = "block";
      } else {
        // 如果禁用，保持隐藏
        appreciateArea.style.display = "none";
      }
    } catch (error) {
      console.log("加载支持信息失败:", error);
      // 失败时保持隐藏
      appreciateArea.style.display = "none";
    }
  }

  // API details for user stats
  const USER_STATS_HEADERS = { "Content-Type": "application/json" };

  const userStatsArea = document.getElementById("user-stats-area");
  const usageInstructions = document.getElementById("usage-instructions");
  const featureList = document.getElementById("feature-list");
  const appreciateContainer = document.getElementById("appreciate-area");

  /**
   * 获取用户信息载荷数据，优先使用B站用户信息，其次使用本地存储的UID
   * @returns {Promise<Object>} 包含用户信息的对象
   */
  async function getUserPayload() {
    let payload = {
      username: "guest",
      uid: 0,
      level: 0,
    };

    try {
      // 检查当前是否在B站页面上
      const tabs = await new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, resolve);
      });

      const currentTab = tabs[0];
      const isBilibili =
        currentTab && currentTab.url && currentTab.url.includes("bilibili.com");

      // 如果在B站页面上，优先尝试获取B站登录信息
      if (isBilibili) {
        // 通过content script获取B站登录信息
        const message = {
          action: "getBilibiliUser",
          target: "content",
        };

        // 发送消息到内容脚本获取B站用户信息
        try {
          const response = await chrome.tabs.sendMessage(
            currentTab.id,
            message,
          );
          if (response && response.isLoggedIn && response.uid) {
            console.log("B站用户信息获取成功", response);
            payload = {
              username: response.username || "guest",
              uid: response.uid,
              level: response.level || 0,
              vipType: response.vipType || 0,
              vipDueDate: response.vipDueDate || 0,
            };

            // 保存UID和用户名到本地存储
            await adskipStorage.saveUserUID(response.uid);
            await adskipStorage.saveUserUsername(response.username);
            return payload; // 成功获取B站信息，直接返回
          } else {
            console.log("B站未登录或获取用户信息失败", response);
          }
        } catch (error) {
          console.log("发送消息到内容脚本失败", error);
          // 尝试备用方式: 使用后台服务获取信息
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
                vipDueDate: biliUser.vipDueDate || 0,
              };

              // 保存UID和用户名到本地存储
              await adskipStorage.saveUserUID(biliUser.uid);
              await adskipStorage.saveUserUsername(biliUser.username);
              return payload; // 成功获取B站信息，直接返回
            }
          } catch (bgError) {
            console.log("后台获取B站用户信息失败", bgError);
          }
        }
      }

      // 如果无法从B站获取，尝试使用本地存储的UID和用户名
      const storedUid = await adskipStorage.getUserUID();
      const storedUsername = await adskipStorage.getUserUsername();

      if (storedUid) {
        console.log("使用本地存储的UID", storedUid);
        payload.uid = storedUid;

        if (storedUsername) {
          console.log("使用本地存储的用户名", storedUsername);
          payload.username = storedUsername;
        }
      } else {
        console.log("无法获取UID，使用默认信息");
      }
    } catch (error) {
      console.log("获取用户信息出错", error);
    }

    return payload;
  }

  /**
   * 检查是否应该显示赞赏码，优先基于云端同步的视频数，本地数据作为备选
   * @returns {Promise<boolean>} 是否应该显示赞赏码
   */
  async function shouldShowAppreciateCode() {
    try {
      // 优先使用缓存的云端数据
      const cachedStats = await adskipStorage.getUserStatsCache();
      let videoCount = 0;

      if (cachedStats && cachedStats.total_videos_with_ads !== undefined) {
        // 使用云端同步的含广告视频数
        videoCount = cachedStats.total_videos_with_ads;
        console.log("使用云端同步的含广告视频数:", videoCount);
      } else {
        // 备选方案：使用本地处理视频数
        videoCount = await adskipStorage.getLocalVideosProcessedCount();
        console.log("使用本地处理视频数作为备选:", videoCount);
      }

      return videoCount >= 10; // 当处理视频数大于等于10时显示赞赏码
    } catch (error) {
      console.log("获取视频数量失败", error);
      return false; // 出错时不显示赞赏码
    }
  }

  /**
   * 检查是否应该显示使用说明，优先基于云端同步的视频数，本地数据作为备选
   * @returns {Promise<boolean>} 是否应该显示使用说明
   */
  async function shouldShowInstructions() {
    try {
      // 优先使用缓存的云端数据
      const cachedStats = await adskipStorage.getUserStatsCache();
      let videoCount = 0;

      if (cachedStats && cachedStats.total_videos_with_ads !== undefined) {
        // 使用云端同步的含广告视频数
        videoCount = cachedStats.total_videos_with_ads;
        console.log("使用云端同步的含广告视频数判断显示说明:", videoCount);
      } else {
        // 备选方案：使用本地处理视频数
        videoCount = await adskipStorage.getLocalVideosProcessedCount();
        console.log("使用本地处理视频数作为备选判断显示说明:", videoCount);
      }

      return videoCount < 3; // 当处理视频数小于3时显示说明
    } catch (error) {
      console.log("获取视频数量失败", error);
      return true; // 出错时保守处理，显示说明
    }
  }

  /**
   * 获取用户统计信息，优先使用缓存，按条件决定是否更新数据
   */
  async function fetchAndDisplayUserStats() {
    if (!userStatsArea) {
      console.warn("User stats area not found in popup.html");
      return;
    }

    // 0. 首先加载版本提示（始终显示）
    await loadVersionHint();

    // 1. 检查本地视频数量，决定是否显示使用说明和特性列表
    const showInstructions = await shouldShowInstructions();
    if (!showInstructions) {
      if (usageInstructions) usageInstructions.style.display = "none";
      if (featureList) featureList.style.display = "none";
    } else {
      if (usageInstructions) usageInstructions.style.display = "";
      if (featureList) featureList.style.display = "";
    }

    // 检查是否显示赞赏码
    const showAppreciate = await shouldShowAppreciateCode();
    if (showAppreciate && appreciateContainer) {
      appreciateContainer.style.display = "block";
      // 动态加载支持信息
      await loadSupportInfo();
      console.log("显示赞赏码");
    } else if (appreciateContainer) {
      appreciateContainer.style.display = "none";
      console.log("隐藏赞赏码，当前处理视频数不足10个");
    }

    // 2. 尝试获取缓存的用户统计数据
    let cachedStats = await adskipStorage.getUserStatsCache();
    if (cachedStats) {
      console.log("使用缓存的用户统计数据", cachedStats);
      // 先展示缓存数据
      updateStatsUI(cachedStats);
    }

    // 3. 检查次数耗尽与缓存数据的一致性
    // 如果当日次数耗尽 且 缓存显示还有次数，则强制更新
    let forceUpdateDueToQuotaInconsistency = false;
    if (
      cachedStats &&
      cachedStats.daily_gemini_limit &&
      cachedStats.daily_gemini_requests_used !== undefined
    ) {
      const cachedRemaining =
        cachedStats.daily_gemini_limit - cachedStats.daily_gemini_requests_used;
      // 检查是否处于次数耗尽状态（修正时区问题，强制用东八区日期）
      const quotaExhaustedStatus =
        await adskipStorage.getQuotaExhaustedStatus();
      // 用东八区时间获取今天的日期
      function getTodayInEast8() {
        const now = new Date();
        // UTC+8:00
        const east8 = new Date(
          now.getTime() + (8 - now.getTimezoneOffset() / 60) * 60 * 60 * 1000,
        );
        // 取东八区的年月日
        const year = east8.getUTCFullYear();
        const month = String(east8.getUTCMonth() + 1).padStart(2, "0");
        const day = String(east8.getUTCDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      }
      const today = getTodayInEast8();
      const isQuotaExhausted = quotaExhaustedStatus === today;
      console.log(
        "quotaExhaustedStatus:",
        quotaExhaustedStatus,
        "today:",
        today,
        "isQuotaExhausted:",
        isQuotaExhausted,
      );

      if (isQuotaExhausted && cachedRemaining > 0) {
        console.log(
          `检测到数据不一致：当日次数已耗尽但缓存显示还有${cachedRemaining}次，强制更新`,
        );
        forceUpdateDueToQuotaInconsistency = true;
      }
    }

    // 4. 检查是否需要更新用户数据（包含强制更新条件）
    const shouldUpdate =
      forceUpdateDueToQuotaInconsistency ||
      (await adskipStorage.shouldUpdateUserStats());
    console.log(
      `是否需要更新用户统计数据: ${shouldUpdate} (强制更新: ${forceUpdateDueToQuotaInconsistency})`,
    );

    if (!shouldUpdate) {
      console.log("不需要更新用户统计数据，使用缓存数据");
      return; // 不需要更新，直接返回
    }

    // 5. 需要更新，获取用户信息并请求API
    try {
      console.log("开始更新用户统计数据");

      // 使用统一的API URL获取函数
      const apiUrls = await adskipStorage.getApiUrls();

      const userPayload = await getUserPayload();

      // 添加本地统计计数器到请求中
      const usageStats = await adskipStorage.getUsageStats();
      const requestPayload = {
        ...userPayload,
        // 本地使用统计
        local_popup_opens: usageStats.popupOpens,
        local_share_clicks: usageStats.shareClicks,
      };

      console.log("请求API的用户信息载荷（含本地统计）", requestPayload);
      console.log("用户统计API URL:", apiUrls.userStats);

      const response = await fetch(apiUrls.userStats, {
        method: "POST",
        headers: USER_STATS_HEADERS,
        body: JSON.stringify(requestPayload),
        signal: AbortSignal.timeout(15000), // 15秒超时
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `API request failed: ${response.status} ${response.statusText}. Details: ${errorText}`,
        );
      }

      const data = await response.json();
      if (data.message === "获取成功" && data.uid) {
        // 后端返回中不一定带有B站用户名，向下穿透保留请求时的真实用户名
        data.username = data.username || requestPayload.username;

        // 同步服务端数据到本地存储
        await adskipStorage.syncServerDataToLocal(data);

        // 记录本次获取时间和视频处理数量
        await adskipStorage.recordLastStatsFetch();

        // 保存到缓存
        await adskipStorage.saveUserStatsCache(data);

        // 更新UI
        updateStatsUI(data);

        console.log("用户统计数据更新成功");
      } else {
        throw new Error(
          "API response indicates failure or malformed data: " +
            JSON.stringify(data),
        );
      }
    } catch (error) {
      console.error("Error fetching user stats:", error);
      // 如果有缓存数据，显示一个小的错误提示但保留缓存数据显示
      if (cachedStats) {
        // 向现有stats区域添加错误信息而不是替换
        const errorElem = document.createElement("p");
        errorElem.style.color = "red";
        errorElem.style.fontSize = "0.8em";
        errorElem.textContent = `更新失败: ${error.message}`;
        userStatsArea.appendChild(errorElem);
      } else {
        // 没有缓存数据时，显示完整错误
        userStatsArea.innerHTML = `
          <p style="color: red;">获取用户统计信息失败。</p>
          <p style="font-size: 0.8em; color: #666;">详情: ${error.message}</p>
        `;

        // 如果获取失败，确保说明仍然可见
        if (usageInstructions) {
          usageInstructions.style.display = "";
        }
        if (featureList) {
          featureList.style.display = "";
        }
      }
    }
  }

  function updateStatsUI(data) {
    if (!userStatsArea) return;

    // 当有统计数据时，隐藏使用说明等初始区域
    if (usageInstructions) usageInstructions.style.display = "none";
    if (featureList) featureList.style.display = "none";

    // ========= 【核心变更】：身份与阶级色彩 (B站色系) =========
    const renderTierBadge = (tier) => {
      if (tier === "ultra") {
        return `<span style="background: linear-gradient(135deg, #FFD700, #FFA500); color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.8em; font-weight: bold; box-shadow: 0 2px 4px rgba(255,165,0,0.3);">Ultra</span>`;
      } else if (tier === "pro") {
        // B站专版粉红 #fb7299
        return `<span style="background-color: #fb7299; color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.8em; font-weight: bold;">Pro</span>`;
      } else {
        // B站标准蓝 #00a1d6
        return `<span style="background-color: #00a1d6; color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.8em; font-weight: bold;">Basic</span>`;
      }
    };

    // ========= 【核心变更】：智能折叠与平滑降级展示 =========
    // 调动底层封装方法，自动隐藏烦人的/Max，无配额时暴露充值引导
    const qVideo = adskipStorage.getConsolidatedQuotaText(
      "video_analyze",
      data,
    );
    const qAudio = adskipStorage.getConsolidatedQuotaText(
      "audio_subtitle",
      data,
    );
    const qAd = adskipStorage.getConsolidatedQuotaText("ad_correction", data);

    const getRowColor = (status) => {
      if (status === "normal") return "#333";
      if (status === "warn") return "#f57c00"; // 橙色体验警戒线
      return "#dc3545"; // 耗尽红灯
    };

    const quotaHtml = `
        <div style="margin-top: 15px; border-top: 1px solid #eee; padding-top: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <strong>${IconManager.render("quota_analyze", "indew-icon-inline")}视频分析</strong>
                <span style="color: ${getRowColor(qVideo.status)}; font-weight: ${qVideo.status !== "normal" ? "bold" : "normal"};">${qVideo.text}</span>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <strong>${IconManager.render("mic", "indew-icon-inline")}音频转录</strong>
                <span style="color: ${getRowColor(qAudio.status)};">${qAudio.text}</span>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <strong>${IconManager.render("wrench", "indew-icon-inline")}广告修正</strong>
                <span style="color: ${getRowColor(qAd.status)};">${qAd.text}</span>
            </div>
        </div>
    `;

    // ========= 【核心变更】：抛弃原生窗，引入就地折叠面板 (Inline Accordion) =========
    const activationHtml = `
        <div style="margin-top: 10px;">
            <button id="toggle-activation-btn" style="width: 100%; padding: 8px; background: #fdfdfd; border: 1px dashed #ccc; border-radius: 6px; cursor: pointer; color: #666; font-size: 13px; transition: 0.2s;">
                ${IconManager.render("vip_crown", "sm indew-icon-inline")}使用激活码 / 获取额度 ▼
            </button>
            <div id="activation-panel" style="display: none; padding: 12px; background: #fafafa; border: 1px solid #eee; border-radius: 6px; margin-top: 6px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <input type="text" id="activation-code-input" placeholder="输入兑换码" style="flex: 1; padding: 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 13px; outline: none;">
                    <button id="submit-activation-btn" type="button">核销</button>
                </div>
                <div id="activation-message" style="margin-top: 8px; font-size: 12px; text-align: center; height: 16px; line-height: 16px;"></div>
            </div>
        </div>
    `;

    // 临近过期时间预警计算与展示
    let expireHtml = "";
    if (
      data.subscriptions &&
      data.subscriptions.pro &&
      data.subscriptions.pro.end_date
    ) {
      const endDate = new Date(data.subscriptions.pro.end_date);
      const daysLeft = Math.ceil(
        (endDate - new Date()) / (1000 * 60 * 60 * 24),
      );
      const color = daysLeft <= 7 ? "#dc3545" : "#888";
      const warnIcon =
        daysLeft <= 7
          ? IconManager.render("alert_pitfall", "xs indew-icon-inline")
          : "";
      expireHtml = `<div style="font-size: 12px; color: ${color}; margin-top: 6px;">${warnIcon}会员有效期至: ${data.subscriptions.pro.end_date} (剩余${daysLeft}天)</div>`;
    } else if (data.tier === "basic" || !data.tier) {
      expireHtml = `<div style="font-size: 12px; color: #888; margin-top: 6px;">普通用户，支持升级解锁多维度功能</div>`;
    }

    // 生成收起视图（推荐任务）
    let recommendationHTML = "";
    const summaryItem = Array.isArray(data?.usage_info)
      ? data.usage_info.find((item) => item.show_in_summary === true)
      : null;
    if (summaryItem) {
      let progressText = `+${summaryItem.current_value}`;
      if (summaryItem.max_value) {
        progressText += ` / ${summaryItem.max_value}`;
      }
      recommendationHTML = `<div style="font-size: 0.85em; color: #007bff; margin: 6px 0 5px 0;">${IconManager.render("achievement_gift", "sm indew-icon-inline")}${summaryItem.description} (可获得 ${progressText} 次)</div>`;
    }

    let accountTypeDisplay = data.account_type_display || "未知";
    if (data.is_in_trial_period && data.trial_end_date) {
      accountTypeDisplay += `<span style="color: #28a745;"> (推广体验期至${data.trial_end_date})</span>`;
    }

    // ========= 【总装组合】 =========
    let statsHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
            <div style="font-size: 16px; font-weight: bold; color: #222; display: flex; align-items: center; gap: 8px;">
                <span title="B站用户 ${data.uid || "未知 UID"}">${data.username || "神秘过客"}</span> 
                ${renderTierBadge(data.tier)}
            </div>
            <span style="font-size: 10px; color: #aaa;" title="数据时间戳">更新: ${data.updateTimeDisplay || "刚刚"}</span>
        </div>
        ${expireHtml}
        ${quotaHtml}
        ${activationHtml}
        ${recommendationHTML}
        <div style="margin-top: 15px; border-top: 1px dashed #ccc; padding-top: 10px; font-size: 13px; color: #666;">
            <div style="display: flex; justify-content: space-between;">
                <span>总共为您节省时间</span>
                <span style="color: #fb7299; font-weight: bold;">${data.total_ads_duration_display || "0秒"}</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 4px;">
                <span>处理含广视频</span>
                <span>${data.total_videos_with_ads !== undefined ? data.total_videos_with_ads : "0"} 个</span>
            </div>
        </div>
    `;

    userStatsArea.innerHTML = statsHTML;

    // ========= 【就地交互绑定逻辑】 =========
    const toggleBtn = document.getElementById("toggle-activation-btn");
    const actPanel = document.getElementById("activation-panel");
    const submitBtn = document.getElementById("submit-activation-btn");
    const actInput = document.getElementById("activation-code-input");
    const actMsg = document.getElementById("activation-message");

    if (toggleBtn && actPanel) {
      toggleBtn.addEventListener("click", () => {
        const isHidden = actPanel.style.display === "none";
        actPanel.style.display = isHidden ? "block" : "none";
        toggleBtn.innerHTML = isHidden
          ? `${IconManager.render("vip_crown", "sm indew-icon-inline")}隐藏激活组件 ▲`
          : `${IconManager.render("vip_crown", "sm indew-icon-inline")}使用激活码 / 获取额度 ▼`;
        if (isHidden) actInput.focus();
      });
    }

    if (submitBtn && actInput && actMsg) {
      submitBtn.addEventListener("click", async () => {
        const code = actInput.value.trim();
        if (!code) {
          actMsg.style.color = "#dc3545";
          actMsg.textContent = "请输入激活码";
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = "验证中..";
        actMsg.style.color = "#666";
        actMsg.textContent = "正在与服务端通讯，请稍候...";

        try {
          const res = await adskipStorage.redeemActivationCode(code);
          if (res.success) {
            actMsg.style.color = "#28a745";
            actMsg.textContent = "核销成功！您的额度和有效期已增加。";
            actInput.value = "";
            // 局部刷新自身，让用户看着数字变大，体验更好！
            setTimeout(() => {
              submitBtn.disabled = false;
              submitBtn.textContent = "核销";
              fetchAndDisplayUserStats(); // 这个函数自己会重走全流程拉最新数据
            }, 1200);
          } else {
            actMsg.style.color = "#dc3545";
            actMsg.textContent =
              res.message || "核销失败，请检查网络或核验码有效性";
            submitBtn.disabled = false;
            submitBtn.textContent = "核销";
          }
        } catch (err) {
          actMsg.style.color = "#dc3545";
          actMsg.textContent = "前端出现系统错误，请在设置提交反馈";
          submitBtn.disabled = false;
          submitBtn.textContent = "核销";
        }
      });

      // 增加回车快捷支持
      actInput.addEventListener("keypress", function (e) {
        if (e.key === "Enter") submitBtn.click();
      });
    }

    // 保留原始的防抖功能
    data._updateTimeDisplay =
      data.updateTimeDisplay || data._updateTimeDisplay || "刚刚";
  }

  // Call the function to fetch and display user stats
  fetchAndDisplayUserStats();

  // 添加分享功能区域
  const shareContainer = document.createElement("div");
  shareContainer.id = "share-container";
  shareContainer.style.marginTop = "15px";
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

  // 在版本信息前插入分享容器
  const footerElement = document.querySelector("#footer-version");
  footerElement.insertAdjacentElement("afterend", shareContainer);

  /**
   * 简单统计：增加popup打开计数
   */
  async function incrementPopupOpenCount() {
    try {
      await adskipStorage.incrementPopupOpenCount();
      console.log("Popup打开计数已增加");
    } catch (error) {
      console.log(`增加popup打开计数失败: ${error.message}`);
    }
  }

  // 挂载独立分享海报模块（sharePoster.js）
  if (window.IndewSharePoster && typeof window.IndewSharePoster.mount === "function") {
    window.IndewSharePoster.mount({
      shareButton,
      shareStatus,
      getUserPayload,
    });
  }
});
