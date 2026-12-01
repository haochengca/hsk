(function initBookCopyCore(root) {
  /**
   * 书籍抄写练习的纯逻辑模块：
   * - 文本规范化
   * - 逐字抄写计划（原文字序、可写字、页码范围）
   * - 抄写记录统计与断点续写定位
   *
   * 该模块不依赖 DOM / 网络，便于在 node 中直接测试。
   */

  const CJK_RE = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]$/;
  const AD_LINE_RE = /(https?:\/\/|www\.|提供|转载|请记住)/i;

  function isWritableChar(ch) {
    return CJK_RE.test(String(ch || ""));
  }

  /**
   * 统一换行、去掉首部来源/广告行、压缩空白行。
   */
  function normalizeText(raw) {
    let text = String(raw == null ? "" : raw);
    text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = text.split("\n");
    let start = 0;
    while (start < lines.length && start < 6) {
      const line = lines[start].replace(/[\s\u3000]+/g, " ").trim();
      if (!line) {
        start += 1;
        continue;
      }
      if (line.length <= 60 && AD_LINE_RE.test(line)) {
        start += 1;
        continue;
      }
      break;
    }
    const out = [];
    for (let i = start; i < lines.length; i += 1) {
      const line = lines[i].replace(/[\s\u3000]+/g, " ").trim();
      if (!line) {
        if (out.length && out[out.length - 1] === "") continue;
        out.push("");
        continue;
      }
      out.push(line);
    }
    while (out.length && out[out.length - 1] === "") out.pop();
    return out.join("\n").trim();
  }

  /**
   * 把原文拆成逐字计划。
   * entries: 每个字符一条（含标点），writable 表示需要抄写的汉字。
   * ordinal: 可写字符从 0 开始的序号，标点为 -1。
   * entryIndexOfOrdinal: ordinal -> entries 下标，便于快速定位分页。
   */
  function buildPlan(rawText, options = {}) {
    const text = options.normalize === false ? String(rawText == null ? "" : rawText) : normalizeText(rawText);
    const entries = [];
    const entryIndexOfOrdinal = [];
    let ordinal = 0;
    let para = 0;
    const lines = text.split("\n");
    lines.forEach((line, lineIndex) => {
      if (!line) {
        para += 1;
        return;
      }
      for (const ch of Array.from(line)) {
        const writable = isWritableChar(ch);
        const item = {
          ch,
          writable,
          para,
          ordinal: writable ? ordinal : -1,
          line: lineIndex
        };
        if (writable) {
          entryIndexOfOrdinal[ordinal] = entries.length;
          ordinal += 1;
        }
        entries.push(item);
      }
      para += 1;
    });
    return {
      text,
      entries,
      totalWritable: ordinal,
      entryIndexOfOrdinal,
      paragraphs: countParagraphs(entries)
    };
  }

  function countParagraphs(entries) {
    let max = -1;
    entries.forEach((it) => {
      if (it.para > max) max = it.para;
    });
    return max + 1;
  }

  function clampOrdinal(plan, value) {
    const total = Math.max(0, Number(plan && plan.totalWritable) || 0);
    const num = Math.floor(Number(value) || 0);
    if (num < 0) return 0;
    if (num > total) return total;
    return num;
  }

  const SENTENCE_END_RE = /[。！？!?…]/;
  const CLOSING_QUOTE_RE = /[”’"'』」）)\]】》〗]/;

  function endsSentence(ch) {
    return SENTENCE_END_RE.test(String(ch || ""));
  }

  /**
   * idx 前面（跳过紧跟句末的引号/括号）是不是一个句末？
   * 例：“走吧。”的 ” 前面是 。，所以 ” 之后是新句子开头。
   */
  function isSentenceBoundaryBefore(entries, idx) {
    let j = idx - 1;
    while (j >= 0 && CLOSING_QUOTE_RE.test(entries[j].ch)) j -= 1;
    return j >= 0 && endsSentence(entries[j].ch);
  }

  /**
   * 往前找到本句开头，直到遇到上一句的句末标点。
   * 注意：段落边界不是句子边界。原书里一句话经常跨段——
   * 上一段以“：”“；”“，”结尾（如“他的愿望其实很简单：”），
   * 下一段才是这句话的下文；只在段内找会把句子从中间截断，
   * 屏幕上就会显示半句。所以这里跨段继续找，直到真正的句末。
   */
  function sentenceStartIndex(plan, idx) {
    const entries = plan.entries;
    let i = Math.max(0, Math.min(entries.length - 1, idx));
    while (i > 0) {
      if (isSentenceBoundaryBefore(entries, i)) break;
      i -= 1;
    }
    return i;
  }

  /**
   * 往后找到本句结尾（含句末标点及其后的引号/括号）。
   * 同样跨段继续找：本段以“：”“；”“，”结尾时句子还没说完，
   * 要一直找到下一个真正的句末标点（或全书结尾）才停。
   */
  function sentenceEndIndex(plan, idx) {
    const entries = plan.entries;
    let i = Math.max(0, Math.min(entries.length - 1, idx));
    while (i < entries.length) {
      if (endsSentence(entries[i].ch)) {
        while (i + 1 < entries.length && CLOSING_QUOTE_RE.test(entries[i + 1].ch)) {
          i += 1;
        }
        break;
      }
      if (i >= entries.length - 1) break;
      i += 1;
    }
    return i;
  }

  /**
   * 取某一页：按“可写字数”分页，但显示范围会向前后扩到句子边界，
   * 保证每页看到的原文至少是完整的句子（超出页容量的长句子会整句展示）。
   */
  function buildPage(plan, startOrdinal, pageSize) {
    const total = Math.max(0, Number(plan && plan.totalWritable) || 0);
    const size = Math.max(1, Math.floor(Number(pageSize) || 40));
    if (!plan || !total) return { items: [], startOrdinal: 0, endOrdinal: -1, pageIndex: 0, pageCount: 0, total: 0 };
    const start = clampOrdinal(plan, startOrdinal);
    const pageIndex = Math.min(Math.floor(start / size), Math.max(0, Math.ceil(total / size) - 1));
    const pageStart = pageIndex * size;
    const pageEnd = Math.min(total - 1, pageStart + size - 1);
    const firstIdx = plan.entryIndexOfOrdinal[pageStart];
    const lastIdx = plan.entryIndexOfOrdinal[pageEnd];
    if (firstIdx == null || lastIdx == null) {
      return { items: [], startOrdinal: pageStart, endOrdinal: pageEnd, pageIndex, pageCount: Math.ceil(total / size), total };
    }
    const fromIdx = sentenceStartIndex(plan, firstIdx);
    const toIdx = Math.max(fromIdx, sentenceEndIndex(plan, lastIdx));
    const items = plan.entries.slice(fromIdx, toIdx + 1);
    return {
      items,
      startOrdinal: pageStart,
      endOrdinal: pageEnd,
      firstEntryIndex: fromIdx,
      lastEntryIndex: toIdx,
      pageIndex,
      pageCount: Math.ceil(total / size),
      total
    };
  }

  /**
   * 把一页的字按段落分组，便于渲染换行。
   */
  function groupByParagraph(items) {
    const groups = [];
    (Array.isArray(items) ? items : []).forEach((it) => {
      const last = groups[groups.length - 1];
      if (last && last.para === it.para) {
        last.items.push(it);
        return;
      }
      groups.push({ para: it.para, items: [it] });
    });
    return groups;
  }

  function normalizeRecords(records) {
    const source = records && typeof records === "object" ? records : {};
    const out = {};
    Object.keys(source).forEach((key) => {
      const ordinal = Number(key);
      if (!Number.isFinite(ordinal) || ordinal < 0) return;
      const row = source[key];
      if (!row || typeof row !== "object") return;
      out[String(Math.floor(ordinal))] = {
        isGood: Boolean(row.isGood),
        accuracy: Math.max(0, Math.min(100, Math.round(Number(row.accuracy) || 0))),
        at: Number(row.at) || 0
      };
    });
    return out;
  }

  function summarize(records, totalWritable) {
    const map = normalizeRecords(records);
    const rows = Object.values(map);
    const total = Math.max(0, Number(totalWritable) || 0);
    const done = rows.length;
    const passed = rows.filter((x) => x.isGood).length;
    const failed = done - passed;
    return {
      total,
      done,
      passed,
      failed,
      remaining: Math.max(0, total - done),
      accuracy: done ? Math.round((passed / done) * 100) : 0,
      percent: total ? Math.min(100, Math.round((done / total) * 100)) : 0
    };
  }

  /**
   * 找到 >= from 的第一个“还没有通过记录”的可写字序号；全部通过时返回 total。
   */
  function nextPendingOrdinal(plan, records, from) {
    const total = Math.max(0, Number(plan && plan.totalWritable) || 0);
    const map = normalizeRecords(records);
    let cursor = clampOrdinal(plan, from);
    while (cursor < total) {
      const row = map[String(cursor)];
      if (!row || !row.isGood) return cursor;
      cursor += 1;
    }
    return total;
  }

  /**
   * 断点恢复：优先用已保存的 cursor，若无效则回退到第一条未通过的字。
   */
  function resolveResumeOrdinal(plan, records, savedCursor) {
    const total = Math.max(0, Number(plan && plan.totalWritable) || 0);
    if (!total) return 0;
    const cursor = Number(savedCursor);
    if (Number.isFinite(cursor) && cursor >= 0 && cursor <= total) {
      if (cursor >= total) return nextPendingOrdinal(plan, records, 0);
      return cursor;
    }
    return nextPendingOrdinal(plan, records, 0);
  }

  function serializeProgress(plan, records, cursor, meta = {}) {
    return {
      revision: String((meta && meta.revision) || ""),
      bookId: String((meta && meta.bookId) || ""),
      totalWritable: Math.max(0, Number(plan && plan.totalWritable) || 0),
      cursorOrdinal: clampOrdinal(plan, cursor),
      records: normalizeRecords(records),
      updatedAt: Number((meta && meta.updatedAt) || Date.now())
    };
  }

  const api = {
    isWritableChar,
    normalizeText,
    buildPlan,
    buildPage,
    groupByParagraph,
    normalizeRecords,
    summarize,
    nextPendingOrdinal,
    resolveResumeOrdinal,
    serializeProgress,
    clampOrdinal
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BookCopyCore = api;
})(typeof window !== "undefined" ? window : globalThis);
