// If claude.ai's private API breaks, Margin should still answer by asking in a
// background claude.ai tab. Serves a stand-in claude.ai over local HTTPS whose
// API refuses completions. Run: node test/e2e-claude-fallback.mjs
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-cl-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=claude.ai"], { stdio: "ignore" });
const hits = [];
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, (req, res) => {
  const p = new URL(req.url, "https://claude.ai").pathname;
  hits.push(`${req.method} ${req.url}`);
  const json = (code, obj) => (res.writeHead(code, { "content-type": "application/json" }), res.end(JSON.stringify(obj)));
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  if (p === "/api/organizations") return json(200, [{ uuid: "org-1", capabilities: ["chat"] }]);
  if (p.endsWith("/chat_conversations")) return json(200, { uuid: "side-1" });
  if (p.endsWith("/completion")) return json(400, { error: { message: "unknown field" } }); // the API "changed"
  if (p.startsWith("/api/")) return json(200, {});
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, "mock-claude.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-cl-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  ignoreHTTPSErrors: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server", `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${server.address().port}`, "--ignore-certificate-errors"],
});
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"}  ${m}`);
  if (!c) process.exitCode = 1;
};
// a fresh install opens a welcome tab: close it so the test page is the one in front
await new Promise((r) => setTimeout(r, 800));
for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
const page = ctx.pages()[0] || (await ctx.newPage());
await page.bringToFront();
await page.goto("https://claude.ai/chat/11111111-2222-4333-8444-555555555555");
await page.waitForSelector(".font-claude-response .katex-display");
await page.waitForTimeout(1200);
const S = (sel) => page.locator("margin-notes").locator(sel);
const eq = page.locator(".font-claude-response .katex-display").first();
const b = await eq.boundingBox();
await page.mouse.move(b.x + 120, b.y + b.height / 2, { steps: 5 });
await page.waitForTimeout(300);
await page.keyboard.press("Alt+KeyQ");
await page.waitForTimeout(300);
ok(await S(".compose textarea").isVisible(), "Alt+Q opens the composer for the hovered line");
await page.keyboard.type("Where does the minus sign come from?");
await page.keyboard.press("Enter");
await S('.card .a:has-text("Via the helper tab")').waitFor({ timeout: 40000 });
ok(hits.some((h) => h.includes("/completion")), "tried claude.ai's API first");
ok(ctx.pages().some((p) => p.url().includes("/new")), "then asked in a background claude.ai tab");
ok((await S(".card .err").count()) === 0, "no error shown to you; the answer just arrived");
await ctx.close();
server.close();
