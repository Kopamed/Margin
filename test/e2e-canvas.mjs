// End-to-end test for the notebook canvas: docking, dragging, pinning, colours,
// sizes, folding, the notes bar, persistence, the inline (narrow) layout and
// scrolling performance with many notes. Also a few adversarial checks
// (fast reloads, keys leaking to the page, palette at the screen edge,
// switching chats while an answer is arriving, Undo after switching chats).
// Loads the real extension into Chromium and serves a stand-in claude.ai.
// Run: node test/e2e-canvas.mjs   (screenshots land in test/out/canvas-*.png)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = process.env.MARGIN_EXT || path.resolve(here, ".."); // MARGIN_EXT: test another build of the extension
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

const CONV = "11111111-2222-4333-8444-555555555555";
const CONV2 = "22222222-3333-4444-8555-666666666666";
const KEY = `margin:claude:${CONV}`;
const KEY2 = `margin:claude:${CONV2}`;

// A longer answer than the stock mock, so there is something to scroll and
// enough distinct lines for many notes.
const EXTRA = Array.from({ length: 80 }, (_, i) => `Practice line ${i + 1}: beam number ${i + 1} carries a load of ${(i + 1) * 10} newtons at its tip.`);
const mockHtml = () => {
  const html = fs.readFileSync(path.join(here, "mock-claude.html"), "utf8");
  const extra = [`['h3', '6. Practice']`, ...EXTRA.map((t) => `['p', ${JSON.stringify(t)}]`)].join(",\n");
  const out = html.replace("\n];\nconst el =", `\n${extra}\n];\nconst el =`);
  if (out === html) throw new Error("couldn't extend the mock answer");
  return out;
};

const ANSWER = "Short version: this line follows from the one above it by **integrating once** with respect to $x$.\n\nThe constant comes from the boundary condition at the wall.";
const sse = (text) => {
  const parts = text.match(/.{1,18}/gs) || [];
  let s = `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { uuid: `a-${Date.now()}-${Math.random()}` } })}\n\n`;
  for (const p of parts) s += `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: p } })}\n\n`;
  return s + `event: message_stop\ndata: {"type":"message_stop"}\n\n`;
};

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "margin-canvas-"));
const ctx = await chromium.launchPersistentContext(userDir, {
  channel: "chromium",
  headless: true,
  viewport: { width: 1680, height: 940 },
  deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://claude.ai" });

await ctx.route("https://claude.ai/**", async (route) => {
  const req = route.request();
  const p = new URL(req.url()).pathname;
  if (p.startsWith("/__mock/")) return route.fulfill({ path: path.join(ext, "vendor/katex", path.basename(p)) });
  if (p === "/api/organizations") return route.fulfill({ json: [{ uuid: "org-1", capabilities: ["chat"] }] });
  if (/\/chat_conversations$/.test(p) && req.method() === "POST") {
    const body = req.postDataJSON();
    return route.fulfill({ json: { uuid: body.uuid, name: body.name } });
  }
  if (/\/completion$/.test(p)) {
    const body = req.postDataJSON();
    const slow = /SLOWQ/.test(body.prompt);
    await new Promise((r) => setTimeout(r, slow ? 2500 : 250));
    return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse(slow ? "The slow answer arrived: integrate twice." : ANSWER) });
  }
  if (p.startsWith("/api/")) return route.fulfill({ json: {} });
  return route.fulfill({ contentType: "text/html", body: mockHtml() });
});

// a fresh install opens a welcome tab; close it so the test page is the one in front
const sw0 = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
await new Promise((r) => setTimeout(r, 800));
for (const p of ctx.pages()) if (p.url().includes("popup.html")) await p.close();
const page = ctx.pages()[0] || (await ctx.newPage());
await page.bringToFront();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
});
let failures = 0;
const ok = (cond, msg, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}${extra ? `  (${extra})` : ""}`);
  if (!cond) {
    failures++;
    process.exitCode = 1;
  }
};
const info = (msg) => console.log(`INFO  ${msg}`);
const wait = (ms) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: path.join(out, `canvas-${name}.png`) });

const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
await sw.evaluate(() => chrome.storage.local.set({ colors: true })); // colour-coding is a setting; this test covers it
const stored = (k = KEY) => sw.evaluate((key) => chrome.storage.local.get(key).then((r) => r[key] || null), k);
const putStore = (k, v) => sw.evaluate(([key, val]) => chrome.storage.local.set({ [key]: val }), [k, v]);
const storedNote = async (id, k = KEY) => ((await stored(k)) || { notes: [] }).notes.find((n) => n.id === id);

const S = (sel, opts) => page.locator("margin-notes").locator(sel, opts);
const card = (id) => S(`.card[data-id="${id}"]`);
const box = (loc) => loc.boundingBox();
const scrollBy = async (dy) => {
  await page.evaluate((d) => (document.querySelector(".scroll").scrollTop += d), dy);
  await wait(120);
};
const scrollTo = async (y) => {
  await page.evaluate((v) => (document.querySelector(".scroll").scrollTop = v), y);
  await wait(120);
};
const answerBox = () => page.evaluate(() => document.querySelector(".font-claude-response").getBoundingClientRect().toJSON());
const pLine = (text) => page.locator(".font-claude-response p", { hasText: text });
const overlap = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const idOf = (q) =>
  page.evaluate((q) => {
    const c = [...document.querySelector("margin-notes").shadowRoot.querySelectorAll(".card:not(.composer)")].find((c) => (c.querySelector(".title") || {}).textContent?.includes(q));
    return c ? c.dataset.id : null;
  }, q);
const visibleCards = () =>
  page.evaluate(() =>
    [...document.querySelector("margin-notes").shadowRoot.querySelectorAll(".card:not(.composer)")]
      .filter((c) => getComputedStyle(c).display !== "none")
      .map((c) => ({ id: c.dataset.id, docked: !c.classList.contains("free") && !c.classList.contains("pinned"), ...c.getBoundingClientRect().toJSON() }))
  );

async function ask(lineLoc, q) {
  await lineLoc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  const b = await box(lineLoc);
  const x = b.x + Math.min(140, b.width / 2);
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y, { steps: 4 });
  await wait(100);
  await page.mouse.dblclick(x, y);
  await S(".compose textarea").waitFor({ timeout: 5000 });
  await page.keyboard.type(q);
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (q) =>
      [...document.querySelector("margin-notes").shadowRoot.querySelectorAll(".card:not(.composer)")].some(
        (c) => c.querySelector(".title")?.textContent.includes(q) && !c.classList.contains("busy") && c.querySelector(".a")?.textContent.trim()
      ),
    q,
    { timeout: 10000 }
  );
  await wait(150);
  return idOf(q);
}
async function dragFrom(x, y, dx, dy, steps = 10) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps });
  await page.mouse.up();
  await wait(350);
}
async function dragHead(id, dx, dy) {
  const t = await box(card(id).locator(".title"));
  await dragFrom(t.x + Math.min(20, t.width / 2), t.y + t.height / 2, dx, dy);
}
const lineTop = (loc) => loc.evaluate((e) => e.getBoundingClientRect().top);
const setDark = (on) =>
  page.evaluate((on) => {
    document.documentElement.dataset.mode = on ? "dark" : "light";
    document.body.style.background = on ? "#262624" : "";
    document.body.style.color = on ? "#ece8df" : "";
    document.querySelectorAll(".side,.composer,[data-margin-user]").forEach((e) => (e.style.background = on ? "#1f1e1d" : ""));
  }, on);

await page.goto(`https://claude.ai/chat/${CONV}`);
await page.waitForSelector(".font-claude-response .katex-display");
await wait(1200);

// ---------------------------------------------------------------- 1. docked notes
const L = {
  moment: page.locator(".font-claude-response .katex-display").first(),
  bc: pLine("no deflection and no slope"),
  tip: pLine("8 times larger"),
  setup: pLine("Put the fixed support"),
};
const Q = {
  A: "Where does the minus sign come from?",
  B: "Why are both constants zero?",
  C: "Why does doubling L make it 8 times bigger?",
  D: "Which way is x measured?",
};
const id = {};
id.A = await ask(L.moment, Q.A);
id.B = await ask(L.bc, Q.B);
id.C = await ask(L.tip, Q.C);
id.D = await ask(L.setup, Q.D);
ok(Object.values(id).every(Boolean) && (await S(".card:not(.composer)").count()) === 4, "1. four notes asked on four lines");
ok((await S(".compose").count()) === 0, "1. composer closes after asking");

async function checkDocked(label) {
  const ab = await answerBox();
  let worst = "";
  let okAll = true;
  for (const pos of [0, 250, 500]) {
    await scrollTo(pos);
    const cs = (await visibleCards()).filter((c) => c.docked);
    for (const c of cs) if (overlap(c, ab)) (okAll = false), (worst = `card ${c.id} overlaps answer at scroll ${pos}`);
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) if (overlap(cs[i], cs[j])) (okAll = false), (worst = `cards ${cs[i].id}/${cs[j].id} overlap at scroll ${pos}`);
  }
  ok(okAll, `${label}: docked notes overlap neither each other nor the answer column`, worst);
}
await checkDocked("1");
await scrollTo(0);
await wait(300);
await shot("flow-docked");
// the wire: every on-screen docked note has a path in the svg
ok((await S("svg.wires path").count()) >= 3, "1. wires connect docked notes to their lines");

// ---------------------------------------------------------------- 2. drag -> free
await L.moment.evaluate((e) => e.scrollIntoView({ block: "start" }));
await wait(250);
const a0 = await box(card(id.A));
const t0 = await box(card(id.A).locator(".title"));
const grabX = t0.x + 20;
const grabY = t0.y + t0.height / 2;
const target = { x: a0.x - 900, y: a0.y + 160 };
await dragFrom(grabX, grabY, target.x - a0.x, target.y - a0.y, 14);
const a1 = await box(card(id.A));
ok(await card(id.A).evaluate((c) => c.classList.contains("free")), "2. dragging the header makes the note free");
ok(Math.abs(a1.x - target.x) <= 2 && Math.abs(a1.y - target.y) <= 2, "2. the note stays where it was dropped", `want ${target.x},${target.y} got ${a1.x},${a1.y}`);
ok(await card(id.A).evaluate((c) => !c.classList.contains("folded")), "2. a drag that ends on the title doesn't fold the note");
await wait(400);
let nA = await storedNote(id.A);
ok(nA && nA.mode === "free" && nA.off && typeof nA.off.dx === "number", "2. free mode and offset saved", JSON.stringify(nA && { mode: nA.mode, off: nA.off }));
{
  const d0 = a1.y - (await lineTop(L.moment));
  await scrollBy(180);
  const a2 = await box(card(id.A));
  const d1 = a2.y - (await lineTop(L.moment));
  await scrollBy(-90);
  const a3 = await box(card(id.A));
  const d2 = a3.y - (await lineTop(L.moment));
  ok(Math.abs(d1 - d0) <= 1 && Math.abs(d2 - d0) <= 1 && Math.abs(a2.y - a1.y) > 100, "2. a free note scrolls together with its line", `offsets ${d0},${d1},${d2}; card y ${a1.y} -> ${a2.y}`);
  ok(Math.abs(a2.x - a1.x) <= 1, "2. scrolling doesn't move it sideways");
}
ok((await card(id.A).locator('[data-act="dock"]').count()) === 1, "2. ↺ appears on a moved note");
await L.moment.evaluate((e) => e.scrollIntoView({ block: "start" }));
await wait(250);
await shot("flow-free");
await card(id.A).locator('[data-act="dock"]').click();
await wait(400);
ok(await card(id.A).evaluate((c) => !c.classList.contains("free")) && (await card(id.A).locator('[data-act="dock"]').count()) === 0, "2. ↺ docks it again");
ok((await storedNote(id.A)).mode === "dock", "2. docked mode saved");
// move again, then double-click the header to dock
{
  const b = await box(card(id.A).locator(".title"));
  await dragFrom(b.x + 20, b.y + b.height / 2, -700, 120);
  ok(await card(id.A).evaluate((c) => c.classList.contains("free")), "2. dragged out again");
  const foldedBefore = await card(id.A).evaluate((c) => c.classList.contains("folded"));
  const hb = await box(card(id.A).locator(".head"));
  await page.mouse.dblclick(hb.x + 4, hb.y + hb.height / 2); // the empty edge of the header
  await wait(400);
  ok(await card(id.A).evaluate((c) => !c.classList.contains("free")), "2. double-clicking the header docks it");
  ok((await card(id.A).evaluate((c) => c.classList.contains("folded"))) === foldedBefore, "2. ...without changing its fold state");
  // the realistic way: double-click on the title text
  const b2 = await box(card(id.A).locator(".title"));
  await dragFrom(b2.x + 20, b2.y + b2.height / 2, -700, 120);
  const t2 = await box(card(id.A).locator(".title"));
  const fb = await card(id.A).evaluate((c) => c.classList.contains("folded"));
  await page.mouse.dblclick(t2.x + 20, t2.y + t2.height / 2);
  await wait(400);
  ok(await card(id.A).evaluate((c) => !c.classList.contains("free")), "2. double-clicking the title docks it too");
  ok((await card(id.A).evaluate((c) => c.classList.contains("folded"))) === fb, "2. double-clicking the title leaves the fold state alone");
}
await checkDocked("2 (after docking again)");
// scrolling the page while dragging: the note stays under the mouse
{
  await scrollTo(0);
  await wait(200);
  const t = await box(card(id.D).locator(".title"));
  await page.mouse.move(t.x + 20, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x - 380, t.y + 200, { steps: 8 });
  await scrollBy(900);
  await page.mouse.move(t.x - 400, t.y + 210, { steps: 3 });
  await wait(150);
  ok(await card(id.D).isVisible(), "2. a note being dragged stays visible when the page scrolls under it");
  await page.mouse.up();
  await wait(400);
  const d = await box(card(id.D));
  ok(d && Math.abs(d.y - (t.y - 5 + 210)) < 30, "2. ...and lands where it was dropped", d && `y=${d.y}`);
  await card(id.D).locator('[data-act="dock"]').click();
  await wait(300);
}

// ---------------------------------------------------------------- 3. pin
await L.bc.evaluate((e) => e.scrollIntoView({ block: "center" }));
await wait(300);
await card(id.B).locator('[data-act="pin"]').click();
await wait(400);
ok(await card(id.B).evaluate((c) => c.classList.contains("pinned")), "3. 📌 pins the note");
{
  const p0 = await box(card(id.B));
  await scrollBy(220);
  const p1 = await box(card(id.B));
  await scrollBy(-400);
  const p2 = await box(card(id.B));
  ok(Math.abs(p1.y - p0.y) <= 1 && Math.abs(p2.y - p0.y) <= 1 && Math.abs(p1.x - p0.x) <= 1, "3. a pinned note keeps its screen position while scrolling", `${p0.y} ${p1.y} ${p2.y}`);
  nA = await storedNote(id.B);
  ok(nA.mode === "pin" && nA.scr && Math.abs(nA.scr.y - p0.y) <= 1, "3. pin mode and screen position saved");
  await shot("flow-pinned");
  // drag a pinned note: stays pinned at the new spot
  const t = await box(card(id.B).locator(".title"));
  await dragFrom(t.x + 20, t.y + t.height / 2, -900, 200);
  const p3 = await box(card(id.B));
  await scrollBy(150);
  const p4 = await box(card(id.B));
  ok(await card(id.B).evaluate((c) => c.classList.contains("pinned")) && Math.abs(p3.y - p4.y) <= 1 && Math.abs(p3.y - p0.y - 200) <= 2 && Math.abs(p3.x - p0.x + 900) <= 2, "3. dragging a pinned note moves it and keeps it pinned", `${p0.x},${p0.y} -> ${p3.x},${p3.y} -> after scroll ${p4.x},${p4.y}`);
  await L.bc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(250);
  const p5 = await box(card(id.B));
  await card(id.B).locator('[data-act="pin"]').click();
  await wait(400);
  const p6 = await box(card(id.B));
  ok(await card(id.B).evaluate((c) => !c.classList.contains("pinned") && c.classList.contains("free")), "3. unpinning leaves it free (scrolling with its line)");
  ok(Math.abs(p6.y - p5.y) <= 2 && Math.abs(p6.x - p5.x) <= 2, "3. unpinning doesn't make it jump");
}

// ---------------------------------------------------------------- 4. colour
{
  await L.tip.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(250);
  const before = await card(id.C).evaluate((c) => c.style.getPropertyValue("--accent"));
  await card(id.C).locator(".dot").click();
  await wait(250);
  ok(await S(".palette").isVisible(), "4. the colour dot opens the palette");
  ok((await S(".palette .sw").count()) === 8, "4. eight swatches");
  await shot("flow-palette");
  const want = before === "#b8487a" ? "#3b7bbf" : "#b8487a";
  await S(`.palette .sw[data-c="${want}"]`).click();
  await wait(400);
  ok((await card(id.C).evaluate((c) => c.style.getPropertyValue("--accent"))) === want, "4. choosing a swatch recolours the card", want);
  ok((await S(".palette").count()) === 0, "4. palette closes after choosing");
  ok((await storedNote(id.C)).color === want, "4. colour saved");
  // Escape and an outside click close it
  await card(id.C).locator(".dot").click();
  await wait(150);
  await page.keyboard.press("Escape");
  await wait(150);
  ok((await S(".palette").count()) === 0, "4. Esc closes the palette");
  await card(id.C).locator(".dot").click();
  await wait(150);
  await page.mouse.click(300, 600);
  await wait(150);
  ok((await S(".palette").count()) === 0, "4. clicking elsewhere closes the palette");
}

// ---------------------------------------------------------------- 5. expand + resize
{
  // docked note
  const w0 = (await box(card(id.C))).width;
  await card(id.C).locator('[data-act="expand"]').click();
  await wait(400);
  const w1 = (await box(card(id.C))).width;
  ok(w1 > w0 + 20, "5. ⤢ makes a docked note wider", `${w0} -> ${w1}`);
  await card(id.C).locator('[data-act="expand"]').click();
  await wait(300);
  // free note (B)
  await L.bc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(250);
  const f0 = (await box(card(id.B))).width;
  await card(id.B).locator('[data-act="expand"]').click();
  await wait(400);
  const f1 = (await box(card(id.B))).width;
  ok(f1 > f0 + 20, "5. ⤢ makes a free note wider", `${f0} -> ${f1}`);
  ok((await storedNote(id.B)).expanded === true, "5. expanded saved");
  await card(id.B).locator('[data-act="expand"]').click();
  await wait(300);
  // resize via the grip (scroll first so the grip isn't below the chat's scroll area)
  await scrollBy(300);
  const r0 = await box(card(id.B));
  const g = await box(card(id.B).locator(".grip"));
  await dragFrom(g.x + g.width / 2, g.y + g.height / 2, 90, 70);
  const r1 = await box(card(id.B));
  ok(Math.abs(r1.width - r0.width - 90) <= 3 && Math.abs(r1.height - r0.height - 70) <= 3, "5. dragging the grip resizes", `${r0.width}x${r0.height} -> ${r1.width}x${r1.height}`);
  const nB = await storedNote(id.B);
  ok(nB.w === Math.round(r1.width) && nB.h === Math.round(r1.height), "5. size saved", `${nB.w}x${nB.h}`);
  await scrollBy(40);
  const r2 = await box(card(id.B));
  ok(Math.abs(r2.width - r1.width) <= 1 && Math.abs(r2.height - r1.height) <= 1, "5. size kept after a re-layout");
  // a bigger card: the footer sits at the bottom (no blank strip under it)
  const fb1 = await box(card(id.B).locator(".foot"));
  ok(Math.abs(r2.y + r2.height - (fb1.y + fb1.height)) <= 3, "5. a resized card's footer stays at its bottom edge", `card bottom ${r2.y + r2.height}, footer bottom ${fb1.y + fb1.height}`);
  // a smaller card: the body scrolls, the follow-up box stays visible
  const g2 = await box(card(id.B).locator(".grip"));
  await dragFrom(g2.x + 5, g2.y + 5, 0, -(r2.height - 130));
  const r3 = await box(card(id.B));
  const fb = await box(card(id.B).locator(".foot input"));
  ok(r3.height < 150 && fb.y + fb.height <= r3.y + r3.height + 1, "5. shrinking a card keeps its follow-up box visible", `card ${r3.y}+${r3.height}, input bottom ${fb.y + fb.height}`);
  ok(await card(id.B).locator(".body").evaluate((b) => b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY === "auto"), "5. ...and its body scrolls");
}

// ---------------------------------------------------------------- 6. fold / minimize
{
  await L.tip.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(250);
  await card(id.C).locator(".title").click();
  await wait(300);
  ok(await card(id.C).locator(".body").isHidden(), "6. clicking the title folds the note (body hidden)");
  ok((await storedNote(id.C)).state === "folded", "6. folded state saved");
  await card(id.C).locator(".title").click();
  await wait(300);
  ok(await card(id.C).locator(".body").isVisible(), "6. clicking again unfolds it");
  await card(id.D).evaluate((c) => c.scrollIntoView);
  await page.locator(".font-claude-response p", { hasText: "Put the fixed support" }).evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(250);
  await card(id.D).locator('[data-act="min"]').click();
  await wait(400);
  ok(await card(id.D).isHidden(), "6. – minimizes the card");
  ok((await storedNote(id.D)).state === "min", "6. min state saved");
  await S(".mb-pill").click();
  await wait(400);
  const row = S(`.mb-item[data-id="${id.D}"]`);
  ok((await row.locator(".mb-status").innerText()).includes("hidden"), "6. the bar lists the minimized note as hidden");
  await row.hover();
  await wait(200);
  await row.locator(".mb-eye").click();
  await wait(400);
  ok(await card(id.D).isVisible(), "6. restoring it from the bar brings the card back");
  ok((await storedNote(id.D)).state === "open", "6. restored state saved");
  await S(".mb-close:not(.mb-gear)").click();
  await wait(250);
}

// ---------------------------------------------------------------- 7. delete + undo
{
  await card(id.D).locator('[data-act="del"]').click();
  await wait(200);
  ok((await card(id.D).count()) === 0, "7. ✕ removes the note");
  ok(await S(".toast-act").isVisible(), "7. a toast offers Undo");
  await S(".toast-act").click();
  await wait(400);
  ok((await card(id.D).count()) === 1 && (await card(id.D).isVisible()), "7. Undo brings it back");
  await wait(200);
  ok(!!(await storedNote(id.D)), "7. undone note is still saved");
  await card(id.D).locator('[data-act="del"]').click();
  await wait(700);
  ok(!(await storedNote(id.D)), "7. delete without undo removes it from storage");
  ok((await stored()).notes.length === 3, "7. three notes left in storage");
}

// ---------------------------------------------------------------- 8. reload
// Arrange: A free + recoloured + sized, B pinned + folded, C docked + minimized.
{
  await scrollTo(0);
  await L.moment.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await wait(200);
  const t = await box(card(id.A).locator(".title"));
  await dragFrom(t.x + 20, t.y + t.height / 2, -820, 220);
  const g = await box(card(id.A).locator(".grip"));
  await dragFrom(g.x + 5, g.y + 5, 40, 30);
  await card(id.A).locator(".dot").click();
  await wait(150);
  await S('.palette .sw[data-c="#2f7d6d"]').click();
  await wait(200);
  await L.bc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  await card(id.B).locator('[data-act="pin"]').click();
  await wait(200);
  await card(id.B).locator(".title").click();
  await wait(200);
  await L.tip.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  await card(id.C).locator('[data-act="min"]').click();
  await wait(100);
  await scrollTo(0);
  await wait(300);
  const snapBoxes = {};
  for (const k of ["A", "B"]) snapBoxes[k] = await box(card(id[k]));
  // a change right before reloading (within the 250ms autosave delay)
  await card(id.A).locator(".dot").click();
  await wait(100);
  await S('.palette .sw[data-c="#5b5bd6"]').click();
  await page.reload(); // no wait: pagehide must save it
  await page.waitForSelector(".font-claude-response .katex-display");
  await wait(1500);
  const s = await stored();
  const by = Object.fromEntries(s.notes.map((n) => [n.id, n]));
  ok(by[id.A] && by[id.A].color === "#5b5bd6", "8. a change made just before reloading is saved (pagehide)", by[id.A] && by[id.A].color);
  ok(by[id.A].mode === "free" && by[id.A].w && by[id.A].h, "8. free mode + size restored in storage");
  ok(by[id.B].mode === "pin" && by[id.B].state === "folded", "8. pinned + folded restored in storage");
  ok(by[id.C].state === "min" && by[id.C].mode === "dock", "8. minimized restored in storage");
  await scrollTo(0);
  await wait(300);
  const A = await box(card(id.A));
  const B = await box(card(id.B));
  ok(Math.abs(A.x - snapBoxes.A.x) <= 2 && Math.abs(A.y - snapBoxes.A.y) <= 2 && Math.abs(A.width - snapBoxes.A.width) <= 2 && Math.abs(A.height - snapBoxes.A.height) <= 2, "8. free note: same place and size after reload", `${JSON.stringify(snapBoxes.A)} vs ${JSON.stringify(A)}`);
  ok(Math.abs(B.x - snapBoxes.B.x) <= 2 && Math.abs(B.y - snapBoxes.B.y) <= 2, "8. pinned note: same screen position after reload");
  ok((await card(id.A).evaluate((c) => c.style.getPropertyValue("--accent"))) === "#5b5bd6", "8. colour restored on the card");
  ok(await card(id.B).evaluate((c) => c.classList.contains("pinned") && c.classList.contains("folded")), "8. pinned + folded classes restored");
  ok(await card(id.C).isHidden(), "8. minimized note stays hidden");
  ok(await card(id.A).evaluate((c) => c.classList.contains("free") && c.classList.contains("sized")), "8. free + sized classes restored");
}

// ---------------------------------------------------------------- 9. notes bar
{
  ok(/3\s*notes/.test(await S(".mb-pill").innerText()), "9. pill counts the notes", await S(".mb-pill").innerText());
  await S(".mb-pill").click();
  await wait(400);
  ok((await S(".mb-item").count()) === 3, "9. tray lists 3 notes");
  await S(`.mb-item[data-id="${id.C}"] .mb-main`).click();
  await wait(150);
  ok(await card(id.C).evaluate((c) => c.classList.contains("flash")), "9. clicking an item flashes the note");
  ok((await S(".line-flash.on").count()) === 1, "9. ...and its line");
  await wait(900);
  const tb = await box(L.tip);
  ok(tb.y > 100 && tb.y < 840, "9. clicking an item scrolls its line into view", `line y=${tb.y}`);
  ok(await card(id.C).isVisible(), "9. jumping to a minimized note opens it");
  {
    // is the note we jumped to visible, or under the open tray?
    const cb = await box(card(id.C));
    const tr = await box(S(".mb-tray"));
    ok(cb.y + 40 < tr.y || cb.x + cb.width < tr.x, "9. the header of the note you jump to isn't under the open tray", `card top ${cb.y} tray top ${tr.y}`);
    if (overlap(cb, tr)) info(`WARN 9. the open tray covers the bottom ${Math.round(cb.y + cb.height - tr.y)}px of the note you jumped to`);
  }
  await shot("flow-tray");
  // Tidy
  await S(".mb-tool", { hasText: "Put all back" }).click();
  await wait(500);
  const s = await stored();
  const newest = s.notes.reduce((a, b) => ((b.createdAt || 0) >= (a.createdAt || 0) ? b : a));
  ok(s.notes.every((n) => n.mode === "dock"), "9. Tidy docks every note");
  ok(s.notes.every((n) => (n.id === newest.id ? n.state === "open" : n.state === "folded")), "9. Tidy folds all but the newest", s.notes.map((n) => `${n.id}:${n.state}`).join(" "));
  await checkDocked("9 (after Tidy)");
  await S(".toast-act").click();
  await wait(500);
  const u = Object.fromEntries((await stored()).notes.map((n) => [n.id, n]));
  ok(u[id.A].mode === "free" && u[id.B].mode === "pin" && u[id.B].state === "folded", "9. Undo restores the layout before Tidy");
  // Fold all / Hide all / Show all
  await S(".mb-pill").click();
  await wait(300);
  if (!(await S(".mb-tray").isVisible())) await S(".mb-pill").click();
  await S(".mb-tool", { hasText: "Fold all" }).click();
  await wait(300);
  ok((await stored()).notes.every((n) => n.state !== "open"), "9. Fold all folds every open note");
  await S(".mb-tool", { hasText: "Hide all" }).click();
  await wait(300);
  ok((await visibleCards()).length === 0 && (await stored()).notes.every((n) => n.state === "min"), "9. Hide all hides every card");
  await S(".mb-tool", { hasText: "Show all" }).click();
  await wait(300);
  ok((await stored()).notes.every((n) => n.state === "folded"), "9. Show all brings them back (folded)");
  // Copy all
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await S(".mb-tool", { hasText: "Copy all" }).click();
  await wait(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok(clip.startsWith("# Margin notes") && [Q.A, Q.B, Q.C].every((q) => clip.includes(q)), "9. Copy all puts every note on the clipboard as Markdown", clip.slice(0, 60).replace(/\n/g, "⏎"));
  ok(/Copied/.test(await S(".mb-tool", { hasText: "Copied" }).innerText().catch(() => "")), "9. Copy all button confirms");
  await page.keyboard.press("Escape");
  await wait(300);
}

// ---------------------------------------------------------------- adversarial checks
{
  // a) keys typed into a note's follow-up box don't reach the page
  await page.evaluate(() => {
    window.__keys = 0;
    window.__paste = 0;
    document.addEventListener("keydown", () => window.__keys++);
    document.addEventListener("keypress", () => window.__keys++);
    document.addEventListener("paste", () => window.__paste++);
  });
  await S(".mb-pill").click();
  await wait(200);
  await S(`.mb-item[data-id="${id.C}"] .mb-main`).click();
  await wait(800);
  await page.keyboard.press("Escape");
  const input = card(id.C).locator(".foot input");
  await input.click();
  await page.keyboard.type("abc /?k");
  await page.evaluate(() => navigator.clipboard.writeText("pasted"));
  await page.keyboard.press("Control+V");
  ok((await page.evaluate(() => window.__keys)) === 0, "adv. typing in the follow-up box doesn't reach the page's key handlers");
  ok((await page.evaluate(() => window.__paste)) === 0, "adv. pasting into the follow-up box doesn't reach the page's paste handlers");
  ok((await page.evaluate(() => document.querySelector(".ProseMirror").textContent)) === "", "adv. nothing typed into the site's own chat box");
  await input.fill("");

  // b) long question: header stays compact
  const long = "Could you please explain in a lot more detail, step by step and with intuition, why exactly the tip deflection grows with the cube of the length and not the square, because I keep forgetting it before every exam and it really bothers me?";
  id.L = await ask(pLine("Practice line 3:"), long);
  const hh = (await box(card(id.L).locator(".head"))).height;
  ok(hh < 60, "adv. a very long question keeps the header to two lines", `head ${hh}px`);
  const titleClip = await card(id.L).locator(".title").evaluate((t) => t.scrollHeight > t.clientHeight + 2);
  ok(titleClip, "adv. ...the rest is clipped (ellipsis)");

  // c) palette near the bottom edge of the screen stays on screen
  await pLine("Practice line 3:").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  // (hide the site's chat box so the chat scrolls all the way to the bottom of the window)
  await page.evaluate(() => (document.querySelector(".composer").style.display = "none"));
  await wait(200);
  await card(id.L).locator('[data-act="pin"]').click();
  await wait(300);
  const t = await box(card(id.L).locator(".title"));
  await dragFrom(t.x + 20, t.y + t.height / 2, 0, 940 - 25 - t.y, 12);
  const db = await box(card(id.L).locator(".dot"));
  await card(id.L).locator(".dot").click();
  await wait(200);
  const pb = await box(S(".palette"));
  ok(pb && pb.y + pb.height <= 940 && pb.y >= 0, "adv. palette opened near the bottom edge stays on screen", pb && `dot at y=${db.y}, palette ${pb.y}..${pb.y + pb.height}`);
  await scrollBy(30);
  ok((await S(".palette").count()) === 1, "adv. a pinned note's palette stays open while the page scrolls under it (the note didn't move)");
  await page.keyboard.press("Escape");
  await wait(150);
  await page.keyboard.press("Escape");
  await page.evaluate(() => (document.querySelector(".composer").style.display = ""));
  await card(id.L).locator('[data-act="dock"]').click();
  await wait(300);

  // d) a note whose line no longer exists: hidden on the page, listed in the bar, no errors
  {
    const s = await stored();
    s.notes.push({ id: "ghost1", msgIndex: 0, lineText: "This line was edited away and no longer exists.", quote: "This line was edited away", color: "#6b7280", turns: [{ q: "Ghost question?", a: "Ghost answer." }], state: "open", mode: "dock", createdAt: 1 });
    await putStore(KEY, s);
    await page.reload();
    await page.waitForSelector(".font-claude-response .katex-display");
    await wait(1200);
    ok((await card("ghost1").count()) === 1 && (await card("ghost1").isHidden()), "adv. a note whose line is gone isn't drawn on the page");
    await S(".mb-pill").click();
    await wait(300);
    ok((await S('.mb-item[data-id="ghost1"]').count()) === 1, "adv. ...but is still listed in the bar");
    await S('.mb-item[data-id="ghost1"] .mb-main').click();
    await wait(300);
    ok(/isn't on the page/.test(await S(".toast").innerText().catch(() => "")), "adv. jumping to it explains the line isn't on the page");
    await page.keyboard.press("Escape");
    const s2 = await stored();
    s2.notes = s2.notes.filter((n) => n.id !== "ghost1");
    await putStore(KEY, s2);
    await page.reload();
    await page.waitForSelector(".font-claude-response .katex-display");
    await wait(1200);
  }

  // e) switch chats (client-side) and back: notes swap, nothing duplicates
  const countBefore = await S(".card:not(.composer)").count();
  await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV2);
  await wait(1100);
  ok((await S(".card:not(.composer)").count()) === 0, "adv. another chat shows none of this chat's notes");
  ok(/double-click/.test(await S(".mb-pill").innerText()), "adv. the bar empties for the other chat");
  await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV);
  await wait(1100);
  ok((await S(".card:not(.composer)").count()) === countBefore, "adv. coming back restores the notes, no duplicates");

  // f) delete, switch chats, then Undo: the note must not land in the other chat
  await pLine("Practice line 3:").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  await card(id.L).locator('[data-act="del"]').click();
  await wait(100);
  await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV2);
  await wait(1000);
  if (await S(".toast-act").isVisible().catch(() => false)) await S(".toast-act").click();
  await wait(600);
  const other = await stored(KEY2);
  ok(!other || !other.notes.some((n) => n.id === id.L), "adv. Undo after switching chats doesn't move the note into the other chat");
  await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV);
  await wait(1100);
  await sw.evaluate((k) => chrome.storage.local.remove(k), KEY2);

  // g) switch chats while an answer is still arriving: the answer is kept
  await pLine("Practice line 5:").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(200);
  {
    const b = await box(pLine("Practice line 5:"));
    await page.mouse.move(b.x + 100, b.y + b.height / 2);
    await page.mouse.dblclick(b.x + 100, b.y + b.height / 2);
    await S(".compose textarea").waitFor();
    await page.keyboard.type("SLOWQ what is this?");
    await page.keyboard.press("Enter");
    await wait(400);
    const slowId = await idOf("SLOWQ");
    await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV2);
    await wait(3500);
    await page.evaluate((c) => history.pushState(null, "", `/chat/${c}`), CONV);
    await wait(1200);
    const n = await storedNote(slowId);
    ok(n && n.turns[0].a && /slow answer arrived/.test(n.turns[0].a), "adv. an answer that arrives after you switch chats is still saved", n && JSON.stringify(n.turns[0].a));
    const txt = await card(slowId).innerText().catch(() => "");
    ok(!/interrupted/.test(txt), "adv. ...and the note doesn't say it was interrupted");
    if (slowId) {
      await card(slowId).locator('[data-act="del"]').click().catch(() => {});
      await wait(400);
    }
  }
  const o2 = await stored(KEY2);
  ok(!o2 || !o2.notes.length, "adv. the other chat got no notes from this one");

  // h) a tab in the background: its own saves must not rebuild every note (and lose
  //    a half-typed question), while changes from another tab are still picked up
  {
    await L.moment.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await wait(200);
    const b = await box(L.bc);
    await page.mouse.dblclick(b.x + b.width - 80, b.y + b.height / 2); // (right end: a pinned note covers the left)
    await S(".compose textarea").waitFor();
    await page.keyboard.type("half-typed question");
    await card(id.A).evaluate((c) => (c.dataset.marker = "orig"));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const other = await ctx.newPage();
    await other.goto("about:blank");
    await other.bringToFront();
    await wait(300);
    info(`background tab: document.hasFocus() = ${await page.evaluate(() => document.hasFocus())}`);
    // a change made in this tab while it's in the background (e.g. an answer finishing)
    await page.evaluate((cid) => document.querySelector("margin-notes").shadowRoot.querySelector(`.card[data-id="${cid}"] [data-act="expand"]`).click(), id.A);
    await wait(1200);
    ok((await card(id.A).evaluate((c) => c.dataset.marker)) === "orig", "adv. a background tab's own save doesn't rebuild its notes");
    ok((await S(".compose textarea").count()) === 1 && (await S(".compose textarea").inputValue()) === "half-typed question", "adv. ...and a half-typed question survives it");
    // a change from another tab of the same chat
    const s = await stored();
    s.notes.find((n) => n.id === id.C).color = "#c2413b";
    await putStore(KEY, s);
    await wait(1200);
    ok((await card(id.C).evaluate((c) => c.style.getPropertyValue("--accent"))) === "#c2413b", "adv. a change made in another tab is picked up by a background tab");
    await other.close();
    await page.bringToFront();
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await cdp.detach();
    await page.keyboard.press("Escape");
    await wait(200);
  }
}

// ---------------------------------------------------------------- 10. narrow viewport
{
  // all three notes docked and open
  await S(".mb-pill").click().catch(() => {});
  await wait(200);
  const s = await stored();
  for (const n of s.notes) Object.assign(n, { mode: "dock", state: "open", w: null, h: null, expanded: false });
  await putStore(KEY, s);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.reload();
  await page.waitForSelector(".font-claude-response .katex-display");
  await wait(1500);
  const res = [];
  for (const k of ["A", "B", "C"]) {
    const loc = k === "A" ? L.moment : k === "B" ? L.bc : L.tip;
    await loc.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await wait(300);
    const r = await page.evaluate((cid) => {
      const c = document.querySelector("margin-notes").shadowRoot.querySelector(`.card[data-id="${cid}"]`);
      const cb = c.getBoundingClientRect();
      const ans = document.querySelector(".font-claude-response");
      const sp = [...document.querySelectorAll("[data-margin-spacer]")].find((s) => {
        const b = s.getBoundingClientRect();
        return cb.top >= b.top - 1 && cb.bottom <= b.bottom + 1;
      });
      if (!sp) return { spacer: false, display: getComputedStyle(c).display, cb: cb.toJSON() };
      const sb = sp.getBoundingClientRect();
      // the next text after the spacer
      let next = sp.nextElementSibling || sp.parentElement.nextElementSibling;
      while (next && next.hasAttribute && next.hasAttribute("data-margin-spacer")) next = next.nextElementSibling;
      const nb = next ? next.getBoundingClientRect() : null;
      const prev = sp.previousElementSibling ? sp.previousElementSibling.getBoundingClientRect() : sp.parentElement.getBoundingClientRect();
      const ab = ans.getBoundingClientRect();
      return { spacer: true, inside: cb.left >= ab.left - 1 && cb.right <= ab.right + 1, below: cb.top >= prev.bottom - 1, clear: !nb || cb.bottom <= nb.top + 1, sb: sb.toJSON(), cb: cb.toJSON(), nb: nb && nb.toJSON() };
    }, id[k]);
    res.push([k, r]);
  }
  ok((await page.evaluate(() => document.querySelectorAll("[data-margin-spacer]").length)) >= 3, "10. narrow: spacers are inserted into the page");
  ok(res.every(([, r]) => r.spacer), "10. narrow: every open docked note sits in a spacer under its line", JSON.stringify(res.filter(([, r]) => !r.spacer)));
  ok(res.every(([, r]) => r.below && r.clear), "10. narrow: notes sit under their line and don't cover the text below", JSON.stringify(res.filter(([, r]) => !(r.below && r.clear))));
  ok(res.every(([, r]) => r.inside), "10. narrow: notes stay inside the answer column");
  await L.moment.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await wait(300);
  await shot("narrow-inline");
  // resizing a docked note in the narrow layout: the width follows the mouse
  {
    const g = await box(card(id.A).locator(".grip"));
    const w0 = (await box(card(id.A))).width;
    await page.mouse.move(g.x + 5, g.y + 5);
    await page.mouse.down();
    await page.mouse.move(g.x - 75, g.y + 45, { steps: 8 });
    await wait(100);
    const wMid = (await box(card(id.A))).width;
    await page.mouse.up();
    await wait(400);
    const wEnd = (await box(card(id.A))).width;
    ok(Math.abs(wMid - (w0 - 80)) <= 3, "10. narrow: resizing follows the mouse while dragging", `${w0} -> ${wMid}`);
    ok(Math.abs(wEnd - wMid) <= 3, "10. narrow: the new width sticks after letting go", `${wMid} -> ${wEnd}`);
  }
  // folded notes keep their title bar under their line
  await card(id.A).locator(".title").click();
  await wait(300);
  ok((await card(id.A).isVisible()) && (await card(id.A).evaluate((c) => c.classList.contains("folded") && c.offsetHeight < 60)), "10. narrow: a folded note stays as a title bar under its line");
  await page.setViewportSize({ width: 1680, height: 940 });
  await wait(500);
}

// ---------------------------------------------------------------- 12. screenshots of a composed scene, light and dark
async function scene(arranged) {
  const s = await stored();
  const lines = { A: s.notes.find((n) => n.id === id.A), B: s.notes.find((n) => n.id === id.B), C: s.notes.find((n) => n.id === id.C) };
  s.notes = s.notes.filter((n) => n.id !== "extra1");
  Object.assign(lines.A, { mode: "dock", state: "open", w: null, h: null, expanded: false, color: "#c96442" });
  Object.assign(lines.B, { mode: "dock", state: "open", w: null, h: null, expanded: false, color: "#2f7d6d" });
  Object.assign(lines.C, { mode: "dock", state: "open", w: null, h: null, expanded: false, color: "#5b5bd6" });
  if (arranged) {
    Object.assign(lines.B, { mode: "free", off: { dx: -330, dy: 30 }, w: 300 });
    Object.assign(lines.C, { mode: "pin", scr: { x: 250, y: 150 }, w: 330 });
  }
  s.notes.push({ id: "extra1", msgIndex: 0, lineText: lines.A.lineText, quote: lines.A.quote, color: "#b5832a", turns: [{ q: "And what is EI physically?", a: "$E$ is how stiff the **material** is; $I$ is how well the **shape** resists bending." }], state: "folded", mode: "dock", createdAt: Date.now() - 5 });
  await putStore(KEY, s);
  await page.reload();
  await page.waitForSelector(".font-claude-response .katex-display");
  await wait(1200);
  await scrollTo(arranged ? 0 : 180);
  await wait(500);
}
for (const dark of [false, true]) {
  const th = dark ? "dark" : "light";
  await scene(false);
  await setDark(dark);
  await wait(400);
  await shot(`${th}-docked`);
  await scene(true);
  await setDark(dark);
  await wait(400);
  await shot(`${th}-free-pinned`);
  await card(id.A).locator(".dot").click();
  await wait(300);
  await shot(`${th}-palette`);
  await page.keyboard.press("Escape");
  await S(".mb-pill").click();
  await wait(500);
  await shot(`${th}-tray`);
  await page.keyboard.press("Escape");
  await wait(200);
}
await setDark(false);

// ---------------------------------------------------------------- 11. performance with 60 notes
async function measure(label) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  const m0 = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const times = await page.evaluate(
    () =>
      new Promise((res) => {
        const sc = document.querySelector(".scroll");
        sc.scrollTop = 0;
        const out = [];
        let dir = 1;
        let last = 0;
        let start = 0;
        const f = (t) => {
          if (!start) start = last = t;
          else out.push(t - last);
          last = t;
          sc.scrollTop += 14 * dir;
          if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) dir = -1;
          else if (sc.scrollTop <= 0) dir = 1;
          if (t - start < 2200) requestAnimationFrame(f);
          else res(out);
        };
        requestAnimationFrame(f);
      })
  );
  const m1 = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  await cdp.detach();
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const worst = Math.max(...times);
  const p95 = [...times].sort((a, b) => a - b)[Math.floor(times.length * 0.95)];
  const d = (k) => ((m1[k] - m0[k]) * 1000).toFixed(0);
  info(`${label}: ${times.length} frames, avg ${avg.toFixed(1)}ms, p95 ${p95.toFixed(1)}ms, worst ${worst.toFixed(1)}ms; script ${d("ScriptDuration")}ms, layout ${d("LayoutDuration")}ms (${m1.LayoutCount - m0.LayoutCount} layouts), style ${d("RecalcStyleDuration")}ms`);
  return { avg, worst };
}
{
  await scrollTo(0);
  const base = await measure("scroll, 4 notes, 1680x940");
  const notes = EXTRA.slice(0, 60).map((t, i) => {
    const mode = i % 12 === 5 ? "free" : i % 20 === 7 ? "pin" : "dock";
    return {
      id: `perf${i}`,
      msgIndex: 0,
      lineText: t,
      quote: t,
      color: ["#c96442", "#2f7d6d", "#5b5bd6", "#b5832a", "#b8487a", "#3b7bbf"][i % 6],
      turns: [{ q: `Question ${i + 1} about this beam?`, a: `Answer ${i + 1}: the deflection is $PL^3/3EI$, so with ${(i + 1) * 10} N it is **${i + 1}** times the unit case.` }],
      lastUuid: null,
      state: i % 9 === 4 ? "min" : i % 3 === 0 ? "folded" : "open",
      mode,
      ...(mode === "free" ? { off: { dx: -360, dy: 0 }, w: 300 } : {}),
      ...(mode === "pin" ? { scr: { x: 40 + (i % 3) * 40, y: 120 + (i % 4) * 90 }, w: 260 } : {}),
      createdAt: 1000 + i,
    };
  });
  await putStore(KEY, { sideConvId: null, notes });
  await page.reload();
  await page.waitForSelector(".font-claude-response .katex-display");
  await wait(2000);
  ok((await S(".card:not(.composer)").count()) === 60, "11. 60 injected notes are loaded");
  ok(/60\s*notes/.test(await S(".mb-pill").innerText()), "11. pill says 60 notes");
  const wide = await measure("scroll, 60 notes, 1680x940");
  ok(wide.avg <= 25, `11. average frame while scrolling 60 notes (wide) <= 25ms`, `avg ${wide.avg.toFixed(1)}ms, worst ${wide.worst.toFixed(1)}ms, baseline avg ${base.avg.toFixed(1)}ms`);
  await checkDocked("11 (60 notes)");
  await page.setViewportSize({ width: 1100, height: 800 });
  await wait(800);
  const narrow = await measure("scroll, 60 notes, 1100x800 (inline)");
  ok(narrow.avg <= 25, `11. average frame while scrolling 60 notes (narrow/inline) <= 25ms`, `avg ${narrow.avg.toFixed(1)}ms, worst ${narrow.worst.toFixed(1)}ms`);
  await page.setViewportSize({ width: 1680, height: 940 });
  await wait(500);
  await pLine("Practice line 20:").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await wait(600);
  await shot("60-notes");
  ok(errors.length === 0, "11. no page errors during the whole run", errors.slice(0, 3).join(" | "));
}

await ctx.close();
console.log(`screenshots in ${out} (canvas-*.png)`);
console.log(failures ? `${failures} check(s) FAILED` : "all checks passed");
