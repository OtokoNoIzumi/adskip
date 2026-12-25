/**
 * cardMarkerEngine.js - 通用视频卡片标记引擎（业务能力层）
 * 职责：与具体页面 DOM 解耦，提供页面适配器注册、三级角标仲裁（广告 > 已读 > 无字幕）、
 *       4 并发字幕预检队列、防竞态内存+防抖持久化缓存及单一 MutationObserver 监听。
 * 对外唯一入口：window.adskipCardMarker
 * 依赖顺序（由 manifest.json 保证）：shared/storage.js -> cardMarkerEngine.js -> *Adapter.js
 */
(function (globalScope) {
  "use strict";

  const CACHE_KEY = "adskip_search_subtitle_cache";
  const CACHE_TTL_MS = 60 * 60 * 1000;
  const CACHE_FLUSH_DEBOUNCE_MS = 300;
  const MAX_CONCURRENT = 4;
  const HOVER_DELAY_MS = 700;
  const INSIGHT_SEGMENT = "insight_";

  const REQUIRED_ADAPTER_METHODS = [
    "matches",
    "findFadeContainer",
    "extractVideoId",
    "isAdCard",
  ];

  const BADGE_CLASS = {
    BASE: "indew-card-badge",
    AD: "indew-card-badge--ad",
    READ: "indew-card-badge--read",
    NO_SUBTITLE: "indew-card-badge--no-subtitle",
  };

  const adapters = [];
  let activeAdapter = null;
  let observer = null;
  let hoverBound = false;
  let storageListenerBound = false;
  let isMounted = false;

  // 运行时开关与状态
  let autoPrecheckEnabled = false;
  let readMarkEnabled = true;
  let readVideoIds = new Set();

  // 内存字幕缓存（bv -> { hasSubtitle: boolean, timestamp: number }）
  const subtitleCache = new Map();
  let cacheLoaded = false;
  let cacheFlushTimer = null;

  // 并发调度器状态
  let runningCount = 0;
  const queue = [];
  const enqueuedBVs = new Set();
  const runningBVs = new Set();
  const processedHoverBVs = new Set();
  const bvToCards = new Map();

  function getStorage() {
    return globalScope.adskipStorage;
  }

  function getVideoPrefix() {
    return getStorage().KEYS.VIDEO_PREFIX;
  }

  function getInsightPrefix() {
    return `${getVideoPrefix()}${INSIGHT_SEGMENT}`;
  }

  function extractBvidFromHref(href) {
    if (typeof href !== "string" || !href) return null;
    const match = href.match(/\/video\/(BV[\w]+)/i);
    return match ? match[1] : null;
  }

  function addNormalizedBvid(targetSet, rawId) {
    if (typeof rawId !== "string" || !rawId) return;
    const videoPrefix = getVideoPrefix();
    const insightPrefix = getInsightPrefix();
    let cleaned = rawId.trim();
    if (cleaned.startsWith(insightPrefix)) {
      cleaned = cleaned.slice(insightPrefix.length);
    } else if (cleaned.startsWith(videoPrefix)) {
      cleaned = cleaned.slice(videoPrefix.length);
    }
    if (!cleaned.startsWith("BV")) return;
    targetSet.add(cleaned);
    // 兼容多 P 缓存键（例如 BVxxx_p2），同步记入主 BV 以便卡片命中
    const baseMatch = cleaned.match(/^(BV[\w]+?)_p\d+$/i);
    if (baseMatch && baseMatch[1]) {
      targetSet.add(baseMatch[1]);
    }
  }

  function registerAdapter(adapter) {
    if (!adapter || typeof adapter.name !== "string" || !adapter.name.trim()) {
      throw new Error("[CardMarker] 页面适配器缺少有效的 name");
    }
    if (
      typeof adapter.cardSelector !== "string" ||
      !adapter.cardSelector.trim()
    ) {
      throw new Error(`[CardMarker] 适配器 ${adapter.name} 缺少 cardSelector`);
    }
    for (const methodName of REQUIRED_ADAPTER_METHODS) {
      if (typeof adapter[methodName] !== "function") {
        throw new Error(
          `[CardMarker] 适配器 ${adapter.name} 缺少必需方法 ${methodName}`,
        );
      }
    }

    const existingIndex = adapters.findIndex(
      (item) => item.name === adapter.name,
    );
    if (existingIndex >= 0) {
      adapters[existingIndex] = adapter;
    } else {
      adapters.push(adapter);
    }
    return true;
  }

  function resolveAdapter(loc = window.location) {
    return adapters.find((adapter) => Boolean(adapter.matches(loc))) || null;
  }

  function getActiveAdapter() {
    return activeAdapter;
  }

  // region 字幕缓存（内存 Map + 防抖落盘，消除 4 并发读写覆写竞态）
  function scheduleCacheFlush() {
    if (cacheFlushTimer !== null) {
      clearTimeout(cacheFlushTimer);
    }
    cacheFlushTimer = setTimeout(() => {
      cacheFlushTimer = null;
      const serialized = {};
      subtitleCache.forEach((entry, bv) => {
        serialized[bv] = entry;
      });
      chrome.storage.local.set({ [CACHE_KEY]: JSON.stringify(serialized) });
    }, CACHE_FLUSH_DEBOUNCE_MS);
  }

  async function loadSubtitleCacheOnce() {
    if (cacheLoaded) return;
    cacheLoaded = true;
    const result = await new Promise((resolve) => {
      chrome.storage.local.get([CACHE_KEY], resolve);
    });
    const raw = result && result[CACHE_KEY];
    if (!raw) return;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return;
    const now = Date.now();
    let pruned = false;
    Object.keys(parsed).forEach((bv) => {
      const entry = parsed[bv];
      if (
        entry &&
        typeof entry.hasSubtitle === "boolean" &&
        typeof entry.timestamp === "number" &&
        now - entry.timestamp <= CACHE_TTL_MS
      ) {
        subtitleCache.set(bv, {
          hasSubtitle: entry.hasSubtitle,
          timestamp: entry.timestamp,
        });
      } else {
        pruned = true;
      }
    });
    if (pruned) {
      scheduleCacheFlush();
    }
  }

  function getCachedSubtitle(bv) {
    const entry = subtitleCache.get(bv);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
      subtitleCache.delete(bv);
      scheduleCacheFlush();
      return null;
    }
    return entry.hasSubtitle;
  }

  function setCachedSubtitle(bv, hasSubtitle) {
    subtitleCache.set(bv, {
      hasSubtitle: Boolean(hasSubtitle),
      timestamp: Date.now(),
    });
    scheduleCacheFlush();
  }
  // endregion

  // region 开关与已读集合加载（统一走 adskipStorage 单一真源）
  async function loadSettings() {
    const storage = getStorage();
    autoPrecheckEnabled = Boolean(await storage.getSearchPrecheck());
    readMarkEnabled = Boolean(await storage.getReadMark());
  }

  async function loadReadVideoIds() {
    const nextReadSet = new Set();
    const storage = getStorage();
    const [whitelist, videoKeys, markedReads] = await Promise.all([
      storage.loadVideoWhitelist(),
      storage.getVideoDataKeys(),
      storage.getMarkedReadBVs(),
    ]);

    whitelist.forEach((item) => {
      const rawBv = typeof item === "string" ? item : item && item.bvid;
      addNormalizedBvid(nextReadSet, rawBv);
    });
    // getVideoDataKeys() 已返回全部非保留的 adskip_* 键（含 adskip_insight_* 笔记键）
    videoKeys.forEach((key) => addNormalizedBvid(nextReadSet, key));
    markedReads.forEach((bv) => addNormalizedBvid(nextReadSet, bv));

    readVideoIds = nextReadSet;
  }
  // endregion

  // region 角标渲染与三级优先级（广告 > 已读 > 无字幕）
  function removeBadge(card, badgeClass) {
    const el = card.querySelector(`.${badgeClass}`);
    if (el) el.remove();
  }

  function applyAdMark(card, adapter) {
    if (card.querySelector(`.${BADGE_CLASS.AD}`)) return;

    removeBadge(card, BADGE_CLASS.READ);
    removeBadge(card, BADGE_CLASS.NO_SUBTITLE);

    card.classList.add("indew-card-host");
    const fade = adapter.findFadeContainer(card);
    if (fade) {
      fade.classList.remove("is-read");
      fade.classList.add("indew-card-fade", "is-ad");
    }

    const badge = document.createElement("div");
    badge.className = `${BADGE_CLASS.BASE} ${BADGE_CLASS.AD}`;
    badge.textContent = "广告";
    card.appendChild(badge);
  }

  function applyReadMark(card, adapter) {
    if (!readMarkEnabled) return;
    if (card.querySelector(`.${BADGE_CLASS.AD}`)) return;
    if (card.querySelector(`.${BADGE_CLASS.READ}`)) return;

    removeBadge(card, BADGE_CLASS.NO_SUBTITLE);

    card.classList.add("indew-card-host");
    const fade = adapter.findFadeContainer(card);
    if (fade && !fade.classList.contains("is-ad")) {
      fade.classList.add("indew-card-fade", "is-read");
    }

    const badge = document.createElement("div");
    badge.className = `${BADGE_CLASS.BASE} ${BADGE_CLASS.READ}`;
    badge.textContent = "已读";
    badge.title = "已观看或已生成手书记录";
    card.appendChild(badge);
  }

  function clearReadMark(card, adapter) {
    removeBadge(card, BADGE_CLASS.READ);
    const fade = adapter.findFadeContainer(card);
    if (fade) {
      fade.classList.remove("is-read");
    }
  }

  function clearAllReadMarks(adapter) {
    document.querySelectorAll(adapter.cardSelector).forEach((card) => {
      clearReadMark(card, adapter);
    });
  }

  function applyNoSubtitleMark(card) {
    if (
      card.querySelector(`.${BADGE_CLASS.AD}`) ||
      card.querySelector(`.${BADGE_CLASS.READ}`) ||
      card.querySelector(`.${BADGE_CLASS.NO_SUBTITLE}`)
    ) {
      return;
    }

    card.classList.add("indew-card-host");
    const badge = document.createElement("div");
    badge.className = `${BADGE_CLASS.BASE} ${BADGE_CLASS.NO_SUBTITLE}`;
    badge.textContent = "无字幕";
    badge.title = "检测到无字幕";
    card.appendChild(badge);
  }
  // endregion

  // region 字幕预检并发调度（上限 4）
  async function fetchSubtitleStatus(bv) {
    try {
      const viewResp = await fetch(
        `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bv)}`,
      );
      if (!viewResp.ok) throw new Error(`HTTP ${viewResp.status}`);
      const viewData = await viewResp.json();
      if (viewData.code !== 0) {
        throw new Error(`API ${viewData.code}: ${viewData.message}`);
      }

      const aid = viewData?.data?.aid;
      const cid = viewData?.data?.cid;
      if (!aid || !cid) throw new Error("missing aid/cid");

      const subResp = await fetch(
        `https://api.bilibili.com/x/player/wbi/v2?aid=${aid}&cid=${cid}`,
        { credentials: "include" },
      );
      if (!subResp.ok) throw new Error(`subtitle HTTP ${subResp.status}`);
      const subData = await subResp.json();
      if (subData.code !== 0) {
        throw new Error(`subtitle ${subData.code}: ${subData.message}`);
      }

      const subtitles = subData?.data?.subtitle?.subtitles || [];
      const hasSubtitle = Array.isArray(subtitles) && subtitles.length > 0;
      setCachedSubtitle(bv, hasSubtitle);
      return hasSubtitle;
    } catch (err) {
      console.log(`[CardMarker] ${bv}: 字幕检测失败 - ${err.message}`);
      return null;
    }
  }

  function bindCardForBv(bv, card) {
    if (!card) return;
    if (!bvToCards.has(bv)) {
      bvToCards.set(bv, new Set());
    }
    bvToCards.get(bv).add(card);
  }

  function markCardsNoSubtitle(bv) {
    const cards = bvToCards.get(bv);
    if (!cards) return;
    cards.forEach((card) => {
      if (card.isConnected) {
        applyNoSubtitleMark(card);
      } else {
        cards.delete(card);
      }
    });
  }

  function isSkippedAsRead(bv) {
    return readMarkEnabled && readVideoIds.has(bv);
  }

  function pumpQueue(adapter) {
    while (runningCount < MAX_CONCURRENT && queue.length > 0) {
      const bv = queue.shift();
      enqueuedBVs.delete(bv);

      if (isSkippedAsRead(bv)) {
        continue;
      }

      runningBVs.add(bv);
      runningCount++;

      fetchSubtitleStatus(bv).then((hasSubtitle) => {
        runningBVs.delete(bv);
        runningCount--;
        if (hasSubtitle === false) {
          markCardsNoSubtitle(bv);
        }
        pumpQueue(adapter);
      });
    }
  }

  function scheduleSubtitleCheck(bv, card, adapter) {
    if (!bv || isSkippedAsRead(bv)) return;
    bindCardForBv(bv, card);

    const cached = getCachedSubtitle(bv);
    if (cached !== null) {
      if (cached === false) {
        applyNoSubtitleMark(card);
      }
      return;
    }

    if (runningBVs.has(bv) || enqueuedBVs.has(bv)) {
      return;
    }

    queue.push(bv);
    enqueuedBVs.add(bv);
    pumpQueue(adapter);
  }
  // endregion

  // region 单一 MutationObserver、悬停预检与存储监听
  function processCard(card, adapter, options = {}) {
    if (!card || card.nodeType !== Node.ELEMENT_NODE) return;

    if (adapter.isAdCard(card)) {
      applyAdMark(card, adapter);
      return;
    }

    const bv = adapter.extractVideoId(card);
    if (!bv) return;

    if (isSkippedAsRead(bv)) {
      applyReadMark(card, adapter);
      return;
    }

    const allowAuto =
      options.allowAutoSubtitle !== undefined
        ? Boolean(options.allowAutoSubtitle)
        : autoPrecheckEnabled;
    if (allowAuto) {
      scheduleSubtitleCheck(bv, card, adapter);
    } else {
      const cached = getCachedSubtitle(bv);
      if (cached === false) {
        applyNoSubtitleMark(card);
      }
    }
  }

  function scanExistingCards(adapter) {
    document.querySelectorAll(adapter.cardSelector).forEach((card) => {
      processCard(card, adapter);
    });
  }

  function startSingleObserver(adapter) {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      const pendingCards = new Set();
      for (const mutation of mutations) {
        if (mutation.type !== "childList" || !mutation.addedNodes.length) {
          continue;
        }
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches(adapter.cardSelector)) {
            pendingCards.add(node);
          }
          node.querySelectorAll(adapter.cardSelector).forEach((c) => {
            pendingCards.add(c);
          });
        }
      }
      pendingCards.forEach((card) => processCard(card, adapter));
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  function bindHoverPrecheckOnce(adapter) {
    if (hoverBound) return;
    hoverBound = true;

    document.body.addEventListener(
      "mouseover",
      (event) => {
        if (autoPrecheckEnabled) return;
        const target = event.target;
        if (!target || target.nodeType !== Node.ELEMENT_NODE) return;
        const card = target.closest(adapter.cardSelector);
        if (!card) return;

        if (adapter.isAdCard(card)) {
          applyAdMark(card, adapter);
          return;
        }

        const bv = adapter.extractVideoId(card);
        if (!bv || processedHoverBVs.has(bv)) return;

        if (isSkippedAsRead(bv)) {
          applyReadMark(card, adapter);
          processedHoverBVs.add(bv);
          return;
        }

        const cached = getCachedSubtitle(bv);
        if (cached !== null) {
          processedHoverBVs.add(bv);
          if (cached === false) {
            applyNoSubtitleMark(card);
          }
          return;
        }

        const timer = setTimeout(() => {
          processedHoverBVs.add(bv);
          scheduleSubtitleCheck(bv, card, adapter);
        }, HOVER_DELAY_MS);

        const cancelOnLeave = () => {
          clearTimeout(timer);
          card.removeEventListener("mouseleave", cancelOnLeave);
        };
        card.addEventListener("mouseleave", cancelOnLeave);
      },
      { passive: true },
    );
  }

  function bindStorageListenerOnce(adapter) {
    if (storageListenerBound) return;
    storageListenerBound = true;

    const KEYS = getStorage().KEYS;
    const videoPrefix = KEYS.VIDEO_PREFIX;

    chrome.storage.local.onChanged.addListener((changes) => {
      if (changes[KEYS.SEARCH_PRECHECK]) {
        const nextEnabled = changes[KEYS.SEARCH_PRECHECK].newValue === true;
        autoPrecheckEnabled = nextEnabled;
        if (nextEnabled) {
          scanExistingCards(adapter);
        }
        return;
      }

      if (changes[KEYS.READ_MARK]) {
        const nextReadEnabled = changes[KEYS.READ_MARK].newValue !== false;
        readMarkEnabled = nextReadEnabled;
        if (!nextReadEnabled) {
          // 关闭已读标记后，移除已读角标并重扫，使原已读卡片恢复参与字幕预检
          clearAllReadMarks(adapter);
          processedHoverBVs.clear();
        }
        scanExistingCards(adapter);
        return;
      }

      const changedKeys = Object.keys(changes);
      const insightPrefix = getInsightPrefix();
      const readSourceChanged =
        Boolean(changes[KEYS.VIDEO_WHITELIST]) ||
        Boolean(changes[KEYS.READ_BVS]) ||
        changedKeys.some(
          (key) =>
            key.startsWith(`${videoPrefix}BV`) ||
            key.startsWith(insightPrefix),
        );
      if (readSourceChanged) {
        loadReadVideoIds().then(() => {
          scanExistingCards(adapter);
        });
      }
    });
  }
  // endregion

  async function mountForCurrentPage() {
    if (isMounted) return activeAdapter;
    const adapter = resolveAdapter(window.location);
    if (!adapter) return null;

    isMounted = true;
    activeAdapter = adapter;

    await Promise.all([
      loadSubtitleCacheOnce(),
      loadSettings(),
      loadReadVideoIds(),
    ]);

    scanExistingCards(adapter);
    startSingleObserver(adapter);
    bindHoverPrecheckOnce(adapter);
    bindStorageListenerOnce(adapter);

    return adapter;
  }

  globalScope.adskipCardMarker = {
    registerAdapter,
    mountForCurrentPage,
    getActiveAdapter,
    extractBvidFromHref,
  };
})(typeof window !== "undefined" ? window : globalThis);
