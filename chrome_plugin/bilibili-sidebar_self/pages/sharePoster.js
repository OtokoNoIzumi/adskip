/**
 * sharePoster.js - 分享海报业务模块（Popup 独立业务能力）
 * 职责：拉取分享统计、匹配文案档位、拉取高容错暖梅红二维码、绘制「食间手书」同款刊物级手账明信片
 */
(function (globalScope) {
  "use strict";

  const SHARE_TARGET_URL =
    "https://otokonoizumi.github.io/?source=adskip-post#projects";
  const POSTER_FONT_FAMILY =
    '"LXGW WenKai", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const SERIF_FONT_FAMILY =
    '"Georgia", "Noto Serif SC", "Songti SC", serif';

  /**
   * 去除配置文案开头/末尾的系统扁平 Emoji，保持刊物排版洁净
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
   * 加载插件包内静态图片（加载失败返回 null，保证降级不阻塞海报导出）
   * @param {string} relPath
   * @returns {Promise<HTMLImageElement | null>}
   */
  function loadExtensionImage(relPath) {
    return new Promise((resolve) => {
      if (
        typeof chrome === "undefined" ||
        !chrome.runtime ||
        typeof chrome.runtime.getURL !== "function"
      ) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = chrome.runtime.getURL(relPath);
    });
  }

  /**
   * 从 dataURL 加载图片（供二维码使用）
   * @param {string | null} dataUrl
   * @returns {Promise<HTMLImageElement | null>}
   */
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

  /**
   * 获取用于分享的用户统计数据
   * @param {Function} getUserPayload
   * @returns {Promise<Object>}
   */
  async function getShareUserStats(getUserPayload) {
    try {
      const localVideoCount =
        await adskipStorage.getLocalVideosProcessedCount();
      const cachedStats = await adskipStorage.getUserStatsCache();
      const userPayload = await getUserPayload();

      let timeSavedDisplay = "0秒";
      if (cachedStats && cachedStats.total_ads_duration_display) {
        timeSavedDisplay = cachedStats.total_ads_duration_display;
      } else {
        const avgAdDuration = 30;
        const timeSavedSeconds = localVideoCount * avgAdDuration;
        const timeSavedMinutes = Math.floor(timeSavedSeconds / 60);
        const timeSavedHours = Math.floor(timeSavedMinutes / 60);

        if (timeSavedHours > 0) {
          timeSavedDisplay = `${timeSavedHours}小时${timeSavedMinutes % 60}分钟`;
        } else if (timeSavedMinutes > 0) {
          timeSavedDisplay = `${timeSavedMinutes}分钟`;
        } else {
          timeSavedDisplay = `${timeSavedSeconds}秒`;
        }
      }

      return {
        userName: userPayload.username || "匿名读者",
        videoCount:
          cachedStats && cachedStats.total_videos_with_ads !== undefined
            ? cachedStats.total_videos_with_ads
            : localVideoCount,
        timeSaved: timeSavedDisplay,
        apiRequests: cachedStats ? cachedStats.total_gemini_requests || 0 : 0,
        accountType: cachedStats
          ? cachedStats.account_type_display || "免费用户"
          : "免费用户",
      };
    } catch (error) {
      console.log("获取分享数据失败:", error);
      return {
        userName: "匿名读者",
        videoCount: 0,
        timeSaved: "0秒",
        apiRequests: 0,
        accountType: "免费用户",
      };
    }
  }

  /**
   * 生成高容错暖梅红二维码（纯白相纸底，方便中央嵌入小徽标）
   * @param {string} text
   * @returns {Promise<string | null>}
   */
  async function generateQRCode(text) {
    const qrApiUrl =
      "https://api.qrserver.com/v1/create-qr-code/" +
      `?size=220x220&color=c95a7a&bgcolor=ffffff&ecc=H&margin=2&data=${encodeURIComponent(text)}`;

    try {
      const response = await fetch(qrApiUrl);
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.log("生成QR码失败:", error);
      return null;
    }
  }

  /**
   * 绘制圆角矩形路径
   */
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
   * 绘制食间手书同款极细出版物外框与四角小方点定位饰
   */
  function drawOrnamentFrame(ctx, x, y, width, height) {
    ctx.save();
    ctx.strokeStyle = "rgba(182, 166, 148, 0.52)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);

    const sq = 6;
    ctx.fillStyle = "#fdfbf7";
    ctx.strokeStyle = "rgba(182, 166, 148, 0.72)";
    const corners = [
      [x - sq / 2, y - sq / 2],
      [x + width - sq / 2, y - sq / 2],
      [x - sq / 2, y + height - sq / 2],
      [x + width - sq / 2, y + height - sq / 2],
    ];
    corners.forEach(([cx, cy]) => {
      ctx.fillRect(cx, cy, sq, sq);
      ctx.strokeRect(cx, cy, sq, sq);
    });
    ctx.restore();
  }

  /**
   * 解析时间字符串为总秒数（支持 HH:MM:SS / MM:SS / 纯秒数）
   * @param {string|number} timeSaved
   * @returns {number}
   */
  function parseTimeSavedToSeconds(timeSaved) {
    if (typeof timeSaved === "number") {
      return Math.max(0, timeSaved);
    }

    if (typeof timeSaved === "string") {
      const timeStr = timeSaved.trim();
      const timeMatch = timeStr.match(/^(\d+):(\d+):(\d+)$|^(\d+):(\d+)$/);
      if (timeMatch) {
        if (
          timeMatch[1] !== undefined &&
          timeMatch[2] !== undefined &&
          timeMatch[3] !== undefined
        ) {
          return (
            parseInt(timeMatch[1], 10) * 3600 +
            parseInt(timeMatch[2], 10) * 60 +
            parseInt(timeMatch[3], 10)
          );
        }
        if (timeMatch[4] !== undefined && timeMatch[5] !== undefined) {
          return (
            parseInt(timeMatch[4], 10) * 60 + parseInt(timeMatch[5], 10)
          );
        }
      }

      const directNum = parseFloat(timeStr);
      if (!isNaN(directNum)) {
        return Math.max(0, directNum);
      }
    }

    console.warn("无法解析时间格式:", timeSaved);
    return 0;
  }

  /**
   * 根据节省时长匹配海报配置档位
   */
  function matchPostConfigByTime(totalSeconds, postSettings) {
    try {
      if (
        !postSettings ||
        !postSettings.ranges ||
        !Array.isArray(postSettings.ranges)
      ) {
        return postSettings?.default || {};
      }

      for (const range of postSettings.ranges) {
        const minSeconds = range.min_seconds || 0;
        const maxSeconds = range.max_seconds;
        const inRange =
          totalSeconds >= minSeconds &&
          (maxSeconds === undefined || totalSeconds <= maxSeconds);

        if (
          inRange &&
          range.options &&
          Array.isArray(range.options) &&
          range.options.length > 0
        ) {
          const randomIndex = Math.floor(Math.random() * range.options.length);
          return range.options[randomIndex];
        }
      }

      return postSettings.default || {};
    } catch (error) {
      console.error("匹配海报配置时出错:", error);
      return postSettings?.default || {};
    }
  }

  /**
   * 计算等价换算文案
   */
  function calculateConversionText(totalSeconds, unitMinutes, template) {
    try {
      if (!unitMinutes || unitMinutes <= 0) {
        return "";
      }
      const count = Math.floor(totalSeconds / (unitMinutes * 60));
      if (count <= 0) {
        return "";
      }
      return template.replace("{count}", count);
    } catch (error) {
      console.error("计算换算文案时出错:", error);
      return "";
    }
  }

  /**
   * 居中绘制自适应字号单行文本，避免长标题溢出画布边界
   */
  function drawFittedCenteredText(
    ctx,
    text,
    x,
    y,
    maxWidth,
    fontWeight,
    initialSize,
    minSize,
    color,
    fontFamily = POSTER_FONT_FAMILY
  ) {
    let size = initialSize;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    while (size >= minSize) {
      ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
      if (ctx.measureText(text).width <= maxWidth) {
        break;
      }
      size -= 2;
    }
    ctx.fillText(text, x, y);
  }

  /**
   * 居中多行折行绘制（用于双栏指标副文案与换算文案）
   */
  function drawWrappedCenteredText(
    ctx,
    text,
    centerX,
    startY,
    maxWidth,
    lineHeight,
    maxLines,
    font,
    color
  ) {
    ctx.save();
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    const chars = Array.from(String(text || ""));
    const lines = [];
    let current = "";
    for (const ch of chars) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length === maxLines) {
          break;
        }
      } else {
        current = next;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    }
    lines.forEach((line, idx) => {
      ctx.fillText(line, centerX, startY + idx * lineHeight);
    });
    ctx.restore();
  }

  /**
   * 生成「食间手书」同款刊物级手账明信片 PNG Blob
   * @param {Object} userStats
   * @returns {Promise<Blob>}
   */
  async function generateShareImage(userStats) {
    try {
      const externalConfig = await adskipStorage.loadExternalConfig();
      const postSettings = externalConfig?.post_setting || {};

      const totalSeconds = parseTimeSavedToSeconds(userStats.timeSaved);
      const selectedConfig = matchPostConfigByTime(totalSeconds, postSettings);

      const config = {
        main_title: stripDecorativeEmoji(
          selectedConfig.main_title || "重新爱上了没广告的B站~"
        ),
        sub_title: stripDecorativeEmoji(
          selectedConfig.sub_title || "朋友们，这波操作你们学会了吗"
        ),
        description: stripDecorativeEmoji(
          selectedConfig.description || "今天也是没被广告打扰的一天"
        ),
        conversion_unit_minutes: selectedConfig.conversion_unit_minutes || 1,
        conversion_template:
          selectedConfig.conversion_template || "相当于伸了 {count} 次懒腰",
        video_count_template:
          selectedConfig.video_count_template ||
          "在 {count} 个含广告视频里进行了跃迁",
      };

      const [
        paperTileImg,
        sealImg,
        logoImg,
        subtitlesIconImg,
        giftIconImg,
        qrCodeDataUrl,
      ] = await Promise.all([
        loadExtensionImage("assets/stationery/paper_tile.webp"),
        loadExtensionImage("assets/stationery/deco_seal_indew.webp"),
        loadExtensionImage("icons/icon48.png"),
        loadExtensionImage("icons/ui/matte_subtitles.webp"),
        loadExtensionImage("icons/ui/matte_achievement_gift.webp"),
        generateQRCode(SHARE_TARGET_URL),
      ]);

      try {
        await fetch("https://api.counterapi.dev/v2/adskip/share-post/up", {
          method: "GET",
        });
      } catch (error) {
        console.log("countapi统计失败:", error);
      }

      const qrImg = await loadDataUrlImage(qrCodeDataUrl);

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = 800;
      canvas.height = 1060;

      // 1. 桌面暖灰亚麻衬底
      ctx.fillStyle = "#F2EFEB";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 2. 明信片主体（象牙白 #FDFBF7 + 极轻和纸微纹 + 桌面柔影）
      const cardX = 28;
      const cardY = 28;
      const cardW = canvas.width - 56;
      const cardH = canvas.height - 56;

      ctx.save();
      ctx.shadowColor = "rgba(100, 80, 60, 0.14)";
      ctx.shadowBlur = 32;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = "#FDFBF7";
      roundRect(ctx, cardX, cardY, cardW, cardH, 10);
      ctx.fill();
      ctx.restore();

      if (paperTileImg) {
        ctx.save();
        roundRect(ctx, cardX, cardY, cardW, cardH, 10);
        ctx.clip();
        const pattern = ctx.createPattern(paperTileImg, "repeat");
        if (pattern) {
          ctx.globalAlpha = 0.24;
          ctx.fillStyle = pattern;
          ctx.fillRect(cardX, cardY, cardW, cardH);
        }
        ctx.restore();
      }

      // 极细双线印刷定位外框（内缩 14px，四角方框装饰）
      drawOrnamentFrame(ctx, cardX + 14, cardY + 14, cardW - 28, cardH - 28);

      // 3. 非对称编辑部页眉（左：Logo + 品牌标；右：当日邮戳日期 + 微倾 8° 邮票贴纸）
      const headerY = 66;
      if (logoImg) {
        ctx.drawImage(logoImg, 66, headerY, 52, 52);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#c95a7a";
      ctx.font = `600 31px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("未晞手书 · InDew", 132, headerY + 30);

      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 16px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("你的随身 B站观影手账", 134, headerY + 56);

      const now = new Date();
      const dayText = String(now.getDate());
      const ymText = `${now.getFullYear()}.${now.getMonth() + 1}`;
      ctx.textAlign = "right";
      ctx.fillStyle = "#4a3e35";
      ctx.font = `500 34px ${SERIF_FONT_FAMILY}`;
      ctx.fillText(dayText, 664, headerY + 30);
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 15px ${POSTER_FONT_FAMILY}`;
      ctx.fillText(ymText, 664, headerY + 52);

      // 右上角微倾 8° 复古相框邮票贴纸
      ctx.save();
      ctx.translate(706, headerY + 28);
      ctx.rotate((8 * Math.PI) / 180);
      ctx.shadowColor = "rgba(0, 0, 0, 0.06)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-27, -32, 54, 64);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "#c95a7a";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(-27, -32, 54, 64);
      ctx.setLineDash([]);
      ctx.fillStyle = "#F7EFE5";
      ctx.fillRect(-21, -26, 42, 52);
      if (sealImg) {
        ctx.globalAlpha = 0.88;
        ctx.drawImage(sealImg, -16, -16, 32, 32);
      }
      ctx.restore();

      // 4. 洁白内页成就卡（充足留白、极轻阴影、精细排版层级）
      const sheetX = 62;
      const sheetY = 158;
      const sheetW = 676;
      const sheetH = 562;

      ctx.save();
      ctx.shadowColor = "rgba(100, 80, 60, 0.05)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
      roundRect(ctx, sheetX, sheetY, sheetW, sheetH, 12);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(201, 90, 122, 0.1)";
      ctx.lineWidth = 1;
      roundRect(ctx, sheetX, sheetY, sheetW, sheetH, 12);
      ctx.stroke();
      ctx.restore();

      // 卡片内眉标与主题标题区
      ctx.textAlign = "center";
      ctx.fillStyle = "#a69888";
      ctx.font = `500 12px ${SERIF_FONT_FAMILY}`;
      ctx.fillText("VIEWING ACHIEVEMENT · 观影手记", canvas.width / 2, sheetY + 38);

      drawFittedCenteredText(
        ctx,
        config.main_title,
        canvas.width / 2,
        sheetY + 86,
        590,
        "600",
        33,
        24,
        "#4a3e35"
      );

      if (config.sub_title) {
        drawFittedCenteredText(
          ctx,
          config.sub_title,
          canvas.width / 2,
          sheetY + 124,
          590,
          "500",
          20,
          16,
          "#c95a7a"
        );
      }

      if (config.description) {
        drawFittedCenteredText(
          ctx,
          config.description,
          canvas.width / 2,
          sheetY + 156,
          590,
          "400",
          16,
          14,
          "#8c7f70"
        );
      }

      // 极细分割线
      ctx.save();
      ctx.strokeStyle = "rgba(182, 166, 148, 0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sheetX + 68, sheetY + 184);
      ctx.lineTo(sheetX + sheetW - 68, sheetY + 184);
      ctx.stroke();
      ctx.restore();

      // Hero 主视觉指标：累计节省广告时间
      ctx.textAlign = "center";
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 15px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("累计为您节省广告时间", canvas.width / 2, sheetY + 226);

      drawFittedCenteredText(
        ctx,
        userStats.timeSaved,
        canvas.width / 2,
        sheetY + 300,
        560,
        "600",
        62,
        36,
        "#c95a7a",
        `"Helvetica Neue", "PingFang SC", ${POSTER_FONT_FAMILY}`
      );

      // 轻盈节奏刻度条（模拟刊物数据条视觉节奏）
      const barW = 320;
      const barH = 6;
      const barX = (canvas.width - barW) / 2;
      const barY = sheetY + 324;
      const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      barGrad.addColorStop(0, "#e9a5b8");
      barGrad.addColorStop(0.55, "#c95a7a");
      barGrad.addColorStop(1, "#e28d6b");
      ctx.fillStyle = barGrad;
      roundRect(ctx, barX, barY, barW, barH, 3);
      ctx.fill();

      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        const tickX = barX + (barW / 4) * i;
        ctx.beginPath();
        ctx.moveTo(tickX, barY);
        ctx.lineTo(tickX, barY + barH);
        ctx.stroke();
      }

      // 底部双栏轻盈指标卡
      const colGap = 18;
      const colW = (sheetW - 64 - colGap) / 2;
      const colH = 148;
      const colY = sheetY + 372;
      const leftColX = sheetX + 32;
      const rightColX = leftColX + colW + colGap;

      [leftColX, rightColX].forEach((cx) => {
        ctx.fillStyle = "#fcfaf7";
        roundRect(ctx, cx, colY, colW, colH, 10);
        ctx.fill();
        ctx.strokeStyle = "rgba(201, 90, 122, 0.1)";
        ctx.lineWidth = 1;
        roundRect(ctx, cx, colY, colW, colH, 10);
        ctx.stroke();
      });

      // 左栏：品味视频数
      const leftCenter = leftColX + colW / 2;
      if (subtitlesIconImg) {
        ctx.drawImage(subtitlesIconImg, leftCenter - 46, colY + 20, 18, 18);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 14px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("专注品味视频", leftCenter - 22, colY + 34);

      drawFittedCenteredText(
        ctx,
        `${userStats.videoCount} 个`,
        leftCenter,
        colY + 84,
        colW - 36,
        "600",
        32,
        24,
        "#4a3e35"
      );

      const videoNote = stripDecorativeEmoji(
        config.video_count_template.replace("{count}", userStats.videoCount)
      );
      drawWrappedCenteredText(
        ctx,
        videoNote,
        leftCenter,
        colY + 114,
        colW - 36,
        18,
        2,
        `400 13px ${POSTER_FONT_FAMILY}`,
        "#8c7f70"
      );

      // 右栏：等价时光换算
      const rightCenter = rightColX + colW / 2;
      if (giftIconImg) {
        ctx.drawImage(giftIconImg, rightCenter - 46, colY + 20, 18, 18);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 14px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("等价时光换算", rightCenter - 22, colY + 34);

      const conversionText = stripDecorativeEmoji(
        calculateConversionText(
          totalSeconds,
          config.conversion_unit_minutes,
          config.conversion_template
        )
      );
      drawWrappedCenteredText(
        ctx,
        conversionText || "每一刻都远离广告喧嚣",
        rightCenter,
        colY + 78,
        colW - 40,
        26,
        2,
        `500 19px ${POSTER_FONT_FAMILY}`,
        "#5c4e44"
      );

      // 5. 食间手书同款页脚（横向虚线 + 左侧胶带倾斜二维码贴纸 & Slogan + 右侧 Recorded by 署名）
      const footerLineY = 758;
      ctx.save();
      ctx.strokeStyle = "#dcd3c6";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(64, footerLineY);
      ctx.lineTo(canvas.width - 64, footerLineY);
      ctx.stroke();
      ctx.restore();

      // 左下：微倾 -2° 白相纸二维码贴纸
      const stickerX = 72;
      const stickerY = 796;
      const stickerW = 310;
      const stickerH = 114;

      ctx.save();
      ctx.translate(stickerX + stickerW / 2, stickerY + stickerH / 2);
      ctx.rotate((-2 * Math.PI) / 180);

      ctx.shadowColor = "rgba(100, 80, 60, 0.09)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = "#ffffff";
      roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 4);
      ctx.fill();

      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "#f0ece1";
      ctx.lineWidth = 1;
      roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 4);
      ctx.stroke();

      // 贴纸顶部居中微倾 3° 的半透明米色纸胶带
      ctx.save();
      ctx.translate(0, -stickerH / 2 - 1);
      ctx.rotate((3 * Math.PI) / 180);
      ctx.shadowColor = "rgba(0, 0, 0, 0.06)";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = "rgba(220, 210, 195, 0.86)";
      ctx.fillRect(-23, -8, 46, 16);
      ctx.restore();

      // 贴纸左侧二维码（高容错暖梅红）+ 中央嵌入式迷你徽标
      const qrSize = 86;
      const qrBoxX = -stickerW / 2 + 16;
      const qrBoxY = -qrSize / 2;
      if (qrImg) {
        ctx.drawImage(qrImg, qrBoxX, qrBoxY, qrSize, qrSize);
        if (logoImg) {
          const badgeR = 12;
          const badgeCx = qrBoxX + qrSize / 2;
          const badgeCy = qrBoxY + qrSize / 2;
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(badgeCx, badgeCy, badgeR + 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.drawImage(
            logoImg,
            badgeCx - badgeR,
            badgeCy - badgeR,
            badgeR * 2,
            badgeR * 2
          );
        }
      } else {
        ctx.fillStyle = "#f6f0ea";
        ctx.fillRect(qrBoxX, qrBoxY, qrSize, qrSize);
        ctx.fillStyle = "#8c7f70";
        ctx.font = `400 12px ${POSTER_FONT_FAMILY}`;
        ctx.textAlign = "center";
        ctx.fillText("QR", qrBoxX + qrSize / 2, qrBoxY + qrSize / 2 + 4);
      }

      // 贴纸右侧左对齐引导文案
      const textX = qrBoxX + qrSize + 14;
      ctx.textAlign = "left";
      ctx.font = `400 15px ${POSTER_FONT_FAMILY}`;
      ctx.fillStyle = "#7A6F60";
      ctx.fillText("扫码体验 ", textX, -8);
      const prefixW = ctx.measureText("扫码体验 ").width;
      ctx.font = `700 16px ${POSTER_FONT_FAMILY}`;
      ctx.fillStyle = "#c95a7a";
      ctx.fillText("告别广告", textX + prefixW, -8);

      ctx.font = `400 15px ${POSTER_FONT_FAMILY}`;
      ctx.fillStyle = "#7A6F60";
      ctx.fillText("的 B站纯净观影手账", textX, 18);

      ctx.restore();

      // 贴纸下方微倾 -1° 手写感 Slogan
      ctx.save();
      ctx.translate(82, 956);
      ctx.rotate((-1 * Math.PI) / 180);
      ctx.textAlign = "left";
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 18px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("♪(´▽｀) 守护您的观影情绪", 0, 0);
      ctx.restore();

      // 右下：Recorded by + 用户名 + 圆形红泥印章徽标
      const avatarX = 708;
      const avatarY = 918;
      const avatarR = 26;

      ctx.save();
      ctx.textAlign = "right";
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 14px ${SERIF_FONT_FAMILY}`;
      ctx.fillText("Recorded by", avatarX - avatarR - 14, avatarY - 6);

      ctx.fillStyle = "#4a3e35";
      ctx.font = `500 26px ${POSTER_FONT_FAMILY}`;
      ctx.fillText(userStats.userName, avatarX - avatarR - 14, avatarY + 24);

      ctx.shadowColor = "rgba(100, 80, 60, 0.12)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(avatarX, avatarY + 4, avatarR + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = "transparent";

      ctx.fillStyle = "#faf3eb";
      ctx.beginPath();
      ctx.arc(avatarX, avatarY + 4, avatarR, 0, Math.PI * 2);
      ctx.fill();

      if (sealImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX, avatarY + 4, avatarR - 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(
          sealImg,
          avatarX - (avatarR - 3),
          avatarY + 4 - (avatarR - 3),
          (avatarR - 3) * 2,
          (avatarR - 3) * 2
        );
        ctx.restore();
      }
      ctx.restore();

      return await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/png", 0.92);
      });
    } catch (error) {
      console.error("生成分享图片时出错:", error);

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = 800;
      canvas.height = 1060;

      ctx.fillStyle = "#FDFBF7";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#c95a7a";
      ctx.font = `600 34px ${POSTER_FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText("生成海报时出错，请稍后重试", canvas.width / 2, canvas.height / 2);

      return await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/png", 0.92);
      });
    }
  }

  /**
   * 展示生成的分享海报及下载按钮（全部样式归口到 popup.css）
   * @param {HTMLElement} shareStatus
   * @param {Blob} imageBlob
   */
  async function displayShareImage(shareStatus, imageBlob) {
    try {
      const imageUrl = URL.createObjectURL(imageBlob);

      const previewImg = document.createElement("img");
      previewImg.src = imageUrl;
      previewImg.alt = "未晞手书分享海报";
      previewImg.className = "share-preview-img";

      const downloadLink = document.createElement("a");
      downloadLink.href = imageUrl;
      downloadLink.download = `未晞手书_分享海报_${Date.now()}.png`;
      downloadLink.className = "share-download-btn";
      downloadLink.innerHTML = `${IconManager.render("export_md", "sm indew-icon-inline")}保存到本地`;

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "share-actions-row";
      actionsDiv.appendChild(downloadLink);

      const successText = document.createElement("div");
      successText.className = "share-success-note";
      successText.innerHTML = `${IconManager.render("check", "sm indew-icon-inline")}分享海报已绘制完成`;

      shareStatus.className = "share-status-box is-success";
      shareStatus.innerHTML = "";
      shareStatus.appendChild(previewImg);
      shareStatus.appendChild(actionsDiv);
      shareStatus.appendChild(successText);
      shareStatus.style.display = "block";

      setTimeout(() => {
        URL.revokeObjectURL(imageUrl);
      }, 300000);
    } catch (error) {
      console.log("显示分享图片失败:", error);
      shareStatus.className = "share-status-box is-error";
      shareStatus.innerHTML = `${IconManager.render("error", "sm indew-icon-inline")}显示图片失败`;
      shareStatus.style.display = "block";
    }
  }

  /**
   * 挂载分享海报交互到指定按钮和状态容器
   * @param {{ shareButton: HTMLButtonElement, shareStatus: HTMLElement, getUserPayload: Function }} options
   */
  function mount({ shareButton, shareStatus, getUserPayload }) {
    if (!shareButton || !shareStatus || typeof getUserPayload !== "function") {
      return;
    }

    shareButton.addEventListener("click", async () => {
      try {
        shareButton.disabled = true;
        shareButton.innerHTML = `${IconManager.render("refresh", "sm indew-icon-inline")}绘制中...`;
        shareStatus.className = "share-status-box is-loading";
        shareStatus.style.display = "block";
        shareStatus.textContent = "正在绘制手账海报，请稍候...";

        await adskipStorage.incrementShareClickCount();
        const userStats = await getShareUserStats(getUserPayload);
        const shareImage = await generateShareImage(userStats);
        await displayShareImage(shareStatus, shareImage);
      } catch (error) {
        console.log("生成分享图片失败:", error);
        shareStatus.className = "share-status-box is-error";
        shareStatus.style.display = "block";
        shareStatus.innerHTML = `${IconManager.render("error", "sm indew-icon-inline")}生成失败，请稍后重试`;
      } finally {
        shareButton.disabled = false;
        // 与初始按钮保持一致：右侧由 CSS ::after 承载红泥火漆封，中间不叠加额外信封图标
        shareButton.textContent = "分享给朋友";
      }
    });
  }

  globalScope.IndewSharePoster = { mount };
})(window);
