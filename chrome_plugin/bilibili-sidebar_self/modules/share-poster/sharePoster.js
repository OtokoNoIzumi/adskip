/**
 * modules/share-poster/sharePoster.js - 分享海报业务模块（Popup 独立业务能力）
 * 职责：拉取分享统计、按 2.0 刊物级策略匹配文案、生成暖深褐高容错二维码、
 * 绘制「白露未晞 · 把时间还给自己」和纸明信片，并自管挂载区与预览托盘交互。
 */
(function (globalScope) {
  "use strict";

  // region 策略配置
  const SHARE_TARGET_URL = "https://indew.izumitech.com/?source=share_poster";
  // 字体栈对齐食间手书家族，移除会导致数字高低不齐的旧式数字字体 Georgia
  const POSTER_FONT_FAMILY =
    '"LXGW WenKai", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const HAND_FONT_FAMILY =
    '"Patrick Hand", "LXGW WenKai", "PingFang SC", "Microsoft YaHei", sans-serif';
  const SERIF_FONT_FAMILY =
    '"Lora", "Times New Roman", "Songti SC", "Noto Serif SC", serif';

  // 2.0 刊物级主标题档位（按累计省时升序匹配，杜绝与换算文案撞词）
  const POSTER_TIERS = [
    { minSeconds: 0, maxSeconds: 599, mainTitle: "初见晨露，清净开场" },
    {
      minSeconds: 600,
      maxSeconds: 3599,
      mainTitle: "把碎掉的片刻，拾回手边",
    },
    {
      minSeconds: 3600,
      maxSeconds: 17999,
      mainTitle: "少听几段喧哗，多留一盏茶时",
    },
    {
      minSeconds: 18000,
      maxSeconds: 86399,
      mainTitle: "光阴未晞，把时间还给自己",
    },
    {
      minSeconds: 86400,
      maxSeconds: 259199,
      mainTitle: "整日清朗，皆是专注的回响",
    },
    {
      minSeconds: 259200,
      maxSeconds: Infinity,
      mainTitle: "长卷渐厚，岁月不负认真看的人",
    },
  ];

  // 生活尺度换算表（由大到小挑选首个 >= 1 次的尺度，确保数字落在自然区间）
  const CONVERSION_SCALES = [
    { seconds: 7200, template: "够静心看完 {count} 部完整电影" },
    { seconds: 2700, template: "够出门散完 {count} 场傍晚的步" },
    { seconds: 1500, template: "够听完 {count} 期喜欢的播客" },
    { seconds: 600, template: "够慢手冲完 {count} 壶热茶" },
    { seconds: 180, template: "够起身眺望 {count} 次窗外远景" },
  ];
  // endregion

  // region 挂载入口
  /**
   * 生成分享海报触发按钮与预览托盘的语义化 HTML（零内联样式与交互）。
   * @returns {string}
   */
  function buildSharePosterMarkup() {
    return [
      '<button type="button" class="indew-btn indew-btn--primary indew-btn--block indew-btn--has-seal share-trigger-btn" data-role="share-trigger">',
      '<span class="indew-btn__label" data-role="share-trigger-label">分享给朋友</span>',
      '<span class="share-trigger-seal" aria-hidden="true"></span>',
      "</button>",
      '<div class="share-status-box" data-role="share-status" hidden></div>',
    ].join("");
  }

  /**
   * 将分享海报模块挂载到指定宿主容器。
   * @param {{ container: HTMLElement, getUserPayload: Function }} options
   */
  function mount({ container, getUserPayload }) {
    container.innerHTML = buildSharePosterMarkup();

    const triggerBtn = container.querySelector('[data-role="share-trigger"]');
    const triggerLabel = container.querySelector(
      '[data-role="share-trigger-label"]',
    );
    const statusBox = container.querySelector('[data-role="share-status"]');

    let activeObjectUrl = null;
    let activeRevokeTimer = null;

    function releaseActivePreview() {
      if (activeRevokeTimer !== null) {
        clearTimeout(activeRevokeTimer);
        activeRevokeTimer = null;
      }
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
        activeObjectUrl = null;
      }
    }

    function collapsePreview() {
      releaseActivePreview();
      statusBox.innerHTML = "";
      statusBox.className = "share-status-box";
      statusBox.hidden = true;
    }

    function showErrorState(message) {
      releaseActivePreview();
      statusBox.className = "share-status-box is-error";
      statusBox.hidden = false;
      statusBox.innerHTML = `${IconManager.render("error", "sm indew-icon-inline")}<span>${escapeText(message)}</span>`;
    }

    function renderSharePreview(imageBlob) {
      releaseActivePreview();

      const imageUrl = URL.createObjectURL(imageBlob);
      activeObjectUrl = imageUrl;

      const header = document.createElement("div");
      header.className = "share-status-header";

      const successNote = document.createElement("div");
      successNote.className = "share-success-note";
      successNote.innerHTML = `${IconManager.render("check", "sm indew-icon-inline")}<span>分享海报已绘制完成</span>`;

      const collapseBtn = document.createElement("button");
      collapseBtn.type = "button";
      collapseBtn.className = "indew-btn indew-btn--ghost indew-btn--sm";
      collapseBtn.textContent = "收起";
      collapseBtn.addEventListener("click", collapsePreview);

      header.appendChild(successNote);
      header.appendChild(collapseBtn);

      const previewImg = document.createElement("img");
      previewImg.src = imageUrl;
      previewImg.alt = "未晞手书分享海报";
      previewImg.className = "share-preview-img";
      previewImg.width = 276;
      previewImg.height = 366;

      const downloadLink = document.createElement("a");
      downloadLink.href = imageUrl;
      downloadLink.download = `未晞手书_分享海报_${Date.now()}.png`;
      downloadLink.className = "indew-btn indew-btn--secondary indew-btn--sm";
      downloadLink.innerHTML = `${IconManager.render("export_md", "sm indew-icon-inline")}<span class="indew-btn__label">保存到本地</span>`;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "indew-btn indew-btn--soft indew-btn--sm";
      copyBtn.innerHTML = `${IconManager.render("copy", "sm indew-icon-inline")}<span class="indew-btn__label">复制图片</span>`;

      const feedback = document.createElement("div");
      feedback.className = "share-copy-feedback";
      feedback.hidden = true;

      copyBtn.addEventListener("click", async () => {
        copyBtn.disabled = true;
        const ok = await copyBlobToClipboard(imageBlob);
        feedback.hidden = false;
        feedback.textContent = ok
          ? "已复制海报图片，可直接粘贴发送"
          : "当前环境不支持直接复制图片，请点击保存到本地";
        copyBtn.disabled = false;
      });

      const actionsRow = document.createElement("div");
      actionsRow.className = "share-actions-row";
      actionsRow.appendChild(downloadLink);
      actionsRow.appendChild(copyBtn);

      statusBox.className = "share-status-box is-success";
      statusBox.innerHTML = "";
      statusBox.appendChild(header);
      statusBox.appendChild(previewImg);
      statusBox.appendChild(actionsRow);
      statusBox.appendChild(feedback);
      statusBox.hidden = false;

      // 5 分钟后兜底释放临时对象 URL，防止长驻弹窗堆积内存
      activeRevokeTimer = setTimeout(() => {
        if (activeObjectUrl === imageUrl) {
          URL.revokeObjectURL(imageUrl);
          activeObjectUrl = null;
        }
        activeRevokeTimer = null;
      }, 300000);
    }

    triggerBtn.addEventListener("click", async () => {
      try {
        triggerBtn.disabled = true;
        triggerBtn.setAttribute("aria-busy", "true");
        triggerLabel.textContent = "绘制中...";
        statusBox.className = "share-status-box is-loading";
        statusBox.hidden = false;
        statusBox.textContent = "正在绘制手账海报，请稍候...";

        await adskipStorage.incrementShareClickCount();
        const userStats = await getShareUserStats(getUserPayload);
        const shareImage = await generateShareImage(userStats);
        renderSharePreview(shareImage);
      } catch (error) {
        console.error("[未晞手书] 生成分享海报失败:", error);
        showErrorState("生成失败，请稍后重试");
      } finally {
        triggerBtn.disabled = false;
        triggerBtn.setAttribute("aria-busy", "false");
        triggerLabel.textContent = "分享给朋友";
      }
    });
  }
  // endregion

  // region 数据与文案
  /**
   * 去除配置文案开头/末尾的系统扁平 Emoji，保持刊物排版洁净。
   * @param {string} text
   * @returns {string}
   */
  function stripDecorativeEmoji(text) {
    return String(text || "")
      .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D\s]+/gu, "")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D\s]+$/gu, "")
      .trim();
  }

  /**
   * 解析省时字段为总秒数（兼容数字、HH:MM:SS、MM:SS、中文时长及纯数字字符串）。
   * @param {string | number} timeSaved
   * @returns {number}
   */
  function parseTimeSavedToSeconds(timeSaved) {
    if (typeof timeSaved === "number") {
      return Number.isFinite(timeSaved) ? Math.max(0, Math.floor(timeSaved)) : 0;
    }

    if (typeof timeSaved !== "string") {
      return 0;
    }

    const str = timeSaved.trim();
    if (!str) {
      return 0;
    }

    const colonMatch = str.match(/^(\d+):(\d+):(\d+)$|^(\d+):(\d+)$/);
    if (colonMatch) {
      if (colonMatch[1] !== undefined) {
        return (
          parseInt(colonMatch[1], 10) * 3600 +
          parseInt(colonMatch[2], 10) * 60 +
          parseInt(colonMatch[3], 10)
        );
      }
      return (
        parseInt(colonMatch[4], 10) * 60 + parseInt(colonMatch[5], 10)
      );
    }

    // 匹配中文时长，如「1小时20分钟」「5分钟」「30秒」
    const hourMatch = str.match(/(\d+(?:\.\d+)?)\s*小时/);
    const minMatch = str.match(/(\d+(?:\.\d+)?)\s*分钟?/);
    const secMatch = str.match(/(\d+(?:\.\d+)?)\s*秒/);
    if (hourMatch || minMatch || secMatch) {
      const hours = hourMatch ? parseFloat(hourMatch[1]) : 0;
      const mins = minMatch ? parseFloat(minMatch[1]) : 0;
      const secs = secMatch ? parseFloat(secMatch[1]) : 0;
      return Math.max(0, Math.round(hours * 3600 + mins * 60 + secs));
    }

    if (/^\d+(?:\.\d+)?$/.test(str)) {
      return Math.max(0, Math.floor(parseFloat(str)));
    }

    return 0;
  }

  /**
   * 无服务端缓存时，将秒数格式化为适合海报展示的中文时长。
   * @param {number} totalSeconds
   * @returns {string}
   */
  function formatDurationForPoster(totalSeconds) {
    const safeSec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    if (safeSec < 60) {
      return `${safeSec}秒`;
    }
    const totalMinutes = Math.floor(safeSec / 60);
    if (totalMinutes < 60) {
      return `${totalMinutes}分钟`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const remainMinutes = totalMinutes % 60;
    return remainMinutes > 0
      ? `${hours}小时${remainMinutes}分钟`
      : `${hours}小时`;
  }

  /**
   * 根据累计省时匹配 2.0 刊物级文案；仅当远端配置明确为 schema_version >= 2 时才允许覆写。
   * @param {number} totalSeconds
   * @param {Object | undefined} remotePostSettings
   * @returns {{ mainTitle: string, conversionText: string, illustrationUrl: string | undefined }}
   */
  function resolvePosterCopy(totalSeconds, remotePostSettings) {
    const safeSec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const tier =
      POSTER_TIERS.find(
        (item) => safeSec >= item.minSeconds && safeSec <= item.maxSeconds,
      ) || POSTER_TIERS[POSTER_TIERS.length - 1];

    const scale = CONVERSION_SCALES.find(
      (item) => Math.floor(safeSec / item.seconds) >= 1,
    );
    const defaultConversion = scale
      ? scale.template.replace("{count}", String(Math.floor(safeSec / scale.seconds)))
      : "";

    const result = {
      mainTitle: tier.mainTitle,
      conversionText: defaultConversion,
      illustrationUrl: undefined,
    };

    if (
      !remotePostSettings ||
      !(Number(remotePostSettings.schema_version) >= 2)
    ) {
      return result;
    }

    const remoteSelected = matchRemoteRange(safeSec, remotePostSettings);
    if (remoteSelected.main_title) {
      const cleanedTitle = stripDecorativeEmoji(remoteSelected.main_title);
      if (cleanedTitle) {
        result.mainTitle = cleanedTitle;
      }
    }

    if (
      remoteSelected.conversion_unit_minutes > 0 &&
      remoteSelected.conversion_template
    ) {
      const count = Math.floor(
        safeSec / (remoteSelected.conversion_unit_minutes * 60),
      );
      if (count > 0) {
        result.conversionText = stripDecorativeEmoji(
          remoteSelected.conversion_template.replace("{count}", String(count)),
        );
      }
    }

    if (
      typeof remoteSelected.illustration_url === "string" &&
      /^https:\/\//i.test(remoteSelected.illustration_url)
    ) {
      result.illustrationUrl = remoteSelected.illustration_url;
    }

    return result;
  }

  /**
   * 从 v2 远端配置中匹配省时区间。
   */
  function matchRemoteRange(totalSeconds, postSettings) {
    if (Array.isArray(postSettings.ranges)) {
      for (const range of postSettings.ranges) {
        const minSeconds = Number(range.min_seconds) || 0;
        const maxSeconds =
          range.max_seconds === undefined ? Infinity : Number(range.max_seconds);
        if (
          totalSeconds >= minSeconds &&
          totalSeconds <= maxSeconds &&
          Array.isArray(range.options) &&
          range.options.length > 0
        ) {
          const idx = Math.floor(Math.random() * range.options.length);
          return range.options[idx] || {};
        }
      }
    }
    return postSettings.default || {};
  }

  /**
   * 拉取用于分享海报的用户统计数据。
   * @param {Function} getUserPayload
   * @returns {Promise<{ userName: string, videoCount: number, timeSaved: string, totalSeconds: number }>}
   */
  async function getShareUserStats(getUserPayload) {
    const [localVideoCount, cachedStats, userPayload] = await Promise.all([
      adskipStorage.getLocalVideosProcessedCount(),
      adskipStorage.getUserStatsCache(),
      getUserPayload(),
    ]);

    const avgAdDuration = 30;
    const hasCachedDuration =
      cachedStats && Boolean(cachedStats.total_ads_duration_display);
    const timeSaved = hasCachedDuration
      ? cachedStats.total_ads_duration_display
      : formatDurationForPoster(localVideoCount * avgAdDuration);
    const totalSeconds = hasCachedDuration
      ? parseTimeSavedToSeconds(cachedStats.total_ads_duration_display)
      : localVideoCount * avgAdDuration;

    return {
      userName: (userPayload && userPayload.username) || "匿名读者",
      videoCount:
        cachedStats && cachedStats.total_videos_with_ads !== undefined
          ? cachedStats.total_videos_with_ads
          : localVideoCount,
      timeSaved,
      totalSeconds,
    };
  }
  // endregion

  // region 海报绘制
  /**
   * 生成「白露未晞 · 把时间还给自己」和纸明信片 PNG Blob。
   * 内部异常直接上抛，由挂载层统一展示错误提示。
   * @param {{ userName: string, videoCount: number, timeSaved: string, totalSeconds?: number }} userStats
   * @returns {Promise<Blob>}
   */
  async function generateShareImage(userStats) {
    // 1. 解析外部 2.0 文案配置与暖色令牌真源
    const externalConfig = await adskipStorage.loadExternalConfig();
    const totalSeconds =
      typeof userStats.totalSeconds === "number"
        ? userStats.totalSeconds
        : parseTimeSavedToSeconds(userStats.timeSaved);
    const copy = resolvePosterCopy(totalSeconds, externalConfig?.post_setting);
    const palette = resolvePosterPalette();

    // 2. 并行预热本地字体并加载静态材质、主视觉、水彩晨露邮票图标、唯一印章、Logo 与暖深褐二维码
    const [, paperTileImg, reedDewImg, dewDropImg, sealImg, logoImg, qrCodeDataUrl] =
      await Promise.all([
        ensurePosterFontsReady(),
        loadExtensionImage("assets/stationery/paper_tile.webp"),
        loadPosterIllustration(copy.illustrationUrl),
        loadExtensionImage("icons/ui/matte_dew_drop.webp"),
        loadExtensionImage("assets/stationery/deco_seal_indew.webp"),
        loadExtensionImage("icons/icon48.png"),
        generateQRCode(SHARE_TARGET_URL, palette.qrHex),
      ]);
    const qrImg = await loadDataUrlImage(qrCodeDataUrl);

    // 3. 创建 800x1060 明信片画布
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("无法创建海报绘制上下文");
    }
    canvas.width = 800;
    canvas.height = 1060;

    // 4. 分层绘制明信片各区域
    drawPaperBase(ctx, canvas, palette, paperTileImg, reedDewImg);
    drawPosterHeader(ctx, palette, logoImg, dewDropImg, new Date());
    drawPosterHero(ctx, palette, copy, userStats);
    drawPosterFooter(ctx, palette, qrImg, logoImg, sealImg, userStats.userName);

    // 5. 导出 PNG Blob
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("海报导出为空"));
          }
        },
        "image/png",
        0.92,
      );
    });
  }

  /**
   * 绘制桌面衬底、和纸卡片、苇叶晨露主插画与四角定位框。
   */
  function drawPaperBase(ctx, canvas, palette, paperTileImg, reedDewImg) {
    ctx.fillStyle = palette.bgOuter;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cardX = 26;
    const cardY = 26;
    const cardW = canvas.width - 52;
    const cardH = canvas.height - 52;

    ctx.save();
    ctx.shadowColor = "rgba(100, 80, 60, 0.14)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = palette.bgPaper;
    roundRect(ctx, cardX, cardY, cardW, cardH, 10);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, cardX, cardY, cardW, cardH, 10);
    ctx.clip();

    if (paperTileImg) {
      ctx.save();
      const pattern = ctx.createPattern(paperTileImg, "repeat");
      if (pattern) {
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = pattern;
        ctx.fillRect(cardX, cardY, cardW, cardH);
      }
      ctx.restore();
    }

    if (reedDewImg) {
      const targetW = 668;
      const targetH = Math.round(
        (reedDewImg.height / reedDewImg.width) * targetW,
      );
      const drawX = cardX + cardW - targetW + 26;
      const drawY = cardY + cardH - targetH + 46;
      ctx.save();
      ctx.globalAlpha = 0.96;
      ctx.drawImage(reedDewImg, drawX, drawY, targetW, targetH);
      ctx.restore();
    }

    ctx.restore();

    drawOrnamentFrame(
      ctx,
      cardX + 16,
      cardY + 16,
      cardW - 32,
      cardH - 32,
      palette,
    );
  }

  /**
   * 绘制页眉：左侧 Logo 与暖深褐品牌名，右侧食间同源日期与微倾 8° 晨露小邮票（与右下印章零重复）。
   */
  function drawPosterHeader(ctx, palette, logoImg, dewDropImg, now) {
    const headerY = 66;
    if (logoImg) {
      ctx.drawImage(logoImg, 64, headerY, 48, 48);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = palette.textHeading;
    ctx.font = `600 28px ${POSTER_FONT_FAMILY}`;
    ctx.fillText("未晞手书 · InDew", 124, headerY + 34);

    const dayText = String(now.getDate()).padStart(2, "0");
    const ymText = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, "0")}`;

    ctx.textAlign = "right";
    ctx.fillStyle = palette.textMain;
    ctx.font = `500 32px ${HAND_FONT_FAMILY}`;
    ctx.fillText(dayText, 662, headerY + 26);

    ctx.fillStyle = palette.textMuted;
    ctx.font = `400 13px ${POSTER_FONT_FAMILY}`;
    ctx.fillText(ymText, 662, headerY + 46);

    // 右上角微倾 8° 复古相框邮票贴纸（内嵌水彩晨露，呼应家族视觉锚点且不重复印章）
    ctx.save();
    ctx.translate(704, headerY + 26);
    ctx.rotate((8 * Math.PI) / 180);
    ctx.shadowColor = "rgba(0, 0, 0, 0.06)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = palette.stickerBg;
    ctx.fillRect(-27, -32, 54, 64);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = palette.accentVermilion;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-27, -32, 54, 64);
    ctx.setLineDash([]);
    ctx.fillStyle = palette.sealInnerBg;
    ctx.fillRect(-21, -26, 42, 52);
    if (dewDropImg) {
      ctx.drawImage(dewDropImg, -14, -14, 28, 28);
    }
    ctx.restore();
  }

  /**
   * 绘制核心情绪区：刊物主标题、超大号暖朱砂省时数字与生活尺度换算。
   */
  function drawPosterHero(ctx, palette, copy, userStats) {
    const contentLeft = 74;
    drawFittedLeftText(
      ctx,
      copy.mainTitle,
      contentLeft,
      204,
      640,
      "700",
      44,
      30,
      palette.textMain,
    );

    ctx.textAlign = "left";
    ctx.fillStyle = palette.textHeading;
    ctx.font = `400 20px ${POSTER_FONT_FAMILY}`;
    ctx.fillText("累计省下的广告时间", contentLeft, 250);

    drawFittedLeftText(
      ctx,
      userStats.timeSaved,
      contentLeft - 2,
      352,
      650,
      "500",
      104,
      58,
      palette.accentVermilion,
      SERIF_FONT_FAMILY,
    );

    const videoText = `在 ${userStats.videoCount} 个含广告的视频里`;
    drawFittedLeftText(
      ctx,
      videoText,
      contentLeft,
      406,
      560,
      "500",
      24,
      18,
      palette.textMain,
    );

    if (copy.conversionText) {
      drawFittedLeftText(
        ctx,
        copy.conversionText,
        contentLeft,
        442,
        560,
        "400",
        19,
        15,
        palette.textHeading,
      );
    }
  }

  /**
   * 绘制页脚：左下微倾胶带二维码贴纸 + 右下唯一落款与朱红印章。
   */
  function drawPosterFooter(ctx, palette, qrImg, logoImg, sealImg, userName) {
    const stickerX = 68;
    const stickerY = 864;
    const stickerW = 248;
    const stickerH = 112;

    ctx.save();
    ctx.translate(stickerX + stickerW / 2, stickerY + stickerH / 2);
    ctx.rotate((-2 * Math.PI) / 180);

    ctx.shadowColor = "rgba(80, 62, 48, 0.14)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = palette.stickerBg;
    roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 5);
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = palette.stickerBorder;
    ctx.lineWidth = 1;
    roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 5);
    ctx.stroke();

    // 贴纸顶部居中半透明纸胶带
    ctx.save();
    ctx.translate(0, -stickerH / 2 - 1);
    ctx.rotate((2 * Math.PI) / 180);
    ctx.fillStyle = palette.posterTape;
    ctx.fillRect(-21, -8, 42, 15);
    ctx.restore();

    const qrSize = 86;
    const qrBoxX = -stickerW / 2 + 14;
    const qrBoxY = -qrSize / 2;
    if (qrImg) {
      ctx.drawImage(qrImg, qrBoxX, qrBoxY, qrSize, qrSize);
      if (logoImg) {
        const badgeR = 11;
        const badgeCx = qrBoxX + qrSize / 2;
        const badgeCy = qrBoxY + qrSize / 2;
        ctx.fillStyle = palette.stickerBg;
        ctx.beginPath();
        ctx.arc(badgeCx, badgeCy, badgeR + 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(
          logoImg,
          badgeCx - badgeR,
          badgeCy - badgeR,
          badgeR * 2,
          badgeR * 2,
        );
      }
    } else {
      ctx.fillStyle = palette.bgOuter;
      ctx.fillRect(qrBoxX, qrBoxY, qrSize, qrSize);
      ctx.fillStyle = palette.textHeading;
      ctx.font = `400 12px ${POSTER_FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText("QR", qrBoxX + qrSize / 2, qrBoxY + qrSize / 2 + 4);
    }

    const brandX = qrBoxX + qrSize + 14;
    ctx.textAlign = "left";
    ctx.fillStyle = palette.textMain;
    ctx.font = `600 22px ${POSTER_FONT_FAMILY}`;
    ctx.fillText("未晞手书", brandX, 2);
    ctx.fillStyle = palette.textHeading;
    ctx.font = `400 12px ${POSTER_FONT_FAMILY}`;
    ctx.fillText("扫码洁净观影", brandX, 24);
    ctx.restore();

    // 右下角：全画布唯一一枚朱红印章与手书人落款（轻柔纸色光晕保证草叶上的可读性）
    const sealCx = 708;
    const sealCy = 930;
    const sealR = 25;

    ctx.save();
    ctx.textAlign = "right";
    ctx.shadowColor = "rgba(253, 251, 249, 0.94)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = palette.textHeading;
    ctx.font = `400 14px ${SERIF_FONT_FAMILY}`;
    ctx.fillText("Recorded by", sealCx - sealR - 14, sealCy - 8);

    ctx.fillStyle = palette.textMain;
    ctx.font = `600 26px ${POSTER_FONT_FAMILY}`;
    ctx.fillText(userName, sealCx - sealR - 14, sealCy + 22);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;

    ctx.shadowColor = "rgba(100, 80, 60, 0.12)";
    ctx.shadowBlur = 8;
    ctx.fillStyle = palette.stickerBg;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy + 4, sealR + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";

    ctx.fillStyle = palette.sealInnerBg;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy + 4, sealR, 0, Math.PI * 2);
    ctx.fill();

    if (sealImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(sealCx, sealCy + 4, sealR - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        sealImg,
        sealCx - (sealR - 3),
        sealCy + 4 - (sealR - 3),
        (sealR - 3) * 2,
        (sealR - 3) * 2,
      );
      ctx.restore();
    }
    ctx.restore();
  }
  // endregion

  // region 资源与工具
  /**
   * 严格从 styles/tokens.css 读取实时暖色令牌（单一真源，不维护第二份硬编码副本）。
   */
  function resolvePosterPalette() {
    const styles = getComputedStyle(document.documentElement);
    const textHeading = readRequiredToken(styles, "--indew-text-heading");

    return {
      bgOuter: readRequiredToken(styles, "--indew-bg-outer"),
      bgPaper: readRequiredToken(styles, "--indew-bg-paper"),
      textMain: readRequiredToken(styles, "--indew-text-main"),
      textHeading,
      textMuted: readRequiredToken(styles, "--indew-text-muted"),
      accentVermilion: readRequiredToken(styles, "--indew-vermilion"),
      stickerBorder: readRequiredToken(styles, "--indew-border"),
      posterFrame: readRequiredToken(styles, "--indew-poster-frame"),
      stickerBg: readRequiredToken(styles, "--indew-poster-sticker-bg"),
      sealInnerBg: readRequiredToken(styles, "--indew-poster-seal-bg"),
      posterTape: readRequiredToken(styles, "--indew-poster-tape"),
      qrHex: normalizeHexParam(textHeading),
    };
  }

  function readRequiredToken(styles, varName) {
    const value = styles.getPropertyValue(varName).trim();
    if (!value) {
      throw new Error(`缺少样式令牌: ${varName}`);
    }
    return value;
  }

  function normalizeHexParam(color) {
    const cleaned = String(color || "")
      .trim()
      .replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(cleaned)) {
      throw new Error(`无效的十六进制颜色令牌: ${color}`);
    }
    return cleaned;
  }

  function escapeText(raw) {
    return String(raw === null || raw === undefined ? "" : raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * 显式预热本地 @font-face 字体，避免 Canvas 首次落笔回退到系统字体。
   */
  async function ensurePosterFontsReady() {
    if (!document.fonts) {
      return;
    }
    await Promise.all([
      document.fonts.load('400 32px "Patrick Hand"'),
      document.fonts.load('500 104px "Lora"'),
      document.fonts.load('600 44px "Lora"'),
    ]);
    await document.fonts.ready;
  }

  function loadExtensionImage(relPath) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = chrome.runtime.getURL(relPath);
    });
  }

  async function loadPosterIllustration(remoteUrl) {
    if (remoteUrl && /^https:\/\//i.test(remoteUrl)) {
      const remoteImg = await new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = remoteUrl;
      });
      if (remoteImg) {
        return remoteImg;
      }
    }
    return loadExtensionImage("assets/stationery/poster_reed_dew.webp");
  }

  function loadDataUrlImage(dataUrl) {
    if (!dataUrl) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function generateQRCode(text, hexColor) {
    const safeColor = normalizeHexParam(hexColor);
    const qrApiUrl =
      "https://api.qrserver.com/v1/create-qr-code/" +
      `?size=220x220&color=${safeColor}&bgcolor=ffffff&ecc=H&margin=2&data=${encodeURIComponent(text)}`;

    try {
      const response = await fetch(qrApiUrl);
      if (!response.ok) {
        return null;
      }
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.warn("[未晞手书] 生成二维码失败:", error);
      return null;
    }
  }

  async function copyBlobToClipboard(blob) {
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== "function" ||
      typeof ClipboardItem !== "function"
    ) {
      return false;
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      return true;
    } catch (error) {
      console.warn("[未晞手书] 复制海报图片失败:", error);
      return false;
    }
  }

  function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /**
   * 绘制对齐食间手书工艺的双层细线衬框与四角外切顶点相接空心方块。
   */
  function drawOrnamentFrame(ctx, x, y, width, height, palette) {
    ctx.save();
    ctx.strokeStyle = palette.posterFrame;
    ctx.lineWidth = 1;
    // 外层 1px 实线框
    ctx.strokeRect(x, y, width, height);
    // 内层 1px 实线框（与外层间距 2px，对应 CSS top/left: 2px + 1px 边框）
    ctx.strokeRect(x + 3, y + 3, width - 6, height - 6);

    // 四个外切顶点相接空心小正方形（5x5）
    const sq = 5;
    ctx.fillStyle = palette.bgPaper;
    const corners = [
      [x - sq, y - sq],
      [x + width, y - sq],
      [x - sq, y + height],
      [x + width, y + height],
    ];
    corners.forEach(([cx, cy]) => {
      ctx.fillRect(cx, cy, sq, sq);
      ctx.strokeRect(cx, cy, sq, sq);
    });
    ctx.restore();
  }

  function drawFittedLeftText(
    ctx,
    text,
    x,
    y,
    maxWidth,
    fontWeight,
    initialSize,
    minSize,
    color,
    fontFamily = POSTER_FONT_FAMILY,
  ) {
    let size = initialSize;
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    while (size >= minSize) {
      ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
      if (ctx.measureText(text).width <= maxWidth) {
        break;
      }
      size -= 2;
    }
    ctx.fillText(text, x, y);
  }
  // endregion

  globalScope.IndewSharePoster = {
    mount,
    buildSharePosterMarkup,
    _pure: {
      stripDecorativeEmoji,
      parseTimeSavedToSeconds,
      formatDurationForPoster,
      resolvePosterCopy,
      POSTER_TIERS,
      CONVERSION_SCALES,
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
