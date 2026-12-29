"use strict";

/**
 * 音乐播放额度纯逻辑：抄写成功字数兑换可听时长。
 * 同时支持 Node require（server.js / 测试）与浏览器全局（window.MusicCore）。
 *
 * 规则：
 * - earnedSeconds = passedChars * secondsPerChar
 * - usedSeconds 钳制到 [0, earnedSeconds]（额度缩水时已用不超发）
 * - remainingSeconds = earnedSeconds - usedSeconds
 * - 单次 consume 的 delta 钳制到 [0, 120] 秒，防止异常上报一次扣光
 */

function toNonNegativeNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function computeCredit(input) {
  const opts = input && typeof input === "object" ? input : {};
  const passedChars = Math.floor(toNonNegativeNumber(opts.passedChars));
  const secondsPerChar = toNonNegativeNumber(opts.secondsPerChar);
  const earnedSeconds = Math.floor(passedChars * secondsPerChar);
  const usedSeconds = Math.min(earnedSeconds, Math.floor(toNonNegativeNumber(opts.usedSeconds)));
  return {
    passedChars,
    secondsPerChar,
    earnedSeconds,
    usedSeconds,
    remainingSeconds: earnedSeconds - usedSeconds
  };
}

function applyConsume(input) {
  const opts = input && typeof input === "object" ? input : {};
  const credit = computeCredit(opts);
  const delta = Math.min(120, Math.floor(toNonNegativeNumber(opts.deltaSeconds)));
  const usedSeconds = Math.min(credit.earnedSeconds, credit.usedSeconds + delta);
  return {
    ...credit,
    usedSeconds,
    remainingSeconds: credit.earnedSeconds - usedSeconds
  };
}

const MusicCore = { computeCredit, applyConsume };

if (typeof module !== "undefined" && module.exports) {
  module.exports = MusicCore;
}
if (typeof globalThis !== "undefined") {
  globalThis.MusicCore = MusicCore;
}
