/**
 * homeAdapter.js - B 站首页推荐流视频卡片适配器
 * 职责：仅声明 www.bilibili.com 首页的卡片选择器与广告判定规则，
 *       所有标记、并发队列、防竞态缓存与观察器均由 cardMarkerEngine.js 托管。
 */
(function () {
  "use strict";

  const marker = window.adskipCardMarker;

  marker.registerAdapter({
    name: "home",
    matches(loc) {
      return (
        loc.hostname === "www.bilibili.com" &&
        (loc.pathname === "/" || loc.pathname === "/index.html")
      );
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
        card.querySelector('a[href*="cm.bilibili.com"]') ||
          card.querySelector("a[data-target-url]") ||
          card.querySelector(".bili-video-card__info--ad-creative"),
      );
    },
  });

  marker.mountForCurrentPage();
})();
