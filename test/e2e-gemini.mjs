// End-to-end test for Margin on gemini.google.com (mocked, offline). Run: node test/e2e-gemini.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import https from "node:https";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, "..");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
// Serve the stand-in page as https://gemini.google.com from a local server. (Playwright's
// request interception can miss tabs that the extension opens itself.)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-gem-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=gemini.google.com"], { stdio: "ignore" });
const frames = [];
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, "k.pem")), cert: fs.readFileSync(path.join(tmp, "c.pem")) }, (req, res) => {
  const host = (req.headers.host || "").split(":")[0];
  const p = new URL(req.url, "https://gemini.google.com").pathname;
  if (host === "api.github.com") {
    res.writeHead(404, { "content-type": "application/json" });
    return res.end("{}");
  }
  if (p.startsWith("/__mock/")) {
    const f = path.join(ext, "vendor/katex", path.basename(p));
    res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "text/javascript" });
    return res.end(fs.readFileSync(f));
  }
  frames.push("https://gemini.google.com" + req.url);
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, "mock-gemini.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-gem-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  ignoreHTTPSErrors: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server", `--host-resolver-rules=MAP gemini.google.com:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`, "--ignore-certificate-errors"],
});
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"}  ${m}`);
  if (!c) process.exitCode = 1;
};
const ANSWER = "model-response";
// a fresh install opens a welcome tab: close it so the test page is the one in front
await new Promise((r) => setTimeout(r, 800));
for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
const page = ctx.pages()[0] || (await ctx.newPage());
await page.bringToFront();
await page.goto("https://gemini.google.com/app/1a2b3c4d5e6f7a8b");
await page.waitForSelector(`${ANSWER} .katex-display`);
await page.waitForTimeout(1200);
const S = (sel) => page.locator("margin-notes").locator(sel);
ok((await page.locator("[data-margin-answer]").count()) === 1, "finds Gemini's answer (message-content), not your question");
const line = page.locator(`${ANSWER} p`, { hasText: "cosine coefficient" });
const b = await line.boundingBox();
await page.mouse.move(b.x + 100, b.y + b.height / 2, { steps: 5 });
await page.waitForTimeout(400);
ok((await S(".hover-mark.on").count()) === 1, "hovering a Gemini line highlights it");
const markBox = await S(".hover-mark").boundingBox();
ok(markBox.x > 272, `highlight sits on the answer, not the sidebar (x=${Math.round(markBox.x)})`);
// hovering your own question highlights nothing
const qb = await page.locator("user-query .query-text-line").boundingBox();
await page.mouse.move(qb.x + 20, qb.y + qb.height / 2, { steps: 3 });
await page.waitForTimeout(300);
ok((await S(".hover-mark.on").count()) === 0, "your own question is not an answer line");
await page.mouse.move(b.x + 100, b.y + b.height / 2, { steps: 3 });
await page.waitForTimeout(300);
await page.mouse.dblclick(b.x + 100, b.y + b.height / 2);
await S(".compose textarea").waitFor();
ok(true, "double-click opens the question box");
await page.keyboard.type("Why do only odd n survive?");
await page.keyboard.press("Enter");
await S('.card .a:has-text("for even")').waitFor({ timeout: 60000 }).catch(async (e) => {
  console.log("DIAG bubble:", await S(".card").first().innerText().catch(() => "(none)"));
  for (const p of ctx.pages()) console.log("DIAG tab:", p.url(), (await p.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => "?")).replace(/\s+/g, " "));
  throw e;
});
ok(true, "answer came back from the background Gemini tab");
ok(frames.some((u) => /^https:\/\/gemini\.google\.com\/app\/?$/.test(u)), "asked in a new chat at gemini.google.com/app");
const helper = ctx.pages().find((p) => p !== page && p.url().startsWith("https://gemini.google.com/app"));
ok(!!helper && (await page.evaluate(() => document.visibilityState)) === "visible", "helper is a background tab; your chat tab stays in front");
ok(!!helper && (await helper.evaluate(() => !!document.querySelector("margin-notes"))) === false, "no Margin UI inside the helper tab");
const sentQ = helper ? await helper.evaluate(() => window.__lastQ || "") : "";
ok(/What is the Fourier series/.test(sentQ) && /THE ANSWER MY QUESTION IS ABOUT/.test(sentQ) && /cosine coefficient/.test(sentQ), "Gemini gets the whole conversation, with the answer marked");
ok(/\$\$b_n = \\frac/.test(sentQ), "math goes along as TeX, not as rendered symbols");
ok((await page.locator("user-query").count()) === 1, "main chat untouched");
await page.waitForFunction(() => !document.querySelector("margin-notes").shadowRoot.querySelector(".card .foot input").disabled, null, { timeout: 90000 }).catch(() => console.log("FAIL  bubble never finished"));
const link = await S(".card a.icon").getAttribute("href").catch(() => null);
ok(/^https:\/\/gemini\.google\.com\/app\/[0-9a-f]{8,}$/.test(link || ""), `↗ opens the saved Gemini side chat (${link})`);
await S(".card .foot input").click();
await page.keyboard.type("Explain more simply");
await page.keyboard.press("Enter");
await S('.card .a:has-text("Simply")').waitFor({ timeout: 30000 });
ok(true, "follow-up answered in the same note");
ok((await helper.evaluate(() => window.__lastQ || "")).startsWith("Explain more simply"), "follow-up continues the same Gemini chat (only the new question is typed)");
await page.mouse.move(1500, 900);
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, "gemini.png") });
const cardBox = await S(".card").boundingBox();
const textBox = await line.boundingBox();
ok(cardBox.x >= textBox.x + textBox.width, `note sits beside the text, not over it (note x=${Math.round(cardBox.x)}, text ends ${Math.round(textBox.x + textBox.width)})`);
// dark mode follows Gemini's body class
await page.evaluate(() => document.body.classList.replace("light-theme", "dark-theme"));
await page.waitForTimeout(1000);
ok(await page.evaluate(() => document.querySelector("margin-notes").shadowRoot.querySelector(".root.dark") !== null), "notes turn dark with Gemini's dark theme");
await page.evaluate(() => document.body.classList.replace("dark-theme", "light-theme"));
await S('[data-act="del"]').click();
await page.waitForTimeout(300);
ok((await S(".card").count()) === 0, "closing the note removes it");
// the toolbar popup can switch Margin off for Gemini
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const extId = new URL(sw.url()).host;
const pop = await ctx.newPage();
await pop.goto(`chrome-extension://${extId}/src/popup.html`);
await pop.waitForTimeout(500);
ok(await pop.locator("#gemini").isChecked(), "popup has a gemini.google.com switch, on by default");
await pop.locator("#gemini").click();
await page.bringToFront();
await page.waitForTimeout(500);
ok((await S(".mb-bar.mb-off").count()) === 1, "switching Gemini off in the popup turns Margin off on the page");
await pop.locator("#gemini").click();
await pop.close();
await page.waitForTimeout(500);
ok(!/off/.test(await S(".mb-pill").textContent()), "and back on");
// if Gemini's chat box won't send, there is no ?q= fallback: a clear error says which step failed
const line2 = page.locator(`${ANSWER} p`, { hasText: "only odd" });
const b2 = await line2.boundingBox();
await page.mouse.move(b2.x + 60, b2.y + b2.height / 2, { steps: 5 });
await page.waitForTimeout(400);
await page.mouse.dblclick(b2.x + 60, b2.y + b2.height / 2);
await S(".compose textarea").waitFor();
await page.keyboard.type("STUCKSEND why?");
await page.keyboard.press("Enter");
await S(".card .err").waitFor({ state: "attached", timeout: 60000 });
const err = await S(".card .err").innerText();
ok(/Gemini got stuck sending your question/.test(err), `clear error: ${err.split("\n")[0].slice(0, 120)}`);
ok(!frames.some((u) => /[?&]q=/.test(u)), "no ?q= link on Gemini");
await S('[data-act="peek"]').click();
await page.waitForTimeout(800);
const h2 = ctx.pages().find((p) => p !== page && p.url().startsWith("https://gemini.google.com/app"));
ok(!!h2 && (await h2.evaluate(() => document.visibilityState)) === "visible", "Show me switches to the Gemini tab");
await ctx.close();
server.close();
