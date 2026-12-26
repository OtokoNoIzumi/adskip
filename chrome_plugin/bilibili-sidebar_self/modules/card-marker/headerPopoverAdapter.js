/**
 * headerPopoverAdapter.js - 全站顶栏「动态」「收藏」下拉浮层适配器
 * 职责：为顶栏紧凑横条列表声明选择规则（compact: true），
 *       纯图文/转发动态无视频链接时自动跳过；无独立淡化包装层的收藏条由引擎按宿主子元素淡化。
 */
(function () {
  "use strict";

  const marker = window.adskipCardMarker;

  marker.registerAdapter({
    name: "header-dynamic",
    compact: true,
    matches(loc) {
      return loc.hostname.endsWith(".bilibili.com");
    },
    cardSelector: ".header-dynamic-list-item",
    findFadeContainer(card) {
      return card.querySelector(".header-dynamic-container");
    },
    extractVideoId(card) {
      const link = card.querySelector('a[href*="/video/BV"]');
      if (!link) return null;
      return marker.extractBvidFromHref(link.getAttribute("href") || link.href);
    },
    isAdCard() {
      return false;
    },
  });

  marker.registerAdapter({
    name: "header-fav",
    compact: true,
    matches(loc) {
      return loc.hostname.endsWith(".bilibili.com");
    },
    cardSelector: "a.header-fav-card",
    findFadeContainer() {
      return null;
    },
    extractVideoId(card) {
      const selfHref = card.getAttribute("href");
      const fromSelf = marker.extractBvidFromHref(selfHref);
      if (fromSelf) return fromSelf;
      const nestedLink = card.querySelector('[href*="/video/BV"]');
      return nestedLink
        ? marker.extractBvidFromHref(nestedLink.getAttribute("href"))
        : null;
    },
    isAdCard() {
      return false;
    },
  });

  marker.mountForCurrentPage();
})();
