// Review script (not part of the test suite): two suspected bugs on claude.ai.
//  1) Two questions asked quickly in a chat with no side chat yet: how many side chats get created?
//  2) One transient server error (529 "overloaded") on a question: does Margin stop using
//     claude.ai's API for the rest of the session (every later question through a helper tab)?
// Run: node test/review-race.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, "..");
const CONV = "11111111-2222-4333-8444-555555555555";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-race-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=claude.ai"], { stdio: "ignore" });
const creates = [];
let completions = 0;
let fail529 = false;
const pages = [];
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, async (req, res) => {
  const u = new URL(req.url, "https://claude.ai");
  const p = u.pathname;
  let body = "";
  for await (const c of req) body += c;
  const json = (o, status = 200) => {
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify(o));
  };
  if (p === "/repos/fakitson/margin/releases/latest") return json({ tag_name: "v0.9.0" });
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  if (p === "/api/organizations") return json([{ uuid: "org-1", capabilities: ["chat"] }]);
  if (/\/chat_conversations$/.test(p) && req.method === "POST") {
    const b = JSON.parse(body);
    creates.push(b.uuid);
    await new Promise((r) => setTimeout(r, 1200)); // a slow-ish claude.ai
    return json({ uuid: b.uuid });
  }
  if (p.endsWith(`/chat_conversations/${CONV}`)) return json({ uuid: CONV, chat_messages: [] });
  if (/\/completion$/.test(p)) {
    completions++;
    if (fail529) {
      fail529 = false;
      return json({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, 529);
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}` } })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: "content_block_delta", delta: { text: "An answer from the API." } })}\n\n`);
    return res.end();
  }
  if (p.startsWith("/api/")) return json({});
  pages.push(p + u.search);
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, "mock-claude.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-race-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1920, height: 1000 },
  ignoreHTTPSErrors: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server", `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`, "--ignore-certificate-errors"],
});
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto(`https://claude.ai/chat/${CONV}`);
await page.waitForSelector(".font-claude-response .katex-display");
await page.waitForTimeout(1200);
const S = (sel) => page.locator("margin-notes").locator(sel);
async function askOn(locator, chip) {
  await locator.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + 60, b.y + b.height / 2);
  await page.waitForTimeout(150);
  await page.mouse.dblclick(b.x + 60, b.y + b.height / 2);
  await S(".compose textarea").waitFor({ timeout: 5000 });
  await S(`.chips button:has-text("${chip}")`).click();
}
// 1) two quick questions
await askOn(page.locator(".font-claude-response p", { hasText: "Cut the beam" }), "Why?");
await page.waitForTimeout(300);
await askOn(page.locator(".font-claude-response p", { hasText: "no deflection and no slope" }), "Why?");
await page.waitForTimeout(4000);
console.log(`1) two questions asked ~0.5 s apart -> side chats created: ${creates.length} (expected 1)`);

// 2) one transient 529, then a normal question
fail529 = true;
const pagesBefore = pages.length;
await askOn(page.locator(".font-claude-response p", { hasText: "Put the fixed support" }), "Why?");
await page.waitForTimeout(6000);
const c0 = completions;
await askOn(page.locator(".font-claude-response p", { hasText: "8 times larger" }), "Why?");
await page.waitForTimeout(6000);
const helperLoads = pages.slice(pagesBefore).filter((x) => /incognito|\/new/.test(x));
console.log(`2) after one 529: later question used the API: ${completions > c0}; helper-tab page loads: ${helperLoads.length} (${helperLoads.join(", ")}); open tabs: ${ctx.pages().length}`);
const errs = await S(".card .err").allInnerTexts();
if (errs.length) console.log("   errors shown:", errs);
await ctx.close();
server.close();
