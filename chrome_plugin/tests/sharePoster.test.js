/**
 * 零依赖单元测试：modules/share-poster/sharePoster.js
 * 运行方式：node --test chrome_plugin/tests/sharePoster.test.js
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadSharePoster() {
  const filePath = path.resolve(
    __dirname,
    "../bilibili-sidebar_self/modules/share-poster/sharePoster.js",
  );
  const code = fs.readFileSync(filePath, "utf8");
  const context = {
    window: {},
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Error,
    Date,
    RegExp,
    parseInt,
    parseFloat,
    encodeURIComponent,
    console,
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: filePath });
  return context.window.IndewSharePoster;
}

const api = loadSharePoster();
const {
  stripDecorativeEmoji,
  parseTimeSavedToSeconds,
  formatDurationForPoster,
  resolvePosterCopy,
} = api._pure;

test("parseTimeSavedToSeconds：支持冒号格式、中文时长、纯数字及异常值", () => {
  assert.equal(parseTimeSavedToSeconds("22:07:37"), 22 * 3600 + 7 * 60 + 37);
  assert.equal(parseTimeSavedToSeconds("05:30"), 330);
  assert.equal(parseTimeSavedToSeconds("1小时20分钟"), 4800);
  assert.equal(parseTimeSavedToSeconds("2小时5分钟10秒"), 7510);
  assert.equal(parseTimeSavedToSeconds("5分钟"), 300);
  assert.equal(parseTimeSavedToSeconds("30秒"), 30);
  assert.equal(parseTimeSavedToSeconds("120"), 120);
  assert.equal(parseTimeSavedToSeconds(95.9), 95);
  assert.equal(parseTimeSavedToSeconds(-20), 0);
  assert.equal(parseTimeSavedToSeconds(""), 0);
  assert.equal(parseTimeSavedToSeconds("未知格式"), 0);
  assert.equal(parseTimeSavedToSeconds(null), 0);
  assert.equal(parseTimeSavedToSeconds(Number.NaN), 0);
});

test("formatDurationForPoster：本地估算时长格式化", () => {
  assert.equal(formatDurationForPoster(0), "0秒");
  assert.equal(formatDurationForPoster(45), "45秒");
  assert.equal(formatDurationForPoster(300), "5分钟");
  assert.equal(formatDurationForPoster(3600), "1小时");
  assert.equal(formatDurationForPoster(4800), "1小时20分钟");
});

test("stripDecorativeEmoji：仅去除首尾装饰 Emoji 并保留正文中文", () => {
  assert.equal(stripDecorativeEmoji("✨ 把时间还给自己 🎉"), "把时间还给自己");
  assert.equal(stripDecorativeEmoji("光阴未晞，慢慢来"), "光阴未晞，慢慢来");
  assert.equal(stripDecorativeEmoji(""), "");
});

test("resolvePosterCopy：6 档省时阶梯边界与自然生活尺度换算", () => {
  const tier0 = resolvePosterCopy(120);
  assert.equal(tier0.mainTitle, "初见晨露，清净开场");
  assert.equal(tier0.conversionText, "");

  const tier1 = resolvePosterCopy(600);
  assert.equal(tier1.mainTitle, "把碎掉的片刻，拾回手边");
  assert.equal(tier1.conversionText, "够慢手冲完 1 壶热茶");

  const tier2 = resolvePosterCopy(3600);
  assert.equal(tier2.mainTitle, "少听几段喧哗，多留一盏茶时");
  assert.equal(tier2.conversionText, "够出门散完 1 场傍晚的步");

  const tier3 = resolvePosterCopy(79657); // 22:07:37
  assert.equal(tier3.mainTitle, "光阴未晞，把时间还给自己");
  assert.equal(tier3.conversionText, "够静心看完 11 部完整电影");

  const tier4 = resolvePosterCopy(86400);
  assert.equal(tier4.mainTitle, "整日清朗，皆是专注的回响");
  assert.equal(tier4.conversionText, "够静心看完 12 部完整电影");

  const tier5 = resolvePosterCopy(259200);
  assert.equal(tier5.mainTitle, "长卷渐厚，岁月不负认真看的人");
  assert.equal(tier5.conversionText, "够静心看完 36 部完整电影");
});

test("resolvePosterCopy：忽略 1.x 旧远端凑数文案，仅允许 schema_version >= 2 覆写", () => {
  const legacyRemote = {
    default: {
      main_title: "悠闲下午的完美时光",
      conversion_unit_minutes: 1,
      conversion_template: "相当于伸了 {count} 次懒腰",
      illustration_url: "https://example.com/old.webp",
    },
  };
  const fromLegacy = resolvePosterCopy(79657, legacyRemote);
  assert.equal(fromLegacy.mainTitle, "光阴未晞，把时间还给自己");
  assert.equal(fromLegacy.conversionText, "够静心看完 11 部完整电影");
  assert.equal(fromLegacy.illustrationUrl, undefined);

  const v2Remote = {
    schema_version: 2,
    ranges: [
      {
        min_seconds: 18000,
        max_seconds: 90000,
        options: [
          {
            main_title: "🍵 冬日清闲，留给好内容",
            conversion_unit_minutes: 30,
            conversion_template: "够读完 {count} 章想看的书",
            illustration_url: "https://indew.izumitech.com/static/winter.webp",
          },
        ],
      },
    ],
  };
  const fromV2 = resolvePosterCopy(79657, v2Remote);
  assert.equal(fromV2.mainTitle, "冬日清闲，留给好内容");
  assert.equal(fromV2.conversionText, "够读完 44 章想看的书");
  assert.equal(
    fromV2.illustrationUrl,
    "https://indew.izumitech.com/static/winter.webp",
  );
});

test("buildSharePosterMarkup：复用 .indew-btn 与火漆章且不含内联样式或事件", () => {
  const html = api.buildSharePosterMarkup();
  assert.match(html, /indew-btn--primary/);
  assert.match(html, /share-trigger-seal/);
  assert.match(html, /data-role="share-status"/);
  assert.doesNotMatch(html, /onclick\s*=/i);
  assert.doesNotMatch(html, /style\s*=/i);
});
