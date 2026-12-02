// Margin should look and behave the same on claude.ai, chatgpt.com and
// gemini.google.com. This runs one identical interaction suite on all three stand-in
// pages and fails if any step behaves differently on any of them. Only "how the
// question is sent" differs between sites (claude.ai's API vs a background ChatGPT
// or Gemini tab), and that is invisible here.
// Run: node test/e2e-parity.mjs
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
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-parity-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=margin-test"], { stdio: "ignore" });

const sse = (text) => {
  let s = `data: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}` } })}\n\n`;
  for (const p of text.match(/.{1,18}/gs)) s += `data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: p } })}\n\n`;
  return s + `data: {"type":"message_stop"}\n\n`;
};
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, (req, res) => {
  const host = (req.headers.host || "").split(":")[0];
  const p = new URL(req.url, `https://${host}`).pathname;
  const json = (code, obj) => (res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*" }), res.end(JSON.stringify(obj)));
  if (host === "api.github.com") return json(404, {});
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  if (host === "claude.ai" && p.startsWith("/api/")) {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const data = body ? JSON.parse(body) : {};
      if (p === "/api/organizations") return json(200, [{ uuid: "org-1", capabilities: ["chat"] }]);
      if (req.method === "POST" && p.endsWith("/chat_conversations")) return json(200, { uuid: data.uuid, name: data.name });
      if (p.endsWith("/completion")) {
        const simple = /simpl/i.test(String(data.prompt).split("My question about that part:").pop());
        res.writeHead(200, { "content-type": "text/event-stream" });
        return setTimeout(() => res.end(sse(simple ? "Simply: the wall holds it still." : "Because $(-1)^n = 1$ for even $n$, those terms cancel.")), 300);
      }
      return json(200, {});
    });
    return;
  }
  res.writeHead(200, { "content-type": "text/html" });
  const mock = { "claude.ai": "mock-claude.html", "gemini.google.com": "mock-gemini.html" }[host] || "mock-chatgpt.html";
  res.end(fs.readFileSync(path.join(here, mock)));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-parity-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  ignoreHTTPSErrors: true,
  args: [
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    "--no-proxy-server",
    `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${port},MAP chatgpt.com:443 127.0.0.1:${port},MAP gemini.google.com:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`,
    "--ignore-certificate-errors",
  ],
});

const SITES = {
  claude: { url: "https://claude.ai/chat/11111111-2222-4333-8444-555555555555", answer: ".font-claude-response", line: "no deflection and no slope", line2: "Put the fixed support" },
  chatgpt: { url: "https://chatgpt.com/c/abcdef12-3456-7890-abcd-ef1234567890", answer: 'div[data-chatgpt-assistant-response] div[data-response-body]', line: "cosine coefficient", line2: "only odd" },
  gemini: { url: "https://gemini.google.com/app/1a2b3c4d5e6f7a8b", answer: "model-response", line: "cosine coefficient", line2: "only odd" },
};

async function suite(name) {
  const site = SITES[name];
  const results = [];
  const check = (cond, label) => results.push([label, !!cond]);
  // a fresh install opens a welcome tab: close it so the test page is the one in front
  await new Promise((r) => setTimeout(r, 800));
  for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
  const page = await ctx.newPage();
  await page.bringToFront();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(site.url);
  await page.waitForSelector(`${site.answer} .katex-display`);
  await page.waitForTimeout(1200);
  const S = (sel) => page.locator("margin-notes").locator(sel);
  const line = page.locator(`${site.answer} p`, { hasText: site.line }).first();
  const center = async (loc) => {
    await loc.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(250);
    const b = await loc.boundingBox();
    return [b.x + Math.min(120, b.width / 2), b.y + b.height / 2];
  };
  const step = async (label, fn) => {
    try {
      check(await fn(), label);
    } catch (e) {
      check(false, `${label} (${String(e.message).split("\n")[0].slice(0, 80)})`);
    }
  };

  let [x, y] = await center(line);
  await page.mouse.move(x - 20, y, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.waitForTimeout(400);
  await step("hovering a line highlights it", async () => (await S(".hover-mark.on").count()) === 1);
  await step("double-click opens the question box", async () => {
    await page.mouse.dblclick(x, y);
    await S(".compose textarea").waitFor({ timeout: 3000 });
    return true;
  });
  await step("clicking outside an empty question box closes it", async () => {
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    return (await S(".compose").count()) === 0;
  });
  await step("Cancel closes the question box", async () => {
    await page.mouse.dblclick(x, y);
    await S(".compose textarea").waitFor({ timeout: 3000 });
    await S('[data-act="cancel"]').click();
    return (await S(".compose").count()) === 0;
  });
  await step("Alt+Q asks about the line under the mouse", async () => {
    await page.mouse.move(x + 2, y, { steps: 2 });
    await page.waitForTimeout(250);
    await page.keyboard.press("Alt+KeyQ");
    await S(".compose textarea").waitFor({ timeout: 3000 });
    await page.mouse.click(5, 5);
    return true;
  });
  await step("asking puts the answer in a note", async () => {
    await page.mouse.dblclick(x, y);
    await S(".compose textarea").waitFor({ timeout: 3000 });
    await page.keyboard.type("Why do only odd n survive?");
    await page.keyboard.press("Enter");
    await S('.card .a:has-text("for even")').waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.querySelector("margin-notes").shadowRoot.querySelector(".card.busy"), null, { timeout: 60000 });
    return true;
  });
  await page.bringToFront();
  const card = S(".card").first();
  await step("note has the same header buttons", async () => {
    const acts = await card.locator(".head [data-act]").evaluateAll((els) => els.map((e) => e.dataset.act).join(","));
    return acts === "fold,expand,pin,min,del"; // (no colour dot until colour-coding is turned on)
  });
  await step("note sits in the margin, right of the text, not over it", async () => {
    [x, y] = await center(line);
    const cb = await card.boundingBox();
    const tb = await line.boundingBox();
    return cb.x >= tb.x + tb.width;
  });
  await step("follow-up answers in the same note", async () => {
    await card.locator(".foot input").click();
    await page.keyboard.type("Explain more simply");
    await page.keyboard.press("Enter");
    await S('.card .a:has-text("Simply")').waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.querySelector("margin-notes").shadowRoot.querySelector(".card.busy"), null, { timeout: 60000 });
    await page.bringToFront();
    return (await card.locator(".a").count()) === 2;
  });
  await step("colour can be changed (after turning colour-coding on in Settings)", async () => {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    await sw.evaluate(() => chrome.storage.local.set({ colors: true }));
    await page.waitForTimeout(300);
    await card.locator(".dot").click();
    await S('.palette .sw[data-c="#5b5bd6"]').click();
    return (await card.evaluate((c) => c.style.getPropertyValue("--accent"))) === "#5b5bd6";
  });
  await step("dragging the title moves the note and it scrolls with its line", async () => {
    const hb = await card.locator(".title").boundingBox();
    await page.mouse.move(hb.x + 20, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 20 - 60, hb.y + hb.height / 2 + 120, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const free = await card.evaluate((c) => c.classList.contains("free"));
    const gap1 = (await card.boundingBox()).y - (await line.boundingBox()).y;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(500);
    const gap2 = (await card.boundingBox()).y - (await line.boundingBox()).y;
    return free && Math.abs(gap1 - gap2) <= 2;
  });
  await step("↺ puts it back next to its line", async () => {
    await card.locator('[data-act="dock"]').click();
    await page.waitForTimeout(300);
    return !(await card.evaluate((c) => c.classList.contains("free")));
  });
  await step("📌 keeps it on screen while the page scrolls", async () => {
    await card.locator('[data-act="pin"]').click();
    await page.waitForTimeout(300);
    const y1 = (await card.boundingBox()).y;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 150);
    await page.waitForTimeout(500);
    const y2 = (await card.boundingBox()).y;
    await card.locator('[data-act="pin"]').click();
    await page.waitForTimeout(200);
    await card.locator('[data-act="dock"]').click().catch(() => {});
    return Math.abs(y1 - y2) <= 1;
  });
  await step("the line with a note is tinted in the note's colour; clicking it brings the note back", async () => {
    const tinted = await page.evaluate(() => [...document.querySelector("margin-notes").shadowRoot.querySelectorAll("svg.wires rect")].some((r) => +r.getAttribute("width") > 50 && r.getAttribute("fill") === "#5b5bd6"));
    await card.locator(".title").click(); // fold it
    await page.waitForTimeout(200);
    [x, y] = await center(line);
    await page.mouse.click(x, y);
    await page.waitForTimeout(300);
    return tinted && !(await card.evaluate((c) => c.classList.contains("folded")));
  });
  await step("selected text in an answer turns Margin's colour", async () =>
    page.evaluate((sel) => {
      const p = document.querySelector(sel + " p");
      return !!p.closest("[data-margin-answer]") && /201, 100, 66/.test(getComputedStyle(p, "::selection").backgroundColor);
    }, site.answer)
  );
  await step("clicking the title folds and unfolds", async () => {
    await card.locator(".title").click();
    await page.waitForTimeout(200);
    const folded = await card.evaluate((c) => c.classList.contains("folded"));
    await card.locator(".title").click();
    return folded && !(await card.evaluate((c) => c.classList.contains("folded")));
  });
  await step("the notes bar lists the note", async () => {
    await S(".mb-pill").click();
    await page.waitForTimeout(300);
    const n = await S(".mb-item").count();
    return n === 1 && /1 note/.test(await S(".mb-pill").textContent());
  });
  await step("double-tapping Ctrl opens and closes the notes (Ctrl+C doesn't)", async () => {
    await S(".mb-pill").click(); // close the tray first
    await page.waitForTimeout(200);
    await page.mouse.move(x, y);
    await page.keyboard.press("Control+KeyC");
    await page.keyboard.press("Control+KeyC");
    await page.waitForTimeout(200);
    const notByCopy = (await S(".mb-bar.mb-open").count()) === 0;
    await page.keyboard.press("Control");
    await page.keyboard.press("Control");
    await page.waitForTimeout(300);
    const opened = (await S(".mb-bar.mb-open").count()) === 1;
    await page.keyboard.press("Control");
    await page.keyboard.press("Control");
    await page.waitForTimeout(300);
    return notByCopy && opened && (await S(".mb-bar.mb-open").count()) === 0;
  });
  await step("minimize hides it; the bar brings it back", async () => {
    await S(".mb-pill").click(); // reopen, so the next line closes it like before
    await S(".mb-pill").click(); // close the tray
    await card.locator('[data-act="min"]').click();
    await page.waitForTimeout(300);
    const gone = !(await card.isVisible());
    await S(".mb-pill").click();
    await page.waitForTimeout(200);
    await S(".mb-item .mb-main").first().click();
    await page.waitForTimeout(700);
    if (await S(".mb-bar.mb-open").count()) await S(".mb-pill").click();
    return gone && (await card.isVisible());
  });
  await step("delete, then Undo, restores it", async () => {
    await card.locator('[data-act="del"]').click();
    await page.waitForTimeout(200);
    const gone = (await S(".card").count()) === 0;
    await S(".toast-act").click();
    await page.waitForTimeout(300);
    return gone && (await S(".card").count()) === 1;
  });
  await step("after a reload the note is back, same colour", async () => {
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector(`${site.answer} .katex-display`);
    await page.waitForTimeout(1500);
    const same = (await S(".card").count()) === 1 && (await S(".card").first().evaluate((c) => c.style.getPropertyValue("--accent"))) === "#5b5bd6";
    const sw = ctx.serviceWorkers()[0];
    await sw.evaluate(() => chrome.storage.local.set({ colors: false })); // back to the default for the next site
    return same;
  });
  check(errors.length === 0, `no page errors${errors.length ? ` (${errors[0].slice(0, 80)})` : ""}`);
  await page.screenshot({ path: path.join(out, `parity-${name}.png`) });
  await page.close();
  return results;
}

const res = {};
for (const name of Object.keys(SITES)) res[name] = await suite(name);
let failed = false;
const names = Object.keys(SITES);
const steps = Math.max(...names.map((n) => res[n].length));
for (let i = 0; i < steps; i++) {
  const row = names.map((n) => [n, res[n][i] || ["(missing)", false]]);
  const all = row.every(([, r]) => r[1]);
  if (!all) failed = true;
  const label = (row.find(([, r]) => r[0] !== "(missing)") || row[0])[1][0].replace(/ \(.*/, "");
  const marks = row.map(([n, r]) => `${n} ${r[1] ? "ok" : "FAILED"}`).join(" · ");
  const why = row.filter(([, r]) => !r[1]).map(([n, r]) => ` ${n}: ${r[0]}`).join("");
  console.log(`${all ? "PASS" : "FAIL"}  ${label}  [${marks}]${why}`);
}
if (failed) process.exitCode = 1;
await ctx.close();
server.close();
