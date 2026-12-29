"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { computeCredit, applyConsume } = require("../music-core.js");

test("computeCredit 基本兑换：3 字 × 10 秒 = 30 秒", () => {
  const credit = computeCredit({ passedChars: 3, secondsPerChar: 10, usedSeconds: 0 });
  assert.equal(credit.earnedSeconds, 30);
  assert.equal(credit.usedSeconds, 0);
  assert.equal(credit.remainingSeconds, 30);
});

test("computeCredit 已用一部分", () => {
  const credit = computeCredit({ passedChars: 20, secondsPerChar: 10, usedSeconds: 65 });
  assert.equal(credit.earnedSeconds, 200);
  assert.equal(credit.usedSeconds, 65);
  assert.equal(credit.remainingSeconds, 135);
});

test("computeCredit used 超过 earned 时钳制（额度缩水不超发）", () => {
  const credit = computeCredit({ passedChars: 2, secondsPerChar: 10, usedSeconds: 999 });
  assert.equal(credit.usedSeconds, 20);
  assert.equal(credit.remainingSeconds, 0);
});

test("computeCredit 异常输入按 0 处理", () => {
  for (const bad of [undefined, null, {}, { passedChars: -5, secondsPerChar: NaN, usedSeconds: "x" }]) {
    const credit = computeCredit(bad);
    assert.equal(credit.earnedSeconds, 0);
    assert.equal(credit.usedSeconds, 0);
    assert.equal(credit.remainingSeconds, 0);
  }
});

test("computeCredit 小数向下取整", () => {
  const credit = computeCredit({ passedChars: 3.9, secondsPerChar: 10, usedSeconds: 5.7 });
  assert.equal(credit.passedChars, 3);
  assert.equal(credit.earnedSeconds, 30);
  assert.equal(credit.usedSeconds, 5);
  assert.equal(credit.remainingSeconds, 25);
});

test("applyConsume 正常扣减", () => {
  const credit = applyConsume({ passedChars: 3, secondsPerChar: 10, usedSeconds: 0, deltaSeconds: 12 });
  assert.equal(credit.usedSeconds, 12);
  assert.equal(credit.remainingSeconds, 18);
});

test("applyConsume 不超过 earned", () => {
  const credit = applyConsume({ passedChars: 3, secondsPerChar: 10, usedSeconds: 25, deltaSeconds: 12 });
  assert.equal(credit.usedSeconds, 30);
  assert.equal(credit.remainingSeconds, 0);
});

test("applyConsume delta 钳制到 120 秒", () => {
  const credit = applyConsume({ passedChars: 100, secondsPerChar: 10, usedSeconds: 0, deltaSeconds: 9999 });
  assert.equal(credit.usedSeconds, 120);
  assert.equal(credit.remainingSeconds, 880);
});

test("applyConsume 负数/NaN delta 按 0 处理", () => {
  for (const deltaSeconds of [-10, NaN, undefined, "abc"]) {
    const credit = applyConsume({ passedChars: 3, secondsPerChar: 10, usedSeconds: 5, deltaSeconds });
    assert.equal(credit.usedSeconds, 5);
    assert.equal(credit.remainingSeconds, 25);
  }
});
