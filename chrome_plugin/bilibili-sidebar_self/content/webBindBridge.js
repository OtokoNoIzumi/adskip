/**
 * webBindBridge.js - 独立收银台与老友领礼页一键回绑桥接脚本
 * 负责监听页面 postMessage（INDEW_BIND_REQUEST），调用扩展 storage 换取会话并回执（INDEW_BIND_ACK）。
 */
(function () {
  "use strict";

  // 防止同一页面重复注入导致多次监听
  if (window.__INDEW_WEB_BIND_BRIDGE_READY__) {
    return;
  }
  window.__INDEW_WEB_BIND_BRIDGE_READY__ = true;

  // 在根节点打标，供网页侧辅助探测扩展是否已安装
  if (document.documentElement) {
    document.documentElement.setAttribute("data-indew-ext-installed", "true");
  }

  window.addEventListener("message", async function (event) {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const msg = event.data;
    if (
      !msg ||
      msg.source !== "indew-web" ||
      msg.type !== "INDEW_BIND_REQUEST"
    ) {
      return;
    }

    const pairingCode = String(msg.pairing_code || "").trim();
    try {
      if (
        !window.adskipStorage ||
        typeof window.adskipStorage.exchangePairingCode !== "function"
      ) {
        throw new Error("扩展会话模块尚未就绪，请刷新页面后重试");
      }
      // 使用当前网页同源地址换票，避免本地 2233 与线上 indew.izumitech.com 跨环境错配
      const result = await window.adskipStorage.exchangePairingCode(
        pairingCode,
        { baseUrlOverride: window.location.origin },
      );
      window.postMessage(
        {
          source: "indew-ext",
          type: "INDEW_BIND_ACK",
          ok: true,
          uid: result.uid || "",
        },
        window.location.origin,
      );
    } catch (err) {
      window.postMessage(
        {
          source: "indew-ext",
          type: "INDEW_BIND_ACK",
          ok: false,
          message:
            (err && err.message) ||
            "自动连接未成功，请展开下方绑定码手动粘贴。",
        },
        window.location.origin,
      );
    }
  });
})();
