/**
 * searchAdapter.js - 搜索页视频卡片适配器
 * 职责：仅声明 search.bilibili.com 的卡片选择器与广告判定规则，
 *       所有标记、并发队列、防竞态缓存与观察器均由 cardMarkerEngine.js 托管。
 * 说明：本文件同时作为后续拓展首页 / 个人动态 / 收藏夹 / 推荐栏的标准样板。
 */
(function () {
  "use strict";

  const marker = window.adskipCardMarker;

  marker.registerAdapter({
    name: "search",
    matches(loc) {
      return loc.hostname === "search.bilibili.com";
    },
    cardSelector: ".bili-video-card",
    findFadeContainer(card) {
      return card.querySelector(".bili-video-card__wrap");
    },
    extractVideoId(card) {
      const link = card.querySelector('a[href*="/video/BV"]');
      return link ? marker.extractBvidFromHref(link.href) : null;
    },
    isAdCard(card) {
      return Boolean(
        card.querySelector(".bili-video-card__info--ad-creative") ||
          card.querySelector('a[href*="cm.bilibili.com"]'),
      );
    },
  });

  marker.mountForCurrentPage();
})();
