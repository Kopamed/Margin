// Margin's helper tab, used on all sites.
// ChatGPT and Gemini have no usable private API (ChatGPT needs browser challenge
// tokens), and claude.ai's private API can change, so Margin can also ask the way
// you would: in a real background tab of the same site, with your own login. On
// ChatGPT that's a *temporary chat* (not saved to your history) unless your chat
// is in a project or you chose to keep side chats in your history. On Gemini it's
// a normal new chat (saved in your Gemini activity). This file is both sides: the
// helper tab types the question and reads the reply; the page you're reading sends
// questions and gets answers.
(() => {
  if (window !== window.top) return;
  const SITE_NAME = /chatgpt\.com$/.test(location.hostname) ? "chatgpt" : /gemini\.google\.com$/.test(location.hostname) ? "gemini" : "claude";
  const SITE = {
    // ChatGPT's 2026 markup (thanks to Kopamed): the composer is a ProseMirror editor
    // (so is every answer), the site keeps a hidden copy of the composer, and the
    // answer lives in a data-response-body inside an assistant turn that is marked
    // final once it is done. Older selectors stay as fallbacks.
    chatgpt: {
      composer: 'div.ProseMirror[data-composer-markdown], #prompt-textarea, div[contenteditable="true"], textarea',
      send: 'button[aria-label="Send"], button[aria-label*="Send" i], button[data-testid="send-button"], #composer-submit-button',
      stop: 'div[data-chatgpt-assistant-response]:not([data-final-response]), button[aria-label="Stop"], button[aria-label*="Stop" i], button[data-testid="stop-button"]',
      replies: 'div[data-chatgpt-assistant-response], [data-message-author-role="assistant"]',
      users: 'div[data-user-message-bubble], [data-message-author-role="user"]',
      body: "div[data-response-body], .markdown",
    },
    // Gemini: Quill editor inside <rich-textarea>; while answering, its Send button
    // turns into "Stop response" (button.send-button.stop).
    gemini: {
      composer: 'rich-textarea .ql-editor[contenteditable="true"], .ql-editor[contenteditable="true"], [contenteditable="true"][role="textbox"], textarea',
      send: 'button.send-button:not(.stop), button[aria-label*="Send" i]',
      stop: 'button[aria-label*="Stop" i], button.send-button.stop',
      replies: "model-response",
      users: "user-query",
      body: "message-content .markdown, .model-response-text .markdown, message-content, .model-response-text",
    },
    claude: {
      composer: 'div.ProseMirror[contenteditable="true"], [contenteditable="true"][role="textbox"], [contenteditable="true"], textarea',
      send: 'button[aria-label*="Send" i], button[type="submit"]',
      stop: 'button[aria-label*="Stop" i], [data-is-streaming="true"]',
      replies: ".font-claude-response, .font-claude-message, [data-testid='assistant-message'], [data-margin-assistant]",
      users: '[data-testid="user-message"], .font-user-message, [data-margin-user]',
      body: ".standard-markdown, .progressive-markdown",
    },
  }[SITE_NAME];
  const NAME = { chatgpt: "ChatGPT", gemini: "Gemini", claude: "Claude" }[SITE_NAME];
  const role = chrome.runtime.sendMessage({ type: "gpt-role" }).then((r) => !!(r && r.worker)).catch(() => false);
  window.__marginRole = role; // content.js waits for this and stays out of the helper tab

  // ---------------- in the helper tab ----------------
  function startWorker() {
    const $ = (s) => document.querySelector(s);
    // The site keeps hidden copies of its composer and of its buttons in the
    // DOM, so only what is on screen can be typed into or clicked.
    const visible = (e) => e.getClientRects().length > 0;
    const first = (list) => {
      const all = list.split(/,(?![^\[]*\])/).flatMap((x) => [...document.querySelectorAll(x.trim())]);
      return all.find(visible) || null;
    };
    const composer = () => first(SITE.composer);
    const sendBtn = () => first(SITE.send);
    const stopBtn = () => first(SITE.stop);
    const replies = () => [...document.querySelectorAll(SITE.replies)].filter((r, _, all) => !all.some((o) => o !== r && o.contains(r)));
    const post = (m) => chrome.runtime.sendMessage({ type: "gpt-progress", ...m, reqId: m.id }).catch(() => {});
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // HTML of a reply -> light markdown (keeps math as $tex$ so Margin can render it)
    const toMd = (root) => {
      const walk = (n) => {
        if (n.nodeType === 3) return n.textContent;
        if (n.nodeType !== 1) return "";
        if (n.hasAttribute("data-math")) {
          // Gemini keeps the TeX of its math here
          const t = n.getAttribute("data-math");
          return n.matches(".math-block, div") ? `\n$$${t}$$\n` : `$${t}$`;
        }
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
    const userMsgs = () => document.querySelectorAll(SITE.users).length;
    const boxText = (b) => (b.tagName === "TEXTAREA" ? b.value : b.innerText || "").trim();
    // Anything the site shows as an error or a blocking dialog, so we can say what's wrong.
    // (Info panels like ChatGPT's "Temporary chat · This chat won't appear in history" are not problems.)
    const INFO = /temporary chat|won.t appear in history|incognito|memory|personali[sz]e/i;
    const pageProblem = () => {
      const sel = '[role="alert"], [class*="text-token-text-error"], [class*="error" i][class*="text" i], [role="alertdialog"] h2, [role="alertdialog"] p';
      const t = [...document.querySelectorAll(sel)]
        .filter(visible)
        .map((e) => (e.innerText || "").trim())
        .filter((x) => x && !INFO.test(x))
        .join(" · ");
      return t.slice(0, 200);
    };
    const fail = (id, step, details) => {
      const seen = pageProblem();
      post({ id, error: `${NAME} got stuck ${step}.${seen ? ` It says: "${seen}"` : ""}${details ? ` (${details})` : ""}`, step });
    };

    // Pop-ups a fresh page sometimes opens over the chat box (what's new, tips,
    // the temporary-chat explainer). Close them the way you would: their close
    // button, or Esc. Never "Accept"/"Continue"-style buttons.
    const CLOSE = /^(close|dismiss|got it|ok|okay|not now|maybe later|no thanks|skip|done|×|✕)$/i;
    async function clearBlockers() {
      for (let i = 0; i < 3; i++) {
        const open = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [data-testid*="modal" i]')].filter(visible);
        if (!open.length) return i > 0;
        for (const d of open) {
          const btn = [...d.querySelectorAll("button")].find((b) => CLOSE.test((b.innerText || "").trim()) || /^(close|dismiss)/i.test(b.getAttribute("aria-label") || ""));
          if (btn) btn.click();
          else for (const t of [document.activeElement, d, document.body]) t && t.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
        }
        await sleep(350);
      }
      return true;
    }

    async function typeInto(box, text) {
      box.focus();
      if (box.tagName === "TEXTAREA") {
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
        set.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      // The editor has really taken the text once the site enables its Send button.
      const taken = () => waitFor(() => boxText(box) && enabledSend(), 2000);
      const clear = () => {
        getSelection().selectAllChildren(box);
        document.execCommand("delete", false);
      };
      // 1) the normal way editors receive typing
      getSelection().selectAllChildren(box);
      document.execCommand("insertText", false, text);
      if (await taken()) return "typed";
      // 2) a paste, which ProseMirror-style editors always handle
      clear();
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      if (await taken()) return "pasted";
      // 3) last resort
      if (!boxText(box)) box.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
      return (await taken()) ? "input" : boxText(box) ? "text-but-no-send-button" : "nothing";
    }
    const enabledSend = () => {
      const b = sendBtn();
      return b && !b.disabled && b.getAttribute("aria-disabled") !== "true" ? b : null;
    };
    const pressEnter = (box) => {
      box.focus();
      for (const type of ["keydown", "keypress", "keyup"]) box.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    };

    // wantUrl: report the address of the chat we answered in, so you can open it later.
    async function ask(id, prompt, wantUrl) {
      const box = await waitFor(composer, 20000);
      if (!box) return fail(id, `loading (is this browser logged in to ${NAME}?)`);
      const hadPopup = await clearBlockers();
      const before = replies().length;
      const usersBefore = userMsgs();
      const typed = await typeInto(box, prompt);
      if (!boxText(box)) return fail(id, "typing your question", `editor: ${typed}`);
      // Send it: the Send button, else submitting the form, else Enter. Each gets a few seconds.
      const sent = () => userMsgs() > usersBefore || replies().length > before || !boxText(box) || !!stopBtn();
      const tries = [];
      for (const attempt of [
        () => enabledSend() && (enabledSend().click(), "button"),
        () => {
          const f = box.closest("form");
          return f && f.requestSubmit && (f.requestSubmit(), "form");
        },
        () => (pressEnter(box), "enter"),
        async () => (await clearBlockers()) && enabledSend() && (enabledSend().click(), "button after closing a pop-up"),
      ]) {
        const how = await attempt();
        if (!how) continue;
        tries.push(how);
        if (await waitFor(sent, 4000)) break;
      }
      if (!sent()) {
        // Last resort on ChatGPT: open the question as a link (chatgpt.com/?q=…),
        // which ChatGPT sends by itself. The background reloads this tab with it.
        if (SITE_NAME === "chatgpt") return post({ id, needUrl: true, details: `editor: ${typed}; tried: ${tries.join(", ") || "no Send button"}${hadPopup ? "; closed a pop-up" : ""}` });
        return fail(id, "sending your question", `editor: ${typed}; tried: ${tries.join(", ") || "no Send button"}`);
      }
      post({ id, sent: true });
      box.blur();
      return readReply(id, before, wantUrl);
    }

    async function readReply(id, before, wantUrl) {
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
        const body = msg.querySelector(SITE.body) || msg;
        const text = toMd(body);
        if (text !== last) {
          last = text;
          stableSince = Date.now();
          post({ id, text });
        } else if (text && !stopBtn() && Date.now() - stableSince > 1200) break;
      }
      if (!last) return fail(id, "reading the answer");
      // The site moves a new saved chat to its own address (…/c/<id>, /chat/<id>, /app/<id>) once it starts.
      const chatUrl = wantUrl ? await waitFor(() => (/\/(c|chat|app)\/[0-9a-z-]{8,}/i.test(location.pathname) ? location.origin + location.pathname : null), 3000) : null;
      post({ id, text: last, done: true, chatUrl });
    }

    // The background opened the question as a link: ChatGPT sends it by itself; just read the answer.
    async function waitOnly(id, wantUrl) {
      await clearBlockers();
      const ok = await waitFor(() => userMsgs() > 0 || replies().length > 0 || stopBtn(), 15000);
      if (!ok) return fail(id, "sending your question", "the chat box and the link both failed");
      post({ id, sent: true });
      return readReply(id, 0, wantUrl);
    }

    chrome.runtime.onMessage.addListener((m) => {
      if (!m || m.type !== "gpt-do-ask") return;
      busy = busy.then(() => ask(m.reqId, m.prompt, !!m.wantUrl)).catch((err) => post({ id: m.reqId, error: String(err) }));
    });
    chrome.runtime.onMessage.addListener((m) => {
      if (!m || m.type !== "gpt-do-wait") return;
      busy = busy.then(() => waitOnly(m.reqId, !!m.wantUrl)).catch((err) => post({ id: m.reqId, error: String(err) }));
    });
    waitFor(composer, 35000).then((ok) => chrome.runtime.sendMessage({ type: "gpt-ready", ok: !!ok }).catch(() => {}));
  }

  // ---------------- on the page you're reading ----------------
  const waiting = new Map(); // reqId -> { onText, onSent, resolve, reject }
  chrome.runtime.onMessage.addListener((m) => {
    if (!m || m.type !== "gpt-progress") return;
    const w = waiting.get(m.reqId);
    if (!w) return;
    if (m.error) {
      waiting.delete(m.reqId);
      w.reject(new Error(m.error));
    } else if (m.sent || m.needUrl) {
      /* typing happened in the helper tab; nothing to do here */
    } else if (m.done) {
      waiting.delete(m.reqId);
      w.resolve({ text: m.text, chatUrl: m.chatUrl || null });
    } else w.onText && w.onText(m.text);
  });

  // The ChatGPT project this page is in ("g-p-<hash>-<slug>"), or null.
  const gptProject = () => (SITE_NAME === "chatgpt" && (location.pathname.match(/^\/g\/(g-p-[^/]+)\//) || [])[1]) || null;

  // prompt: what to send if the helper tab still holds this bubble's chat;
  // fullPrompt: everything Claude/ChatGPT needs if it has to start over.
  // project: ask inside this project (ChatGPT "g-p-…" or Claude project uuid);
  // left out on ChatGPT, it's read from this page's address.
  // Resolves to { text, chatUrl } (chatUrl is null for temporary chats).
  function send({ key, prompt, fullPrompt, onText, project }) {
    const reqId = Math.random().toString(36).slice(2);
    if (project === undefined) project = gptProject();
    return new Promise((resolve, reject) => {
      waiting.set(reqId, { onText, resolve, reject });
      chrome.runtime.sendMessage({ type: "gpt-ask", reqId, key, prompt, fullPrompt, project: project || null }).catch((e) => {
        waiting.delete(reqId);
        reject(new Error("Margin's background part isn't running. Reload the extension and this tab."));
      });
      setTimeout(() => waiting.has(reqId) && (waiting.delete(reqId), reject(new Error(`${NAME} took too long.`))), 300000);
    });
  }
  const show = (project = gptProject()) => chrome.runtime.sendMessage({ type: "gpt-show", project }).then((r) => !!(r && r.shown)).catch(() => false);
  const forget = (key) => chrome.runtime.sendMessage({ type: "gpt-forget", key }).catch(() => {});

  window.MarginHelper = { send, show, forget };
  role.then((isWorker) => isWorker && startWorker());
})();
