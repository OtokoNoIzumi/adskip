/**
 * cardMarkerEngine.js - 通用视频卡片标记引擎（业务能力层）
 * 职责：与具体页面 DOM 解耦，提供同页多适配器注册、三级角标仲裁（广告 > 已读 > 无字幕）、
 *       空闲帧时间片分批调度、IntersectionObserver 视口懒预检、降并发礼让队列、
 *       防竞态内存+防抖持久化缓存及单一 MutationObserver 监听。
 * 对外唯一入口：window.adskipCardMarker
 * 依赖顺序（由 manifest.json 保证）：shared/storage.js -> cardMarkerEngine.js -> *Adapter.js
 */
(function (globalScope) {
  "use strict";

  const CACHE_KEY = "adskip_search_subtitle_cache";
  const CACHE_TTL_MS = 60 * 60 * 1000;
  const CACHE_FLUSH_DEBOUNCE_MS = 300;
  const MAX_CONCURRENT = 2;
  const QUEUE_INITIAL_DELAY_MS = 250;
  const IDLE_FRAME_BUDGET_MS = 8;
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
    COMPACT: "indew-card-badge--compact",
    AD: "indew-card-badge--ad",
    READ: "indew-card-badge--read",
    NO_SUBTITLE: "indew-card-badge--no-subtitle",
  };

  const adapters = [];
  let activeAdapters = [];
  let observer = null;
  let cardIntersectionObserver = null;
  let hoverBound = false;
  let storageListenerBound = false;
  let isMounted = false;
  let mountReady = false;

  // 运行时开关与状态
  let autoPrecheckEnabled = false;
  let readMarkEnabled = true;
  let readVideoIds = new Set();

  // 分帧批处理状态
  const pendingMutationNodes = new Set();
  const pendingCards = new Map(); // HTMLElement -> adapter
  let mutationDrainScheduled = false;
  let cardsDrainScheduled = false;
  const observedCardsForSubtitle = new WeakMap(); // HTMLElement -> { bv, adapter }

  // 内存字幕缓存（bv -> { hasSubtitle: boolean, timestamp: number }）
  const subtitleCache = new Map();
  let cacheLoaded = false;
  let cacheFlushTimer = null;

  // 并发调度器状态（低并发 + 首次礼让主站请求）
  let runningCount = 0;
  let queueStartTimer = null;
  const queue = [];
  const enqueuedBVs = new Set();
  const runningBVs = new Set();
  const processedHoverBVs = new Set();
  // bv -> Map<HTMLElement, adapter>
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

  function scheduleNextFrame(fn) {
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => fn());
    } else {
      setTimeout(fn, 16);
    }
  }

  function getCombinedCardSelector() {
    return activeAdapters.map((a) => a.cardSelector).join(", ");
  }

  function matchAdapterForCard(card) {
    for (const adapter of activeAdapters) {
      if (card.matches(adapter.cardSelector)) {
        return adapter;
      }
    }
    return null;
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

    if (isMounted && adapter.matches(window.location)) {
      const activeIdx = activeAdapters.findIndex(
        (item) => item.name === adapter.name,
      );
      if (activeIdx >= 0) {
        activeAdapters[activeIdx] = adapter;
      } else {
        activeAdapters.push(adapter);
      }
      if (mountReady) {
        enqueueExistingCards(adapter);
      }
    }

    return true;
  }

  function resolveAdapters(loc = window.location) {
    return adapters.filter((adapter) => Boolean(adapter.matches(loc)));
  }

  function getActiveAdapter() {
    return activeAdapters[0] || null;
  }

  function getActiveAdapters() {
    return [...activeAdapters];
  }

  // region 字幕缓存（内存 Map + 防抖落盘，消除并发读写覆写竞态）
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
  function markCardHost(card, adapter) {
    card.classList.add("indew-card-host");
    card.dataset.indewAdapter = adapter.name;
    if (adapter.compact) {
      card.classList.add("indew-card-host--compact");
    }
  }

  function createBadgeElement(variantClass, text, title, adapter) {
    const badge = document.createElement("div");
    badge.className = adapter.compact
      ? `${BADGE_CLASS.BASE} ${BADGE_CLASS.COMPACT} ${variantClass}`
      : `${BADGE_CLASS.BASE} ${variantClass}`;
    badge.textContent = text;
    if (title) {
      badge.title = title;
    }
    return badge;
  }

  function removeBadge(card, badgeClass) {
    const el = card.querySelector(`.${badgeClass}`);
    if (el) el.remove();
  }

  function applyFadeState(card, adapter, stateClass) {
    const fade = adapter.findFadeContainer(card);
    if (fade) {
      fade.classList.remove("is-read", "is-ad");
      fade.classList.add("indew-card-fade", stateClass);
      card.classList.remove("is-read", "is-ad");
    } else {
      card.classList.remove("is-read", "is-ad");
      card.classList.add(stateClass);
    }
  }

  function applyAdMark(card, adapter) {
    if (card.querySelector(`.${BADGE_CLASS.AD}`)) return;

    removeBadge(card, BADGE_CLASS.READ);
    removeBadge(card, BADGE_CLASS.NO_SUBTITLE);

    markCardHost(card, adapter);
    applyFadeState(card, adapter, "is-ad");

    card.appendChild(createBadgeElement(BADGE_CLASS.AD, "广告", "", adapter));
  }

  function applyReadMark(card, adapter) {
    if (!readMarkEnabled) return;
    if (card.querySelector(`.${BADGE_CLASS.AD}`)) return;
    if (card.querySelector(`.${BADGE_CLASS.READ}`)) return;

    removeBadge(card, BADGE_CLASS.NO_SUBTITLE);

    markCardHost(card, adapter);
    if (!card.classList.contains("is-ad")) {
      const fade = adapter.findFadeContainer(card);
      if (fade) {
        if (!fade.classList.contains("is-ad")) {
          fade.classList.add("indew-card-fade", "is-read");
        }
      } else {
        card.classList.add("is-read");
      }
    }

    card.appendChild(
      createBadgeElement(
        BADGE_CLASS.READ,
        "已读",
        "已观看或已生成手书记录",
        adapter,
      ),
    );
  }

  function clearReadMark(card, adapter) {
    removeBadge(card, BADGE_CLASS.READ);
    card.classList.remove("is-read");
    const fade = adapter.findFadeContainer(card);
    if (fade) {
      fade.classList.remove("is-read");
    }
  }

  function clearAllReadMarks() {
    activeAdapters.forEach((adapter) => {
      document.querySelectorAll(adapter.cardSelector).forEach((card) => {
        clearReadMark(card, adapter);
      });
    });
  }

  function applyNoSubtitleMark(card, adapter) {
    if (
      card.querySelector(`.${BADGE_CLASS.AD}`) ||
      card.querySelector(`.${BADGE_CLASS.READ}`) ||
      card.querySelector(`.${BADGE_CLASS.NO_SUBTITLE}`)
    ) {
      return;
    }

    markCardHost(card, adapter);
    card.appendChild(
      createBadgeElement(
        BADGE_CLASS.NO_SUBTITLE,
        "无字幕",
        "检测到无字幕",
        adapter,
      ),
    );
  }
  // endregion

  // region 字幕预检视口懒触发 + 降并发礼让队列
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

  function bindCardForBv(bv, card, adapter) {
    if (!card) return;
    if (!bvToCards.has(bv)) {
      bvToCards.set(bv, new Map());
    }
    bvToCards.get(bv).set(card, adapter);
  }

  function markCardsNoSubtitle(bv) {
    const cardsMap = bvToCards.get(bv);
    if (!cardsMap) return;
    cardsMap.forEach((adapter, card) => {
      if (card.isConnected) {
        applyNoSubtitleMark(card, adapter);
      } else {
        cardsMap.delete(card);
      }
    });
  }

  function isSkippedAsRead(bv) {
    return readMarkEnabled && readVideoIds.has(bv);
  }

  function pumpQueue() {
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
        pumpQueue();
      });
    }
  }

  function scheduleQueuePump() {
    if (runningCount >= MAX_CONCURRENT || queueStartTimer !== null) {
      return;
    }
    queueStartTimer = setTimeout(() => {
      queueStartTimer = null;
      pumpQueue();
    }, QUEUE_INITIAL_DELAY_MS);
  }

  function scheduleSubtitleCheck(bv, card, adapter) {
    if (!bv || isSkippedAsRead(bv)) return;
    bindCardForBv(bv, card, adapter);

    const cached = getCachedSubtitle(bv);
    if (cached !== null) {
      if (cached === false) {
        applyNoSubtitleMark(card, adapter);
      }
      return;
    }

    if (runningBVs.has(bv) || enqueuedBVs.has(bv)) {
      return;
    }

    queue.push(bv);
    enqueuedBVs.add(bv);
    scheduleQueuePump();
  }

  function ensureIntersectionObserver() {
    if (cardIntersectionObserver) return cardIntersectionObserver;
    cardIntersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const card = entry.target;
          cardIntersectionObserver.unobserve(card);
          const meta = observedCardsForSubtitle.get(card);
          if (!meta) continue;
          observedCardsForSubtitle.delete(card);
          if (!autoPrecheckEnabled || isSkippedAsRead(meta.bv)) continue;
          scheduleSubtitleCheck(meta.bv, card, meta.adapter);
        }
      },
      { rootMargin: "120px 0px" },
    );
    return cardIntersectionObserver;
  }

  function observeCardForSubtitle(card, bv, adapter) {
    if (observedCardsForSubtitle.has(card)) return;
    observedCardsForSubtitle.set(card, { bv, adapter });
    ensureIntersectionObserver().observe(card);
  }
  // endregion

  // region 两阶段零阻塞空闲帧管线 + 单一 MutationObserver
  function processCard(card, adapter, options = {}) {
    if (!card || card.nodeType !== Node.ELEMENT_NODE || !card.isConnected) {
      return;
    }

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

    const cached = getCachedSubtitle(bv);
    if (cached !== null) {
      if (cached === false) {
        applyNoSubtitleMark(card, adapter);
      }
      return;
    }

    const allowAuto =
      options.allowAutoSubtitle !== undefined
        ? Boolean(options.allowAutoSubtitle)
        : autoPrecheckEnabled;
    if (allowAuto) {
      observeCardForSubtitle(card, bv, adapter);
    }
  }

  function drainPendingCards() {
    cardsDrainScheduled = false;
    const start = performance.now();
    const iter = pendingCards.entries();

    while (pendingCards.size > 0) {
      const next = iter.next();
      if (next.done) break;
      const [card, adapter] = next.value;
      pendingCards.delete(card);
      processCard(card, adapter);

      if (performance.now() - start >= IDLE_FRAME_BUDGET_MS) {
        break;
      }
    }

    if (pendingCards.size > 0) {
      scheduleCardsDrain();
    }
  }

  function scheduleCardsDrain() {
    if (cardsDrainScheduled) return;
    cardsDrainScheduled = true;
    scheduleNextFrame(drainPendingCards);
  }

  function drainPendingNodes() {
    mutationDrainScheduled = false;
    const combinedSelector = getCombinedCardSelector();
    if (!combinedSelector) {
      pendingMutationNodes.clear();
      return;
    }

    const start = performance.now();
    for (const node of pendingMutationNodes) {
      pendingMutationNodes.delete(node);
      if (!node.isConnected) continue;

      if (node.matches(combinedSelector)) {
        const adapter = matchAdapterForCard(node);
        if (adapter && !pendingCards.has(node)) {
          pendingCards.set(node, adapter);
        }
      }

      const matched = node.querySelectorAll(combinedSelector);
      for (const card of matched) {
        if (!pendingCards.has(card)) {
          const adapter = matchAdapterForCard(card);
          if (adapter) {
            pendingCards.set(card, adapter);
          }
        }
      }

      if (performance.now() - start >= IDLE_FRAME_BUDGET_MS) {
        break;
      }
    }

    if (pendingMutationNodes.size > 0) {
      scheduleMutationDrain();
    }
    if (pendingCards.size > 0) {
      drainPendingCards();
    }
  }

  function scheduleMutationDrain() {
    if (mutationDrainScheduled) return;
    mutationDrainScheduled = true;
    scheduleNextFrame(drainPendingNodes);
  }

  function enqueueExistingCards(adapter) {
    document.querySelectorAll(adapter.cardSelector).forEach((card) => {
      if (!pendingCards.has(card)) {
        pendingCards.set(card, adapter);
      }
    });
    if (pendingCards.size > 0) {
      scheduleCardsDrain();
    }
  }

  function scanAllActiveAdapters() {
    activeAdapters.forEach((adapter) => {
      enqueueExistingCards(adapter);
    });
  }

  function startSingleObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      // 回调热路径零 querySelectorAll、零 DOM 写入，并直接忽略自身插入的角标
      let added = false;
      for (const mutation of mutations) {
        if (mutation.type !== "childList" || !mutation.addedNodes.length) {
          continue;
        }
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.classList.contains(BADGE_CLASS.BASE)) continue;
          pendingMutationNodes.add(node);
          added = true;
        }
      }
      if (added) {
        scheduleMutationDrain();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  function findClosestAdapterCard(target) {
    for (const adapter of activeAdapters) {
      const card = target.closest(adapter.cardSelector);
      if (card) {
        return { card, adapter };
      }
    }
    return null;
  }

  function bindHoverPrecheckOnce() {
    if (hoverBound) return;
    hoverBound = true;

    document.body.addEventListener(
      "mouseover",
      (event) => {
        if (autoPrecheckEnabled) return;
        const target = event.target;
        if (!target || target.nodeType !== Node.ELEMENT_NODE) return;
        const hit = findClosestAdapterCard(target);
        if (!hit) return;
        const { card, adapter } = hit;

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
            applyNoSubtitleMark(card, adapter);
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

  function bindStorageListenerOnce() {
    if (storageListenerBound) return;
    storageListenerBound = true;

    const KEYS = getStorage().KEYS;
    const videoPrefix = KEYS.VIDEO_PREFIX;

    chrome.storage.local.onChanged.addListener((changes) => {
      if (changes[KEYS.SEARCH_PRECHECK]) {
        const nextEnabled = changes[KEYS.SEARCH_PRECHECK].newValue === true;
        autoPrecheckEnabled = nextEnabled;
        if (nextEnabled) {
          scanAllActiveAdapters();
        }
        return;
      }

      if (changes[KEYS.READ_MARK]) {
        const nextReadEnabled = changes[KEYS.READ_MARK].newValue !== false;
        readMarkEnabled = nextReadEnabled;
        if (!nextReadEnabled) {
          // 关闭已读标记后，移除已读角标并重扫，使原已读卡片恢复参与字幕预检
          clearAllReadMarks();
          processedHoverBVs.clear();
        }
        scanAllActiveAdapters();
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
          scanAllActiveAdapters();
        });
      }
    });
  }
  // endregion

  async function mountForCurrentPage() {
    if (isMounted) return getActiveAdapters();
    const matched = resolveAdapters(window.location);
    if (!matched.length) return [];

    isMounted = true;
    activeAdapters = matched;

    await Promise.all([
      loadSubtitleCacheOnce(),
      loadSettings(),
      loadReadVideoIds(),
    ]);

    mountReady = true;
    startSingleObserver();
    bindHoverPrecheckOnce();
    bindStorageListenerOnce();
    scanAllActiveAdapters();

    return getActiveAdapters();
  }

  globalScope.adskipCardMarker = {
    registerAdapter,
    mountForCurrentPage,
    getActiveAdapter,
    getActiveAdapters,
    extractBvidFromHref,
  };
})(typeof window !== "undefined" ? window : globalThis);
