// End-to-end test + demo recorder for Margin.
// Loads the real extension into Chromium, serves a stand-in chat page at
// https://claude.ai (intercepted, nothing goes to the internet) and fakes the
// claude.ai endpoints the extension calls. Run: node test/e2e.mjs [--record]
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
const record = process.argv.includes("--record");
// --markup=unknown: no known class names (like a claude.ai redesign); --markup=bare: user messages unmarked too
const markup = (process.argv.find((a) => a.startsWith("--markup=")) || "=known").split("=")[1];
const rewrite = (html) => {
  if (markup === "known") return html;
  html = html.replaceAll("font-claude-response", "prose-x").replace('<div data-is-streaming="false">', "<div>");
  return markup === "bare" ? html.replaceAll("data-margin-user", "data-bubble") : html.replaceAll("data-margin-user", 'data-testid="user-message"');
};
const CONV = "11111111-2222-4333-8444-555555555555";

const ANSWERS = [
  [/come from|minus|negative|sign/i, "It's the **sign convention**: sagging-positive moment. The piece right of the cut is pulled down by $P$, which bends the beam so its top is in tension (hogging), so the moment is negative.\n\nThe lever arm is $(L - x)$ because that's how far the cut is from the load."],
  [/why.*zero|C_?1|constants|why\?/i, "Because the wall clamps the beam. At $x = 0$ it can't move ($v(0)=0$) and can't rotate ($v'(0)=0$).\n\nPlug $x=0$ into the slope equation: every term with $x$ vanishes, leaving $C_1 = 0$. Same trick on $v$ gives $C_2 = 0$."],
  [/simpl|intuit/i, "Think of it as: **bending stiffness resists curvature**. $EI$ large → the beam barely curves. The moment $M(x)$ is how hard the load is trying to bend the beam at each point, biggest at the wall."],
  [/8|eight|double/i, "Since $\\delta \\propto L^3$: $(2L)^3 = 8L^3$. Length enters three times: once in the lever arm, twice through integrating curvature into deflection."],
];
const answerFor = (prompt) => {
  const q = (prompt.match(/My question about that part: (.*)/) || [null, prompt])[1];
  for (const [re, a] of ANSWERS) if (re.test(q)) return a;
  return "Short version: this line follows from the one above it by integrating once with respect to $x$.";
};

const sse = (text) => {
  const parts = text.match(/.{1,18}/gs) || [];
  let s = `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}` } })}\n\n`;
  for (const p of parts) s += `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: p } })}\n\n`;
  return s + `event: message_stop\ndata: {"type":"message_stop"}\n\n`;
};

const calls = [];
const bodies = []; // every completion request, to check what context was sent
const t0 = Date.now();
let demoEnd = 0;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "margin-e2e-"));
const ctx = await chromium.launchPersistentContext(userDir, {
  channel: "chromium",
  headless: true,
  viewport: record ? { width: 1680, height: 940 } : { width: 1440, height: 860 },
  deviceScaleFactor: record ? 1 : 2,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  ...(record ? { recordVideo: { dir: out, size: { width: 1680, height: 940 } } } : {}),
});

await ctx.route("https://claude.ai/**", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname;
  if (p.startsWith("/__mock/")) {
    return route.fulfill({ path: path.join(ext, "vendor/katex", path.basename(p)) });
  }
  if (p === "/api/organizations") {
    calls.push("orgs");
    return route.fulfill({ json: [{ uuid: "org-1", capabilities: ["chat"] }] });
  }
  if (/\/chat_conversations$/.test(p) && req.method() === "POST") {
    const body = req.postDataJSON();
    calls.push(`create:${body.name}`);
    return route.fulfill({ json: { uuid: body.uuid, name: body.name } });
  }
  if (p.endsWith(`/chat_conversations/${CONV}`) && req.method() === "GET") {
    // claude.ai's own copy of the main chat, including the text of an attached file
    return route.fulfill({
      json: {
        uuid: CONV,
        current_leaf_message_uuid: "m2",
        chat_messages: [
          { uuid: "m1", parent_message_uuid: "00000000-0000-4000-8000-000000000000", sender: "human", content: [{ type: "text", text: "Derive the tip deflection of a cantilever beam (length L, stiffness EI) with a point load P at the free end." }], attachments: [{ file_name: "hw4.pdf", extracted_content: "Problem 3: cantilever with tip load" }] },
          { uuid: "m2", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "text", text: "Setup: put the fixed support at x = 0 ... v(L) = -PL^3/(3EI)" }] },
        ],
      },
    });
  }
  if (/\/completion$/.test(p)) {
    const body = req.postDataJSON();
    bodies.push(body);
    calls.push(`completion parent=${body.parent_message_uuid.slice(0, 8)}`);
    await new Promise((r) => setTimeout(r, 900));
    return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse(answerFor(body.prompt)) });
  }
  if (p.startsWith("/api/")) return route.fulfill({ json: {} });
  return route.fulfill({ contentType: "text/html", body: rewrite(fs.readFileSync(path.join(here, "mock-claude.html"), "utf8")) });
});

const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  if (!cond) process.exitCode = 1;
};
// a fresh install opens a welcome tab; check it, then close it so the test page is in front
{
  const sw0 = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  void sw0;
  await new Promise((r) => setTimeout(r, 800));
}
const welcomeTab = ctx.pages().find((p) => p.url().includes("popup.html#welcome"));
ok(!!welcomeTab && (await welcomeTab.locator("#hello").isVisible()), "installing opens a short welcome: what Margin does and where to start");
for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
const page = ctx.pages()[0] || (await ctx.newPage());
await page.bringToFront();
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });

// fake cursor so the recording shows where the mouse is
const cursor = () =>
  page.evaluate(() => {
    if (document.getElementById("fake-cursor")) return;
    const c = document.createElement("div");
    c.id = "fake-cursor";
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none", transform: "translate(-3px,-2px)" });
    document.body.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
  });

await page.goto(`https://claude.ai/chat/${CONV}`);
await page.waitForSelector((markup === "known" ? ".font-claude-response" : ".prose-x") + " .katex-display");
await cursor();
await page.mouse.move(700, 120);
await page.waitForTimeout(1200);
const hostOk = await page.evaluate(() => !!document.querySelector("margin-notes"));
ok(hostOk, "extension injected its UI on claude.ai");
ok(await page.locator("margin-notes").locator(".welcome").isVisible(), "a first-time explanation says what to do");

const S = (sel) => page.locator("margin-notes").locator(sel);
const glide = async (loc, opts = {}) => {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await page.mouse.move(b.x + (opts.dx ?? b.width / 2), b.y + b.height / 2, { steps: 25 });
};

const dbl = async () => {
  const p = await page.evaluate(() => [window.__mx || 0, window.__my || 0]);
  await page.mouse.dblclick(p[0], p[1]);
};
await page.evaluate(() => addEventListener("mousemove", (e) => ((window.__mx = e.clientX), (window.__my = e.clientY)), true));

// 1) hover the moment equation, double-click it, ask a question
const momentEq = page.locator((markup === "known" ? ".font-claude-response" : ".prose-x") + " .katex-display").first();
await momentEq.scrollIntoViewIfNeeded();
await glide(momentEq, { dx: 120 });
await page.waitForTimeout(500);
await page.waitForTimeout(800);
ok((await S(".hover-mark.on").count()) === 1, "hovering a line highlights it");
await shot("1-hover");
await dbl();
await page.waitForTimeout(400);
ok(await S(".compose textarea").isVisible(), "double-clicking the line opens the composer");
ok((await S(".welcome").count()) === 0, "and it goes away once you've found the trick");
ok(await page.evaluate(() => getSelection().toString() === ""), "no word left selected by the double-click");
ok(await S(".sel-chip").isHidden(), "no 'Ask about this' chip from the double-click");
await page.keyboard.type("Where does the minus sign come from?", { delay: record ? 45 : 0 });
await page.waitForTimeout(300);
await shot("2-compose");
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
await shot("3-thinking");
await S('.card .a:has-text("sign convention")').waitFor();
await page.waitForTimeout(600);
ok(true, "answer streamed into a margin note");

// 2) second note on the boundary-condition line via a quick chip
const bc = page.locator((markup === "known" ? ".font-claude-response" : ".prose-x") + " p", { hasText: "no deflection and no slope" });
await glide(bc, { dx: 200 });
await page.waitForTimeout(400);
await dbl();
await page.waitForTimeout(500);
await glide(S('.chips button:has-text("Why?")'));
await page.waitForTimeout(300);
await S('.chips button:has-text("Why?")').click();
await S('.card .a:has-text("clamps")').waitFor();
await page.waitForTimeout(700);

const sent0 = bodies[0] || {};
const doc0 = ((sent0.attachments || [])[0] || {}).extracted_content || "";
ok(((sent0.attachments || [])[0] || {}).file_name === "conversation.md", "the whole conversation goes along as conversation.md");
ok(/Derive the tip deflection/.test(doc0) && /THE ANSWER MY QUESTION IS ABOUT/.test(doc0) && /Problem 3: cantilever/.test(doc0), "it has your question, the marked answer and the text of files you attached");

// 3) follow-up on the first note (meanwhile the main chat has moved on)
if (!record)
  await page.evaluate(
    (html) => {
      const col = document.getElementById("answer").parentElement.parentElement;
      const t = document.createElement("template");
      t.innerHTML = html;
      col.append(...t.content.childNodes);
    },
    rewrite('<div data-margin-user>What about a distributed load w?</div><div data-is-streaming="false"><div class="font-claude-response"><p>For a uniform load w the tip deflection is wL^4/(8EI).</p></div></div>')
  );
const first = S(".card").first();
await momentEq.evaluate((e) => e.scrollIntoView({ block: "center" }));
await page.waitForTimeout(300);
await glide(first.locator(".foot input"));
await first.locator(".foot input").click();
await page.keyboard.type("Explain more simply", { delay: record ? 40 : 0 });
await page.keyboard.press("Enter");
await S('.card .a:has-text("bending stiffness")').waitFor();
if (!record) ok(/<new_messages>[\s\S]*distributed load/.test((bodies[2] || {}).prompt || ""), "a follow-up also gets what was added to the main chat since");
await page.waitForTimeout(900);
await shot("4-notes");

// 4) arrange the notes like a notebook: colour one, drag one, open the notes bar
const second = S(".card").nth(1);
ok((await S(".card button.dot").count()) === 0, "colour-coding is off until you turn it on in Settings");
{
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  await sw.evaluate(() => chrome.storage.local.set({ colors: true }));
  await page.waitForTimeout(400);
}
ok((await S(".card button.dot").count()) === 2, "turning it on gives every note a colour dot");
if (!record) await bc.evaluate((e) => e.scrollIntoView({ block: "start" }));
await page.waitForTimeout(300);
await glide(second.locator(".dot"));
await page.waitForTimeout(250);
await second.locator(".dot").click();
await page.waitForTimeout(400);
const green = S('.palette .sw[data-c="#2f7d6d"]');
ok(await green.isVisible(), "the colour dot opens a palette");
await glide(green);
await page.waitForTimeout(200);
await green.click();
await page.waitForTimeout(400);
ok((await second.evaluate((c) => c.style.getPropertyValue("--accent"))) === "#2f7d6d", "picking a colour recolours the note");
if (!record) await momentEq.evaluate((e) => e.scrollIntoView({ block: "start" }));
await page.waitForTimeout(300);
const head = first.locator(".title");
const hb = await head.boundingBox();
await glide(head);
await page.mouse.down();
// into the empty space left of the answer, like a sticky note beside the page
const cardX = (await first.boundingBox()).x;
await page.mouse.move(hb.x + hb.width / 2 - (cardX - (record ? 250 : 40)), hb.y + 60, { steps: record ? 30 : 6 });
await page.mouse.up();
await page.waitForTimeout(500);
ok(await first.evaluate((c) => c.classList.contains("free")), "dragging a note by its title moves it");
ok((await first.locator('[data-act="dock"]').count()) === 1, "a moved note offers ↺ to put it back");
await glide(S(".mb-pill"));
await page.waitForTimeout(250);
await S(".mb-pill").click();
await page.waitForTimeout(1200);
ok((await S(".mb-item").count()) === 2, "the notes bar lists both notes");
await shot("4b-arranged");
await S(".mb-pill").click();
await page.mouse.move(1000, 820, { steps: 20 });
await page.waitForTimeout(800);
await first.locator('[data-act="dock"]').click();
demoEnd = (Date.now() - t0) / 1000;

ok(calls.filter((c) => c.startsWith("create:")).length === 1, `one side chat created in your account (${calls.find((c) => c.startsWith("create:"))})`);
const completions = calls.filter((c) => c.startsWith("completion"));
ok(completions.length === 3, `3 questions sent through claude.ai (${completions.join(", ")})`);
ok(completions[0].includes("00000000") && completions[1].includes("00000000") && !completions[2].includes("00000000"), "each line is its own branch, follow-up continues its branch");

// 4c) dragging over a few words still offers "Ask about this"
const tipP = page.locator((markup === "known" ? ".font-claude-response" : ".prose-x") + " p", { hasText: "8 times larger" });
await tipP.evaluate((e) => e.scrollIntoView({ block: "center" }));
await page.waitForTimeout(300);
const box = await tipP.boundingBox();
await page.mouse.move(box.x + 40, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + 300, box.y + box.height / 2, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
ok(await S(".sel-chip").isVisible(), "drag-selecting words shows 'Ask about this'");
await page.mouse.click(box.x + 5, box.y - 40);
await page.waitForTimeout(200);

// 5) every note is saved automatically and comes back after a reload
await page.waitForTimeout(600);
await page.reload();
await page.waitForSelector((markup === "known" ? ".font-claude-response" : ".prose-x") + " .katex-display");
await page.waitForTimeout(1500);
ok((await S(".card").count()) === 2, "notes are restored after reload");

// 6) inline mode shows numbered pins; a wide window moves notes into the margin
if (!record) ok((await S(".card").first().isVisible()) && !(await S(".pin").first().isVisible()), "inline mode: notes sit under their lines, no extra markers");
await page.setViewportSize({ width: 1920, height: 1000 });
await page.waitForTimeout(800);
ok(!(await S(".pin").first().isVisible()), "wide window puts notes in the margin");
await shot("5-wide");

// 7) dark mode
await page.evaluate(() => {
  document.documentElement.dataset.mode = "dark";
  document.body.style.background = "#262624";
  document.body.style.color = "#ece8df";
  document.querySelectorAll(".side,.composer,[data-margin-user]").forEach((e) => (e.style.background = "#1f1e1d"));
});
await page.waitForTimeout(600);
await shot("6-dark");

// 8) one click on the round ✎ turns Margin off on this site, one more turns it back on
if (!record) {
  await S(".mb-power").click();
  await page.waitForTimeout(500);
  ok((await S(".mb-bar.mb-off").count()) === 1 && !(await S(".mb-pill").isVisible()), "the ✎ button turns Margin off (only the greyed ✎ stays)");
  ok((await S(".card:visible").count()) === 0, "notes are hidden while it's off");
  await glide(momentEq, { dx: 120 });
  await dbl();
  await page.waitForTimeout(400);
  ok((await S(".compose").count()) === 0, "double-click does nothing while it's off");
  await page.mouse.click(5, 5);
  await S(".mb-power").click();
  await page.waitForTimeout(500);
  const offNow = await S(".mb-bar.mb-off").count();
  const cardsNow = await S(".card:visible").count();
  ok(offNow === 0 && cardsNow >= 1 && (await S(".mb-pill").isVisible()), `one more click turns it back on, notes and all (off=${offNow}, cards on screen=${cardsNow})`);
}

const video = page.video();
await ctx.close();
if (video) {
  const v = await video.path();
  fs.renameSync(v, path.join(out, "demo.webm"));
  fs.writeFileSync(path.join(out, "demo-end.txt"), String(demoEnd));
  console.log("video:", path.join(out, "demo.webm"));
}
console.log("screenshots in", out);
