/**
 * 零依赖单元测试：modules/note-export/noteExport.js
 * 运行方式：node --test chrome_plugin/tests/noteExport.test.js
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadNoteExport() {
  const filePath = path.resolve(
    __dirname,
    "../bilibili-sidebar_self/modules/note-export/noteExport.js",
  );
  const code = fs.readFileSync(filePath, "utf8");
  const context = {
    window: {},
    IconManager: {
      render: (key) => `<svg data-icon="${key}"></svg>`,
    },
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Error,
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: filePath });
  return context.window.adskipUIExport;
}

const api = loadNoteExport();

const SAMPLE_INSIGHT = {
  main_point: "这是核心结论。",
  recommendation_reason: "这是审阅评价。",
  value_score: 8,
  time_context: {
    核心事件日期: "2025-12-20 ~ 2026-11-01",
    视频发布日期: "2026-12-18",
    事件跨度天数: 316,
    发布滞后天数: 47,
  },
  timeline: [
    {
      start_time: 0,
      end_time: 65,
      type: "takeaway",
      score: 6,
      text: "开篇铺垫。",
      reason: "干货较少。",
    },
    {
      start_time: 65,
      end_time: 180,
      summary: "实操步骤汇总",
      items: [
        {
          start_time: 65,
          type: "practice",
          score: 8,
          text: "步骤一。",
          reason: "可执行。",
        },
        {
          start_time: 120,
          type: "practice",
          score: 7,
          text: "步骤二。",
        },
      ],
    },
  ],
  visual_anchors: [
    { start_time: 70, duration: 5, featured: true, note: "关键图表" },
  ],
};

const SAMPLE_SUBTITLES = [
  { from: 10, content: "第一句正片" },
  { from: 25, content: "纯广告句子" },
  { from: 45, content: "高价值广告段句子" },
];

const SAMPLE_ADS = [
  { start: 20, end: 30, non_ad_content: "", score: null, reason: "" },
  {
    start: 40,
    end: 50,
    non_ad_content: "广告段里的有用科普",
    score: 7,
    reason: "有参考价值",
  },
];

test("导出面收敛：已移除无外部调用的底层 formatter", () => {
  assert.equal("formatSegmentMarkdown" in api, false);
  assert.equal("formatAdHighlightMarkdown" in api, false);
  assert.equal(typeof api.buildCopyResult, "function");
  assert.equal(typeof api.buildSegmentCopyText, "function");
  assert.equal(typeof api.buildAdHighlightCopyText, "function");
  assert.equal(typeof api.buildEntryCopyText, "function");
  assert.equal(typeof api.renderCopyMenuItemsHtml, "function");
});

test("formatSubtitleTime：小于 1 小时输出 MM:SS，满 1 小时输出 HH:MM:SS", () => {
  assert.equal(api.formatSubtitleTime(65), "01:05");
  assert.equal(api.formatSubtitleTime(3599), "59:59");
  assert.equal(api.formatSubtitleTime(3600), "01:00:00");
  assert.equal(api.formatSubtitleTime(3912), "01:05:12");
  assert.equal(api.formatSubtitleTime(-10), "00:00");
});

test("多 P 与番剧空降链接使用标准 URL 且为单括号 Markdown 链接", () => {
  const multiP = api.buildEntryCopyText(
    { start_time: 65, type: "takeaway", score: 8, text: "分 P 要点" },
    0,
    { bvid: "BV1abc_p3", title: "多P视频_哔哩哔哩_bilibili", uploader: "UP甲" },
  );
  assert.match(
    multiP,
    /\[01:05\]\(https:\/\/www\.bilibili\.com\/video\/BV1abc\?p=3&t=65\)/,
  );
  assert.equal(multiP.includes("[["), false);
  assert.match(multiP, /^> 摘自《多P视频》（UP：UP甲）/m);

  const p1 = api.buildEntryCopyText(
    { start_time: 65, type: "takeaway", score: 8, text: "P1 要点" },
    0,
    { bvid: "BV1abc_p1", title: "多P视频" },
  );
  assert.match(
    p1,
    /\[01:05\]\(https:\/\/www\.bilibili\.com\/video\/BV1abc\?t=65\)/,
  );

  const bangumi = api.buildEntryCopyText(
    { start_time: 65, type: "practice", score: 7, text: "番剧要点" },
    0,
    { bvid: "ep828751", title: "王泪建筑" },
  );
  assert.match(
    bangumi,
    /\[01:05\]\(https:\/\/www\.bilibili\.com\/bangumi\/play\/ep828751\?t=65\)/,
  );
  assert.equal(bangumi.includes("[["), false);
});

test("单条与单段复制：图标与评分锁定在行首，无标题时回落 bvid", () => {
  const entry = api.buildEntryCopyText(
    {
      start_time: 395,
      end_time: 420,
      type: "practice",
      score: 7,
      text: "用年历记补剂",
      reason: "操作门槛低",
    },
    0,
    { bvid: "BV1xyz", uploader: "Zoe" },
  );
  assert.match(entry, /^> 摘自《BV1xyz》（UP：Zoe）/m);
  assert.match(
    entry,
    /^- 🛠️\(7\/10\) \[06:35 - 07:00\]\(https:\/\/www\.bilibili\.com\/video\/BV1xyz\?t=395\) 用年历记补剂$/m,
  );
  assert.match(entry, /^  > 💬 审阅批注：操作门槛低$/m);

  const seg = api.buildSegmentCopyText(
    SAMPLE_INSIGHT.timeline[1],
    SAMPLE_INSIGHT.visual_anchors,
    { bvid: "BV1xyz", title: "测试" },
  );
  assert.equal(seg.includes("[["), false);
  assert.match(seg, /👁️ 画面锚点 \[01:10\]/);

  const adText = api.buildAdHighlightCopyText(SAMPLE_ADS[1], {
    bvid: "BV1xyz",
    title: "测试",
  });
  assert.equal(adText.includes("[["), false);
  assert.match(adText, /（广告时段）/);
  assert.match(adText, /^- 💡\(7\/10\) 广告段里的有用科普$/m);
});

test("buildStaleBadgeInfo：拒绝非法公历日期与未来日期", () => {
  assert.equal(
    api.buildStaleBadgeInfo({ 核心事件日期: "2026-02-31" }),
    null,
  );
  assert.equal(
    api.buildStaleBadgeInfo({ 核心事件日期: "2099-01-01" }),
    null,
  );

  const stale = api.buildStaleBadgeInfo({
    核心事件日期: "2020-01-01",
    视频发布日期: "2020-01-02",
  });
  assert.ok(stale);
  assert.match(stale.label, /^旧闻·距今\d+天$/);
  assert.match(stale.title, /距今：\d+天/);

  // 注入固定日期时钟做精确天数断言（2026-11-01 至 2026-12-26 为 55 天）
  const pinned = api.buildStaleBadgeInfo(
    {
      核心事件日期: "2025-12-20 ~ 2026-11-01",
      视频发布日期: "2026-12-18",
      发布滞后天数: 47,
    },
    new Date(Date.UTC(2026, 11, 26)),
  );
  assert.ok(pinned);
  assert.equal(pinned.label, "冷饭·滞后47天");
  assert.match(pinned.title, /距今：55天/);
});

test("四档导出模式：图例动态生成、字幕单独导出带来源、未知模式抛错", () => {
  const meta = {
    bvid: "BV1test",
    title: "测试视频_哔哩哔哩_bilibili",
    uploader: "测试UP",
    adRanges: SAMPLE_ADS,
  };

  const allRes = api.buildCopyResult("all", meta, SAMPLE_INSIGHT, SAMPLE_SUBTITLES);
  assert.match(allRes.text, /^> 来源：https:\/\/www\.bilibili\.com\/video\/BV1test$/m);
  assert.match(allRes.text, /^> 图例：/m);
  assert.equal(allRes.text.includes("](https://"), false);
  assert.equal(allRes.omittedCount, 1);

  const noAdRes = api.buildCopyResult(
    "all_no_ad",
    meta,
    SAMPLE_INSIGHT,
    SAMPLE_SUBTITLES,
  );
  assert.match(noAdRes.text, /^> 图例：/m);
  assert.equal(noAdRes.text.includes("广告段里的有用科普"), false);
  assert.equal(noAdRes.omittedCount, 2);

  const summaryRes = api.buildCopyResult(
    "summary",
    meta,
    SAMPLE_INSIGHT,
    SAMPLE_SUBTITLES,
  );
  assert.match(summaryRes.text, /^> 图例：.*👁️ 画面锚点/m);
  assert.match(summaryRes.text, /\[01:05 - 03:00\]\(https:\/\/www\.bilibili\.com\/video\/BV1test\?t=65\)/);
  assert.equal(summaryRes.text.includes("[["), false);
  assert.equal(summaryRes.text.includes("## 字幕原文"), false);

  const subRes = api.buildCopyResult(
    "subtitles",
    meta,
    SAMPLE_INSIGHT,
    SAMPLE_SUBTITLES,
  );
  assert.match(subRes.text, /^> 来源：https:\/\/www\.bilibili\.com\/video\/BV1test$/m);
  assert.match(subRes.text, /^> UP 主：测试UP$/m);
  assert.equal(subRes.text.includes("> 图例："), false);
  assert.match(subRes.text, /纯广告句子/);

  // 无实操、无避坑、无锚点时图例不应出现对应符号（即使正文/批注文字含 Emoji 也不误触发）
  const minimalSummary = api.buildCopyResult(
    "summary",
    meta,
    {
      timeline: [
        {
          start_time: 0,
          end_time: 30,
          type: "takeaway",
          score: 8,
          text: "仅观点，正文提及 ⚠️ 和 👁️ 不应点亮图例",
          reason: "可靠，批注里出现 🛠️ 也不应点亮图例",
        },
      ],
    },
    [],
  );
  assert.match(
    minimalSummary.text,
    /^> 图例：💡 认知\/观点 · 💬 常规批注$/m,
  );

  // noteExport 运行在 vm 独立上下文中，原生 TypeError 与宿主原型不同，按 name 校验
  assert.throws(
    () => api.buildCopyResult("typo_mode", meta, SAMPLE_INSIGHT, SAMPLE_SUBTITLES),
    { name: "TypeError" },
  );
});

test("renderCopyMenuItemsHtml：使用普通按钮 + aria-pressed，不含 menuitemradio", () => {
  const html = api.renderCopyMenuItemsHtml();
  assert.equal(html.includes('aria-pressed="false"'), true);
  assert.equal(html.includes("menuitemradio"), false);
  assert.equal(html.includes("aria-checked"), false);
});
