// Review script (not part of the test suite): measures Margin's hot paths on the mock
// claude.ai page with a long chat.
//  A) main chat streaming while notes exist: CPU per second with 0 notes, 3 notes, 3 orphaned notes
//     (notes whose line is no longer on the page, e.g. the answer was regenerated)
//  B) a long, math-heavy note answer streaming in: CPU while it streams
//  C) Enter -> question request leaves the browser, small chat vs long chat
// Run: node test/review-perf.mjs   -> prints a table, writes test/review/perf.json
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-perf-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=claude.ai"], { stdio: "ignore" });

let answerMode = "short";
const LONG_MATH = Array.from({ length: 14 }, (_, i) => `Step ${i + 1}: since $\\frac{d^2 v}{dx^2} = \\frac{M(x)}{EI}$ and $M(x) = -P(L - x)$, integrating gives $EI v'(x) = -P(Lx - \\tfrac{x^2}{2}) + C_${i}$.`).join("\n\n") + "\n\n$$v(L) = -\\frac{PL^3}{3EI}$$";
const log = [];
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, async (req, res) => {
  const u = new URL(req.url, "https://claude.ai");
  const p = u.pathname;
  let body = "";
  for await (const c of req) body += c;
  log.push({ t: Date.now(), method: req.method, path: p, size: body.length });
  const json = (o) => {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify(o));
  };
  if (p === "/repos/fakitson/margin/releases/latest") return json({ tag_name: "v0.9.0" });
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  if (p === "/api/organizations") return json([{ uuid: "org-1", capabilities: ["chat"] }]);
  if (/\/chat_conversations$/.test(p) && req.method === "POST") return json({ uuid: JSON.parse(body).uuid });
  if (p.endsWith(`/chat_conversations/${CONV}`)) return json({ uuid: CONV, chat_messages: [] }); // empty: Margin falls back to the page's own copy
  if (/\/completion$/.test(p)) {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}` } })}\n\n`);
    const text = answerMode === "long" ? LONG_MATH : "Short answer with $x^2$.";
    for (const part of text.match(/.{1,6}/gs)) {
      res.write(`data: ${JSON.stringify({ type: "content_block_delta", delta: { text: part } })}\n\n`);
      await new Promise((r) => setTimeout(r, 8));
    }
    res.write(`data: {"type":"message_stop"}\n\n`);
    return res.end();
  }
  if (p.startsWith("/api/")) return json({});
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, "mock-claude.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-perf-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1440, height: 860 },
  ignoreHTTPSErrors: true,
  args: [...(process.env.NOEXT ? [] : [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]), "--no-proxy-server", `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`, "--ignore-certificate-errors"],
});
const sw = process.env.NOEXT ? null : ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
if (process.env.NOEXT) {
  // baseline without Margin: only the main-chat streaming cost of the page itself
  const page0 = ctx.pages()[0] || (await ctx.newPage());
  const cdp0 = await ctx.newCDPSession(page0);
  await cdp0.send("Performance.enable");
  await page0.goto(`https://claude.ai/chat/${CONV}`);
  await page0.waitForSelector(".font-claude-response .katex-display");
  globalThis.__page0 = page0;
  globalThis.__cdp0 = cdp0;
}
const page = ctx.pages()[0] || (await ctx.newPage());
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const S = (sel) => page.locator("margin-notes").locator(sel);

// a long chat: N more Q&A pairs, each answer M lines with inline math
const grow = (n, m) =>
  page.evaluate(
    ([n, m]) => {
      const col = document.getElementById("col");
      for (let i = 0; i < n; i++) {
        const u = document.createElement("div");
        u.setAttribute("data-margin-user", "");
        u.textContent = `Follow-up question number ${i}: what about case ${i}?`;
        const w = document.createElement("div");
        w.setAttribute("data-is-streaming", "false");
        const a = document.createElement("div");
        a.className = "font-claude-response";
        let html = "";
        for (let j = 0; j < m; j++) html += `<p>Line ${j} of answer ${i}: the term ${katex.renderToString(`x_{${j}}^2 + \\frac{${i}}{${j + 1}}`)} follows from step ${j - 1}.</p>`;
        a.innerHTML = html;
        w.appendChild(a);
        col.append(u, w);
      }
    },
    [n, m]
  );

// the main chat streams a new answer: append a few characters every frame for `ms`
const hostStream = (ms) =>
  page.evaluate(
    (ms) =>
      new Promise((done) => {
        const col = document.getElementById("col");
        const w = document.createElement("div");
        w.setAttribute("data-is-streaming", "true");
        const a = document.createElement("div");
        a.className = "font-claude-response";
        const p = document.createElement("p");
        a.appendChild(p);
        w.appendChild(a);
        col.appendChild(w);
        const end = performance.now() + ms;
        let s = "";
        const tick = () => {
          s += "lorem ipsum ";
          p.textContent = s; // what streaming looks like to a MutationObserver
          if (s.length % 240 === 0) a.appendChild((p2 => (p2.textContent = "next paragraph", p2))(document.createElement("p")));
          if (performance.now() < end) requestAnimationFrame(tick);
          else {
            w.remove();
            done();
          }
        };
        requestAnimationFrame(tick);
      }),
    ms
  );

const setNotes = (notes) => sw.evaluate((v) => chrome.storage.local.set(v), { [`margin:claude:${CONV}`]: { sideConvId: "side-1", notes } });
const note = (id, lineText) => ({ id, msgIndex: 0, lineText, quote: lineText, color: "#c96442", turns: [{ q: "Why?", a: "Because." }], state: "open", mode: "dock", createdAt: 1 });

const results = {};
if (process.env.NOEXT) {
  const page = globalThis.__page0, cdp = globalThis.__cdp0;
  const m = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  await page.evaluate(() => {
    const col = document.getElementById("col");
    for (let i = 0; i < 60; i++) {
      const a = document.createElement("div");
      a.className = "font-claude-response";
      let html = "";
      for (let j = 0; j < 25; j++) html += `<p>Line ${j}: ${katex.renderToString(`x_{${j}}^2`)}</p>`;
      a.innerHTML = html;
      col.appendChild(a);
    }
  });
  const a = await m();
  const t0 = Date.now();
  await page.evaluate(() => new Promise((done) => { const p = document.createElement("p"); document.getElementById("col").appendChild(p); let s = ""; const end = performance.now() + 3000; const tick = () => { s += "lorem ipsum "; p.textContent = s; if (performance.now() < end) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); }));
  const b = await m();
  const secs = (Date.now() - t0) / 1000;
  console.log("WITHOUT Margin, main chat streaming, long chat:", { scriptMsPerSec: +(((b.ScriptDuration - a.ScriptDuration) * 1000) / secs).toFixed(1), layoutMsPerSec: +(((b.LayoutDuration - a.LayoutDuration) * 1000) / secs).toFixed(1) });
  await ctx.close();
  server.close();
  process.exit(0);
}
async function load(n, m, notes) {
  await page.goto("about:blank"); // so the previous page can't save its notes over ours
  await page.waitForTimeout(300);
  await setNotes(notes);
  await page.goto(`https://claude.ai/chat/${CONV}`);
  await page.waitForSelector(".font-claude-response .katex-display");
  await grow(n, m);
  await page.mouse.move(1400, 400);
  await page.waitForTimeout(1500);
}
async function cpuDuring(fn) {
  const a = await metrics();
  const t0 = Date.now();
  await fn();
  const b = await metrics();
  const secs = (Date.now() - t0) / 1000;
  return { scriptMsPerSec: +(((b.ScriptDuration - a.ScriptDuration) * 1000) / secs).toFixed(1), layoutMsPerSec: +(((b.LayoutDuration - a.LayoutDuration) * 1000) / secs).toFixed(1), styleMsPerSec: +(((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000) / secs).toFixed(1) };
}

// A) idle and main-chat streaming, long chat (60 answers x 25 lines)
const real = ["Evaluate at $x = L$:", "For small deflections, curvature is proportional to moment:"];
for (const [label, notes] of [
  ["no notes", []],
  ["3 notes on visible lines", [note("a1", "For small deflections, curvature is proportional to moment:"), note("a2", "Evaluate at $x = L$:"), note("a3", "Setup")]],
  ["3 orphaned notes (line gone)", [note("o1", "This line was in an answer that got regenerated 1"), note("o2", "This line was in an answer that got regenerated 2"), note("o3", "This line was in an answer that got regenerated 3")]],
]) {
  await load(60, 25, notes);
  results[`idle, long chat, ${label}`] = await cpuDuring(() => page.waitForTimeout(3000));
  results[`main chat streaming, long chat, ${label}`] = await cpuDuring(() => hostStream(3000));
}

// B) a long math-heavy note answer streaming in (14 paragraphs, ~45 formulas, 6-char chunks)
await load(0, 0, []);
answerMode = "long";
const eq = page.locator(".font-claude-response .katex-display").first();
const eb = await eq.boundingBox();
await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
await page.mouse.dblclick(eb.x + eb.width / 2, eb.y + eb.height / 2);
await S(".compose textarea").waitFor();
await page.keyboard.type("Why?");
results["note answer streaming (long, math-heavy)"] = await cpuDuring(async () => {
  await page.keyboard.press("Enter");
  await S(".card[data-id] .more").waitFor({ timeout: 60000 });
});
// a follow-up on the same note re-renders the first turn on every token too
results["follow-up streaming (2nd long turn in same note)"] = await cpuDuring(async () => {
  await S(".card[data-id] .foot input").focus();
  await page.keyboard.type("More?");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await S(".card[data-id] .more").waitFor({ timeout: 60000 });
});
answerMode = "short";

// C) Enter -> completion request, small vs long chat
for (const [label, n, m] of [["small chat (1 answer)", 0, 0], ["long chat (120 answers x 30 lines)", 120, 30]]) {
  await load(n, m, []);
  const eq2 = page.locator(".font-claude-response .katex-display").first();
  await eq2.scrollIntoViewIfNeeded();
  const b2 = await eq2.boundingBox();
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.waitForTimeout(200);
  await page.mouse.dblclick(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await S(".compose textarea").waitFor();
  await page.keyboard.type("Why?");
  const from = log.length;
  const t0 = Date.now();
  await page.keyboard.press("Enter");
  await S(".card[data-id] .more").waitFor({ timeout: 60000 });
  await page.waitForTimeout(200);
  const req = log.slice(from).find((r) => r.path.endsWith("/completion"));
  if (!req) console.log("no completion seen", log.slice(from));
  results[`Enter -> question sent, ${label}`] = { ms: req.t - t0, requestBytes: req.size };
  // follow-up: domTranscript runs again (newSince)
  await S(".card[data-id] .foot input").focus();
  await page.keyboard.type("And?");
  const f2 = log.length;
  const t1 = Date.now();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  await S(".card[data-id] .more").waitFor({ timeout: 60000 });
  const req2 = log.slice(f2).find((r) => r.path.endsWith("/completion"));
  results[`Enter -> follow-up sent, ${label}`] = { ms: req2.t - t1, requestBytes: req2.size };
}

console.table(results);
fs.mkdirSync(path.join(here, "review"), { recursive: true });
fs.writeFileSync(path.join(here, "review", "perf.json"), JSON.stringify(results, null, 2));
await ctx.close();
server.close();
