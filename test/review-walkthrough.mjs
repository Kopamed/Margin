// Review script (not part of the test suite): a first-run walkthrough of Margin on
// the mock claude.ai page, screenshotting every moment a new user sees, in light and
// dark, at 1440x860 and 1920x1000, plus timings. Serves https://claude.ai from a local
// HTTPS server so the answer really streams (slowly) and every request is timed.
// Run: node test/review-walkthrough.mjs   -> test/review/shots/<variant>/*.png + timings.json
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
const outRoot = path.join(here, "review", "shots");
const CONV = "11111111-2222-4333-8444-555555555555";
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];

const ANSWER =
  "It's the **sign convention**: sagging-positive moment. The piece right of the cut is pulled down by $P$, which bends the beam so its top is in tension (hogging), so the moment is negative.\n\nThe lever arm is $(L - x)$ because that's how far the cut is from the load.";
const ANSWER2 = "Because the wall clamps the beam. At $x = 0$ it can't move ($v(0)=0$) and can't rotate ($v'(0)=0$).\n\nPlug $x=0$ into the slope equation: every term with $x$ vanishes, leaving $C_1 = 0$.";

// ---- local https server standing in for claude.ai + api.github.com ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-rev-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=claude.ai"], { stdio: "ignore" });
const log = []; // { t, method, path }
let completions = 0;
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, async (req, res) => {
  const u = new URL(req.url, "https://claude.ai");
  const p = u.pathname;
  let body = "";
  for await (const c of req) body += c;
  log.push({ t: Date.now(), method: req.method, path: p + (u.search || "") });
  const json = (o) => {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify(o));
  };
  if (p === "/repos/fakitson/margin/releases/latest") return json({ tag_name: "v0.9.0", html_url: "https://github.com/fakitson/margin/releases/tag/v0.9.0" });
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  if (p === "/api/organizations") return json([{ uuid: "org-1", capabilities: ["chat"] }]);
  if (/\/chat_conversations$/.test(p) && req.method === "POST") {
    const b = JSON.parse(body);
    return json({ uuid: b.uuid, name: b.name });
  }
  if (p.endsWith(`/chat_conversations/${CONV}`) && req.method === "GET") {
    return json({
      uuid: CONV,
      current_leaf_message_uuid: "m2",
      chat_messages: [
        { uuid: "m1", parent_message_uuid: "00000000-0000-4000-8000-000000000000", sender: "human", content: [{ type: "text", text: "Derive the tip deflection of a cantilever beam." }], attachments: [] },
        { uuid: "m2", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "text", text: "Setup ... v(L) = -PL^3/(3EI)" }] },
      ],
    });
  }
  if (/\/completion$/.test(p)) {
    const b = JSON.parse(body);
    completions++;
    const text = /Why\?/.test(b.prompt) ? ANSWER2 : ANSWER;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}` } })}\n\n`);
    const parts = text.match(/.{1,12}/gs);
    // first token after 400 ms, then ~25 tokens/s, like a real model
    await new Promise((r) => setTimeout(r, 400));
    for (const part of parts) {
      res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } })}\n\n`);
      await new Promise((r) => setTimeout(r, 110));
    }
    res.write(`event: message_stop\ndata: {"type":"message_stop"}\n\n`);
    return res.end();
  }
  if (p.startsWith("/api/")) return json({});
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, "mock-claude.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const DARK_INIT = () => {
  document.addEventListener("DOMContentLoaded", () => {
    document.documentElement.dataset.mode = "dark";
    const s = document.createElement("style");
    s.textContent = `html,body{background:#262624!important;color:#ece8df!important}.side,.composer{background:#1f1e1d!important;color:#a8a49a!important;border-color:#3a3833!important}.side b,.side .on{color:#ece8df!important;background:#30302e!important}[data-margin-user]{background:#141413!important;color:#ece8df}.composer div[contenteditable]{background:#30302e!important;border-color:#4a4843!important;color:#ece8df!important}`;
    document.head.appendChild(s);
  });
};

const timings = {};

async function run(variant, w, h, dark) {
  const dir = path.join(outRoot, variant);
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-rev-")), {
    channel: "chromium",
    headless: true,
    viewport: { width: w, height: h },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    colorScheme: dark ? "dark" : "light",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server", `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`, "--ignore-certificate-errors"],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => errors.push(`requestfailed ${r.url().slice(0, 120)} ${r.failure() && r.failure().errorText}`));
  if (dark) await page.addInitScript(DARK_INIT);
  let n = 0;
  const shot = async (name) => {
    console.log("  shot", name);
    const f = path.join(dir, `${String(++n).padStart(2, "0")}-${name}.png`);
    await page.screenshot({ path: f });
    return f;
  };
  const S = (sel) => page.locator("margin-notes").locator(sel);
  const T = (timings[variant] = {});

  await page.goto(`https://claude.ai/chat/${CONV}`);
  await page.waitForSelector(".font-claude-response .katex-display");
  await page.mouse.move(w - 40, 300);
  await page.waitForTimeout(1500);
  await shot("load");

  // the pill, opened before any notes exist
  await S(".mb-pill").click();
  await page.waitForTimeout(400);
  await shot("notes-list-empty");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // hover a line (first-time hint appears after .7 s)
  const para = page.locator(".font-claude-response p", { hasText: "Cut the beam" });
  const pb = await para.boundingBox();
  await page.mouse.move(pb.x + 160, pb.y + pb.height / 2, { steps: 8 });
  await page.waitForTimeout(1200);
  await shot("hover-paragraph");
  const eq = page.locator(".font-claude-response .katex-display").first();
  const eb = await eq.boundingBox();
  await page.mouse.move(eb.x + eb.width / 2 + 60, eb.y + eb.height / 2, { steps: 8 });
  await page.waitForTimeout(1200);
  await shot("hover-equation");

  // double-click -> composer: time from the input event to the composer painted
  await page.evaluate(() => {
    window.__t = {};
    addEventListener("dblclick", (e) => (window.__t.dbl = e.timeStamp), true);
    addEventListener("keydown", (e) => e.key === "Enter" && (window.__t.enter = e.timeStamp), true);
    const sr = document.querySelector("margin-notes").shadowRoot;
    const poll = () => {
      const now = performance.now();
      if (!window.__t.composer && sr.querySelector(".card.composer textarea")) requestAnimationFrame(() => (window.__t.composer = performance.now()));
      if (window.__t.enter && !window.__t.card && sr.querySelector(".card[data-id]")) window.__t.card = now;
      if (window.__t.card && !window.__t.firstText && /\w/.test((sr.querySelector(".card[data-id] .a")?.textContent || "").replace(/^Thinking/, ""))) window.__t.firstText = now;
      if (window.__t.firstText && !window.__t.done && sr.querySelector(".card[data-id] .more")) window.__t.done = now;
      if (!window.__t.done) requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
  await page.mouse.dblclick(eb.x + eb.width / 2 + 60, eb.y + eb.height / 2);
  await S(".compose textarea").waitFor({ timeout: 8000 });
  await page.waitForTimeout(250);
  await shot("composer-open");
  await page.keyboard.type("Where does the minus sign come from?");
  await page.waitForTimeout(150);
  await shot("composer-typed");
  const logStart = log.length;
  const enterWall = Date.now();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  await shot("thinking");
  await S(".card[data-id] .a").filter({ hasText: "sign" }).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  await shot("streaming");
  await S(".card[data-id] .more").first().waitFor({ timeout: 20000 });
  await page.mouse.move(w - 40, h - 200);
  await page.waitForTimeout(600);
  await shot("note-done");
  const t = await page.evaluate(() => window.__t);
  T.dblclickToComposerPainted = +(t.composer - t.dbl).toFixed(1);
  T.enterToCardVisible = +(t.card - t.enter).toFixed(1);
  T.enterToFirstText = +(t.firstText - t.enter).toFixed(1);
  T.enterToDone = +(t.done - t.enter).toFixed(1);
  T.requestsAfterEnter = log.slice(logStart).map((r) => `${r.t - enterWall}ms ${r.method} ${r.path.replace(/org-1\/chat_conversations\//, "…/").slice(0, 90)}`);

  // hover the note (buttons become full opacity)
  const card = S(".card[data-id]").first();
  const hb = await card.locator(".head").boundingBox();
  await page.mouse.move(hb.x + 40, hb.y + hb.height / 2);
  await page.waitForTimeout(300);
  await shot("note-hover");
  await card.locator(".dot").click();
  await page.waitForTimeout(300);
  await shot("palette");
  await page.keyboard.press("Escape");

  // second note via a chip
  const bc = page.locator(".font-claude-response p", { hasText: "no deflection and no slope" });
  await bc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const bb = await bc.boundingBox();
  await page.mouse.move(bb.x + 200, bb.y + bb.height / 2, { steps: 5 });
  await page.waitForTimeout(200);
  await page.mouse.dblclick(bb.x + 200, bb.y + bb.height / 2);
  await S(".compose textarea").waitFor({ timeout: 8000 });
  const log2 = log.length;
  const click2 = Date.now();
  await S('.chips button:has-text("Why?")').click();
  await S(".card[data-id] .more").nth(1).waitFor({ timeout: 20000 });
  T.secondNoteRequests = log.slice(log2).map((r) => `${r.t - click2}ms ${r.method} ${r.path.replace(/org-1\/chat_conversations\//, "…/").slice(0, 90)}`);
  await page.mouse.move(w - 40, h - 200);
  await page.waitForTimeout(600);
  await shot("two-notes");

  // fold the first, minimize the second
  await eq.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(400);
  await shot("two-notes-top");
  await S(".card[data-id]").first().locator(".title").click();
  await page.waitForTimeout(400);
  await shot("first-folded");
  await S(".card[data-id]").nth(1).locator('[data-act="min"]').click();
  await page.waitForTimeout(400);
  await shot("second-minimized");

  // select a few words -> chip
  const tip = page.locator(".font-claude-response p", { hasText: "8 times larger" });
  await tip.scrollIntoViewIfNeeded();
  const tb = await tip.boundingBox();
  await page.mouse.move(tb.x + 40, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + 260, tb.y + tb.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await shot("selection-chip");
  // does the chip follow the text when the page scrolls?
  await page.locator(".scroll").evaluate((s) => s.scrollBy(0, -200));
  await page.waitForTimeout(300);
  await shot("selection-chip-after-scroll");
  await page.mouse.click(w - 30, 200);

  // pin the first note
  await eq.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  if (!(await S(".card[data-id]").first().locator('[data-act="pin"]').isVisible())) {
    await S(".pin").first().click(); // narrow window: a folded note is only its numbered dot
    await page.waitForTimeout(400);
  }
  await S(".card[data-id]").first().locator('[data-act="pin"]').click();
  await page.waitForTimeout(400);
  await page.locator(".scroll").evaluate((s) => s.scrollBy(0, 250));
  await page.waitForTimeout(500);
  await shot("pinned-scrolled");
  await page.locator(".scroll").evaluate((s) => s.scrollBy(0, -250));

  // notes list
  await S(".mb-pill").click();
  await page.waitForTimeout(500);
  await shot("notes-list");
  const row = S(".mb-item").first();
  const rb = await row.boundingBox();
  await page.mouse.move(rb.x + 60, rb.y + rb.height / 2);
  await page.waitForTimeout(300);
  await shot("notes-list-row-hover");
  await page.keyboard.press("Escape");

  T.consoleErrors = errors;

  // popup (as the toolbar shows it: 300px wide)
  if (w === 1440) {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    const extId = new URL(sw.url()).host;
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 300, height: 560 });
    await pop.emulateMedia({ colorScheme: dark ? "dark" : "light" });
    await pop.goto(`chrome-extension://${extId}/src/popup.html`);
    await pop.waitForTimeout(500);
    await pop.screenshot({ path: path.join(dir, `${String(++n).padStart(2, "0")}-popup.png`), fullPage: true });
    await pop.close();
  }
  await ctx.close();
}

const variants = [
  ["1440-light", 1440, 860, false],
  ["1440-dark", 1440, 860, true],
  ["1920-light", 1920, 1000, false],
  ["1920-dark", 1920, 1000, true],
].filter((v) => !ONLY || v[0] === ONLY);
for (const v of variants) {
  try {
    await run(...v);
    console.log("done", v[0], JSON.stringify(timings[v[0]], null, 1));
  } catch (e) {
    console.log("FAILED", v[0], e.message);
  }
}
fs.writeFileSync(path.join(here, "review", "timings.json"), JSON.stringify(timings, null, 2));
server.close();
