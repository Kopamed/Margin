// Side chats are filed with the course: in the same Claude Project / ChatGPT
// project as your chat, and each bubble can link to the chat that answered it.
// Serves stand-ins for claude.ai and chatgpt.com over local HTTPS (tabs the
// extension opens itself can miss Playwright's request interception).
// Run: node test/e2e-projects.mjs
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "margin-proj-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "k.pem"), "-out", path.join(tmp, "c.pem"), "-days", "1", "-subj", "/CN=margin-test"], { stdio: "ignore" });

// main claude.ai chats: A is in a project, B is in a project that refuses new chats
// (and only uses the `project: {…}` shape), C is in a project whose side chat API "breaks"
const CONV_A = "aaaaaaaa-1111-4111-8111-111111111111";
const CONV_B = "bbbbbbbb-2222-4222-8222-222222222222";
const CONV_C = "cccccccc-3333-4333-8333-333333333333";
const PROJ_A = "0a0a0a0a-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROJ_B = "0b0b0b0b-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROJ_C = "0c0c0c0c-cccc-4ccc-8ccc-cccccccccccc";
const MAIN = {
  [CONV_A]: { project_uuid: PROJ_A, project: { uuid: PROJ_A, name: "Physics 101" } },
  [CONV_B]: { project: { uuid: PROJ_B, name: "Chemistry" } },
  [CONV_C]: { project_uuid: PROJ_C },
};
const GPT_CONV = "abcdef12-3456-7890-abcd-ef1234567890";

const creates = []; // bodies of POST /chat_conversations
const sideProject = new Map(); // side chat uuid -> project it was made in
const pages = []; // every HTML page served, as a full URL
const apiGets = []; // GET paths of claude.ai's API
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
      if (req.method === "POST" && p.endsWith("/chat_conversations")) {
        creates.push(data);
        if (data.project_uuid === PROJ_B) return json(400, { error: { message: "can't create chats in this project" } });
        sideProject.set(data.uuid, data.project_uuid || null);
        return json(200, { uuid: data.uuid, name: data.name, project_uuid: data.project_uuid || null });
      }
      if (p.endsWith("/completion")) {
        const conv = p.split("/").slice(-2)[0];
        if (sideProject.get(conv) === PROJ_C) return json(400, { error: { message: "unknown field" } });
        res.writeHead(200, { "content-type": "text/event-stream" });
        return res.end(sse("Because the wall clamps the beam, so $C_1 = 0$."));
      }
      if (req.method === "GET") apiGets.push(p);
      const m = p.match(/\/chat_conversations\/([0-9a-f-]{36})$/);
      if (req.method === "GET" && m) return json(200, { uuid: m[1], name: "chat", ...(MAIN[m[1]] || {}) });
      return json(200, {});
    });
    return;
  }
  pages.push(`https://${host}${req.url}`);
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fs.readFileSync(path.join(here, host === "claude.ai" ? "mock-claude.html" : "mock-chatgpt.html")));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "margin-proj-")), {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  ignoreHTTPSErrors: true,
  args: [
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    "--no-proxy-server",
    `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${port},MAP chatgpt.com:443 127.0.0.1:${port},MAP api.github.com:443 127.0.0.1:${port}`,
    "--ignore-certificate-errors",
  ],
});
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"}  ${m}`);
  if (!c) process.exitCode = 1;
};
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const extId = new URL(sw.url()).host;
// notes are saved a moment after they change
const stored = async (key) => (await new Promise((r) => setTimeout(r, 600)), sw.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k]), key));

// a fresh install opens a welcome tab: close it so the test page is the one in front
await new Promise((r) => setTimeout(r, 800));
for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
const page = ctx.pages()[0] || (await ctx.newPage());
await page.bringToFront();
const S = (sel) => page.locator("margin-notes").locator(sel);
// double-click a line of the answer, ask, and wait for the answer to contain `expect`
async function askAbout(lineLoc, question, expect) {
  await lineLoc.scrollIntoViewIfNeeded();
  const b = await lineLoc.boundingBox();
  await page.mouse.move(b.x + 80, b.y + b.height / 2, { steps: 5 });
  await page.waitForTimeout(300);
  await page.mouse.dblclick(b.x + 80, b.y + b.height / 2);
  await S(".compose textarea").waitFor();
  await page.keyboard.type(question);
  await page.keyboard.press("Enter");
  await S(`.card .a:has-text("${expect}")`).waitFor({ timeout: 60000 }).catch(async (e) => {
    console.log("DIAG bubble:", await S(".card").first().innerText().catch(() => "(none)"));
    for (const p of ctx.pages()) console.log("DIAG tab:", p.url());
    throw e;
  });
}
const openClaude = async (conv) => {
  await page.goto(`https://claude.ai/chat/${conv}`);
  await page.waitForSelector(".font-claude-response .katex-display");
  await page.waitForTimeout(1000);
};
const claudeLine = () => page.locator(".font-claude-response p", { hasText: "no deflection and no slope" });

// (a) a claude.ai chat in a Project gets its side chat in that Project
await openClaude(CONV_A);
await askAbout(claudeLine(), "Why are the constants zero?", "clamps");
const createA = creates.filter((c) => /Margin notes/.test(c.name));
ok(createA.length === 1 && createA[0].project_uuid === PROJ_A, `side chat created in the main chat's project (${JSON.stringify(createA.map((c) => c.project_uuid))})`);
const savedA = await stored(`margin:claude:${CONV_A}`);
ok(savedA && savedA.sideProject && savedA.sideProject.uuid === PROJ_A && savedA.sideProject.name === "Physics 101", `project remembered with the side chat (${JSON.stringify(savedA && savedA.sideProject)})`);
ok((await S('.card a[href^="/chat/"]').count()) === 1, "bubble links to the side chat");

// (b) if claude.ai refuses a chat in the project, it's made outside it and the answer still arrives
creates.length = 0;
await openClaude(CONV_B);
await askAbout(claudeLine(), "Why are the constants zero?", "clamps");
ok(creates.length === 2 && creates[0].project_uuid === PROJ_B && !("project_uuid" in creates[1]), `400 in the project -> retried once without it (${JSON.stringify(creates.map((c) => c.project_uuid || "none"))})`);
ok((await S(".card .err").count()) === 0, "no error shown; the answer arrived");
const savedB = await stored(`margin:claude:${CONV_B}`);
ok(savedB && savedB.sideProject && savedB.sideProject.name === "Chemistry", "reads the project from `project: {uuid, name}` too");

// (c) claude.ai fallback helper asks on the project's page, and the bubble links to that chat
await openClaude(CONV_C);
await askAbout(claudeLine(), "Why are the constants zero?", "Via the helper tab");
ok(!pages.some((u) => u.includes("/project/")), "Claude helper tab never opens a project page (in new Projects that page is the project's own chat)");
ok(pages.some((u) => u.startsWith("https://claude.ai/new")), "it asks in a fresh claude.ai chat instead");

// (c2) newer Claude Projects: threads are Claude Code sessions (claude.ai/code/session_…).
// Margin works there too; the side chat is a normal chat, and the session isn't looked up as a chat.
creates.length = 0;
apiGets.length = 0;
await page.goto("https://claude.ai/code/session_01AbCdEfGh23456789");
await page.waitForSelector(".font-claude-response .katex-display");
await page.waitForTimeout(1000);
await askAbout(claudeLine(), "Why are the constants zero?", "clamps");
const createS = creates.filter((c) => /Margin notes/.test(c.name));
ok(createS.length === 1 && !createS[0].project_uuid, `Claude Code session page: side chat made, outside any project (${JSON.stringify(createS.map((c) => c.project_uuid || "none"))})`);
ok(!apiGets.some((g) => g.includes("session_")), "the session id is never sent to the chat API");
await page.waitForTimeout(1500);
ok(!!(await stored("margin:claude:session_01AbCdEfGh23456789")), "notes saved for that session");

// (d) a ChatGPT chat in a project: the helper asks on that project's page
await page.goto(`https://chatgpt.com/g/g-p-test-physics/c/${GPT_CONV}`);
await page.waitForSelector('div[data-chatgpt-assistant-response] div[data-response-body] .katex-display');
await page.waitForTimeout(1000);
const gptLine = () => page.locator('div[data-chatgpt-assistant-response] div[data-response-body] p', { hasText: "cosine coefficient" });
await askAbout(gptLine(), "Why do only odd n survive?", "for even");
const projHome = "https://chatgpt.com/g/g-p-test-physics/project";
ok(pages.includes(projHome), "ChatGPT helper tab opened the project's page");
ok(!pages.some((u) => u.includes("temporary-chat")), "no temporary chat for a project chat");
const gptLink = await S(".card a.icon").first().getAttribute("href");
ok(/^https:\/\/chatgpt\.com\/g\/g-p-test-physics\/c\/[0-9a-f-]{36}$/.test(gptLink || ""), `bubble links to the side chat in the project (${gptLink})`);
await page.waitForFunction(() => !document.querySelector("margin-notes").shadowRoot.querySelector(".card .foot input").disabled, null, { timeout: 60000 });
await S(".card .foot input").click();
await page.keyboard.type("Explain more simply");
await page.keyboard.press("Enter");
await S('.card .a:has-text("Simply")').waitFor({ timeout: 30000 });
ok(pages.filter((u) => u === projHome).length === 1, "follow-up continued in the same helper chat");

// (e) with "Save ChatGPT side chats in my history" on, a chat outside projects uses a normal saved chat
const pop = await ctx.newPage();
await pop.goto(`chrome-extension://${extId}/src/popup.html`);
await pop.waitForTimeout(300);
ok(!(await pop.locator("#saveGptHistory").isChecked()), "history setting is off by default");
await pop.locator("#saveGptHistory").click();
await pop.waitForTimeout(200);
ok((await stored("saveGptHistory")) === true, "popup saves the history setting");
await pop.close();
await page.bringToFront();
await page.goto(`https://chatgpt.com/c/${GPT_CONV}`);
await page.waitForSelector('div[data-chatgpt-assistant-response] div[data-response-body] .katex-display');
await page.waitForTimeout(1000);
await askAbout(gptLine(), "Why do only odd n survive?", "for even");
ok(pages.includes("https://chatgpt.com/"), "helper used https://chatgpt.com/ (saved chat)");
ok(!pages.some((u) => u.includes("temporary-chat")), "not a temporary chat");
await S('.card a.icon[href^="https://chatgpt.com/c/"]').waitFor({ timeout: 8000 }).catch(() => {});
const gptLink2 = await S(".card a.icon").last().getAttribute("href");
ok(/^https:\/\/chatgpt\.com\/c\/[0-9a-f-]{36}$/.test(gptLink2 || "") && !gptLink2.includes(GPT_CONV), `bubble links to the new saved chat (${gptLink2})`);
ok(ctx.pages().some((p) => p.url().includes("/g/g-p-test-physics/")), "the project's helper tab was left alone (one helper per project)");

await ctx.close();
server.close();
