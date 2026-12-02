// Margin's helper tab, used on both sites.
// ChatGPT has no usable private API (it needs browser challenge tokens), and
// claude.ai's private API can change, so Margin can also ask the way you would:
// in a real background tab of the same site, with your own login. On ChatGPT
// that's a *temporary chat* (not saved to your history) unless your chat is in a
// project or you chose to keep side chats in your history. This file is both
// sides: the helper tab types the question and reads the reply; the page you're
// reading sends questions and gets answers.
(() => {
  if (window !== window.top) return;
  const IS_GPT = /chatgpt\.com$/.test(location.hostname);
  const SITE = IS_GPT
    ? {
        composer: '#prompt-textarea, div[contenteditable="true"], textarea',
        send: 'button[data-testid="send-button"], #composer-submit-button, button[aria-label*="Send" i]',
        stop: 'button[data-testid="stop-button"], button[aria-label*="Stop" i]',
        replies: '[data-message-author-role="assistant"]',
        users: '[data-message-author-role="user"]',
        body: ".markdown",
      }
    : {
        composer: 'div.ProseMirror[contenteditable="true"], [contenteditable="true"][role="textbox"], [contenteditable="true"], textarea',
        send: 'button[aria-label*="Send" i], button[type="submit"]',
        stop: 'button[aria-label*="Stop" i], [data-is-streaming="true"]',
        replies: ".font-claude-response, .font-claude-message, [data-testid='assistant-message'], [data-margin-assistant]",
        users: '[data-testid="user-message"], .font-user-message, [data-margin-user]',
        body: ".standard-markdown, .progressive-markdown",
      };
  const NAME = IS_GPT ? "ChatGPT" : "Claude";
  const role = chrome.runtime.sendMessage({ type: "gpt-role" }).then((r) => !!(r && r.worker)).catch(() => false);
  window.__marginRole = role; // content.js waits for this and stays out of the helper tab

  // ---------------- in the helper tab ----------------
  function startWorker() {
    const $ = (s) => document.querySelector(s);
    const first = (list) => list.split(/,(?![^\[]*\])/).map((x) => $(x.trim())).find(Boolean) || null;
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
    const pageProblem = () => {
      const sel = '[role="alert"], [class*="text-token-text-error"], [class*="error" i][class*="text" i], [role="dialog"] h2, [role="dialog"] p';
      const t = [...document.querySelectorAll(sel)].map((e) => (e.innerText || "").trim()).filter(Boolean).join(" · ");
      return t.slice(0, 200);
    };
    const fail = (id, step) => {
      const seen = pageProblem();
      post({ id, error: `${NAME} got stuck ${step}.${seen ? ` It says: "${seen}"` : ""}`, step });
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

    // wantUrl: report the address of the chat we answered in, so you can open it later.
    async function ask(id, prompt, wantUrl) {
      const box = await waitFor(composer, 20000);
      if (!box) return fail(id, `loading (is this browser logged in to ${NAME}?)`);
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
        const body = msg.querySelector(SITE.body) || msg;
        const text = toMd(body);
        if (text !== last) {
          last = text;
          stableSince = Date.now();
          post({ id, text });
        } else if (text && !stopBtn() && Date.now() - stableSince > 1200) break;
      }
      if (!last) return fail(id, "reading the answer");
      // The site moves a new saved chat to its own address (…/c/<id> or /chat/<id>) once it starts.
      const chatUrl = wantUrl ? await waitFor(() => (/\/(c|chat)\/[0-9a-z-]{8,}/i.test(location.pathname) ? location.origin + location.pathname : null), 3000) : null;
      post({ id, text: last, done: true, chatUrl });
    }


    chrome.runtime.onMessage.addListener((m) => {
      if (!m || m.type !== "gpt-do-ask") return;
      busy = busy.then(() => ask(m.reqId, m.prompt, !!m.wantUrl)).catch((err) => post({ id: m.reqId, error: String(err) }));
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
    } else if (m.sent) {
      /* typing happened in the helper tab; nothing to do here */
    } else if (m.done) {
      waiting.delete(m.reqId);
      w.resolve({ text: m.text, chatUrl: m.chatUrl || null });
    } else w.onText && w.onText(m.text);
  });

  // The ChatGPT project this page is in ("g-p-<hash>-<slug>"), or null.
  const gptProject = () => (IS_GPT && (location.pathname.match(/^\/g\/(g-p-[^/]+)\//) || [])[1]) || null;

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
