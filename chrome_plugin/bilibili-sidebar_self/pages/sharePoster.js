/**
 * sharePoster.js - 分享海报业务模块（Popup 独立业务能力）
 * 职责：拉取分享统计、匹配文案档位、拉取高容错梅红二维码、绘制「白露未晞 · 把时间还给自己」出版物明信片
 */
(function (globalScope) {
  "use strict";

  const SHARE_TARGET_URL =
    "https://otokonoizumi.github.io/?source=adskip-post#projects";
  const POSTER_FONT_FAMILY =
    '"LXGW WenKai", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const SERIF_FONT_FAMILY =
    '"Georgia", "Times New Roman", "Songti SC", "Noto Serif SC", serif';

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
   * 优先加载服务端下发的远端限定插画，失败时自动回退内置「苇叶晨露」插画
   * @param {string | undefined} remoteUrl
   * @returns {Promise<HTMLImageElement | null>}
   */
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
   * 生成高容错深梅红二维码（纯白相纸底，方便中央嵌入小徽标）
   * @param {string} text
   * @returns {Promise<string | null>}
   */
  async function generateQRCode(text) {
    const qrApiUrl =
      "https://api.qrserver.com/v1/create-qr-code/" +
      `?size=220x220&color=8f2d4b&bgcolor=ffffff&ecc=H&margin=2&data=${encodeURIComponent(text)}`;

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
   * 绘制极细出版物外框与四角小方点定位饰
   */
  function drawOrnamentFrame(ctx, x, y, width, height) {
    ctx.save();
    ctx.strokeStyle = "rgba(182, 166, 148, 0.45)";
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
   * 左对齐自适应字号单行文本，防止长数字或标题溢出右边界
   */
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
    fontFamily = POSTER_FONT_FAMILY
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

  /**
   * 生成「白露未晞 · 把时间还给自己」出版物级手账明信片 PNG Blob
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
          selectedConfig.main_title || "把时间还给自己"
        ),
        conversion_unit_minutes: selectedConfig.conversion_unit_minutes || 1,
        conversion_template:
          selectedConfig.conversion_template || "相当于伸了 {count} 次懒腰",
        illustration_url: selectedConfig.illustration_url,
      };

      const [
        paperTileImg,
        reedDewImg,
        sealImg,
        logoImg,
        qrCodeDataUrl,
      ] = await Promise.all([
        loadExtensionImage("assets/stationery/paper_tile.webp"),
        loadPosterIllustration(config.illustration_url),
        loadExtensionImage("assets/stationery/deco_seal_indew.webp"),
        loadExtensionImage("icons/icon48.png"),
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
      const cardX = 26;
      const cardY = 26;
      const cardW = canvas.width - 52;
      const cardH = canvas.height - 52;

      ctx.save();
      ctx.shadowColor = "rgba(100, 80, 60, 0.14)";
      ctx.shadowBlur = 32;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = "#FDFBF7";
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

      // 3. 中下部与右侧铺放「白露未晞 · 苇叶托晨露」主视觉无字插画（自然避让左上文本区与大号数字）
      if (reedDewImg) {
        const targetW = 668;
        const targetH = Math.round((reedDewImg.height / reedDewImg.width) * targetW);
        const drawX = cardX + cardW - targetW + 26;
        const drawY = cardY + cardH - targetH + 46;
        ctx.save();
        ctx.globalAlpha = 0.96;
        ctx.drawImage(reedDewImg, drawX, drawY, targetW, targetH);
        ctx.restore();
      }

      ctx.restore(); // 结束 card 主体剪裁

      // 极细双线印刷定位外框（内缩 14px，四角方框装饰）
      drawOrnamentFrame(ctx, cardX + 14, cardY + 14, cardW - 28, cardH - 28);

      // 4. 上部约 15%：非对称编辑部页眉（左 Logo + 品牌；右日期 + 微倾 8° 齿孔邮票）
      const headerY = 66;
      if (logoImg) {
        ctx.drawImage(logoImg, 64, headerY, 48, 48);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#8f2d4b";
      ctx.font = `600 28px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("未晞手书 · InDew", 124, headerY + 34);

      const now = new Date();
      const dayText = String(now.getDate());
      const ymdText = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`;
      ctx.textAlign = "right";
      ctx.fillStyle = "#3d312a";
      ctx.font = `500 30px ${SERIF_FONT_FAMILY}`;
      ctx.fillText(dayText, 662, headerY + 24);
      ctx.fillStyle = "#7c6d60";
      ctx.font = `400 14px ${POSTER_FONT_FAMILY}`;
      ctx.fillText(ymdText, 662, headerY + 46);

      // 右上角微倾 8° 复古相框邮票贴纸
      ctx.save();
      ctx.translate(704, headerY + 26);
      ctx.rotate((8 * Math.PI) / 180);
      ctx.shadowColor = "rgba(0, 0, 0, 0.06)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-27, -32, 54, 64);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "#b55c74";
      ctx.lineWidth = 1.5;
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

      // 5. 中上部核心情绪焦点（彻底告别白色卡片与看板条框）
      const contentLeft = 74;
      drawFittedLeftText(
        ctx,
        config.main_title,
        contentLeft,
        204,
        640,
        "700",
        46,
        32,
        "#3d312a"
      );

      ctx.textAlign = "left";
      ctx.fillStyle = "#6e5f53";
      ctx.font = `400 20px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("累计省下的广告时间", contentLeft, 250);

      // 主角：超大号深梅红衬线数字（96–106px，确保缩小预览依然一目了然）
      drawFittedLeftText(
        ctx,
        userStats.timeSaved,
        contentLeft - 2,
        352,
        650,
        "500",
        104,
        58,
        "#8f2d4b",
        SERIF_FONT_FAMILY
      );

      // 一至两行极简留白统计，不抢主数字风头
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
        "#4a3e35"
      );

      const conversionText = stripDecorativeEmoji(
        calculateConversionText(
          totalSeconds,
          config.conversion_unit_minutes,
          config.conversion_template
        )
      );
      if (conversionText) {
        drawFittedLeftText(
          ctx,
          conversionText,
          contentLeft,
          442,
          560,
          "400",
          19,
          15,
          "#7c6d60"
        );
      }

      // 6. 底部页脚（微倾胶带二维码贴纸 + 右下 Recorded by 署名）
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
      ctx.fillStyle = "#ffffff";
      roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 5);
      ctx.fill();

      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "#ece5d8";
      ctx.lineWidth = 1;
      roundRect(ctx, -stickerW / 2, -stickerH / 2, stickerW, stickerH, 5);
      ctx.stroke();

      // 贴纸顶部居中微倾 2° 半透明纸胶带
      ctx.save();
      ctx.translate(0, -stickerH / 2 - 1);
      ctx.rotate((2 * Math.PI) / 180);
      ctx.fillStyle = "rgba(218, 208, 192, 0.88)";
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

      const brandX = qrBoxX + qrSize + 14;
      ctx.textAlign = "left";
      ctx.fillStyle = "#3d312a";
      ctx.font = `600 22px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("未晞手书", brandX, 2);
      ctx.fillStyle = "#8c7f70";
      ctx.font = `400 12px ${POSTER_FONT_FAMILY}`;
      ctx.fillText("扫码洁净观影", brandX, 24);
      ctx.restore();

      // 右下：Recorded by + 用户名 + 圆形红泥印章
      const sealCx = 708;
      const sealCy = 930;
      const sealR = 25;

      ctx.save();
      ctx.textAlign = "right";
      ctx.fillStyle = "#7c6d60";
      ctx.font = `400 14px ${SERIF_FONT_FAMILY}`;
      ctx.fillText("Recorded by", sealCx - sealR - 14, sealCy - 8);

      ctx.fillStyle = "#3d312a";
      ctx.font = `600 26px ${POSTER_FONT_FAMILY}`;
      ctx.fillText(userStats.userName, sealCx - sealR - 14, sealCy + 22);

      ctx.shadowColor = "rgba(100, 80, 60, 0.12)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(sealCx, sealCy + 4, sealR + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = "transparent";

      ctx.fillStyle = "#faf3eb";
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
          (sealR - 3) * 2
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
      ctx.fillStyle = "#8f2d4b";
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
        shareButton.textContent = "分享给朋友";
      }
    });
  }

  globalScope.IndewSharePoster = { mount };
})(window);
