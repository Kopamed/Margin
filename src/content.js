// Margin: double-click any line of a Claude, ChatGPT or Gemini answer, ask about
// just that line, and get a short answer right next to it.
const __marginMain = () => {
  if (window !== window.top || window.__marginLoaded) return; // frames run nothing here
  window.__marginLoaded = true;

  const API = window.MarginClaude;
  const COLORS = ["#c96442", "#2f7d6d", "#5b5bd6", "#b5832a", "#b8487a", "#3b7bbf", "#c2413b", "#6b7280"];
  // Colour-coding is optional (Settings); off, every note is drawn in Margin's own colour.
  let useColors = false;
  chrome.storage.local.get("colors").then((r) => {
    useColors = !!r.colors;
    store.notes.forEach((n) => renderNote(n));
  }).catch(() => {});
  const colorOf = (n) => (useColors && n.color) || COLORS[0];
  const COLOR_NAMES = ["Clay", "Green", "Indigo", "Gold", "Rose", "Blue", "Red", "Grey"];
  const LINE_SEL = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, .katex-display, tr";
  const ATOMIC_SEL = "pre, .katex-display, tr, blockquote";
  const MORE = ["Simpler", "More detail", "Give an example"]; // one-click follow-ups under an answer
  const QUICK = ["Why?", "Where does this come from?", "Explain more simply", "Show this step in detail"];
  // Typing in Margin's own boxes stays there: the site must not see these events
  // (a paste reaches the page as a paste on <margin-notes>, which it may take for its own chat box).
  const INPUT_EVENTS = ["keypress", "keyup", "input", "beforeinput", "paste", "cut", "copy", "compositionstart", "compositionupdate", "compositionend"];

  // ---------- site adapter (the only DOM knowledge about the host site) ----------
  // name: "claude" | "chatgpt" | "gemini". usesHelper: the site has no API Margin can
  // use, so questions always go through a background tab of the site (helper.js).
  const SITE_NAME = /(^|\.)chatgpt\.com$|(^|\.)openai\.com$/.test(location.hostname) ? "chatgpt" : /(^|\.)gemini\.google\.com$/.test(location.hostname) ? "gemini" : "claude";
  const site = {
    name: SITE_NAME,
    label: { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" }[SITE_NAME],
    usesHelper: SITE_NAME !== "claude",
    convKey() {
      const re = {
        chatgpt: /\/c\/([0-9a-f-]{20,})/i,
        // gemini.google.com/app/<id> or /gem/<gem>/<id>, optionally behind /u/<n>
        gemini: /^(?:\/u\/\d+)?\/(?:app|gem\/[^/]+)\/([0-9a-f]{8,})(?:[/?#]|$)/i,
        // classic chats (/chat/<uuid>) and Claude Code sessions, which the newer
        // Claude Projects use for their threads (/code/session_<id>)
        claude: /\/(?:chat\/([0-9a-f-]{36})|code\/(session_[A-Za-z0-9]{8,}))/i,
      }[this.name];
      const m = location.pathname.match(re);
      return m ? m[1] || m[2] : null;
    },
    // Known markers for the answers (Claude, ChatGPT, Gemini). Sites change their markup
    // often, so these are only hints: answerOf() falls back to a structural guess.
    KNOWN: '.font-claude-response, .font-claude-message, [data-margin-assistant], [data-testid="assistant-message"], [data-message-author-role="assistant"], div[data-chatgpt-assistant-response] div[data-response-body], message-content, .model-response-text',
    USER: '[data-testid="user-message"], .font-user-message, [data-margin-user], [data-message-author-role="user"], [class*="user-message"], div[data-user-message-bubble], user-query, .query-text',
    SKIP: 'nav, aside, header, footer, form, button, textarea, [contenteditable="true"], [role="dialog"], [role="menu"], [role="navigation"], [role="complementary"], margin-notes',
    answerOf(el) {
      if (!el || !(el instanceof Element)) return null;
      const known = el.closest(this.KNOWN);
      if (known) {
        let top = known;
        while (top.parentElement && top.parentElement.closest(this.KNOWN)) top = top.parentElement.closest(this.KNOWN);
        return top;
      }
      if (el.closest(this.SKIP) || el.closest(this.USER)) return null;
      // Climb until the next step up would also contain one of your messages or the
      // chat box. What's left is one answer from Claude.
      let a = el;
      for (;;) {
        const p = a.parentElement;
        if (!p || p === document.body || p === document.documentElement || p.matches("main")) break;
        if (p.querySelector(this.USER) || p.querySelector('[contenteditable="true"], textarea, form')) break;
        a = p;
      }
      return a === el ? el.parentElement : a;
    },
    assistantMessages() {
      if (this._gen === domGen && this._msgs) return this._msgs;
      const msgs = this._find();
      for (const m of msgs) if (!m.hasAttribute("data-margin-answer")) m.setAttribute("data-margin-answer", "");
      return msgs;
    },
    _find() {
      // If the site marks its answers, trust only those. The structural guess is a
      // fallback for when the markers disappear (it can swallow the sidebar otherwise).
      const known = [...document.querySelectorAll(this.KNOWN)].filter((k) => !k.parentElement || !k.parentElement.closest(this.KNOWN));
      if (known.length) {
        this._msgs = known;
        this._gen = domGen;
        return known;
      }
      const seen = new Set();
      const out = [];
      for (const el of document.body.querySelectorAll(LINE_SEL)) {
        let inside = false;
        for (let n = el.parentElement; n && !inside; n = n.parentElement) inside = seen.has(n);
        if (inside) continue;
        const a = this.answerOf(el);
        if (a && !seen.has(a)) {
          seen.add(a);
          out.push(a);
        }
      }
      // drop answers nested inside other answers
      this._msgs = out.filter((a) => !out.some((b) => b !== a && b.contains(a)));
      this._gen = domGen;
      return this._msgs;
    },
    userMessages() {
      return [...document.querySelectorAll(this.USER)];
    },
    isStreaming(msg) {
      if (!msg) return false;
      if (msg.closest('[data-is-streaming="true"]') && !msg.closest('[data-is-streaming="false"]')) return true;
      // ChatGPT marks a finished answer; while it streams the marker is missing.
      const resp = msg.matches('[data-chatgpt-assistant-response]') ? msg : msg.closest('[data-chatgpt-assistant-response]');
      return !!resp && !resp.hasAttribute('data-final-response');
    },
    title() {
      return (document.title || "").replace(/\s*[-–|]\s*(Claude|ChatGPT|(Google )?Gemini)\s*$/i, "").replace(/^\s*(Claude|ChatGPT|(Google )?Gemini)\s*$/i, "").trim() || "Chat";
    },
    composer() {
      // ChatGPT's composer is a ProseMirror editor, but so is every answer, and the
      // site keeps a hidden copy of the composer too. Take the one on screen.
      const sel =
        this.name === "chatgpt"
          ? 'div.ProseMirror[data-composer-markdown], #prompt-textarea, textarea'
          : '#prompt-textarea, div.ProseMirror[contenteditable="true"], rich-textarea .ql-editor[contenteditable="true"], [contenteditable="true"][role="textbox"], textarea';
      const all = [...document.querySelectorAll(sel)];
      return all.find((e) => e.getClientRects().length > 0) || null;
    },
    isDark() {
      const h = document.documentElement;
      const mode = (h.dataset.mode || h.dataset.theme || "").toLowerCase();
      if (mode) return mode.includes("dark");
      if (h.classList.contains("dark")) return true;
      const b = document.body && document.body.classList; // Gemini: dark-theme / light-theme on <body>
      if (b && b.contains("dark-theme")) return true;
      if (b && b.contains("light-theme")) return false;
      return matchMedia("(prefers-color-scheme: dark)").matches;
    },
  };

  // ---------- helpers ----------
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const h = (tag, cls, html) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  };
  const uid = () => Math.random().toString(36).slice(2, 10);

  function lineText(el) {
    // KaTeX keeps the original TeX in an annotation (Gemini also in data-math); prefer it so the model sees real math.
    const wrap = el.parentElement && el.parentElement.closest("[data-math]");
    if (wrap) return norm(`$$${wrap.getAttribute("data-math")}$$`);
    if (!el.querySelector(".katex, [data-math]")) return norm(el.textContent); // plain text: no copy needed
    const clone = el.cloneNode(true);
    clone.querySelectorAll("[data-math]").forEach((k) => {
      const t = k.getAttribute("data-math");
      k.replaceWith(document.createTextNode(k.matches(".math-block, div") ? `$$${t}$$` : `$${t}$`));
    });
    clone.querySelectorAll(".katex").forEach((k) => {
      const tex = k.querySelector('annotation[encoding="application/x-tex"]');
      if (tex) k.replaceWith(document.createTextNode(k.closest(".katex-display") ? `$$${tex.textContent}$$` : `$${tex.textContent}$`));
    });
    clone.querySelectorAll(".katex-display").forEach((k) => k.replaceWith(document.createTextNode(k.textContent)));
    return norm(clone.textContent);
  }

  let domGen = 0;
  const linesCache = new WeakMap();
  // Selected text, with math turned back into TeX instead of KaTeX's jumbled letters.
  function selectionText(sel) {
    try {
      const div = document.createElement("div");
      div.appendChild(sel.getRangeAt(0).cloneContents());
      const t = lineText(div);
      if (t) return t;
    } catch {}
    return norm(sel.toString());
  }

  function linesOf(msg) {
    const c = linesCache.get(msg);
    if (c && c.gen === domGen) return c.lines;
    const lines = computeLines(msg);
    linesCache.set(msg, { gen: domGen, lines });
    return lines;
  }
  function computeLines(msg) {
    const all = [...msg.querySelectorAll(LINE_SEL)];
    return all.filter((el) => {
      if (el.parentElement && el.parentElement.closest(ATOMIC_SEL) && msg.contains(el.parentElement.closest(ATOMIC_SEL))) return false;
      if (el.matches(ATOMIC_SEL)) return true;
      // leaf-ish: skip containers that hold other line blocks (e.g. <li><p>..</p></li>)
      return !el.querySelector(LINE_SEL);
    }).filter((el) => norm(el.textContent).length > 0);
  }

  // ---------- markdown + math rendering for notes ----------
  function renderMd(src) {
    src = String(src || "").replace(/\u0000/g, ""); // used as a marker below
    const stash = [];
    const keep = (html) => `\u0000${stash.push(html) - 1}\u0000`;
    const tex = (t, display) => {
      try {
        return window.katex.renderToString(t, { displayMode: display, throwOnError: false, output: "html" });
      } catch {
        return esc(t);
      }
    };
    let s = String(src);
    s = s.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => keep(`<pre><code>${esc(c.replace(/\n$/, ""))}</code></pre>`));
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => keep(tex(t, true)));
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => keep(tex(t, true)));
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => keep(tex(t, false)));
    s = s.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, (_, pre, t) => pre + keep(tex(t, false)));
    s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
    s = esc(s);
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    const out = [];
    let list = null;
    for (const raw of s.split("\n")) {
      const line = raw.trimEnd();
      const ul = line.match(/^\s*[-*•]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        const type = ul ? "ul" : "ol";
        if (!list || list.type !== type) {
          if (list) out.push(`</${list.type}>`);
          list = { type };
          out.push(`<${type}>`);
        }
        out.push(`<li>${(ul || ol)[1]}</li>`);
        continue;
      }
      if (list) {
        out.push(`</${list.type}>`);
        list = null;
      }
      const hd = line.match(/^#{1,6}\s+(.*)$/);
      if (hd) out.push(`<p><strong>${hd[1]}</strong></p>`);
      else if (line.trim()) out.push(`<p>${line}</p>`);
    }
    if (list) out.push(`</${list.type}>`);
    return out.join("").replace(/<p>(\u0000\d+\u0000)<\/p>/g, "$1").replace(/\u0000(\d+)\u0000/g, (_, i) => stash[+i]);
  }

  const quoteHtml = (q) => renderMd(String(q).replace(/\$\$/g, "$").replace(/\n/g, " ")).replace(/<\/?p>/g, " ");

  // ---------- state ----------
  // A note is a sticky note on one line of an answer:
  //   state: "open" | "folded" (title only) | "min" (only in the notes bar)
  //   mode:  "dock" (lined up next to its line, never over the answer)
  //        | "free" (where you dropped it; scrolls with the answer)
  //        | "pin"  (stuck to the screen; stays put while you scroll)
  let convKey = null;
  let store = { sideConvId: null, notes: [] }; // persisted per conversation
  let hidden = false;
  const live = new Map(); // note id -> { card, pin, h, ... }
  let composer = null; // { line, msg, quote, card }
  let focusedId = null;
  let zTop = 10;

  const storageKey = (k) => `margin:${site.name}:${k}`;
  function migrate(n) {
    if (!n.state) n.state = n.collapsed ? "folded" : "open";
    if (!["open", "folded", "min"].includes(n.state)) n.state = "open";
    if (!["dock", "free", "pin"].includes(n.mode)) n.mode = "dock";
    if (!COLORS.includes(n.color)) n.color = COLORS[0];
    if (n.mode === "free" && !n.off) n.mode = "dock";
    if (n.mode === "pin" && !n.scr) n.mode = "dock";
    delete n.collapsed;
    delete n.kept;
    if (!Array.isArray(n.turns) || !n.turns.length) n.turns = [{ q: "?", a: "" }];
    const last = n.turns[n.turns.length - 1];
    if (!last.a) n.error = "This answer was interrupted. Try again.";
    return n;
  }
  async function load(k) {
    try {
      const got = await chrome.storage.local.get(storageKey(k));
      const s = got[storageKey(k)] || { sideConvId: null, notes: [] };
      s.notes = (s.notes || []).filter((n) => n && n.id).map(migrate);
      return s;
    } catch {
      return { sideConvId: null, notes: [] };
    }
  }
  // Every note is saved (shortly after it changes), so your notebook is still
  // there next time you open this chat.
  let saveTimer = 0;
  let lastSaved = ""; // what this tab wrote last, so its own saves aren't mistaken for another tab's
  // JSON with sorted keys: chrome.storage hands objects back with their keys sorted
  const stable = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  function persist(key, s) {
    const data = { sideConvId: s.sideConvId, sideProject: s.sideProject || null, notes: s.notes.map(({ busy, error, firstPrompt, ...n }) => n) };
    try {
      if (key === convKey) lastSaved = stable(data);
      if (data.notes.length || data.sideConvId)
        chrome.storage.local.set({ [storageKey(key)]: data }).catch((e) => {
          if (!isDeadContext(e)) toast("Couldn't save your notes. Use Copy all in ✎ Margin to keep a copy.", 8000);
        });
      else chrome.storage.local.remove(storageKey(key)).catch(() => {});
    } catch {
      /* extension reloaded; ignore */
    }
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (convKey) persist(convKey, store);
  }
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
  };
  addEventListener("pagehide", () => saveTimer && save());

  // ---------- overlay UI ----------
  const host = document.createElement("margin-notes");
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = window.MarginCSS + (window.MarginBar ? window.MarginBar.css || "" : "");
  shadow.appendChild(style);
  fetch(chrome.runtime.getURL("vendor/katex/katex.min.css"))
    .then((r) => r.text())
    .then((css) => {
      const s = document.createElement("style");
      s.textContent = css.replace(/@font-face\{[^}]*\}/g, "");
      shadow.insertBefore(s, style);
      // Fonts only work when declared on the page itself (not inside a shadow root).
      const base = chrome.runtime.getURL("vendor/katex/fonts/");
      const faces = (css.match(/@font-face\{[^}]*\}/g) || []).join("\n").replace(/url\([^)]*?fonts\//g, `url(${base}`);
      const f = document.createElement("style");
      f.id = "margin-katex-fonts";
      f.textContent = faces;
      if (!document.getElementById(f.id)) (document.head || document.documentElement).appendChild(f);
    })
    .catch(() => {});
  const root = h("div", "root");
  const clip = h("div", "clip");
  const wires = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  wires.setAttribute("class", "wires");
  const hoverMark = h("div", "hover-mark");
  const selChip = h("div", "sel-chip", "Ask about this ✦");
  const barMount = h("div", "bar-mount");
  clip.append(wires, hoverMark);
  root.append(clip, selChip, barMount);
  shadow.appendChild(root);
  [selChip, hoverMark].forEach((e) => (e.style.display = "none"));
  const mount = () => {
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!document.getElementById("margin-page-style")) {
      // text you select in an answer turns Margin's colour, so you see what you'll ask about
      const st = document.createElement("style");
      st.id = "margin-page-style";
      st.textContent = `[data-margin-answer] ::selection, [data-margin-answer]::selection { background: rgba(201, 100, 66, .30) !important; color: inherit !important; }`;
      (document.head || document.documentElement).appendChild(st);
    }
  };
  mount();

  function toast(msg, ms = 3500, action) {
    root.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = h("div", "toast");
    t.appendChild(document.createTextNode(msg));
    if (action) {
      const b = h("button", "toast-act");
      b.textContent = action.label;
      b.onclick = () => {
        t.remove();
        action.run();
      };
      t.appendChild(b);
    }
    root.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // Card heights are measured by a ResizeObserver, so layout never has to ask
  // the browser for them in the middle of moving things (that's what makes
  // pages with many notes stutter).
  const heights = new WeakMap(); // card -> height
  const ro = new ResizeObserver((entries) => {
    let changed = false;
    for (const e of entries) {
      const hgt = Math.round(e.target.offsetHeight);
      if (hgt > 0 && heights.get(e.target) !== hgt) {
        heights.set(e.target, hgt);
        changed = true;
      }
    }
    if (changed) schedule();
  });
  const heightOf = (card) => heights.get(card) || 80;
  const setS = (el, k, v) => {
    if (el.style[k] !== v) el.style[k] = v;
  };
  // Shown means the stylesheet's own display (cards are flex columns: an inline
  // "block" would stop a resized card's body from scrolling and cut off its footer).
  const show = (el, on) => setS(el, "display", on ? "" : "none");

  // ---------- anchors ----------
  const anchorCache = new Map(); // note id -> element
  const anchorMiss = new Map(); // note id -> { gen, t } when last not found
  let missTimer = 0;
  function findAnchor(note) {
    const cached = anchorCache.get(note.id);
    if (cached && cached.isConnected) return cached;
    // A note whose line is gone (answer regenerated or edited) is looked for again at
    // most once a second: while a reply streams, the page changes on every token.
    const miss = anchorMiss.get(note.id);
    if (miss && miss.gen === domGen) return null;
    // and the longer it stays lost, the less often (1 s, 2 s, 4 s … up to 30 s)
    const wait = miss ? Math.min(30000, 1000 * 2 ** miss.n) : 0;
    if (miss && performance.now() - miss.t < wait) {
      if (!missTimer) missTimer = setTimeout(() => ((missTimer = 0), schedule()), wait);
      return null;
    }
    const msgs = site.assistantMessages();
    // quick check on the answer's whole text before looking at its lines one by one
    const probe = note.lineText.split("$")[0].slice(0, 24).trim();
    const tryMsg = (msg) => {
      if (probe.length >= 8 && !norm(msg.textContent).includes(probe)) return null;
      const lines = linesOf(msg);
      return lines.find((l) => lineText(l) === note.lineText) || lines.find((l) => lineText(l).startsWith(note.lineText.slice(0, 60)));
    };
    let el = msgs[note.msgIndex] && tryMsg(msgs[note.msgIndex]);
    if (!el) for (const m of msgs) if ((el = tryMsg(m))) break;
    if (el) {
      anchorCache.set(note.id, el);
      anchorMiss.delete(note.id);
    } else anchorMiss.set(note.id, { gen: domGen, t: performance.now(), n: miss ? Math.min(miss.n + 1, 5) : 0 });
    return el || null;
  }
  const msgOfCache = new WeakMap();
  function msgOf(el) {
    const c = msgOfCache.get(el);
    if (c && c.gen === domGen) return c.msg;
    const msg = site.assistantMessages().find((m) => m.contains(el)) || el;
    msgOfCache.set(el, { gen: domGen, msg });
    return msg;
  }

  // The column the text actually sits in (ChatGPT's message rows are much wider than their text).
  const colCache = new WeakMap();
  function colOf(msg) {
    const c = colCache.get(msg);
    if (c && c.gen === domGen) return c.el;
    const ls = linesOf(msg);
    let el = msg;
    if (ls.length) {
      const last = ls[ls.length - 1];
      el = ls.length > 1 ? ls[0].parentElement : ls[0];
      while (el && el !== msg && !el.contains(last)) el = el.parentElement;
      if (!el || !msg.contains(el)) el = msg;
    }
    colCache.set(msg, { gen: domGen, el });
    return el;
  }
  const colRect = (el) => colOf(msgOf(el)).getBoundingClientRect();

  function scrollerOf(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
    }
    return null;
  }

  function scrollViewport(el) {
    let p = el.parentElement;
    while (p && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 4) return p.getBoundingClientRect();
      p = p.parentElement;
    }
    return { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
  }

  // ---------- hover highlight and selection chip ----------
  let hoverLine = null;
  let hideTimer = null;
  function lineAt(target) {
    if (!(target instanceof Element) || host.contains(target)) return null;
    const msg = site.assistantMessages().find((m) => m.contains(target));
    if (!msg) return null;
    let el = target.closest(LINE_SEL);
    if (!el || !msg.contains(el)) return null;
    const atomic = el.parentElement && el.parentElement.closest(ATOMIC_SEL);
    if (atomic && msg.contains(atomic)) el = atomic;
    // climb to the leaf-ish block we track
    const lines = linesOf(msg);
    if (!lines.includes(el)) el = lines.find((l) => l.contains(el) || el.contains(l)) || null;
    return el ? { el, msg } : null;
  }
  // Hover: a soft highlight glides to the line under the mouse.
  // Double-click the line to ask about it.
  let hintUses = 0; // after a few double-clicks you know the trick; stop showing the hint
  chrome.storage.local.get("dblUses").then((r) => (hintUses = r.dblUses || 0)).catch(() => {});
  // The site floats its own UI over the conversation: ChatGPT's chat box, a
  // side panel. Text under such a surface is hidden, so highlighting it would
  // paint over the surface the pointer is on. A surface is anything that
  // paints: a background colour, a background image, or a blur behind it.
  let paintCache = new WeakMap();
  const alphaOf = (bg) => {
    if (!bg || bg === "transparent") return 0;
    let m = bg.match(/^color\(srgb\s+[\d.]+\s+[\d.]+\s+[\d.]+(?:\s*\/\s*([\d.]+%?))?\s*\)$/);
    if (m) {
      if (m[1] === undefined) return 1;
      return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
    }
    m = bg.match(/^rgba?\(([^)]*)\)$/);
    if (m) {
      const parts = m[1].split(",").map((s) => s.trim());
      return parts.length < 4 ? 1 : parseFloat(parts[3]);
    }
    return 1; // any other colour is opaque
  };
  const paints = (el) => {
    let v = paintCache.get(el);
    if (v === undefined) {
      const cs = getComputedStyle(el);
      v = cs.backgroundImage !== "none" || (cs.backdropFilter && cs.backdropFilter !== "none") || alphaOf(cs.backgroundColor) > 0.05;
      paintCache.set(el, v);
    }
    return v;
  };
  // The nearest surface at or above this element that paints something.
  const paintedAncestor = (el) => {
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (paints(p)) return p;
    }
    return null;
  };
  // The part of a line the site does not cover: the highlight stops where the
  // line goes under the chat box or a panel. Null when the line is fully visible.
  const visibleBand = (el, r, pointerY) => {
    const covers = [];
    const probe = (x, y) => {
      const h = document.elementFromPoint(x, y);
      if (!h || h === el || el.contains(h)) return;
      const s = paintedAncestor(h);
      if (!s || s.contains(el)) return; // the line's own background, or an ancestor of it
      const sr = s.getBoundingClientRect();
      if (sr.bottom <= r.top || sr.top >= r.bottom) return; // not over this line
      covers.push(sr);
    };
    const x1 = Math.round(r.left + 3), x2 = Math.round(r.right - 3);
    const mid = Math.round(r.top + r.height / 2);
    probe(x1, r.top + 2); probe(x2, r.top + 2);
    probe(x1, mid); probe(x2, mid);
    probe(x1, r.bottom - 2); probe(x2, r.bottom - 2);
    if (!covers.length) return null;
    // cut the line into bands at the edges of the covers, keep the one under the pointer
    const edges = [r.top, r.bottom];
    for (const c of covers) {
      if (c.top > r.top && c.top < r.bottom) edges.push(c.top);
      if (c.bottom > r.top && c.bottom < r.bottom) edges.push(c.bottom);
    }
    edges.sort((a, b) => a - b);
    let best = null, bestScore = -1;
    for (let i = 0; i < edges.length - 1; i++) {
      const top = edges[i], bottom = edges[i + 1];
      if (bottom - top < 2) continue;
      const middle = (top + bottom) / 2;
      if (covers.some((c) => middle > c.top && middle < c.bottom)) continue; // under the cover
      const score = (pointerY != null && pointerY >= top && pointerY <= bottom ? 1e6 : 0) + bottom - top;
      if (score > bestScore) { bestScore = score; best = { top, bottom }; }
    }
    return best;
  };
  let hoverBand = null; // the visible part of the hovered line, cached while it stays put
  let hoverBandEl = null; // the line the band was measured on
  let hoverBandRect = null; // that line's box when it was measured
  let hoverRaf = 0; // pending "light the mark up" frame
  function showHover(hit, e) {
    clearTimeout(hideTimer);
    const same = hoverLine && hoverLine.el === hit.el;
    hoverLine = hit;
    const r = hit.el.getBoundingClientRect();
    // the highlight stops where the site's own UI covers the line
    if (hoverBandEl !== hit.el || !hoverBandRect || hoverBandRect.top !== r.top || hoverBandRect.height !== r.height) {
      hoverBand = visibleBand(hit.el, r, e ? e.clientY : null);
      hoverBandEl = hit.el;
      hoverBandRect = { top: r.top, height: r.height };
    }
    const band = hoverBand;
    Object.assign(hoverMark.style, {
      display: "block",
      left: `${r.left - 8}px`,
      top: `${band ? band.top : r.top - 3}px`,
      width: `${r.width + 16}px`,
      height: `${band ? band.bottom - band.top : r.height + 6}px`,
    });
    hoverMark.classList.toggle("hint", hintUses < 3);
    if (!same) {
      hoverMark.classList.remove("on");
      cancelAnimationFrame(hoverRaf);
      hoverRaf = requestAnimationFrame(() => hoverMark.classList.add("on"));
    }
  }
  function hideHoverSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hoverMark.classList.remove("on");
      hoverLine = null;
    }, 180);
    cancelAnimationFrame(hoverRaf);
  }
  const hitAt = (e) => {
    if (e.target === host) return null; // the mouse is on one of Margin's own notes
    let hit = lineAt(e.target);
    if (!hit) {
      // something transparent may sit on top of the text; look underneath it
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      // the surface the pointer is on, if it paints anything
      const surface = stack[0] ? paintedAncestor(stack[0]) : null;
      for (const el of stack) {
        if (el === host) return null;
        if (el === document.body || el === document.documentElement) continue;
        const cand = lineAt(el);
        if (!cand) continue;
        // the site's own UI covers this text: it is hidden, and a highlight
        // would paint over the surface the pointer is on
        if (surface && !surface.contains(cand.el)) continue;
        hit = cand;
        break;
      }
    }
    return hit;
  };
  window.addEventListener(
    "mousemove",
    (e) => {
      if (retired || !convKey || hidden || composer || drag) return hoverLine && hideHoverSoon();
      const hit = hitAt(e);
      if (hit) showHover(hit, e);
      else if (hoverLine) hideHoverSoon();
    },
    { passive: true, capture: true }
  );
  window.addEventListener(
    "dblclick",
    (e) => {
      if (retired || !convKey || hidden || e.detail > 2 || e.composedPath().includes(host)) return;
      clearTimeout(lineClickTimer);
      const hit = hitAt(e);
      if (!hit) return;
      getSelection().removeAllRanges(); // a double-click selects a word; we don't want that here
      selChip.style.display = "none";
      openComposer(hit.el, hit.msg, lineText(hit.el));
      hintUses++;
      chrome.storage.local.set({ dblUses: hintUses }).catch(() => {});
    },
    true
  );

  // Click a line that has a note: its note comes forward (and opens if folded away).
  window.addEventListener(
    "click",
    (e) => {
      if (retired || !convKey || hidden || e.detail !== 1 || e.composedPath().includes(host)) return;
      if (norm(String(getSelection())).length > 1) return; // you were selecting text
      const hit = lineAt(e.target);
      if (!hit) return;
      const mine = store.notes.filter((n) => anchorCache.get(n.id) === hit.el);
      if (!mine.length) return;
      // wait a moment: if this click is the start of a double-click, you're asking a new question instead
      clearTimeout(lineClickTimer);
      lineClickTimer = setTimeout(() => bringForward(mine), 280);
    },
    true
  );
  let lineClickTimer = 0;
  function bringForward(mine) {
    {
      const note = mine[(mine.findIndex((n) => n.id === focusedId) + 1) % mine.length]; // several notes on one line: each click brings the next
      if (note.state !== "open") note.state = "open";
      focusedId = note.id;
      renderNote(note);
      const rec = live.get(note.id);
      if (rec) {
        front(rec);
        rec.card.classList.remove("flash");
        void rec.card.offsetWidth;
        rec.card.classList.add("flash");
      }
      saveSoon();
    }
  }

  let selHit = null;
  document.addEventListener("mouseup", (e) => {
    if (retired || e.composedPath().includes(host) || e.detail >= 2) return; // double/triple clicks aren't "select some words"
    setTimeout(() => {
      const sel = getSelection();
      const text = sel && norm(sel.toString());
      if (!convKey || hidden || !text || text.length < 2 || !sel.rangeCount) {
        selChip.style.display = "none";
        return;
      }
      const start = sel.getRangeAt(0).startContainer;
      const hit = lineAt(start.nodeType === 1 ? start : start.parentElement);
      if (!hit) return (selChip.style.display = "none");
      selHit = { ...hit, quote: selectionText(sel).slice(0, 600) };
      const r = sel.getRangeAt(0).getBoundingClientRect();
      // beside the end of the selection, so it never covers the text you're asking about
      const rects = sel.getRangeAt(0).getClientRects();
      const last = rects[rects.length - 1] || r;
      const left = last.right + 10 + 130 < innerWidth ? last.right + 10 : Math.max(8, last.left - 140);
      Object.assign(selChip.style, { display: "block", left: `${left}px`, top: `${last.top + last.height / 2 - 14}px` });
    }, 0);
  });
  selChip.addEventListener("mousedown", (e) => e.preventDefault());
  selChip.addEventListener("click", () => {
    selChip.style.display = "none";
    if (selHit) openComposer(selHit.el, selHit.msg, selHit.quote);
  });

  // ---------- composer ----------
  function closeComposer() {
    if (composer) {
      ro.unobserve(composer.card);
      composer.card.remove();
    }
    composer = null;
    schedule();
  }
  // New notes start in Margin's own colour; with colour-coding on (Settings) you pick
  // a colour per note by clicking its dot. With it off, every note is drawn the same.
  const nextColor = () => COLORS[0];
  function openComposer(lineEl, msg, quote) {
    // claude.ai: fetch what the question will need while you type it
    if (site.name === "claude" && API && API.warm && !viaHelper({}) && isChatId(convKey)) API.warm(convKey);
    if (!welcomed) doneWelcome(); // you found it
    closeComposer();
    cancelAnimationFrame(hoverRaf);
    hoverMark.classList.remove("on");
    hoverLine = null;
    const accent = nextColor();
    const card = h("div", "card composer");
    card.style.setProperty("--accent", accent);
    let len = defaultLen;
    card.innerHTML = `
      <button class="x" data-act="cancel" title="Close (or just click anywhere else)">✕</button>
      <div class="quote">${quoteHtml(quote)}</div>
      <div class="compose">
        <div class="field"><textarea rows="1" placeholder="Ask about this line…"></textarea><button class="go send" title="Ask (Enter)">↑</button></div>
        <div class="chips">${QUICK.map((q) => `<button>${esc(q)}</button>`).join("")}</div>
        <div class="row">${lenHtml(len)}<button class="link" data-act="main">Ask in the main chat</button></div>
      </div>`;
    const ta = card.querySelector("textarea");
    liveField(ta);
    bindLen(card.querySelector(".len"), (v) => {
      len = v;
      ta.focus();
    });
    const go = (q) => {
      q = norm(q);
      if (!q) return ta.focus();
      const at = { lineEl, msg, quote };
      closeComposer();
      ask(at, q, accent, len);
    };
    card.querySelector(".go").onclick = () => go(ta.value);
    card.querySelectorAll(".chips button").forEach((b) => (b.onclick = () => go(b.textContent)));
    card.querySelector('[data-act="cancel"]').onclick = closeComposer;
    card.querySelector('[data-act="main"]').onclick = () => {
      askInMainChat(quote, ta.value);
      closeComposer();
    };
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        go(ta.value);
      } else if (e.key === "Escape") closeComposer();
    });
    INPUT_EVENTS.forEach((t) => ta.addEventListener(t, (e) => e.stopPropagation()));
    card.style.zIndex = String(++zTop + 1000);
    clip.appendChild(card);
    ro.observe(card);
    composer = { lineEl, msg, quote, card, accent };
    schedule();
    ta.focus();
    setTimeout(() => ta.focus(), 0);
  }

  function askInMainChat(quote, question) {
    const box = site.composer();
    if (!box) return toast("Couldn't find the chat box.");
    const typed = norm(box.tagName === "TEXTAREA" ? box.value : box.textContent);
    const text = `${typed ? "\n\n" : ""}> ${quote}\n\n${question || ""}`; // added after anything you'd already typed
    box.focus();
    if (box.tagName === "TEXTAREA") {
      box.value += text;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      const r = document.createRange();
      r.selectNodeContents(box);
      r.collapse(false);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      document.execCommand("insertText", false, text);
    }
  }

  // ---------- asking (through your own logged-in tab) ----------
  // Every note knows the whole conversation: all your messages and all answers
  // (on claude.ai straight from claude.ai, including the text of files you
  // attached), with the answer you're asking about marked. Follow-ups also get
  // whatever was added to the main chat since.
  const INTRO = "I'm studying our conversation and have a question about ONE specific part of one of your answers.";
  // How long an answer should be: Brief, Normal (as short as the question allows) or Deep.
  const LENGTHS = ["Brief", "Normal", "Deep"];
  const RULES_BY_LEN = [
    "Answer like a tiny note in the margin: one or two short sentences, under 40 words. Only the key point. Use $...$ for math. No preamble and no recap.",
    "Answer like a note in the margin: as short as the question allows. A quick question gets a few sentences; a question that needs depth gets the steps it needs. Focus on that part and use anything from our conversation that helps. Use $...$ for math. No preamble and no recap.",
    "Explain it thoroughly: walk through the reasoning step by step, add a small example if it helps, and connect it to the rest of our conversation (up to about 300 words). Use $...$ for math. No preamble and no recap.",
  ];
  const FOLLOW_BY_LEN = ["(Still about the same part. One or two sentences.)", "(Still about the same part. As short as this question allows.)", "(Still about the same part. Explain it thoroughly, step by step.)"];
  const lenOf = (note) => (note && Number.isInteger(note.len) && note.len >= 0 && note.len <= 2 ? note.len : defaultLen);
  const RULES_MARK = "{{MARGIN_RULES}}";
  const withRules = (s, note) => s.replace(RULES_MARK, RULES_BY_LEN[lenOf(note)]);
  let defaultLen = 1;
  let modelPref = ""; // claude.ai model for notes; "" = whatever claude.ai uses
  chrome.storage.local.get(["length", "model"]).then((r) => {
    if (Number.isInteger(r.length)) defaultLen = r.length;
    modelPref = r.model || "";
  }).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    if (ch.length && Number.isInteger(ch.length.newValue)) defaultLen = ch.length.newValue;
    if (ch.model) modelPref = ch.model.newValue || "";
  });
  // "claude-haiku-5-5-20260101" -> "Haiku 5.5"
  const modelName = (m) => {
    const x = String(m || "").match(/(opus|sonnet|haiku)[-_ ]?(\d+)(?:[-_.](\d{1,2}))?(?![\d])/i);
    return x ? `${x[1][0].toUpperCase()}${x[1].slice(1).toLowerCase()} ${x[2]}${x[3] ? `.${x[3]}` : ""}` : "";
  };
  const MARK = "  ← THE ANSWER MY QUESTION IS ABOUT";
  const CAP = site.usesHelper ? 60000 : 120000; // characters of conversation sent along

  function domTranscript() {
    const users = site.userMessages().filter((u, _, all) => !host.contains(u) && !all.some((o) => o !== u && o.contains(u)));
    const asst = site.assistantMessages();
    const items = [...asst.map((el) => ({ role: "assistant", el })), ...users.filter((u) => !asst.some((a) => a.contains(u) || u.contains(a))).map((el) => ({ role: "user", el }))];
    items.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    // text is read only when needed (it's the slow part, and claude.ai's own copy usually wins)
    return items.map(({ role, el }) => ({
      role,
      el,
      get text() {
        if (this._t == null) this._t = role === "assistant" ? linesOf(el).map((l) => (l.matches("li") ? "- " : "") + lineText(l)).join("\n\n") : (el.innerText || el.textContent || "").trim();
        return this._t;
      },
    }));
  }

  // The conversation as Markdown. Too long? Keep the start, the marked answer,
  // and as much around it as fits.
  function transcriptMd(msgs, mark, cap) {
    const parts = msgs.map((m, i) => {
      let t = `## ${m.role === "user" ? "Me" : "You"}${i === mark ? MARK : ""}\n\n${m.text}`;
      for (const f of m.files || []) t += `\n\n[file I attached: ${f.name}]\n${f.text}`;
      return t;
    });
    const total = parts.reduce((a, t) => a + t.length + 2, 0);
    if (total <= cap) return parts.join("\n\n");
    const cut = (t, n) => (t.length > n ? `${t.slice(0, n)}\n[…]` : t);
    const keep = new Map();
    let used = 0;
    const take = (i, n) => {
      if (i < 0 || i >= parts.length || keep.has(i)) return true;
      const t = cut(parts[i], n);
      if (used + t.length > cap) return false;
      keep.set(i, t);
      used += t.length + 2;
      return true;
    };
    take(mark, cap * 0.45);
    take(0, cap * 0.15);
    for (let d = 1; d < parts.length; d++) {
      const a = take(mark - d, cap * 0.2);
      const b = take(mark + d, cap * 0.2);
      if (!a && !b) break;
    }
    const out = [];
    let gap = 0;
    for (let i = 0; i < parts.length; i++) {
      if (keep.has(i)) {
        if (gap) out.push(`[… ${gap} message${gap > 1 ? "s" : ""} left out …]`);
        gap = 0;
        out.push(keep.get(i));
      } else gap++;
    }
    if (gap) out.push(`[… ${gap} message${gap > 1 ? "s" : ""} left out …]`);
    return out.join("\n\n");
  }

  // Only classic claude.ai chats (/chat/<uuid>) can be read through claude.ai's chat API.
  const isChatId = (k) => !!k && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  async function conversationFor(msg) {
    const dom = domTranscript();
    let msgs = dom;
    let mark = dom.findIndex((m) => m.el === msg);
    if (site.name === "claude" && API && API.transcript && isChatId(convKey)) {
      try {
        const api = await within(API.transcript(convKey), 5000);
        const apiA = api.filter((m) => m.role === "assistant");
        const domA = dom.filter((m) => m.role === "assistant").length;
        const k = site.assistantMessages().indexOf(msg);
        // the page may only show the latest messages; line the two up from the end
        if (apiA.length && apiA.length >= domA && k >= 0) {
          const target = apiA[apiA.length - domA + k];
          if (target && target.text) {
            msgs = api;
            mark = api.indexOf(target);
          }
        }
      } catch {
        /* the page's own copy is good enough */
      }
    }
    return { doc: transcriptMd(msgs, mark, CAP), domCount: dom.length };
  }

  // Context lives in memory only (it can be big); after a reload it's rebuilt from the page.
  const contexts = new Map(); // note id -> { doc, inline, api }
  function makeContext(note, doc) {
    const part = `<the_part_i_mean>\n${note.quote}\n</the_part_i_mean>`;
    const q = `My question about that part: ${note.turns[0].q}`;
    const c = {
      doc,
      inline: [INTRO, `<conversation>\n${doc}\n</conversation>`, part, q, RULES_MARK].join("\n\n"),
      api: [INTRO, "Our whole conversation so far is attached as conversation.md; the answer my question is about is marked in it.", part, q, RULES_MARK].join("\n\n"),
    };
    contexts.set(note.id, c);
    return c;
  }
  async function contextOf(note) {
    if (contexts.has(note.id)) return contexts.get(note.id);
    const a = findAnchor(note);
    const msg = a && msgOf(a);
    if (msg && msg !== a) {
      const { doc } = await conversationFor(msg);
      return makeContext(note, doc);
    }
    return makeContext(note, `## You${MARK}\n\n${note.quote}`);
  }
  // What happened in the main chat since this note last looked.
  function newSince(note) {
    const dom = domTranscript();
    if (!note.domCount || dom.length <= note.domCount) return "";
    const fresh = dom.slice(note.domCount);
    note.domCount = dom.length;
    return `(Our main conversation has continued since I first asked. The new messages:)\n<new_messages>\n${transcriptMd(fresh, -1, 30000)}\n</new_messages>\n\n`;
  }

  // One side chat per main chat, even when two questions are asked at once.
  function ensureSideConversation() {
    const st = store; // the chat that asked, even if you switch chats while this runs
    if (st.sideConvId) return Promise.resolve(st.sideConvId);
    if (!st.sidePromise) st.sidePromise = createSideConversation(st).finally(() => (st.sidePromise = null));
    return st.sidePromise;
  }
  async function createSideConversation(st) {
    const key = convKey;
    const title = site.title();
    // the side chat goes into the same Project as the chat you're studying [margin:projects]
    const project = isChatId(key) ? await API.projectOf(key).catch(() => null) : null;
    const id = await API.createConversation(`✎ Margin notes · ${title}`.slice(0, 120), { projectUuid: project && project.uuid });
    st.sideConvId = id;
    st.sideProject = project;
    if (st === store) saveSoon();
    else if (key) chrome.storage.local.get(storageKey(key)).then((r) => {
      const d = r[storageKey(key)] || { notes: [] };
      chrome.storage.local.set({ [storageKey(key)]: { ...d, sideConvId: id, sideProject: project } });
    }).catch(() => {});
    return id;
  }

  async function ask(at, question, accent, len) {
    const note = {
      len: Number.isInteger(len) ? len : defaultLen,
      id: uid(),
      msgIndex: site.assistantMessages().indexOf(at.msg),
      lineText: lineText(at.lineEl),
      quote: at.quote,
      color: accent,
      turns: [{ q: question, a: "" }],
      lastUuid: null,
      state: "open",
      mode: "dock",
      createdAt: Date.now(),
    };
    anchorCache.set(note.id, at.lineEl);
    store.notes.push(note);
    focusedId = note.id;
    note.busy = true;
    renderNote(note);
    // the side chat is set up at the same time as the conversation is gathered
    if (site.name === "claude" && API && !viaHelper(note)) ensureSideConversation().catch(() => {});
    const { doc, domCount } = await conversationFor(at.msg);
    note.domCount = domCount;
    makeContext(note, doc);
    saveSoon();
    await runTurn(note);
  }

  async function followUp(note, question) {
    note.turns.push({ q: question, a: "" });
    if (note.state !== "open") note.state = "open";
    await runTurn(note);
  }

  // claude.ai: use its private API (fast, streams, keeps a side chat). If that API
  // fails for a reason other than login or limits, ask through a background
  // claude.ai tab instead, the same way Margin always does on ChatGPT and Gemini.
  // After claude.ai's API answers in a way Margin doesn't understand, questions go
  // through a claude.ai tab for a few minutes; then the API is tried again.
  let apiBrokenUntil = 0;
  const viaHelper = (note) => site.usesHelper || Date.now() < apiBrokenUntil || note.viaHelper;
  const transient = (e) => e && (e.status >= 500 || (!e.status && /failed to fetch|network|timeout|aborted|overloaded/i.test(String(e.message))));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ChatGPT: the "g-p-…" project in the address; claude.ai: the main chat's project; Gemini: none
  const helperProject = () =>
    (site.name === "chatgpt" ? (location.pathname.match(/^\/g\/(g-p-[^/]+)\//) || [])[1] : site.name === "claude" ? store.sideProject && store.sideProject.uuid : null) || null;
  // the first time, say why a tab of the site appears
  let helperExplained = true;
  chrome.storage.local.get("helperExplained").then((r) => (helperExplained = !!r.helperExplained)).catch(() => {});
  function explainHelper() {
    if (helperExplained || !site.usesHelper) return;
    helperExplained = true;
    chrome.storage.local.set({ helperExplained: true }).catch(() => {});
    toast(`Margin asks ${site.label} in a background tab. Leave it open; it closes by itself when you're done.`, 9000);
  }
  async function askHelper(note, follow, onText) {
    explainHelper();
    const ctx = await contextOf(note);
    // If the helper tab no longer holds this note's chat, it starts over with everything.
    const past = note.turns.slice(0, -1).map((t) => `Earlier I asked: ${t.q}\nYou said: ${t.a}`).join("\n\n");
    const inline = withRules(ctx.inline, note);
    const fullPrompt = follow == null ? inline : `${inline}\n\n${past}\n\nNow: ${follow}`;
    const res = await window.MarginHelper.send({ key: note.id, prompt: follow == null ? inline : follow, fullPrompt, onText, project: helperProject() });
    if (res && res.chatUrl) note.chatUrl = res.chatUrl;
    return res;
  }

  // claude.ai with the model you picked in Settings; if claude.ai won't take it, its own default.
  async function apiSend(opts) {
    const model = modelPref || null;
    if (!model) return API.send(opts);
    try {
      return await API.send({ ...opts, model });
    } catch (e) {
      if (!(e.status >= 400 && e.status < 500) || e.status === 401 || e.status === 403 || e.status === 429) throw e;
      if (!apiSend.warned) {
        apiSend.warned = true;
        toast(`claude.ai didn't accept ${modelName(model) || model}, so this note uses your usual model.`, 6000);
      }
      return API.send(opts);
    }
  }
  async function askApi(note, follow, onText) {
    // a note's follow-ups continue in the side chat its first answer came from
    const convId = (follow != null && note.lastUuid && note.convId) || (await ensureSideConversation());
    if (follow != null && note.lastUuid) {
      try {
        return await apiSend({ convId, prompt: follow, parentUuid: note.lastUuid, onText });
      } catch (e) {
        if (e.status !== 404) throw e;
        if (store.sideConvId === convId) store.sideConvId = null; // the side chat was deleted: start over below with everything
        note.lastUuid = null;
        note.convId = null;
      }
    }
    const ctx = await contextOf(note);
    const past = note.turns.slice(0, -1).map((t) => `Earlier I asked: ${t.q}\nYou said: ${t.a}`).join("\n\n");
    const tail = follow == null ? "" : `\n\n${past}\n\nNow: ${follow}`;
    const id = store.sideConvId ? convId : await ensureSideConversation();
    try {
      // the conversation goes along as a file, like one you'd drop into claude.ai
      return await apiSend({ convId: id, prompt: withRules(ctx.api, note) + tail, parentUuid: null, onText, attachments: [{ name: "conversation.md", text: ctx.doc }] });
    } catch (e) {
      if (e.status === 404 && store.sideConvId) {
        store.sideConvId = null;
        return apiSend({ convId: await ensureSideConversation(), prompt: withRules(ctx.inline, note) + tail, parentUuid: null, onText });
      }
      if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403 && e.status !== 429) {
        // claude.ai didn't take the file: put the conversation in the message itself
        return apiSend({ convId: id, prompt: withRules(ctx.inline, note) + tail, parentUuid: null, onText });
      }
      throw e;
    }
  }

  async function runTurn(note) {
    const turn = note.turns[note.turns.length - 1];
    const first = note.turns.length === 1;
    const home = store;
    const homeKey = convKey;
    note.busy = true;
    note.error = null;
    renderNote(note);
    const onText = (t) => {
      turn.a = t;
      renderNote(note, true);
    };
    try {
      const follow = first ? null : `${newSince(note)}${turn.q}\n\n${FOLLOW_BY_LEN[lenOf(note)]}`;
      if (viaHelper(note)) {
        const res = await askHelper(note, follow, onText);
        turn.a = res.text || turn.a;
      } else {
        const viaApi = async () => {
          const res = await askApi(note, follow, onText);
          turn.a = res.text || turn.a;
          note.lastUuid = res.assistantUuid || note.lastUuid;
          if (res.model) note.model = res.model;
          if (res.assistantUuid) note.convId = res.convId || note.convId || store.sideConvId;
          if (!turn.a) throw Object.assign(new Error("empty answer"), { status: 0 });
        };
        try {
          try {
            await viaApi();
          } catch (e) {
            if (!transient(e)) throw e;
            // claude.ai is busy or the network blinked: wait a moment and try once more
            turn.a = "";
            renderNote(note, true);
            await sleep(1500);
            await viaApi();
          }
        } catch (e) {
          if (e.status === 401 || e.status === 403 || e.status === 429 || isDeadContext(e) || transient(e)) throw e;
          apiBrokenUntil = Date.now() + 5 * 60e3;
          note.viaHelper = true;
          turn.a = "";
          const res = await askHelper(note, follow, onText);
          turn.a = res.text || turn.a;
        }
      }
    } catch (e) {
      note.error = explain(e);
    }
    note.busy = false;
    if (store !== home) return finishedElsewhere(note, homeKey);
    renderNote(note);
    saveSoon();
  }
  // You switched to another chat while this answer was arriving: save it with
  // the chat it belongs to (and show it, if you've come back to that chat).
  async function finishedElsewhere(note, key) {
    if (!key) return;
    const done = { turns: note.turns, lastUuid: note.lastUuid, chatUrl: note.chatUrl, viaHelper: note.viaHelper, error: note.error };
    const here = convKey === key && byId(note.id);
    if (here) {
      Object.assign(here, done);
      renderNote(here);
      return saveSoon();
    }
    const s = await load(key);
    const n = s.notes.find((x) => x.id === note.id);
    if (!n) return; // deleted meanwhile
    if (convKey === key && byId(note.id)) return finishedElsewhere(note, key); // came back while loading
    Object.assign(n, done);
    persist(key, s);
  }

  const isDeadContext = (e) => /context invalidated|Extension context|Receiving end does not exist|background part isn't running/i.test(String(e && e.message));

  function explain(e) {
    if (isDeadContext(e)) return "Margin was just updated or reloaded. Reload this tab (F5) and ask again.";
    if (site.usesHelper) return e.message || `${site.label} didn't answer.`;
    if (!e.status && e.message) return e.message;
    if (e.status === 401 || e.status === 403) return "You don't seem to be logged in to claude.ai in this tab.";
    if (e.status === 429) return "You've hit your Claude usage limit for now. Try again later, or ask in the main chat.";
    if (transient(e)) return "Claude is busy right now. Try again in a moment.";
    return `Couldn't reach Claude (${e.message}). claude.ai may have changed something; please open an issue.`;
  }

  // ---------- notes: one sticky note per question ----------
  const byId = (id) => store.notes.find((n) => n.id === id);
  const sideChatUrl = (note) => (/^https:\/\/(chatgpt\.com|claude\.ai|gemini\.google\.com)\//.test(note.chatUrl || "") ? note.chatUrl : null) || (site.name === "claude" && !note.viaHelper && store.sideConvId ? `/chat/${store.sideConvId}` : null);

  const SKELETON = '<div class="skel" aria-label="Thinking"><i></i><i></i><i></i></div>';
  // A three-step length slider: Brief · Normal · Deep. Small, but you can drag it.
  const lenHtml = (v, compact) =>
    `<div class="len${compact ? " compact" : ""}" data-len="${v}" role="slider" tabindex="0" aria-label="Answer length" aria-valuemin="0" aria-valuemax="2" aria-valuenow="${v}" aria-valuetext="${LENGTHS[v]}" title="Answer length: ${LENGTHS[v]}">` +
    `<span class="len-track"><i></i><i></i><i></i><b class="len-thumb"></b></span><span class="len-name">${LENGTHS[v]}</span></div>`;
  function bindLen(el, onChange) {
    if (!el) return;
    const set = (v) => {
      v = Math.max(0, Math.min(2, v));
      if (String(v) === el.dataset.len) return;
      el.dataset.len = String(v);
      el.setAttribute("aria-valuenow", String(v));
      el.setAttribute("aria-valuetext", LENGTHS[v]);
      el.title = `Answer length: ${LENGTHS[v]}`;
      el.querySelector(".len-name").textContent = LENGTHS[v];
      onChange(v);
    };
    const track = el.querySelector(".len-track");
    const at = (x) => {
      const r = track.getBoundingClientRect();
      return Math.round(((x - r.left) / Math.max(1, r.width)) * 2);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.target.closest(".len-track")) return set((Number(el.dataset.len) + 1) % 3); // the word: next length
      set(at(e.clientX));
      const mv = (ev) => set(at(ev.clientX));
      const up = () => (removeEventListener("pointermove", mv, true), removeEventListener("pointerup", up, true));
      addEventListener("pointermove", mv, true);
      addEventListener("pointerup", up, true);
    });
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") set(Number(el.dataset.len) - 1);
      else if (e.key === "ArrowRight" || e.key === "ArrowUp") set(Number(el.dataset.len) + 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
  // Grow a text box with what you type, and show the send arrow once there's something to send.
  function liveField(input) {
    const field = input.closest(".field");
    const sync = () => {
      field.classList.toggle("has-text", !!norm(input.value));
      if (input.tagName === "TEXTAREA") {
        input.style.height = "auto";
        input.style.height = `${Math.min(140, input.scrollHeight)}px`;
      }
    };
    input.addEventListener("input", sync);
    sync();
    return sync;
  }

  function turnsHtml(note) {
    return note.turns
      .map((t, i) => {
        const last = i === note.turns.length - 1;
        const a = t.a ? renderMd(t.a) : last && note.busy ? SKELETON : "";
        return `<div class="q">${esc(t.q)}</div><div class="a">${a}</div>`;
      })
      .join("");
  }

  function recFor(note) {
    let rec = live.get(note.id);
    if (rec) return rec;
    const card = h("div", "card");
    card.dataset.id = note.id;
    const pin = h("div", "pin");
    pin.title = "Show this note";
    rec = { card, pin };
    live.set(note.id, rec);
    clip.append(card, pin);
    ro.observe(card);
    pin.onclick = () => {
      const n = byId(card.dataset.id);
      if (!n) return;
      n.state = n.state === "open" ? "folded" : "open";
      focusedId = n.id;
      front(rec);
      renderNote(n);
      saveSoon();
    };
    // One set of listeners per card; buttons say what they do with data-act.
    card.addEventListener("click", (e) => onCardClick(e, byId(card.dataset.id), rec));
    card.addEventListener("pointerdown", (e) => onCardPointerDown(e, byId(card.dataset.id), rec));
    // The pop-in and flash animations play once. Without this they replay whenever
    // the card is shown again or a drag ends (the animation property changes back).
    card.addEventListener("animationend", (e) => {
      if (e.target !== card) return;
      if (e.animationName === "pop") card.classList.add("seen");
      if (e.animationName === "flash") card.classList.remove("flash");
    });
    card.addEventListener("dblclick", (e) => {
      const n = byId(card.dataset.id);
      if (n && e.target.closest(".head") && !e.target.closest("button") && n.mode !== "dock") dock(n);
    });
    card.addEventListener("keydown", (e) => {
      const input = e.target.closest && e.target.closest(".foot input");
      if (!input) return;
      e.stopPropagation();
      const n = byId(card.dataset.id);
      if (e.key === "Enter" && n && norm(input.value) && !n.busy) {
        const q = norm(input.value);
        input.value = "";
        const r2 = live.get(n.id);
        if (r2) r2.refocus = true; // you can type the next follow-up straight away
        followUp(n, q);
      } else if (e.key === "Escape") input.blur();
    });
    INPUT_EVENTS.forEach((t) => card.addEventListener(t, (e) => e.target.closest && e.target.closest("input, textarea") && e.stopPropagation()));
    return rec;
  }

  function destroyRec(id) {
    const rec = live.get(id);
    if (!rec) return;
    ro.unobserve(rec.card);
    rec.card.remove();
    rec.pin.remove();
    live.delete(id);
  }

  function renderNote(note, streamingOnly) {
    if (!store.notes.includes(note)) return; // deleted (an answer may still be arriving)
    const rec = recFor(note);
    const { card } = rec;
    card.style.setProperty("--accent", colorOf(note));
    rec.pin.style.background = colorOf(note);
    card.classList.toggle("folded", note.state === "folded");
    card.classList.toggle("expanded", !!note.expanded);
    card.classList.toggle("free", note.mode === "free");
    card.classList.toggle("pinned", note.mode === "pin");
    card.classList.toggle("busy", !!note.busy);
    card.classList.toggle("sized", !!note.h && note.state === "open");
    const turnsEl = card.querySelector(".turns");
    if (streamingOnly && turnsEl) {
      // an answer arriving word by word: redraw only its own text, at most once a frame
      if (rec.streamFrame) return;
      rec.streamFrame = requestAnimationFrame(() => {
        rec.streamFrame = 0;
        if (!card.isConnected || live.get(note.id) !== rec) return;
        const body = card.querySelector(".body");
        const lastA = turnsEl.lastElementChild;
        if (!body || !lastA || !lastA.classList.contains("a")) return;
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
        const t = note.turns[note.turns.length - 1].a;
        lastA.innerHTML = t ? renderMd(t) : SKELETON;
        if (atEnd) body.scrollTop = body.scrollHeight;
        barSoon();
      });
      return;
    }
    if (rec.streamFrame) rec.streamFrame = (cancelAnimationFrame(rec.streamFrame), 0);
    // keep whatever you were typing in the follow-up box
    const oldInput = card.querySelector(".foot input");
    const oldBody = card.querySelector(".body");
    if (oldBody) rec.bodyScroll = oldBody.scrollTop;
    const typed = oldInput ? oldInput.value : "";
    const hadFocus = oldInput && shadow.activeElement === oldInput;
    const last = note.turns[note.turns.length - 1];
    const link = sideChatUrl(note);
    const title = `Asked: ${note.turns[0].q}`;
    card.innerHTML = `
      <div class="head" title="Drag to move · click the title to fold · double-click to put it back">
        ${useColors ? '<button class="dot" data-act="color" title="Colour"></button>' : '<span class="dot plain"></span>'}
        <div class="title" data-act="fold"><b>${esc(note.turns[0].q)}</b></div>
        ${note.mode !== "dock" ? '<button class="hb" data-act="dock" title="Back beside its line">↺</button>' : ""}
        <button class="hb" data-act="expand" title="${note.expanded ? "Make it smaller" : "Make it bigger"}">${note.expanded ? "⤡" : "⤢"}</button>
        <button class="hb${note.mode === "pin" ? " on" : ""}" data-act="pin" title="${note.mode === "pin" ? "Unpin (it goes back to scrolling with the answer)" : "Pin to the screen: it stays put while you scroll"}">📌</button>
        <button class="hb" data-act="min" title="Hide (it stays in your notes list, bottom right)">–</button>
        <button class="hb" data-act="del" title="Delete this note">✕</button>
      </div>
      <div class="body">
        <div class="quote" data-act="goto" title="Scroll to this line">On: ${quoteHtml(note.quote)}</div>
        <div class="turns">${turnsHtml(note)}</div>
        ${!note.busy && !note.error && last.a ? `<div class="more">${MORE.map((m) => `<button data-more="${esc(m)}">${esc(m)}</button>`).join("")}</div>` : ""}
        ${!note.busy && last.a ? `<div class="meta">${esc([site.name === "claude" && !note.viaHelper ? modelName(note.model) || "Claude" : site.label, LENGTHS[lenOf(note)]].join(" · "))}</div>` : ""}
        ${note.error ? `<div class="err">${esc(note.error)} ${viaHelper(note) ? `<button class="link" data-act="peek">Show me the ${site.label} tab</button> · ` : ""}<button class="link" data-act="main">Ask in main chat</button> · <button class="link" data-act="retry">Try again</button></div>` : ""}
      </div>
      <div class="foot">
        <div class="field"><input placeholder="Follow up…" ${note.busy ? "disabled" : ""}/><button class="go" data-act="send" title="Ask (Enter)">↑</button></div>
        ${lenHtml(lenOf(note), true)}
        ${link ? `<a class="icon" data-act="open-chat" href="${esc(link)}" target="_blank" rel="noopener" title="Open this note's chat on ${site.label}">↗</a>` : ""}
        <button class="icon" data-act="copy" title="Copy this note">⧉</button>
      </div>
      <div class="grip" title="Drag to resize"></div>`;
    card.querySelector(".head").setAttribute("aria-label", title);
    const input = card.querySelector(".foot input");
    input.value = typed;
    liveField(input);
    bindLen(card.querySelector(".foot .len"), (v) => {
      note.len = v;
      saveSoon();
      const m = card.querySelector(".meta");
      if (m) m.textContent = m.textContent.replace(/[^·]+$/, ` ${LENGTHS[v]}`);
    });
    const b = card.querySelector(".body");
    if (hadFocus || (rec.refocus && !note.busy)) {
      input.focus({ preventScroll: true });
      if (!note.busy) rec.refocus = false;
    }
    // jump to the end only when there's something new to read; otherwise keep your place
    const turnsNow = `${note.turns.length}|${!!note.busy}`;
    if (rec.turnsSeen !== turnsNow) {
      rec.turnsSeen = turnsNow;
      b.scrollTop = b.scrollHeight;
    } else b.scrollTop = rec.bodyScroll || 0;
    applySize(note, rec);
    schedule();
    barSoon();
  }

  function applySize(note, rec) {
    const sized = note.h && note.state === "open";
    setS(rec.card, "height", sized ? `${note.h}px` : "");
  }

  function front(rec) {
    rec.z = ++zTop;
    rec.card.style.zIndex = String(rec.z);
  }

  function setFocus(note) {
    if (focusedId === note.id) return;
    focusedId = note.id;
    barSoon();
    schedule();
  }

  function onCardClick(e, note, rec) {
    if (!note) return;
    const more = e.target.closest("[data-more]");
    if (more) return !note.busy && followUp(note, more.dataset.more);
    const actEl = e.target.closest("[data-act]");
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (rec.justDragged && act === "fold") return;
    switch (act) {
      case "fold":
        // The first click of a double-click re-renders the header, so the browser
        // never sends a dblclick: treat the second click on the title as one.
        if (e.detail === 2 && note.mode !== "dock") {
          note.state = note.state === "open" ? "folded" : "open"; // undo the first click
          return dock(note);
        }
        note.state = note.state === "open" ? "folded" : "open";
        break;
      case "color":
        return openPalette(note, actEl);
      case "expand": {
        note.expanded = !note.expanded;
        note.w = note.h = null; // a fresh size, not the one you dragged to
        if (note.state !== "open") note.state = "open";
        const r = rec.card.getBoundingClientRect();
        if (note.expanded && note.mode === "dock" && innerWidth - 16 - r.left < 540) {
          // no room in the margin: it opens up over the page, right-aligned, until you shrink it
          const w = Math.min(560, innerWidth - 32);
          toFree(note, { left: innerWidth - 16 - w, top: r.top });
          note.w = w;
          note.wasDocked = true;
        } else if (!note.expanded && note.wasDocked && note.mode === "free") {
          note.wasDocked = false;
          return dock(note);
        }
        break;
      }
      case "pin":
        if (note.mode === "pin") {
          const r = rec.card.getBoundingClientRect();
          const a = findAnchor(note);
          const ar = a && a.getBoundingClientRect();
          // its line is near: it stays where it is and scrolls with it; otherwise back next to its line
          if (!(ar && ar.bottom > -200 && ar.top < innerHeight + 200 && toFree(note, r))) dock(note);
        } else {
          const r = rec.card.getBoundingClientRect();
          note.mode = "pin";
          note.scr = { x: Math.round(r.left), y: Math.round(r.top) };
          if (!note.w) note.w = Math.round(r.width);
          toast("Pinned: this note stays on screen while you scroll.", 2500);
        }
        break;
      case "dock":
        return dock(note);
      case "min":
        note.state = "min";
        toast("Hidden. It's in ✎ Margin, bottom right.", 2500);
        break;
      case "del":
        return removeNote(note);
      case "goto":
        return jump(note.id, { keepState: true });
      case "send": {
        const input = rec.card.querySelector(".foot input");
        const q = norm(input && input.value);
        if (!q || note.busy) return;
        input.value = "";
        rec.refocus = true;
        followUp(note, q);
        return;
      }
      case "copy": {
        const text = [`On: ${note.quote}`, ...note.turns.map((t) => `Q: ${t.q}\nA: ${t.a}`)].join("\n\n");
        navigator.clipboard.writeText(text).then(
          () => {
            actEl.textContent = "✓";
            actEl.classList.add("done");
            setTimeout(() => {
              actEl.textContent = "⧉";
              actEl.classList.remove("done");
            }, 1400);
          },
          () => toast("Couldn't copy.")
        );
        return;
      }
      case "peek":
        window.MarginHelper.show(helperProject()).then((shown) => {
          if (!shown) actEl.textContent = `(the ${site.label} tab was closed; Try again opens a new one)`;
        });
        return;
      case "retry": {
        if (note.busy) return;
        note.turns[note.turns.length - 1].a = "";
        runTurn(note);
        return;
      }
      case "main":
        return askInMainChat(note.quote, note.turns[note.turns.length - 1].q);
      default:
        return;
    }
    renderNote(note);
    saveSoon();
  }

  // Put a note where it is on screen, but tied to its line so it scrolls with it.
  function toFree(note, r) {
    const a = findAnchor(note);
    if (!a) return false;
    const ar = a.getBoundingClientRect();
    const mr = colRect(a);
    note.mode = "free";
    note.off = { dx: Math.round(r.left - mr.left), dy: Math.round(r.top - ar.top) };
    if (!note.w) note.w = Math.round(r.width);
    return true;
  }

  function dock(note) {
    note.mode = "dock";
    note.w = note.h = null;
    note.expanded = false;
    if (note.state === "min") note.state = "open";
    renderNote(note);
    saveSoon();
  }

  function removeNote(note) {
    const idx = store.notes.indexOf(note);
    if (idx < 0) return;
    store.notes.splice(idx, 1);
    destroyRec(note.id);
    contexts.delete(note.id);
    if (viaHelper(note) && window.MarginHelper) window.MarginHelper.forget(note.id);
    if (focusedId === note.id) focusedId = null;
    saveSoon();
    schedule();
    barSoon();
    const key = convKey;
    toast("Note deleted.", 6000, {
      label: "Undo",
      run: () => {
        if (convKey !== key || byId(note.id)) return; // you've moved on to another chat
        store.notes.splice(Math.min(idx, store.notes.length), 0, note);
        renderNote(note);
        saveSoon();
      },
    });
  }

  // ---------- colour palette ----------
  let palette = null;
  function closePalette() {
    if (palette) palette.remove();
    palette = null;
  }
  function openPalette(note, dotEl) {
    if (palette && palette.dataset.id === note.id) return closePalette();
    closePalette();
    palette = h("div", "palette");
    palette.dataset.id = note.id;
    palette.innerHTML = COLORS.map((c, i) => `<button class="sw${c === note.color ? " on" : ""}" data-c="${c}" title="${COLOR_NAMES[i]}" style="background:${c}"></button>`).join("");
    palette.onclick = (e) => {
      const sw = e.target.closest("[data-c]");
      if (!sw) return;
      note.color = sw.dataset.c;
      closePalette();
      renderNote(note);
      saveSoon();
    };
    const r = dotEl.getBoundingClientRect();
    root.appendChild(palette);
    // below the dot, or above it when there's no room at the bottom of the screen
    const ph = palette.offsetHeight;
    const top = r.bottom + 6 + ph > innerHeight - 8 ? Math.max(8, r.top - 6 - ph) : r.bottom + 6;
    Object.assign(palette.style, { left: `${Math.max(8, Math.min(r.left - 6, innerWidth - palette.offsetWidth - 8))}px`, top: `${top}px` });
    palette._dot = dotEl;
    palette._top = r.top;
  }
  // the palette doesn't follow its note, so it goes away when the page scrolls
  // things that point at a spot on the page don't follow it when it scrolls: put them away
  addEventListener(
    "scroll",
    () => {
      // (sites fire scroll events for tiny shifts too; only a real scroll closes the palette)
      if (palette && (!palette._dot.isConnected || Math.abs(palette._dot.getBoundingClientRect().top - palette._top) > 24)) closePalette();
      if (selChip.style.display !== "none") selChip.style.display = "none";
      if (hoverLine) {
        clearTimeout(hideTimer);
        hoverMark.classList.remove("on");
        hoverLine = null;
      }
    },
    { capture: true, passive: true }
  );
  window.addEventListener(
    "pointerdown",
    (e) => {
      const path = e.composedPath();
      if (palette && !path.includes(palette)) closePalette();
      // Opened the question box by accident? Click anywhere else and it's gone,
      // unless you've started typing.
      if (composer && !path.includes(composer.card) && !norm(composer.card.querySelector("textarea").value)) closeComposer();
    },
    true
  );

  // ---------- drag to move, drag the corner to resize ----------
  let drag = null;
  function onCardPointerDown(e, note, rec) {
    if (!note) return;
    front(rec);
    setFocus(note);
    if (e.button !== 0) return;
    if (e.target.closest(".grip")) return startDrag(e, note, rec, "resize");
    if (e.target.closest(".head") && !e.target.closest("button")) startDrag(e, note, rec, "move");
  }
  function startDrag(e, note, rec, kind) {
    e.preventDefault(); // no text selection while dragging
    const card = rec.card;
    const r0 = card.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) {
        moved = true;
        drag = { note, rec, kind };
        card.classList.add(kind === "move" ? "dragging" : "resizing");
        setS(card, "width", `${Math.round(r0.width)}px`);
        hoverMark.classList.remove("on");
      }
      if (kind === "move") {
        setS(card, "left", `${Math.round(Math.max(-r0.width + 60, Math.min(r0.left + dx, innerWidth - 60)))}px`);
        setS(card, "top", `${Math.round(Math.max(0, Math.min(r0.top + dy, innerHeight - 30)))}px`);
      } else {
        setS(card, "width", `${Math.round(Math.max(220, Math.min(r0.width + dx, innerWidth - r0.left - 8)))}px`);
        setS(card, "height", `${Math.round(Math.max(110, Math.min(r0.height + dy, innerHeight - r0.top - 8)))}px`);
        card.classList.add("sized");
      }
      schedule();
    };
    const up = () => {
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("pointercancel", up, true);
      if (!moved) return;
      drag = null;
      // Measure before removing the drag classes: that can restart the card's
      // pop-in animation, whose scale would skew the saved position and size.
      const r = card.getBoundingClientRect();
      card.classList.remove("dragging", "resizing");
      rec.justDragged = true;
      setTimeout(() => (rec.justDragged = false), 0);
      if (kind === "move") {
        if (note.mode === "pin") note.scr = { x: Math.round(r.left), y: Math.round(r.top) };
        else if (!toFree(note, r)) {
          note.mode = "pin";
          note.scr = { x: Math.round(r.left), y: Math.round(r.top) };
        }
        if (!note.w) note.w = Math.round(r.width);
      } else {
        note.w = Math.round(r.width);
        note.h = Math.round(r.height);
        if (note.state !== "open") note.state = "open";
      }
      renderNote(note);
      saveSoon();
    };
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", up, true);
    addEventListener("pointercancel", up, true);
  }

  // ---------- the notes bar ----------
  const bar =
    window.MarginBar &&
    window.MarginBar.create({
      mount: barMount,
      label: site.label,
      getNotes: () =>
        store.notes.map((n, i) => ({
          id: n.id,
          index: i + 1,
          color: colorOf(n),
          title: n.turns[0].q,
          quote: n.quote,
          busy: !!n.busy,
          error: !!n.error,
          pinned: n.mode === "pin",
          hidden: n.state === "min",
          focused: n.id === focusedId,
        })),
      actions: {
        jump: (id) => jump(id),
        toggleHidden: (id) => {
          const n = byId(id);
          if (!n) return;
          n.state = n.state === "min" ? "open" : "min";
          if (n.state === "open") {
            focusedId = n.id;
            const rec = live.get(n.id);
            if (rec) front(rec);
          }
          renderNote(n);
          saveSoon();
        },
        remove: (id) => {
          const n = byId(id);
          if (n) removeNote(n);
        },
        tidy: () => tidy(),
        foldAll: () => {
          for (const n of store.notes) if (n.state === "open") n.state = "folded";
          store.notes.forEach((n) => renderNote(n));
          saveSoon();
        },
        setAllHidden: (v) => {
          for (const n of store.notes) n.state = v ? "min" : n.state === "min" ? "folded" : n.state;
          store.notes.forEach((n) => renderNote(n));
          saveSoon();
        },
        exportMarkdown: () => exportMarkdown(),
        setOn: (on) => {
          setEnabled(on);
          toast(on ? `Margin is on. Double-click any line to ask.` : `Margin is off on ${site.label}. Click ✎ to turn it back on.`, 3000);
        },
        settings: () => chrome.runtime.sendMessage({ type: "margin-settings" }).catch(() => toast("Open Margin's settings from its toolbar button.")),
      },
    });
  let barTimer = 0;
  function barSoon() {
    if (!bar || barTimer) return;
    barTimer = setTimeout(() => {
      barTimer = 0;
      bar.update();
    }, 60);
  }

  function jump(id, { keepState } = {}) {
    const note = byId(id);
    if (!note) return;
    if (!keepState && note.state !== "open") note.state = "open";
    focusedId = note.id;
    renderNote(note);
    saveSoon();
    const rec = live.get(note.id);
    if (rec) front(rec);
    const a = findAnchor(note);
    if (a) {
      a.scrollIntoView({ block: "start", behavior: "instant" });
      const sc = scrollerOf(a);
      const vr = sc ? sc.getBoundingClientRect() : { top: 0, height: innerHeight };
      (sc || window).scrollBy({ top: a.getBoundingClientRect().top - (Math.max(0, vr.top) + Math.min(innerHeight, vr.height) * 0.28) });
      flashLine(a, colorOf(note));
      if (bar && bar.isOpen() && note.state === "open")
        requestAnimationFrame(() => {
          const cr = rec && rec.card.getBoundingClientRect();
          const tray = barMount.querySelector(".mb-tray");
          const tr = tray && tray.getBoundingClientRect();
          if (cr && tr && cr.right > tr.left && cr.bottom > tr.top) bar.close();
        });
    } else if (note.mode !== "pin") toast("That line isn't on the page right now. Scroll up to load older messages.", 4000);
    if (rec) {
      rec.card.classList.remove("flash");
      void rec.card.offsetWidth;
      rec.card.classList.add("flash");
    }
  }
  let flashEl = null;
  function flashLine(el, color) {
    if (!flashEl) {
      flashEl = h("div", "line-flash");
      clip.appendChild(flashEl);
    }
    flashEl.style.setProperty("--accent", color);
    flashEl.classList.remove("on");
    flashEl._el = el;
    void flashEl.offsetWidth;
    flashEl.classList.add("on");
    clearTimeout(flashEl._t);
    flashEl._t = setTimeout(() => {
      flashEl.classList.remove("on");
      flashEl._el = null;
    }, 1600);
    schedule();
  }

  // Tidy up: every note goes back next to its line, folded, except the newest.
  function tidy() {
    if (!store.notes.length) return;
    const key = convKey;
    const before = store.notes.map((n) => ({ id: n.id, mode: n.mode, off: n.off, scr: n.scr, w: n.w, h: n.h, expanded: n.expanded, state: n.state }));
    const newest = store.notes.reduce((a, b) => ((b.createdAt || 0) >= (a.createdAt || 0) ? b : a));
    for (const n of store.notes) {
      n.mode = "dock";
      n.w = n.h = null;
      n.expanded = false;
      if (n.state !== "min") n.state = n === newest ? "open" : "folded";
    }
    store.notes.forEach((n) => renderNote(n));
    saveSoon();
    toast("Tidied up: notes are back next to their lines.", 6000, {
      label: "Undo",
      run: () => {
        if (convKey !== key) return;
        for (const { id, ...was } of before) if (byId(id)) Object.assign(byId(id), was);
        store.notes.forEach((n) => renderNote(n));
        saveSoon();
      },
    });
  }

  // "Copy all" in the notes bar: every note in this chat as Markdown (the bar copies it).
  function exportMarkdown() {
    const md = [`# Margin notes · ${site.title()}`, "", `_${new Date().toLocaleString()} · ${location.href}_`, ""];
    for (const n of store.notes) {
      md.push(`## ${n.turns[0].q}`, "", `> ${n.quote.replace(/\n/g, "\n> ")}`, "");
      n.turns.forEach((t, i) => {
        if (i) md.push(`**${t.q}**`, "");
        md.push(t.a || "_(no answer yet)_", "");
      });
    }
    return md.join("\n");
  }

  // ---------- layout ----------
  // Docked notes line up in the right margin (wide windows) or open up a gap
  // right under their line (narrow windows), so they never cover the answer.
  // Notes you moved stay where you put them; pinned notes stay on screen.
  let raf = 0;
  function schedule() {
    if (!raf) raf = requestAnimationFrame(layout);
  }
  // Inline mode makes room for notes with an empty block under the line.
  const spacers = new Map(); // anchor element -> spacer
  function spacerFor(el) {
    let sp = spacers.get(el);
    const where = el.matches("tr") ? el.closest("table") || el : el;
    if (!sp) {
      sp = document.createElement("div");
      sp.setAttribute("data-margin-spacer", "");
      sp.setAttribute("aria-hidden", "true");
      sp.style.cssText = "display:block;height:0;pointer-events:none;";
      spacers.set(el, sp);
    }
    if (where.matches("li")) {
      if (sp.parentElement !== where || sp !== where.lastElementChild) where.appendChild(sp);
    } else if (sp.previousElementSibling !== where) where.after(sp);
    return sp;
  }

  const curve = (x1, y1, x2, y2, color) => {
    const dx = Math.max(16, Math.abs(x2 - x1) / 2) * (x2 >= x1 ? 1 : -1);
    return `<path d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" stroke="${color}"/><circle cx="${x1}" cy="${y1}" r="3" fill="${color}"/>`;
  };

  let retired = false;
  function retire() {
    // Margin was updated or reloaded: this copy can't talk to the extension any more.
    retired = true;
    clearInterval(routeTimer);
    spacers.forEach((sp) => sp.remove());
    host.remove();
    const b = document.createElement("div");
    b.textContent = "✎ Margin was updated. Reload this tab (F5) to use the new version.";
    b.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483000;background:#23211c;color:#fffdf8;padding:8px 12px;border-radius:10px;font:13px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.2);cursor:pointer";
    b.onclick = () => b.remove();
    document.documentElement.appendChild(b);
  }
  const alive = () => {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  };

  function layout() {
    raf = 0;
    if (retired) return;
    if (!alive()) return retire();
    mount();
    root.classList.toggle("dark", site.isDark());
    paintCache = new WeakMap(); // the site may repaint its surfaces (theme, new layout)
    updateBarChrome();
    // nothing on the page to place: skip the rest (this runs on every change while a reply streams)
    if (!store.notes.length && !composer && !spacers.size && !(flashEl && flashEl._el)) {
      if (wires._svg) wires.innerHTML = wires._svg = "";
      return;
    }

    const firstMsg = site.assistantMessages()[0];
    const vp = firstMsg ? scrollViewport(firstMsg) : { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
    const vpTop = Math.max(0, vp.top);
    const vpBottom = Math.min(innerHeight, vp.bottom);
    clip.style.clipPath = `inset(${vpTop}px 0 ${Math.max(0, innerHeight - vpBottom)}px 0)`;

    let svg = "";
    const docked = [];
    const placed = [];
    const pins = [];
    store.notes.forEach((note, i) => {
      const rec = live.get(note.id);
      if (!rec) return;
      const pinText = String(i + 1);
      if (rec.pin.textContent !== pinText) rec.pin.textContent = pinText;
      const el = !hidden && findAnchor(note);
      if (hidden || (!el && note.mode !== "pin")) {
        show(rec.card, false);
        show(rec.pin, false);
        return;
      }
      const it = { note, rec, el };
      if (el) {
        it.r = el.getBoundingClientRect();
        it.mr = colRect(el);
        it.onScreen = it.r.bottom > vpTop && it.r.top < vpBottom;
        // a coloured tick in front of each line that has a note
        // the line itself is softly tinted in the note's colour (stronger for the note you're on)
        if (it.onScreen && note.state !== "min")
          svg += `<rect x="${it.r.left - 6}" y="${it.r.top - 2}" width="${it.r.width + 12}" height="${it.r.height + 4}" rx="6" fill="${colorOf(note)}" opacity="${note.id === focusedId ? 0.24 : 0.15}"/><rect x="${it.mr.left - 12}" y="${it.r.top}" width="4" height="${it.r.height}" rx="2" fill="${colorOf(note)}" opacity=".75"/>`;
      }
      if (note.state === "min") {
        show(rec.card, false);
        if (el) pins.push(it);
        else show(rec.pin, false);
      } else if (note.mode === "dock") docked.push(it);
      else placed.push(it);
    });
    if (composer) {
      if (!composer.lineEl.isConnected || hidden) closeComposer();
      else {
        const el = composer.lineEl;
        const r = el.getBoundingClientRect();
        svg += `<rect x="${r.left - 6}" y="${r.top - 2}" width="${r.width + 12}" height="${r.height + 4}" rx="6" fill="${composer.accent}" opacity=".16"/>`;
        docked.push({ composer: true, rec: { card: composer.card }, el, r, mr: colRect(el), note: { color: composer.accent, state: "open" } });
      }
    }
    docked.sort((a, b) => a.r.top - b.r.top);

    // Wide window: the margin to the right of the answers has room for notes.
    const ref = docked[0] || placed.find((p) => p.mr) || pins[0];
    const refRight = ref ? ref.mr.right : firstMsg ? colOf(firstMsg).getBoundingClientRect().right : innerWidth / 2;
    const gutterX = refRight + 28;
    const gutterW = Math.min(vp.right, innerWidth) - gutterX - 16;
    const wide = gutterW >= 240;

    const groups = new Map(); // anchor -> items, for inline mode
    let lastBottom = -Infinity;
    for (const it of docked) {
      const { r, mr, rec, note } = it;
      const card = rec.card;
      const dragging = drag && drag.rec === rec;
      if (wide) {
        show(rec.pin || card, rec.pin ? false : true);
        card.classList.remove("inline");
        const base = note.expanded ? 560 : 380;
        const w = Math.max(220, Math.min(note.w || base, gutterW));
        const hgt = heightOf(card);
        let top = Math.max(r.top - 6, lastBottom + 10);
        if (it.composer) top = Math.min(top, vpBottom - hgt - 12);
        lastBottom = top + hgt;
        const visible = top < vpBottom + 200 && top + hgt > vpTop - 200;
        show(card, visible || it.composer || dragging); // (a note you're dragging stays visible while the page scrolls)
        if (!visible && !it.composer && !dragging) continue;
        if (!dragging) {
          setS(card, "width", `${Math.round(w)}px`);
          setS(card, "left", `${Math.round(gutterX)}px`);
          setS(card, "top", `${Math.round(top)}px`);
        }
        if (r.bottom > vpTop && r.top < vpBottom) svg += curve(Math.min(mr.right, r.right) + 6, r.top + Math.min(r.height, 26) / 2, gutterX, top + 16, colorOf(note));
      } else {
        // narrow: notes sit in a gap under their line (a folded one keeps its title bar there)
        if (rec.pin) show(rec.pin, false);
        show(card, true);
        card.classList.add("inline"); // right under its line: no need to repeat the line in the note
        if (!groups.has(it.el)) groups.set(it.el, []);
        groups.get(it.el).push(it);
      }
    }
    // inline mode: one spacer under each line that has open notes
    // (all spacer heights are written first and read back together, so the
    // browser lays the page out once per frame instead of once per spacer)
    const used = new Set();
    const inline = [];
    for (const [el, its] of groups) {
      const sp = spacerFor(el);
      used.add(sp);
      const w = Math.min(its[0].mr.width, 620) - 20;
      const hs = its.map((it) => {
        // a size you dragged to is kept (up to the column's width); not while you're dragging it
        if (!(drag && drag.rec === it.rec && drag.kind === "resize")) setS(it.rec.card, "width", `${Math.round(Math.min(it.note.w || w, w))}px`);
        return heightOf(it.rec.card);
      });
      const want = `${hs.reduce((a, b) => a + b + 10, 0) + 6}px`;
      if (sp.style.height !== want) sp.style.height = want;
      inline.push({ sp, its, hs });
    }
    for (const g of inline) g.sr = g.sp.getBoundingClientRect();
    for (const { its, hs, sr } of inline) {
      const mr = its[0].mr;
      let total = 0;
      its.forEach((it, i) => {
        const top = sr.top + 6 + total;
        if (!(drag && drag.rec === it.rec)) {
          setS(it.rec.card, "left", `${Math.round(mr.left + 20)}px`);
          setS(it.rec.card, "top", `${Math.round(top)}px`);
        }
        total += hs[i] + 10;
        svg += `<path d="M${mr.left + 8},${it.r.bottom - 2} L${mr.left + 8},${top + 16} L${mr.left + 20},${top + 16}" stroke="${colorOf(it.note)}"/>`;
      });
    }
    for (const [el, sp] of spacers) {
      if (!used.has(sp)) {
        sp.remove();
        spacers.delete(el);
      }
    }

    // notes you placed yourself
    for (const it of placed) {
      const { note, rec, r, mr } = it;
      const card = rec.card;
      show(rec.pin, false);
      show(card, true);
      card.classList.remove("inline");
      const busyHere = drag && drag.rec === rec;
      const w = Math.min(note.w || (note.expanded ? 560 : 340), innerWidth - 16);
      let x;
      let y;
      if (note.mode === "pin") {
        x = note.scr.x;
        y = Math.max(vpTop + 4, Math.min(note.scr.y, vpBottom - 40));
      } else {
        x = mr.left + note.off.dx;
        y = r.top + note.off.dy;
      }
      x = Math.max(4 - w + 80, Math.min(x, innerWidth - 80));
      if (!busyHere) {
        setS(card, "width", `${Math.round(w)}px`);
        setS(card, "left", `${Math.round(x)}px`);
        setS(card, "top", `${Math.round(y)}px`);
      }
      if (!card.style.zIndex) card.style.zIndex = note.mode === "pin" ? "3" : "2";
      if (it.el && it.onScreen) {
        const cr = busyHere ? card.getBoundingClientRect() : { left: x, right: x + w, top: y };
        const y1 = r.top + Math.min(r.height, 26) / 2;
        const lineMid = (r.left + Math.min(mr.right, r.right)) / 2;
        if (cr.left >= lineMid) svg += curve(Math.min(mr.right, r.right) + 6, y1, cr.left, cr.top + 16, colorOf(note));
        else if (cr.right <= lineMid) svg += curve(mr.left - 6, y1, cr.right, cr.top + 16, colorOf(note));
      }
    }

    // minimized notes: just a numbered pin at their line
    for (const it of pins) {
      const { rec, r, mr } = it;
      show(rec.pin, it.onScreen);
      if (!it.onScreen) continue;
      setS(rec.pin, "left", `${Math.round(Math.max(4, mr.left - 40))}px`);
      setS(rec.pin, "top", `${Math.round(r.top + Math.min(r.height, 26) / 2 - 10)}px`);
      rec.pin.classList.add("min");
    }
    for (const note of store.notes) {
      const rec = live.get(note.id);
      if (rec && note.state !== "min") rec.pin.classList.remove("min");
    }
    if (wide) for (const it of docked) if (it.rec.pin) show(it.rec.pin, false);
    for (const it of placed) show(it.rec.pin, false);

    if (flashEl && flashEl._el && flashEl._el.isConnected) {
      const r = flashEl._el.getBoundingClientRect();
      Object.assign(flashEl.style, { left: `${r.left - 8}px`, top: `${r.top - 3}px`, width: `${r.width + 16}px`, height: `${r.height + 6}px` });
    }
    if (wires._svg !== svg) {
      wires._svg = svg;
      wires.innerHTML = svg;
    }
  }

  // keep everything glued to the page while it scrolls, resizes or re-renders
  addEventListener(
    "scroll",
    () => {
      hoverBandEl = null; // the site's UI covers a different part of the line now
      schedule();
    },
    { capture: true, passive: true }
  );
  addEventListener(
    "resize",
    () => {
      hoverBandEl = null;
      schedule();
    },
    { passive: true }
  );
  new MutationObserver(() => {
    domGen++;
    schedule();
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  function debugReport() {
    const desc = (n) => {
      const cls = [...n.classList].slice(0, 5).join(".");
      const data = [...n.attributes].filter((a) => a.name.startsWith("data-") || a.name === "role").map((a) => `[${a.name}=${a.value.slice(0, 24)}]`).join("");
      return `${n.tagName.toLowerCase()}${cls ? "." + cls : ""}${data}`;
    };
    const lines = [`Margin ${chrome.runtime.getManifest().version} debug · ${navigator.userAgent.split(") ").pop()}`, `path: ${location.pathname.replace(/[0-9a-f-]{36}/g, "<id>").replace(/g-p-[^/]+/g, "g-p-<project>").replace(/session_\w+/g, "session_<id>")}`];
    for (const sel of [site.KNOWN, site.USER, LINE_SEL]) lines.push(`count ${sel.slice(0, 40)}…: ${document.querySelectorAll(sel).length}`);
    const blocks = [...document.body.querySelectorAll("p, li")].filter((e) => !host.contains(e)).slice(0, 6);
    for (const b of blocks) {
      const chain = [];
      for (let n = b; n && n !== document.body; n = n.parentElement) chain.push(desc(n));
      lines.push("", `answerOf: ${site.answerOf(b) ? desc(site.answerOf(b)) : "null"}`, ...chain.map((c, i) => "  ".repeat(Math.min(i, 12)) + c));
    }
    return lines.join("\n"); // structure only, never the text of your chats
  }
  // On/off per site, shared with the toolbar popup.
  function setHidden(v) {
    hidden = v;
    if (bar) bar.setOff(hidden);
    if (hidden) {
      closeComposer();
      closePalette();
      selChip.style.display = "none";
      hoverMark.classList.remove("on");
      hoverLine = null;
    }
    schedule();
  }
  const readEnabled = (enabled) => ({ claude: true, chatgpt: true, gemini: true, ...(enabled || {}) })[site.name];
  chrome.storage.local.get("enabled").then(({ enabled }) => setHidden(!readEnabled(enabled))).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.enabled) setHidden(!readEnabled(ch.enabled.newValue));
  });
  const setEnabled = (on) =>
    chrome.storage.local
      .get("enabled")
      .then(({ enabled }) => chrome.storage.local.set({ enabled: { claude: true, chatgpt: true, gemini: true, ...(enabled || {}), [site.name]: on } }))
      .catch(() => setHidden(!on));
  let update = null;
  chrome.runtime
    .sendMessage({ type: "margin-status" })
    .then((st) => {
      if (st && st.updateAvailable) {
        update = st;
        schedule();
      }
    })
    .catch(() => {});

  // The bar says the one thing worth saying: off, can't find answers, or an update.
  let noticeKey = "";
  let lastAllMin = null;
  // ---------- the first time: one short explanation, then out of the way ----------
  let welcomed = true;
  chrome.storage.local.get("welcomed").then((r) => ((welcomed = !!r.welcomed), schedule())).catch(() => {});
  let welcomeEl = null;
  function maybeWelcome(found) {
    if (welcomed || hidden || !convKey || !found || welcomeEl || store.notes.length) return;
    welcomeEl = h(
      "div",
      "welcome",
      `<b>✎ Margin is on</b>
      <p>Stuck on one line? <b>Double-click it</b> and ask about just that line. The answer appears right beside it, as a note you can move and pin.</p>
         <div class="row"><span class="hint">The round ✎ bottom right turns Margin off and on.</span><button class="send" data-act="ok">Got it</button></div>`
    );
    welcomeEl.querySelector('[data-act="ok"]').onclick = doneWelcome;
    root.appendChild(welcomeEl);
  }
  function doneWelcome() {
    welcomed = true;
    if (welcomeEl) welcomeEl.remove();
    welcomeEl = null;
    chrome.storage.local.set({ welcomed: true }).catch(() => {});
  }

  function updateBarChrome() {
    if (!bar) return;
    bar.setVisible(!!convKey);
    const found = site.assistantMessages().length;
    maybeWelcome(found);
    if (welcomeEl && hidden) doneWelcome();
    let notice = null;
    bar.setOff(hidden);
    if (hidden) notice = null; // the round ✎ button shows it's off
    else if (!store.notes.length && !found && convKey)
      notice = {
        text: `Can't find ${site.label}'s answers on this page`,
        badge: "?",
        action: {
          label: "Copy debug info",
          run: () =>
            navigator.clipboard.writeText(debugReport()).then(
              () => toast("Debug info copied (page structure only, no chat text). Paste it into a GitHub issue."),
              () => toast("Couldn't copy. Try again.")
            ),
        },
      };
    else if (update) notice = { text: `Margin ${update.latest} is out`, badge: "update", action: { label: "Get it ↗", run: () => window.open(update.updateUrl, "_blank", "noopener") } };
    const allMin = store.notes.length > 0 && store.notes.every((n) => n.state === "min");
    if (allMin !== lastAllMin) bar.setAllHidden((lastAllMin = allMin));
    const key = notice ? `${notice.text}|${notice.action && notice.action.label}` : "";
    if (key !== noticeKey) {
      noticeKey = key;
      bar.setNotice(notice);
    }
  }

  // Double-tap a key (Ctrl by default, changeable in Settings) to open your notes,
  // like clicking ✎ Margin in the corner. Only a clean double tap counts: two quick
  // presses of that key alone, so normal shortcuts like Ctrl+C never trigger it.
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local" || !ch.colors) return;
    useColors = !!ch.colors.newValue;
    closePalette();
    store.notes.forEach((n) => renderNote(n));
    schedule();
  });
  let hotkey = "Control";
  chrome.storage.local.get("hotkey").then((r) => (hotkey = r.hotkey || "Control")).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => area === "local" && ch.hotkey && (hotkey = ch.hotkey.newValue || "Control"));
  let tapDown = 0;
  let lastTap = 0;
  let tapClean = false;
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === hotkey && !e.repeat) {
        tapDown = Date.now();
        tapClean = true;
      } else tapClean = false; // another key: it's a shortcut, not a tap
    },
    true
  );
  addEventListener(
    "keyup",
    (e) => {
      if (retired || hotkey === "off" || e.key !== hotkey || !tapClean) return;
      const now = Date.now();
      if (now - tapDown > 350) return (lastTap = 0); // held down, not tapped
      if (now - lastTap < 450) {
        lastTap = 0;
        if (bar && convKey) bar.isOpen() ? bar.close() : bar.open();
      } else lastTap = now;
    },
    true
  );
  addEventListener("mousedown", () => (lastTap = 0), true);

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        if (palette) closePalette();
        else if (composer) closeComposer();
      }
      // Alt+Q: ask about the selected text, or the line under the mouse
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyQ" && convKey && !hidden) {
        const sel = getSelection();
        const text = sel && norm(sel.toString());
        if (text && sel.rangeCount) {
          const start = sel.getRangeAt(0).startContainer;
          const hit = lineAt(start.nodeType === 1 ? start : start.parentElement);
          if (hit) {
            e.preventDefault();
            selChip.style.display = "none";
            return openComposer(hit.el, hit.msg, selectionText(sel).slice(0, 600));
          }
        }
        if (hoverLine) {
          e.preventDefault();
          openComposer(hoverLine.el, hoverLine.msg, lineText(hoverLine.el));
        }
      }
    },
    true
  );

  // ---------- follow the site's client-side navigation ----------
  async function onRoute() {
    const k = site.convKey();
    if (k === convKey) return;
    if (saveTimer) save(); // finish saving the chat you're leaving
    convKey = k;
    closeComposer();
    closePalette();
    root.querySelectorAll(".toast").forEach((t) => t.remove()); // its Undo belongs to the chat you left
    for (const id of [...live.keys()]) destroyRec(id);
    anchorCache.clear();
    anchorMiss.clear();
    contexts.clear();
    spacers.forEach((sp) => sp.remove());
    spacers.clear();
    store = { sideConvId: null, notes: [] };
    focusedId = null;
    if (k) {
      const loaded = await load(k);
      if (site.convKey() !== k) return;
      store = loaded;
      store.notes.forEach((n) => renderNote(n));
    }
    if (bar) bar.update();
    schedule();
  }
  // Another tab of the same chat changed its notes: pick them up when you come back.
  chrome.storage.onChanged.addListener((ch, area) => {
    const c = area === "local" && convKey && ch[storageKey(convKey)];
    if (!c || saveTimer || stable(c.newValue || { sideConvId: null, sideProject: null, notes: [] }) === lastSaved) return;
    if (document.hasFocus() || store.notes.some((n) => n.busy)) return;
    convKey = null; // forces a reload of this chat's notes
    onRoute();
  });
  const routeTimer = setInterval(() => {
    if (!alive()) return retire();
    onRoute();
    schedule();
  }, 700);
  onRoute();
};
// Wait to learn whether this tab is Margin's helper tab (then stay out of it).
if (window.__marginRole) window.__marginRole.then((isWorker) => !isWorker && __marginMain());
else __marginMain();
