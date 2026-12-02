// End-to-end test for Margin on chatgpt.com (mocked, offline). Run: node test/e2e-chatgpt.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, "..");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-gpt-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const frames = [];
await ctx.route("https://chatgpt.com/**", (route) => {
  const p = new URL(route.request().url()).pathname;
  if (p.startsWith("/__mock/")) return route.fulfill({ path: path.join(ext, "vendor/katex", path.basename(p)) });
  if (route.request().resourceType() === "document" && route.request().frame().parentFrame()) frames.push(route.request().url());
  return route.fulfill({ contentType: "text/html", body: fs.readFileSync(path.join(here, "mock-chatgpt.html"), "utf8") });
});
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"}  ${m}`);
  if (!c) process.exitCode = 1;
};
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto("https://chatgpt.com/c/abcdef12-3456-7890-abcd-ef1234567890");
await page.waitForSelector('[data-message-author-role="assistant"] .katex-display');
await page.waitForTimeout(1200);
const S = (sel) => page.locator("margin-notes").locator(sel);
const line = page.locator('[data-message-author-role="assistant"] p', { hasText: "cosine coefficient" });
const b = await line.boundingBox();
await page.mouse.move(b.x + 100, b.y + b.height / 2, { steps: 5 });
await page.waitForTimeout(400);
ok(await S(".tap").isVisible(), "hovering a ChatGPT line shows the + button");
const tapBox = await S(".tap").boundingBox();
ok(tapBox.x > 260, `+ sits next to the answer, not over the sidebar (x=${Math.round(tapBox.x)})`);
await S(".tap").click();
await page.keyboard.type("Why do only odd n survive?");
await page.keyboard.press("Enter");
await S('.card .a:has-text("for even")').waitFor({ timeout: 30000 });
ok(true, "answer came back from the hidden temporary chat");
ok(frames.some((u) => u.includes("temporary-chat=true")), "asked in a temporary chat (not saved to history)");
ok((await page.locator('[data-message-author-role="user"]').count()) === 1, "main chat untouched");
const focused = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
ok(focused !== "IFRAME", `keyboard focus came back to the page (${focused})`);
await page.waitForFunction(() => !document.querySelector("margin-notes").shadowRoot.querySelector(".card .foot input").disabled, null, { timeout: 90000 }).catch(() => console.log("FAIL  bubble never finished"));
await S(".card .foot input").click();
await page.keyboard.type("Explain more simply");
await page.keyboard.press("Enter");
await S('.card .a:has-text("Simply")').waitFor({ timeout: 30000 });
ok(true, "follow-up answered in the same bubble");
await page.mouse.move(1500, 900);
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, "chatgpt.png") });
const cardBox = await S(".card").boundingBox();
ok(cardBox.x > 600, `bubble sits beside the answer, not over the sidebar (x=${Math.round(cardBox.x)})`);
await S('[data-act="del"]').click();
await page.waitForTimeout(300);
ok((await S(".card").count()) === 0 && (await page.locator("iframe[name=margin-worker]").count()) === 0, "closing the bubble removes it and its hidden chat");
// a ChatGPT-side error is reported with the step and ChatGPT's own message, and can be peeked at
const line2 = page.locator('[data-message-author-role="assistant"] p', { hasText: "only odd" });
const b2 = await line2.boundingBox();
await page.mouse.move(b2.x + 60, b2.y + b2.height / 2, { steps: 5 });
await page.waitForTimeout(400);
await S(".tap").click();
await page.waitForTimeout(200);
await page.keyboard.type("FAILME please");
await page.keyboard.press("Enter");
await page.waitForTimeout(500);
await S(".card .err").waitFor({ state: "attached", timeout: 40000 });
const err = await S(".card .err").innerText();
ok(/waiting for the answer/.test(err) && /went wrong/.test(err), `clear error: ${err.split("\n")[0].slice(0, 110)}`);
await S('[data-act="peek"]').click();
await page.waitForTimeout(500);
const fb = await page.locator("iframe[name=margin-worker]").boundingBox();
ok(fb && fb.width > 300, "Show me reveals the hidden ChatGPT");
await page.screenshot({ path: path.join(out, "chatgpt-peek.png") });
await ctx.close();
