const { test, expect } = require("@playwright/test");
const OUT = process.env.SHOT_DIR || "/tmp/shots";
test("shot", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("http://127.0.0.1:4176", { waitUntil: "networkidle" });
  await page.fill("#auth-username", "shot_child");
  await page.fill("#auth-password", "study123");
  await page.click("#auth-login");
  await page.click('.tab[data-tab="copy"]');
  await expect(page.locator("#copy-text-grid .copy-cell").first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.locator("#copy-panel .copy-text-card").screenshot({ path: OUT + "/copy-grid.png" });
  const info = await page.evaluate(() => {
    const grid = document.getElementById("copy-text-grid");
    const rows = Array.from(grid.querySelectorAll(".copy-row"));
    const target = rows.find((r) => r.textContent.replace(/\s+/g, "").includes("始了"));
    const kids = Array.from(target.children).map((c) => {
      const b = c.getBoundingClientRect();
      const cc = getComputedStyle(c);
      return { ch: (c.textContent || "").trim().slice(0, 1), w: Math.round(b.width), left: Math.round(b.left), top: Math.round(b.top), display: cc.display, flex: cc.flex, minW: cc.minWidth };
    });
    const target = rows.find((r) => r.textContent.replace(/\s+/g, "").includes("烦恼")) || rows[0];
    const kids = Array.from(target.children).map((c) => {
      const b = c.getBoundingClientRect();
      const cc = getComputedStyle(c);
      return { ch: (c.textContent || "").trim().slice(0, 1), w: Math.round(b.width), left: Math.round(b.left), top: Math.round(b.top), cls: c.className, flexBasis: cc.flexBasis, flexShrink: cc.flexShrink, flexGrow: cc.flexGrow };
    });
    const cs = getComputedStyle(target);
    return { rowText: target.textContent.replace(/\s+/g, ""), rowW: cs.width, rowPad: cs.padding, rowBorder: cs.borderWidth, kids };
  });
  console.log("GRID", JSON.stringify(info));
});
