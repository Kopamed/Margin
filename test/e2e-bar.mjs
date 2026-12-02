// Isolated test for the notes bar (src/notes-bar.js). No extension, no network:
// opens test/bar-harness.html over file:// and drives the bar with fake notes.
// Run: node test/e2e-bar.mjs   (screenshots land in test/out/)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
const url = pathToFileURL(path.join(here, "bar-harness.html")).href;

const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  if (!cond) process.exitCode = 1;
};

const C = ["#c96442", "#2f7d6d", "#5b5bd6", "#b5832a", "#b8487a", "#3b7bbf"];
const SAMPLE = [
  { id: "n1", color: C[0], title: "Where does the minus sign come from?", quote: "$M(x) = -P(L - x)$" },
  { id: "n2", color: C[1], title: "Why are both constants zero?", quote: "At the wall: $v(0) = 0$ and $v'(0) = 0$, so $C_1 = C_2 = 0$", pinned: true },
  { id: "n3", color: C[2], title: "Can you explain this more simply, like I'm reviewing for the exam tomorrow morning?", quote: "$EI\\,v''(x) = M(x)$", focused: true },
  { id: "n4", color: C[0], title: "What is EI physically?", quote: "where $E$ is Young's modulus and $I$ the second moment of area" },
  { id: "n5", color: C[3], title: "Why does doubling L make it 8× bigger?", quote: "$\\delta_{max} = \\frac{PL^3}{3EI}$", busy: true },
  { id: "n6", color: C[4], title: "Is this the same as the slope?", quote: "Integrate once: $EI\\,v'(x) = -P(Lx - \\tfrac{x^2}{2}) + C_1$", hidden: true },
  { id: "n7", color: C[1], title: "Units check?", quote: "So the tip deflection is $PL^3/3EI$ downward.", error: "Claude didn't answer. Try again." },
  { id: "n8", color: C[2], title: "Where did the 1/2 come from?", quote: "$\\int x\\,dx = \\frac{x^2}{2}$" },
];
const sample = () => SAMPLE.map((n) => ({ busy: false, error: null, pinned: false, hidden: false, focused: false, ...n }));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  window.copied = null;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => void (window.copied = t) } });
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);

// Playwright CSS locators pierce the open shadow root.
const pill = page.locator(".mb-pill");
const tray = page.locator(".mb-tray");
const items = page.locator(".mb-item:not([hidden])");
const calls = () => page.evaluate(() => window.calls.splice(0));
const setNotes = (list) => page.evaluate((l) => window.setNotes(l), list);
const isOpen = () => page.evaluate(() => window.bar.isOpen());

// ---- empty state ----
ok((await pill.innerText()).includes("double-click a line to ask"), "empty: pill invites a double-click");
await pill.click();
ok(await tray.isVisible(), "empty: tray opens on click");
ok(await page.locator(".mb-empty").isVisible(), "empty: empty state shown");
ok((await page.locator(".mb-empty").innerText()).includes("Double-click any line of an answer to ask about just that line."), "empty: empty state text");
ok(await page.locator(".mb-tool").first().isDisabled(), "empty: tools disabled with no notes");
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
ok(!(await isOpen()) && !(await tray.isVisible()), "Esc closes the tray (focus inside the bar)");

// ---- counts ----
await setNotes(sample().slice(0, 1));
ok(/Margin\s*·\s*1 note\b/.test(await pill.innerText()), "pill: '1 note' singular");
await setNotes(sample());
ok(/Margin\s*·\s*8 notes/.test(await pill.innerText()), "pill: '8 notes'");
ok((await pill.innerText()).includes("▴"), "pill: has the ▴ caret");
ok(await page.locator(".mb-bar.mb-busy").count() === 1, "pill: busy pulse while a note is thinking");

// ---- open / close ----
await pill.click();
await page.waitForTimeout(250);
ok(await tray.isVisible(), "tray opens on pill click");
ok((await pill.getAttribute("aria-expanded")) === "true", "pill aria-expanded=true when open");
await page.locator(".mb-close:not(.mb-gear)").click();
await page.waitForTimeout(250);
ok(!(await tray.isVisible()), "close (▾) button closes");
await pill.click();
await pill.click();
await page.waitForTimeout(250);
ok(!(await isOpen()), "pill click toggles closed again");
await pill.click();
await page.mouse.click(300, 300);
await page.waitForTimeout(250);
ok(!(await isOpen()), "click on the page outside closes the tray");
await page.evaluate(() => window.bar.open());
await page.evaluate(() => document.body.focus());
await page.keyboard.press("Escape");
ok(!(await isOpen()), "Esc closes the tray (focus on the page)");
await page.evaluate(() => window.bar.open());
ok(await isOpen(), "bar.open() opens");

// ---- list ----
const titles = await page.locator(".mb-item .mb-q").allInnerTexts();
ok(JSON.stringify(titles) === JSON.stringify(SAMPLE.map((n) => n.title)), "list: reading order and titles");
const q5 = await page.locator('.mb-item[data-id="n5"] .mb-quote').innerText();
ok(!q5.includes("$") && q5.includes("PL³") && !q5.includes("\\frac"), `list: math quote shown as plain text (${q5})`);
const qStyle = await page.locator('.mb-item[data-id="n3"] .mb-q').evaluate((e) => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth]);
ok(qStyle[0] === "ellipsis" && qStyle[1], "list: long title truncated with ellipsis");
ok(await page.locator('.mb-item[data-id="n3"]').evaluate((e) => e.classList.contains("mb-focused")), "list: focused note highlighted");
ok(await page.locator(".mb-count").innerText() === "· 8", "header: count");

// ---- indicators ----
ok((await page.locator('.mb-item[data-id="n5"] .mb-status').innerText()).includes("thinking…"), "status: busy shows thinking…");
ok((await page.locator('.mb-item[data-id="n7"] .mb-st-err').innerText()) === "!", "status: error shows !");
ok((await page.locator('.mb-item[data-id="n7"] .mb-st-err').getAttribute("title")).includes("didn't answer"), "status: error message in tooltip");
ok((await page.locator('.mb-item[data-id="n2"] .mb-status').innerText()).includes("📌"), "status: pinned shows 📌");
ok((await page.locator('.mb-item[data-id="n6"] .mb-status').innerText()).includes("hidden"), "status: hidden shows 'hidden'");
ok((await page.locator('.mb-item[data-id="n1"] .mb-status').innerText()) === "", "status: plain note has no status");

// ---- colour filter ----
const dots = page.locator(".mb-fdot");
ok((await dots.count()) === 5, "filter: one dot per colour used (5)");
await page.locator(`.mb-fdot[data-color="${C[0]}"]`).click();
ok(JSON.stringify(await items.evaluateAll((els) => els.map((e) => e.dataset.id))) === '["n1","n4"]', "filter: only that colour's notes shown");
await page.locator(`.mb-fdot[data-color="${C[1]}"]`).click();
ok(JSON.stringify(await items.evaluateAll((els) => els.map((e) => e.dataset.id))) === '["n2","n7"]', "filter: switching colour");
await page.locator(`.mb-fdot[data-color="${C[1]}"]`).click();
ok((await items.count()) === 8, "filter: click again clears it");

// ---- actions ----
await calls();
await page.locator('.mb-item[data-id="n4"] .mb-main').click();
let c = await calls();
ok(JSON.stringify(c) === '[["jump","n4"]]', "jump fires with the clicked id");
ok(await page.locator('.mb-item[data-id="n4"]').evaluate((e) => e.classList.contains("mb-focused")), "focus highlight follows the host's focused note");
ok(await isOpen(), "tray stays open after a jump on a wide screen");
await page.locator('.mb-item[data-id="n2"]').hover();
await page.waitForTimeout(200);
ok((await page.locator('.mb-item[data-id="n2"] .mb-acts').evaluate((e) => getComputedStyle(e).opacity)) === "1", "hover reveals the row actions");
await page.locator('.mb-item[data-id="n2"] .mb-eye').click();
c = await calls();
ok(JSON.stringify(c) === '[["toggleHidden","n2"]]', "toggleHidden fires with the id");
ok((await page.locator('.mb-item[data-id="n2"] .mb-status').innerText()).includes("hidden"), "hidden status appears after toggle");
ok((await page.locator('.mb-item[data-id="n2"] .mb-eye').getAttribute("title")) === "Show note", "eye button flips to 'Show note'");
await page.locator('.mb-item[data-id="n8"]').hover();
await page.locator('.mb-item[data-id="n8"] .mb-del').click();
c = await calls();
ok(c.length === 0 && (await page.locator('.mb-item[data-id="n8"] .mb-del').innerText()) === "Delete", "delete asks for a second click");
await page.locator('.mb-item[data-id="n8"] .mb-del').click();
c = await calls();
ok(JSON.stringify(c) === '[["remove","n8"]]', "remove fires with the id on confirm");
ok((await page.locator('.mb-item[data-id="n8"]').count()) === 0 && /7 notes/.test(await pill.innerText()), "removed note leaves the list and the count");
await page.locator(".mb-tool", { hasText: "Put all back" }).click();
await page.locator(".mb-tool", { hasText: "Fold all" }).click();
await page.locator(".mb-tool", { hasText: "Hide all" }).click();
ok((await page.locator(".mb-tool", { hasText: /all$/ }).nth(1).innerText()) === "Show all", "Hide all flips to Show all");
await page.locator(".mb-tool", { hasText: "Show all" }).click();
c = await calls();
ok(JSON.stringify(c) === '[["tidy"],["foldAll"],["setAllHidden",true],["setAllHidden",false]]', "tidy / foldAll / setAllHidden(true,false) fire");
await page.evaluate(() => window.bar.setAllHidden(true));
ok((await page.locator(".mb-tool").nth(2).innerText()) === "Show all", "bar.setAllHidden(true) reflected in button");
await page.evaluate(() => window.bar.setAllHidden(false));
await page.locator(".mb-tool", { hasText: "Copy all" }).click();
await page.waitForTimeout(50);
c = await calls();
const copied = await page.evaluate(() => window.copied);
ok(JSON.stringify(c) === '[["exportMarkdown"]]' && copied && copied.includes("**Q:** Where does the minus sign come from?"), "Copy all copies exportMarkdown() to the clipboard");
ok((await page.locator(".mb-tool").nth(3).innerText()).includes("Copied"), "Copy all confirms with 'Copied ✓'");
// Clipboard API blocked: quiet fallback, no exception.
await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"))));
await page.waitForTimeout(1700);
await page.locator(".mb-tool", { hasText: "Copy all" }).click();
await page.waitForTimeout(50);
ok(errors.length === 0, "clipboard fallback throws nothing");
await calls();

// ---- keyboard ----
await page.locator('.mb-item[data-id="n1"] .mb-main').focus();
await page.keyboard.press("ArrowDown");
await page.keyboard.press("Enter");
c = await calls();
ok(JSON.stringify(c) === '[["jump","n2"]]', "keyboard: ArrowDown + Enter jumps to the next note");

// ---- notice + badge ----
await page.evaluate(() => window.bar.setNotice({ text: "Update available", badge: "update", action: { label: "v0.9.0", run: () => window.calls.push(["notice"]) } }));
ok(await page.locator(".mb-notice").isVisible(), "notice shows in the tray");
ok((await page.locator(".mb-notice").innerText()).includes("Update available"), "notice text");
ok(await page.locator(".mb-badge").isVisible() && (await page.locator(".mb-badge").innerText()) === "update", "notice badge on the pill");
await page.locator(".mb-notice-act").click();
ok(JSON.stringify(await calls()) === '[["notice"]]', "notice action runs");
await page.evaluate(() => window.bar.setNotice(null));
ok(!(await page.locator(".mb-notice").isVisible()) && !(await page.locator(".mb-badge").isVisible()), "setNotice(null) clears notice and badge");

// ---- screenshots: light ----
await page.waitForTimeout(1700); // let "Copied ✓" settle back to "Copy all"
await page.evaluate(() => window.bar.close());
await setNotes(sample());
await page.evaluate(() => window.bar.setNotice({ text: "Margin v0.9.0 is out.", badge: "update", action: { label: "Update", run() {} } }));
await page.evaluate(() => window.bar.open());
await page.waitForTimeout(300);
await page.locator('.mb-item[data-id="n4"]').hover();
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(out, "bar-light.png") });
await page.evaluate(() => window.bar.setNotice(null));
await page.mouse.move(10, 10);

// ---- dark ----
await page.evaluate(() => window.setDark(true));
const darkBg = await tray.evaluate((e) => getComputedStyle(e).backgroundColor);
ok(darkBg === "rgba(42, 41, 39, 0.95)", `dark: tray uses the dark glass colour (${darkBg})`);
await page.locator('.mb-item[data-id="n2"]').hover();
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(out, "bar-dark.png") });
await page.evaluate(() => window.setDark(false));
ok((await tray.evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgba(255, 254, 251, 0.94)", "light: tray uses the light glass colour");

// ---- 200 notes: cheap updates, list scrolls ----
const many = Array.from({ length: 200 }, (_, i) => ({
  id: `m${i}`, color: C[i % C.length], title: `Question number ${i + 1} about this line?`, quote: `Line ${i + 1}: $x_{${i}} = ${i}$`,
  busy: false, error: null, pinned: i % 17 === 0, hidden: i % 23 === 0, focused: i === 150,
}));
await setNotes(many);
ok((await page.locator(".mb-item").count()) === 200, "200 notes listed");
const perf = await page.evaluate(() => {
  const first = window.shadowRootEl.querySelector(".mb-item");
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) window.bar.update();
  const per = (performance.now() - t0) / 100;
  return { per, same: window.shadowRootEl.querySelector(".mb-item") === first };
});
ok(perf.per < 50, `update() with 200 unchanged notes: ${perf.per.toFixed(3)} ms (< 50ms)`);
ok(perf.same, "update() with no changes keeps the same DOM rows");
const perf2 = await page.evaluate(() => {
  const row = window.shadowRootEl.querySelector('.mb-item[data-id="m10"]');
  window.notes = window.notes.map((n) => (n.id === "m5" ? { ...n, busy: true } : n));
  const t0 = performance.now();
  window.bar.update();
  return { ms: performance.now() - t0, kept: window.shadowRootEl.querySelector('.mb-item[data-id="m10"]') === row };
});
ok(perf2.ms < 50 && perf2.kept, `update() with one changed note: ${perf2.ms.toFixed(2)} ms, other rows untouched`);
const scroll = await page.locator(".mb-list").evaluate((e) => {
  const can = e.scrollHeight > e.clientHeight + 100;
  const before = e.scrollTop;
  e.scrollTop = before + 400;
  return { can, moved: e.scrollTop !== before };
});
ok(scroll.can && scroll.moved, "list scrolls internally with 200 notes");
const trayBox = await tray.boundingBox();
ok(trayBox.height <= 800 * 0.6 + 2 && trayBox.y >= 0, `tray height capped at ~60vh (${Math.round(trayBox.height)}px)`);
// Reorder: reverse the notes, rows should follow.
await page.evaluate(() => window.setNotes([...window.notes].reverse()));
const firstId = await page.locator(".mb-item").first().getAttribute("data-id");
ok(firstId === "m199", "list follows a new reading order");

// ---- narrow window ----
await page.setViewportSize({ width: 360, height: 640 });
await setNotes(sample());
await page.waitForTimeout(100);
const nb = await tray.boundingBox();
ok(nb.x >= 0 && nb.x + nb.width <= 360 && nb.width >= 300, `narrow (360px): tray fits on screen (${Math.round(nb.x)}..${Math.round(nb.x + nb.width)})`);
const hasHScroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
ok(!hasHScroll, "narrow: no horizontal page scroll");
await page.screenshot({ path: path.join(out, "bar-narrow.png") });
await page.locator('.mb-item[data-id="n1"] .mb-main').click();
ok(!(await isOpen()), "narrow: jumping closes the tray so the bubble is visible");
await page.setViewportSize({ width: 1280, height: 800 });

// ---- visible / destroy ----
await page.evaluate(() => window.bar.setVisible(false));
ok(!(await pill.isVisible()), "setVisible(false) hides the whole bar");
await page.evaluate(() => window.bar.setVisible(true));
ok(await pill.isVisible(), "setVisible(true) shows it again");
await page.evaluate(() => window.bar.destroy());
ok((await page.locator(".mb-bar").count()) === 0, "destroy() removes the bar");

// ---- reduced motion: no transition on the tray ----
const rm = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
const p2 = await rm.newPage();
await p2.goto(url);
const dur = await p2.locator(".mb-tray").evaluate((e) => getComputedStyle(e).transitionDuration);
ok(/^0s(, 0s)*$/.test(dur), `prefers-reduced-motion: no tray animation (${dur})`);
await rm.close();

ok(errors.length === 0, `no page errors${errors.length ? ": " + errors.join("; ") : ""}`);
console.log(`Screenshots: ${path.join(out, "bar-light.png")}, ${path.join(out, "bar-dark.png")}, ${path.join(out, "bar-narrow.png")}`);
await browser.close();
