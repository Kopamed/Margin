// Margin on chatgpt.com: ChatGPT has no usable private API (it needs browser
// challenge tokens), so Margin asks through a hidden, tiny chatgpt.com frame
// opened as a *temporary chat*: your own login, nothing saved to your history.
// The frame types the question like you would and reads the reply back.
(() => {
  const ORIGIN = location.origin;
  const WORKER = "margin-worker";

  // ---------------- inside the hidden frame ----------------
  if (window !== window.top) {
    if (window.name !== WORKER) return;
    window.__marginWorker = true;
    const $ = (s) => document.querySelector(s);
    const composer = () => $("#prompt-textarea") || $('div[contenteditable="true"]') || $("textarea");
    const sendBtn = () => $('button[data-testid="send-button"]') || $("#composer-submit-button") || $('button[aria-label*="Send" i]');
    const stopBtn = () => $('button[data-testid="stop-button"]') || $('button[aria-label*="Stop" i]');
    const replies = () => [...document.querySelectorAll('[data-message-author-role="assistant"]')];
    const post = (m) => window.parent.postMessage({ margin: true, ...m }, ORIGIN);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // HTML of a reply -> light markdown (keeps math as $tex$ so Margin can render it)
    const toMd = (root) => {
      const walk = (n) => {
        if (n.nodeType === 3) return n.textContent;
        if (n.nodeType !== 1) return "";
        if (n.classList.contains("katex")) {
          const tex = n.querySelector('annotation[encoding="application/x-tex"]');
          if (tex) return n.closest(".katex-display") ? `\n$$${tex.textContent}$$\n` : `$${tex.textContent}$`;
        }
        const inner = () => [...n.childNodes].map(walk).join("");
        switch (n.tagName) {
          case "P": return `\n${inner()}\n`;
          case "LI": return `\n- ${inner().trim()}`;
          case "UL": case "OL": return `${inner()}\n`;
          case "STRONG": case "B": return `**${inner()}**`;
          case "EM": case "I": return `*${inner()}*`;
          case "CODE": return n.closest("pre") ? inner() : `\`${inner()}\``;
          case "PRE": return `\n\`\`\`\n${n.innerText}\n\`\`\`\n`;
          case "H1": case "H2": case "H3": case "H4": return `\n**${inner()}**\n`;
          case "BR": return "\n";
          case "BUTTON": case "SVG": return "";
          default: return inner();
        }
      };
      return walk(root).replace(/\n{3,}/g, "\n\n").trim();
    };

    async function waitFor(fn, ms) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const v = fn();
        if (v) return v;
        await sleep(150);
      }
      return null;
    }

    let busy = Promise.resolve();
    const userMsgs = () => document.querySelectorAll('[data-message-author-role="user"]').length;
    const boxText = (b) => (b.tagName === "TEXTAREA" ? b.value : b.innerText || "").trim();
    // Anything ChatGPT shows as an error or a blocking dialog, so we can say what's wrong.
    const pageProblem = () => {
      const sel = '[role="alert"], [class*="text-token-text-error"], [class*="error" i][class*="text" i], [role="dialog"] h2, [role="dialog"] p';
      const t = [...document.querySelectorAll(sel)].map((e) => (e.innerText || "").trim()).filter(Boolean).join(" · ");
      return t.slice(0, 200);
    };
    const fail = (id, step) => {
      const seen = pageProblem();
      post({ id, error: `ChatGPT got stuck ${step}.${seen ? ` It says: "${seen}"` : ""}`, step });
    };

    async function typeInto(box, text) {
      box.focus();
      if (box.tagName === "TEXTAREA") {
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
        set.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      // 1) the normal way editors receive typing
      const sel = getSelection();
      sel.selectAllChildren(box);
      document.execCommand("insertText", false, text);
      if (boxText(box)) return;
      // 2) a paste, which ProseMirror-style editors always handle
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      await sleep(100);
      if (boxText(box)) return;
      // 3) last resort
      box.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
    }

    async function ask(id, prompt) {
      const box = await waitFor(composer, 20000);
      if (!box) return fail(id, "loading (is this browser logged in to ChatGPT?)");
      const before = replies().length;
      const usersBefore = userMsgs();
      await typeInto(box, prompt);
      if (!(await waitFor(() => boxText(box), 3000))) return fail(id, "typing your question");
      const btn = await waitFor(() => {
        const b = sendBtn();
        return b && !b.disabled && b.getAttribute("aria-disabled") !== "true" ? b : null;
      }, 6000);
      if (btn) btn.click();
      else box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
      post({ id, sent: true });
      box.blur();
      if (!(await waitFor(() => userMsgs() > usersBefore || replies().length > before || !boxText(box), 10000)))
        return fail(id, "sending your question");

      let problemSince = 0;
      const msg = await waitFor(() => {
        const r = replies()[before];
        if (r) return r;
        if (pageProblem()) {
          problemSince = problemSince || Date.now();
          if (Date.now() - problemSince > 8000) return "problem";
        } else problemSince = 0;
        return null;
      }, 90000);
      if (!msg || msg === "problem") return fail(id, "waiting for the answer");
      let last = "";
      let stableSince = Date.now();
      const end = Date.now() + 180000;
      while (Date.now() < end) {
        await sleep(250);
        const body = msg.querySelector(".markdown") || msg;
        const text = toMd(body);
        if (text !== last) {
          last = text;
          stableSince = Date.now();
          post({ id, text });
        } else if (text && !stopBtn() && Date.now() - stableSince > 1200) break;
      }
      if (!last) return fail(id, "reading the answer");
      post({ id, text: last, done: true });
    }

    addEventListener("message", (e) => {
      if (e.origin !== ORIGIN || e.source !== window.parent || !e.data || e.data.margin !== "ask") return;
      busy = busy.then(() => ask(e.data.id, e.data.prompt)).catch((err) => post({ id: e.data.id, error: String(err) }));
    });
    waitFor(composer, 30000).then((ok) => post({ ready: !!ok, error: ok ? null : "no composer" }));
    return;
  }

  // ---------------- on the page you're reading ----------------
  const frames = new Map(); // note id -> { frame, ready: Promise }
  const waiting = new Map(); // request id -> { onText, resolve, reject }

  addEventListener("message", (e) => {
    if (e.origin !== ORIGIN || !e.data || e.data.margin !== true) return;
    for (const f of frames.values()) {
      if (f.frame.contentWindow === e.source && "ready" in e.data) f.onReady(e.data);
    }
    const w = e.data.id && waiting.get(e.data.id);
    if (!w) return;
    if (e.data.error) {
      waiting.delete(e.data.id);
      w.reject(new Error(e.data.error));
    } else if (e.data.sent) {
      w.onSent && w.onSent();
    } else if (e.data.done) {
      waiting.delete(e.data.id);
      w.resolve({ text: e.data.text });
    } else w.onText && w.onText(e.data.text);
  });

  function frameFor(key) {
    let f = frames.get(key);
    if (f) return f;
    const frame = document.createElement("iframe");
    frame.name = WORKER;
    frame.src = `${ORIGIN}/?temporary-chat=true`;
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // tiny and transparent, but "visible" so the browser doesn't pause it
    frame.style.cssText = "position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:0.01;border:0;pointer-events:none;z-index:-1;";
    f = { frame, fresh: true };
    f.ready = new Promise((resolve, reject) => {
      f.onReady = (d) => (d.ready ? resolve() : reject(new Error("ChatGPT didn't load in the background. Are you logged in?")));
      setTimeout(() => reject(new Error("ChatGPT took too long to load in the background.")), 35000);
    });
    document.documentElement.appendChild(frame);
    frames.set(key, f);
    return f;
  }

  // Ask in the hidden temporary chat that belongs to one note. Returns { text, fresh }:
  // fresh=false means the frame already has this note's earlier turns.
  async function send({ key, prompt, onText }) {
    const f = frameFor(key);
    await f.ready; // on failure the frame stays, so "Show me" can reveal what went wrong
    const id = Math.random().toString(36).slice(2);
    // typing in the hidden frame borrows keyboard focus; hand it straight back
    const prev = document.activeElement;
    const onSent = () => {
      window.focus();
      if (prev && prev.isConnected && prev.focus) prev.focus();
    };
    const res = await new Promise((resolve, reject) => {
      waiting.set(id, { onText, onSent, resolve, reject });
      f.frame.contentWindow.postMessage({ margin: "ask", id, prompt }, ORIGIN);
      setTimeout(() => waiting.has(id) && (waiting.delete(id), reject(new Error("ChatGPT took too long."))), 240000);
    });
    return res;
  }
  // Show the hidden chat for a bubble as a small window, to see (and fix) what it's stuck on.
  function peek(key) {
    const f = frames.get(key);
    if (!f) return false;
    const fr = f.frame;
    const open = fr.dataset.peek === "1";
    fr.dataset.peek = open ? "" : "1";
    fr.style.cssText = open
      ? "position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:0.01;border:0;pointer-events:none;z-index:-1;"
      : "position:fixed;left:16px;bottom:16px;width:420px;height:560px;opacity:1;border:2px solid #c96442;border-radius:12px;pointer-events:auto;z-index:2147483001;background:#fff;box-shadow:0 10px 40px rgba(0,0,0,.35);";
    return !open;
  }
  const hasThread = (key) => frames.has(key);
  const drop = (key) => {
    const f = frames.get(key);
    if (f) f.frame.remove();
    frames.delete(key);
  };

  window.MarginChatGPT = { send, hasThread, drop, peek };
})();
