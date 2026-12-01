const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../book-copy-core.js");

test("normalizeText 去掉 BOM、来源广告行并压缩空行", () => {
  const raw = "\uFEFF[新易网 http://www.opbo.net 提供]\r\n　　前言\r\n\r\n\r\n　　好了，开始吧！\r\n";
  const text = core.normalizeText(raw);
  assert.equal(text, "前言\n\n好了，开始吧！");
});

test("buildPlan 为汉字编号、标点不占编号", () => {
  const plan = core.buildPlan("我叫小明，你呢？");
  assert.equal(plan.totalWritable, 6);
  assert.deepEqual(
    plan.entries.map((it) => it.ordinal),
    [0, 1, 2, 3, -1, 4, 5, -1]
  );
  assert.equal(plan.entryIndexOfOrdinal[3], 3);
  assert.equal(plan.entryIndexOfOrdinal[4], 5);
});

test("buildPlan 按段落分行，换行不会被当成字", () => {
  const plan = core.buildPlan("第一行\n第二行");
  assert.equal(plan.totalWritable, 6);
  const paras = core.groupByParagraph(plan.entries);
  assert.equal(paras.length, 2);
  assert.equal(paras[0].items.map((x) => x.ch).join(""), "第一行");
});

test("buildPage 按可写字数分页并保留页内标点", () => {
  const plan = core.buildPlan("一二三，四五六。七八九");
  const page = core.buildPage(plan, 0, 5);
  assert.equal(page.startOrdinal, 0);
  assert.equal(page.endOrdinal, 4);
  assert.equal(page.items.map((x) => x.ch).join(""), "一二三，四五六。");
  assert.equal(page.pageCount, 2);
  const second = core.buildPage(plan, 5, 5);
  assert.equal(second.pageIndex, 1);
  assert.equal(second.items.map((x) => x.ch).join(""), "一二三，四五六。七八九");
});

test("buildPage 至少展示一个完整句子", () => {
  const plan = core.buildPlan("今天天气很好。我们去公园玩吧！明天见");
  const first = core.buildPage(plan, 0, 3);
  assert.equal(first.items.map((x) => x.ch).join(""), "今天天气很好。");
  const second = core.buildPage(plan, 6, 3);
  assert.equal(second.items.map((x) => x.ch).join(""), "我们去公园玩吧！");
  const third = core.buildPage(plan, 15, 3);
  assert.equal(third.items.map((x) => x.ch).join(""), "明天见");
});

test("buildPage 句末引号与括号跟随句子", () => {
  const plan = core.buildPlan("他说：“走吧。”于是我们出发了。");
  const page = core.buildPage(plan, 0, 3);
  assert.equal(page.items.map((x) => x.ch).join(""), "他说：“走吧。”");
});

test("summarize 统计完成数、通过率", () => {
  const records = {
    0: { isGood: true, accuracy: 92 },
    1: { isGood: false, accuracy: 40 },
    2: { isGood: true, accuracy: 88 }
  };
  const s = core.summarize(records, 10);
  assert.equal(s.done, 3);
  assert.equal(s.passed, 2);
  assert.equal(s.failed, 1);
  assert.equal(s.remaining, 7);
  assert.equal(s.accuracy, 67);
  assert.equal(s.percent, 30);
});

test("nextPendingOrdinal 跳过已通过的字", () => {
  const plan = core.buildPlan("一二三四五");
  const records = { 0: { isGood: true }, 1: { isGood: true }, 2: { isGood: false } };
  assert.equal(core.nextPendingOrdinal(plan, records, 0), 2);
  assert.equal(core.nextPendingOrdinal(plan, records, 3), 3);
  assert.equal(core.nextPendingOrdinal(plan, { 0: { isGood: true }, 1: { isGood: true }, 2: { isGood: true }, 3: { isGood: true }, 4: { isGood: true } }, 0), 5);
});

test("resolveResumeOrdinal 处理越界与缺失", () => {
  const plan = core.buildPlan("一二三四五");
  assert.equal(core.resolveResumeOrdinal(plan, {}, 3), 3);
  assert.equal(core.resolveResumeOrdinal(plan, {}, 99), 0);
  assert.equal(core.resolveResumeOrdinal(plan, {}, -2), 0);
  const done = { 0: { isGood: true }, 1: { isGood: true } };
  assert.equal(core.resolveResumeOrdinal(plan, done, 5), 2);
});

test("serializeProgress 归一化记录与游标", () => {
  const plan = core.buildPlan("一二三");
  const saved = core.serializeProgress(plan, { 0: { isGood: 1, accuracy: 130 }, x: null }, 9, { bookId: "b1", revision: "r1" });
  assert.equal(saved.bookId, "b1");
  assert.equal(saved.cursorOrdinal, 3);
  assert.deepEqual(saved.records["0"], { isGood: true, accuracy: 100, at: 0 });
});

test("buildPage 跨段补全句子：上一段以冒号结尾时不能截断", () => {
  // 原书常见写法：一段以“：”引出下一段，下一段才是这句话的下文。
  const plan = core.buildPlan("他的愿望其实很简单：\n\n一展胸中抱负，足矣。\n\n后来他走了。");
  const page = core.buildPage(plan, 0, 5);
  assert.equal(page.items.map((x) => x.ch).join(""), "他的愿望其实很简单：一展胸中抱负，足矣。");
  // 页首落在本句下文段时，也要往前跨段补到句首
  const second = core.buildPage(plan, 9, 5);
  assert.equal(second.items.map((x) => x.ch).join(""), "他的愿望其实很简单：一展胸中抱负，足矣。");
});

test("buildPage 跨段补全句子：分号列举跨段时找到最后的句号", () => {
  const plan = core.buildPlan("条件如下；\n\n条件甲；\n\n条件乙。\n\n下一句。");
  const page = core.buildPage(plan, 0, 4);
  assert.equal(page.items.map((x) => x.ch).join(""), "条件如下；条件甲；条件乙。");
});

test("buildPage 跨段补全对话：说道后的引文在下一段", () => {
  const plan = core.buildPlan("他说道：\n\n“走吧。”\n\n于是出发。");
  const page = core.buildPage(plan, 0, 3);
  assert.equal(page.items.map((x) => x.ch).join(""), "他说道：“走吧。”");
});
