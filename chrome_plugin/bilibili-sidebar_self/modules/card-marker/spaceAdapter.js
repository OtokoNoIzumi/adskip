/**
 * spaceAdapter.js - 个人空间与收藏夹视频卡片适配器
 * 职责：仅声明 space.bilibili.com 的卡片选择器与失效视频过滤规则，
 *       所有标记、并发队列、防竞态缓存与观察器均由 cardMarkerEngine.js 托管。
 */
(function () {
  "use strict";

  const marker = window.adskipCardMarker;

  marker.registerAdapter({
    name: "space",
    matches(loc) {
      return loc.hostname === "space.bilibili.com";
    },
    cardSelector: ".bili-video-card",
    findFadeContainer(card) {
      return card.querySelector(".bili-video-card__wrap");
    },
    extractVideoId(card) {
      const titleEl = card.querySelector(".bili-video-card__title");
      if (
        titleEl &&
        (titleEl.getAttribute("title") === "已失效视频" ||
          titleEl.textContent.trim() === "已失效视频")
      ) {
        return null;
      }
      const link = card.querySelector('a[href*="/video/BV"]');
      return link ? marker.extractBvidFromHref(link.href) : null;
    },
    isAdCard() {
      return false;
    },
  });

  marker.mountForCurrentPage();
})();
