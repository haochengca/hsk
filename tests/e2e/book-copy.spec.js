const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { test, expect } = require("@playwright/test");

const HOST = "127.0.0.1";
const PORT = 4174;
const BASE_URL = `http://${HOST}:${PORT}`;
const PASSWORD = "study123";

let serverProcess;
let tempDir;
let childUsername;
let parentUsername;

async function waitForServer(url, timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`server did not start within ${timeoutMs}ms`);
}

async function createUser(payload) {
  const response = await fetch(`${BASE_URL}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const body = await response.json();
  if (!response.ok || body.ok === false) throw new Error(body.message || "register failed");
}

async function login(page, username) {
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.fill("#auth-username", username);
  await page.fill("#auth-password", PASSWORD);
  await page.click("#auth-login");
  await expect(page.locator("#app-shell")).toBeVisible();
}

async function drawScribble(page, selector) {
  const canvas = page.locator(selector).first();
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas not visible");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.32, { steps: 10 });
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6, { steps: 10 });
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.78, { steps: 10 });
  await page.mouse.up();
}

async function judgeOnce(page, redrawFirst = false) {
  if (redrawFirst) await drawScribble(page, "#copy-canvas-host canvas");
  await page.click("#copy-judge");
  await expect(page.locator("#copy-feedback")).not.toContainText("正在进行判定", { timeout: 20000 });
  await expect(page.locator("#copy-feedback")).toContainText(/判定|接近/);
  return page.locator("#copy-feedback").innerText();
}

async function openCopyBook(page) {
  await page.click('.tab[data-tab="copy"]');
  await expect(page.locator("#copy-panel")).toHaveClass(/is-active/);
  const bookSelect = page.locator("#copy-book-select");
  await expect(bookSelect.locator("option")).not.toHaveCount(1);
  const bookId = await bookSelect.locator("option").nth(1).getAttribute("value");
  expect(bookId).toBeTruthy();
  await bookSelect.selectOption(bookId);
  await expect(page.locator("#copy-text-grid .copy-cell").first()).toBeVisible({ timeout: 15000 });
}

test.beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "hsk-copy-e2e-"));
  serverProcess = spawn("node", ["server.js"], {
    cwd: path.resolve(__dirname, "..", ".."),
    env: {
      ...process.env,
      HOST,
      PORT: String(PORT),
      DB_PATH: path.join(tempDir, "server.sqlite"),
      // 让 OCR 判定快速失败并回退到本地判定，避免测试等待外部服务。
      OCR_SERVICE_URL: "http://127.0.0.1:9",
      OCR_SERVICE_TIMEOUT_MS: "1000"
    },
    stdio: "inherit"
  });
  await waitForServer(`${BASE_URL}/`);

  const stamp = Date.now();
  parentUsername = `copy_parent_${stamp}`;
  childUsername = `copy_child_${stamp}`;
  await createUser({ username: parentUsername, password: PASSWORD, role: "parent", linkedParentUsername: "" });
  await createUser({ username: childUsername, password: PASSWORD, role: "child", linkedParentUsername: parentUsername });
});

test.afterAll(async () => {
  if (serverProcess && !serverProcess.killed) serverProcess.kill("SIGTERM");
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

test("抄写：逐字判定、原文旁保留抄写字、刷新续抄、换设备恢复与家长查看", async ({ page, browser }) => {
  test.setTimeout(120000);
  await login(page, childUsername);

  await openCopyBook(page);
  await expect(page.locator("#copy-page-info")).toContainText("页");
  await expect(page.locator("#copy-current-char")).not.toHaveText("—");

  // 第一次判定可能是“接近正确，请再写一次”，若是则再写一次。
  await drawScribble(page, "#copy-canvas-host canvas");
  let feedback = await judgeOnce(page);
  if (feedback.includes("接近")) {
    feedback = await judgeOnce(page, true);
  }
  expect(feedback).toMatch(/判定/);

  // 抄写结果以缩略图保留在原文旁边，并写入进度
  await expect(page.locator("#copy-text-grid .copy-cell-written img").first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator("#copy-progress-text")).toContainText("已抄 1");

  const beforeReload = await page.evaluate(() => ({
    cursor: state.copyCursor,
    records: Object.keys(state.copyRecords).length,
    thumbs: Object.keys(state.copyThumbs).length
  }));
  expect(beforeReload.records).toBe(1);
  expect(beforeReload.thumbs).toBe(1);

  // 刷新后应当能从中断处继续
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator("#app-shell")).toBeVisible({ timeout: 15000 });
  await page.click('.tab[data-tab="copy"]');
  await expect(page.locator("#copy-text-grid .copy-cell").first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#copy-progress-text")).toContainText("已抄 1");
  await expect(page.locator("#copy-text-grid .copy-cell-written img").first()).toBeVisible();
  const afterReload = await page.evaluate(() => ({
    records: Object.keys(state.copyRecords).length,
    thumbs: Object.keys(state.copyThumbs).length
  }));
  expect(afterReload.records).toBe(beforeReload.records);
  expect(afterReload.thumbs).toBe(beforeReload.thumbs);

  // 点击原文中的字可以跳回去重抄
  await page.locator("#copy-text-grid .copy-cell").first().click();
  await expect(page.locator("#copy-current-char")).not.toHaveText("—");
  await page.click("#copy-skip");

  // 抄写记录已写入服务端（不再只存在浏览器本地）
  const serverState = await page.evaluate(async () => {
    const bookId = state.copyBookId;
    const resp = await fetch(`/api/copy/progress/${encodeURIComponent(bookId)}`, {
      headers: { Authorization: `Bearer ${state.auth.token}` }
    });
    return resp.json();
  });
  expect(serverState.ok).toBe(true);
  expect(serverState.progress).toBeTruthy();
  expect(Object.keys(serverState.progress.cells).length).toBe(1);

  // 换一个浏览器（全新存储）登录同一账号，应从服务端恢复
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await login(otherPage, childUsername);
  await otherPage.click('.tab[data-tab="copy"]');
  await expect(otherPage.locator("#copy-text-grid .copy-cell").first()).toBeVisible({ timeout: 20000 });
  await expect(otherPage.locator("#copy-progress-text")).toContainText("已抄 1");
  await expect(otherPage.locator("#copy-text-grid .copy-cell-written img").first()).toBeVisible({ timeout: 20000 });
  await otherContext.close();

  // 家长在记录页可以看到孩子的抄写记录与抄写缩略图
  const parentContext = await browser.newContext();
  const parentPage = await parentContext.newPage();
  await login(parentPage, parentUsername);
  await parentPage.click('.tab[data-tab="records"]');
  await expect(parentPage.locator("#records-copy-card")).toBeVisible();
  const targetSelect = parentPage.locator("#records-copy-target");
  await expect(targetSelect.locator("option")).not.toHaveCount(0);
  await targetSelect.selectOption(childUsername);
  await expect(parentPage.locator("#records-copy-summary")).toContainText("已抄 1", { timeout: 20000 });
  await expect(parentPage.locator("#records-copy-grid .copy-cell-written img").first()).toBeVisible({ timeout: 20000 });
  await parentContext.close();
});

