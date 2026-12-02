// Margin: double-click any line of a Claude or ChatGPT answer, ask about just
// that line, and get a short answer right next to it.
const __marginMain = () => {
  if (window !== window.top || window.__marginLoaded) return; // frames run nothing here
  window.__marginLoaded = true;

  const API = window.MarginClaude;
  const COLORS = ["#c96442", "#2f7d6d", "#5b5bd6", "#b5832a", "#b8487a", "#3b7bbf"];
  const LINE_SEL = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, .katex-display, tr";
  const ATOMIC_SEL = "pre, .katex-display, tr, blockquote";
  const MORE = ["Simpler", "More detail", "Give an example"]; // one-click follow-ups under an answer
  const QUICK = ["Why?", "Where does this come from?", "Explain more simply", "Show this step in detail"];

  // ---------- claude.ai adapter (the only DOM knowledge about the host site) ----------
  const IS_GPT = /(^|\.)chatgpt\.com$|(^|\.)openai\.com$/.test(location.hostname);
  const site = {
    name: IS_GPT ? "chatgpt" : "claude",
    label: IS_GPT ? "ChatGPT" : "Claude",
    convKey() {
      const m = location.pathname.match(IS_GPT ? /\/c\/([0-9a-f-]{20,})/i : /\/chat\/([0-9a-f-]{36})/i);
      return m ? m[1] : null;
    },
    // Known markers for Claude's answers. claude.ai changes its markup often, so
    // these are only hints: answerOf() falls back to a structural guess.
    KNOWN: '.font-claude-response, .font-claude-message, [data-margin-assistant], [data-testid="assistant-message"], [data-message-author-role="assistant"]',
    USER: '[data-testid="user-message"], .font-user-message, [data-margin-user], [data-message-author-role="user"], [class*="user-message"]',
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
      return !!msg.closest('[data-is-streaming="true"]') && !msg.closest('[data-is-streaming="false"]');
    },
    title() {
      return (document.title || "").replace(/\s*[-–|]\s*(Claude|ChatGPT)\s*$/i, "").trim() || "Chat";
    },
    composer() {
      return document.querySelector('#prompt-textarea, div.ProseMirror[contenteditable="true"], [contenteditable="true"][role="textbox"], textarea');
    },
    isDark() {
      const h = document.documentElement;
      const mode = (h.dataset.mode || h.dataset.theme || "").toLowerCase();
      if (mode) return mode.includes("dark");
      if (h.classList.contains("dark")) return true;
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
    // KaTeX keeps the original TeX in an annotation; prefer it so Claude sees real math.
    const clone = el.cloneNode(true);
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
  let convKey = null;
  let store = { sideConvId: null, notes: [] }; // persisted per conversation
  let hidden = false;
  const live = new Map(); // note id -> { card, el, height }
  let composer = null; // { line, msg, quote, card }

  const storageKey = (k) => `margin:${site.name}:${k}`;
  async function load(k) {
    try {
      const got = await chrome.storage.local.get(storageKey(k));
      return got[storageKey(k)] || { sideConvId: null, notes: [] };
    } catch {
      return { sideConvId: null, notes: [] };
    }
  }
  function save() {
    if (!convKey) return;
    const data = {
      sideConvId: store.sideConvId,
      notes: store.notes.filter((n) => n.kept).map(({ busy, error, ...n }) => n),
    };
    try {
      chrome.storage.local.set({ [storageKey(convKey)]: data });
    } catch {
      /* extension reloaded; ignore */
    }
  }

  // ---------- overlay UI ----------
  const host = document.createElement("margin-notes");
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = window.MarginCSS;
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
  const pill = h("div", "pill");
  clip.append(wires, hoverMark);
  root.append(clip, selChip, pill);
  shadow.appendChild(root);
  [selChip, hoverMark].forEach((e) => (e.style.display = "none"));
  const mount = () => {
    if (!host.isConnected) document.documentElement.appendChild(host);
  };
  mount();

  function toast(msg, ms = 3500) {
    const t = h("div", "toast");
    t.textContent = msg;
    root.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // ---------- anchors ----------
  const anchorCache = new Map(); // note id -> element
  function findAnchor(note) {
    const cached = anchorCache.get(note.id);
    if (cached && cached.isConnected) return cached;
    const msgs = site.assistantMessages();
    const tryMsg = (msg) => {
      const lines = linesOf(msg);
      return lines.find((l) => lineText(l) === note.lineText) || lines.find((l) => lineText(l).startsWith(note.lineText.slice(0, 60)));
    };
    let el = msgs[note.msgIndex] && tryMsg(msgs[note.msgIndex]);
    if (!el) for (const m of msgs) if ((el = tryMsg(m))) break;
    if (el) anchorCache.set(note.id, el);
    return el || null;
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

  // ---------- hover "+" and selection chip ----------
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
  function showHover(hit) {
    clearTimeout(hideTimer);
    const same = hoverLine && hoverLine.el === hit.el;
    hoverLine = hit;
    const r = hit.el.getBoundingClientRect();
    Object.assign(hoverMark.style, { display: "block", left: `${r.left - 8}px`, top: `${r.top - 3}px`, width: `${r.width + 16}px`, height: `${r.height + 6}px` });
    hoverMark.classList.toggle("hint", hintUses < 3);
    if (!same) {
      hoverMark.classList.remove("on");
      requestAnimationFrame(() => hoverMark.classList.add("on"));
    }
  }
  function hideHoverSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hoverMark.classList.remove("on");
      hoverLine = null;
    }, 180);
  }
  const hitAt = (e) => {
    let hit = lineAt(e.target);
    if (!hit) {
      // something transparent may sit on top of the text; look underneath it
      for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
        if (el === host || el === document.body || el === document.documentElement) continue;
        if ((hit = lineAt(el))) break;
      }
    }
    return hit;
  };
  window.addEventListener(
    "mousemove",
    (e) => {
      if (!convKey || hidden || composer) return hoverLine && hideHoverSoon();
      const hit = hitAt(e);
      if (hit) showHover(hit);
      else if (hoverLine) hideHoverSoon();
    },
    { passive: true, capture: true }
  );
  window.addEventListener(
    "dblclick",
    (e) => {
      if (!convKey || hidden || e.composedPath().includes(host)) return;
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

  let selHit = null;
  document.addEventListener("mouseup", (e) => {
    if (e.composedPath().includes(host) || e.detail >= 2) return; // double/triple clicks aren't "select some words"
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
      Object.assign(selChip.style, { display: "block", left: `${r.left + r.width / 2 - 60}px`, top: `${r.top - 36}px` });
    }, 0);
  });
  selChip.addEventListener("mousedown", (e) => e.preventDefault());
  selChip.addEventListener("click", () => {
    selChip.style.display = "none";
    if (selHit) openComposer(selHit.el, selHit.msg, selHit.quote);
  });

  // ---------- composer ----------
  function closeComposer() {
    if (composer) composer.card.remove();
    composer = null;
    schedule();
  }
  function openComposer(lineEl, msg, quote) {
    closeComposer();
    hoverMark.classList.remove("on");
    hoverLine = null;
    const accent = COLORS[store.notes.length % COLORS.length];
    const card = h("div", "card");
    card.style.setProperty("--accent", accent);
    card.innerHTML = `
      <div class="quote"><b>On:</b> ${quoteHtml(quote)}</div>
      <div class="compose">
        <textarea rows="2" placeholder="Ask about just this line…"></textarea>
        <div class="chips">${QUICK.map((q) => `<button>${esc(q)}</button>`).join("")}</div>
        <div class="row">
          <button class="link" data-act="main">Ask in the main chat instead</button>
          <span><button class="icon" data-act="cancel">Esc</button> <button class="send">Ask ↵</button></span>
        </div>
      </div>`;
    const ta = card.querySelector("textarea");
    const go = (q) => {
      q = norm(q);
      if (!q) return ta.focus();
      const at = { lineEl, msg, quote };
      closeComposer();
      ask(at, q, accent);
    };
    card.querySelector(".send").onclick = () => go(ta.value);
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
    ["keypress", "keyup", "input"].forEach((t) => ta.addEventListener(t, (e) => e.stopPropagation()));
    clip.appendChild(card);
    composer = { lineEl, msg, quote, card, accent };
    schedule();
    ta.focus();
    setTimeout(() => ta.focus(), 0);
  }

  function askInMainChat(quote, question) {
    const box = site.composer();
    if (!box) return toast("Couldn't find the chat box.");
    const text = `> ${quote}\n\n${question || ""}`;
    box.focus();
    if (box.tagName === "TEXTAREA") {
      box.value = text;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("selectAll", false);
      document.execCommand("insertText", false, text);
    }
  }

  // ---------- asking Claude (through your own claude.ai session) ----------
  function contextFor(msg) {
    const msgs = site.assistantMessages();
    const idx = msgs.indexOf(msg);
    const answer = linesOf(msg).map(lineText).join("\n");
    // The human message right before this answer, if we can find it.
    let question = "";
    for (const u of site.userMessages()) {
      if (u.compareDocumentPosition(msg) & Node.DOCUMENT_POSITION_FOLLOWING) question = norm(u.textContent);
    }
    return { idx, answer: answer.slice(0, 14000), question: question.slice(0, 3000) };
  }

  async function ensureSideConversation() {
    if (store.sideConvId) return store.sideConvId;
    store.sideConvId = await API.createConversation(`✎ Margin notes · ${site.title()}`.slice(0, 120));
    save();
    return store.sideConvId;
  }

  async function ask(at, question, accent) {
    const ctx = contextFor(at.msg);
    const note = {
      id: uid(),
      msgIndex: ctx.idx,
      lineText: lineText(at.lineEl),
      quote: at.quote,
      color: accent,
      turns: [{ q: question, a: "" }],
      lastUuid: null,
      collapsed: false,
      createdAt: Date.now(),
    };
    anchorCache.set(note.id, at.lineEl);
    store.notes.push(note);
    const prompt = (note.firstPrompt = [
      "I'm studying an answer you gave me and have a question about ONE specific part of it.",
      ctx.question && `<my_original_question>\n${ctx.question}\n</my_original_question>`,
      `<your_answer>\n${ctx.answer}\n</your_answer>`,
      `<the_part_i_mean>\n${at.quote}\n</the_part_i_mean>`,
      `My question about that part: ${question}`,
      "Reply like a note in the margin: short and direct, at most about 120 words unless I ask for more, focused only on that part. Use $...$ for math. No preamble and no recap of the whole answer.",
    ]
      .filter(Boolean)
      .join("\n\n"));
    await runTurn(note, prompt, null);
  }

  async function followUp(note, question) {
    note.turns.push({ q: question, a: "" });
    note.collapsed = false;
    const prompt = `${question}\n\n(Still about the same part. Keep it short.)`;
    await runTurn(note, prompt, note.lastUuid);
  }

  // claude.ai: use its private API (fast, streams, keeps a side chat). If that API
  // fails for a reason other than login or limits, ask through a background
  // claude.ai tab instead, the same way Margin always does on ChatGPT.
  let apiBroken = false;
  const viaHelper = (note) => IS_GPT || apiBroken || note.viaHelper;

  async function askHelper(note, prompt, onText) {
    // If the helper tab no longer holds this bubble's chat, it starts over with everything.
    const past = note.turns.slice(0, -1).map((t) => `Earlier I asked: ${t.q}\nYou said: ${t.a}`).join("\n\n");
    const fullPrompt = note.turns.length === 1 ? note.firstPrompt : `${note.firstPrompt || ""}\n\n${past}\n\nNow: ${prompt}`;
    return window.MarginHelper.send({ key: note.id, prompt: note.turns.length === 1 ? note.firstPrompt : prompt, fullPrompt, onText });
  }

  async function askApi(note, prompt, parentUuid, onText) {
    try {
      const convId = await ensureSideConversation();
      return await API.send({ convId, prompt, parentUuid, onText });
    } catch (e) {
      if (e.status === 404 && store.sideConvId) {
        // the side chat was deleted: start a new one and try once more
        store.sideConvId = null;
        note.lastUuid = null;
        const convId = await ensureSideConversation();
        return API.send({ convId, prompt: note.turns.length === 1 ? prompt : note.firstPrompt + "\n\n" + prompt, parentUuid: null, onText });
      }
      throw e;
    }
  }

  async function runTurn(note, prompt, parentUuid) {
    const turn = note.turns[note.turns.length - 1];
    note.busy = true;
    note.error = null;
    renderNote(note);
    const onText = (t) => {
      turn.a = t;
      renderNote(note, true);
    };
    try {
      if (viaHelper(note)) {
        const res = await askHelper(note, prompt, onText);
        turn.a = res.text || turn.a;
      } else {
        try {
          const res = await askApi(note, prompt, parentUuid, onText);
          turn.a = res.text || turn.a;
          note.lastUuid = res.assistantUuid || note.lastUuid;
          if (!turn.a) throw Object.assign(new Error("empty answer"), { status: 0 });
        } catch (e) {
          if (e.status === 401 || e.status === 403 || e.status === 429 || isDeadContext(e)) throw e;
          apiBroken = true;
          note.viaHelper = true;
          turn.a = "";
          const res = await askHelper(note, prompt, onText);
          turn.a = res.text || turn.a;
        }
      }
    } catch (e) {
      note.error = explain(e);
    }
    note.busy = false;
    renderNote(note);
    save();
  }

  const isDeadContext = (e) => /context invalidated|Extension context|Receiving end does not exist|background part isn't running/i.test(String(e && e.message));

  function explain(e) {
    if (isDeadContext(e)) return "Margin was just updated or reloaded. Reload this tab (F5) and ask again.";
    if (IS_GPT) return e.message || "ChatGPT didn't answer.";
    if (!e.status && e.message) return e.message;
    if (e.status === 401 || e.status === 403) return "You don't seem to be logged in to claude.ai in this tab.";
    if (e.status === 429) return "You've hit your Claude usage limit for now. Try again later, or ask in the main chat.";
    if (e.status >= 500) return "claude.ai had a hiccup. Try again in a moment.";
    return `Couldn't reach Claude (${e.message}). claude.ai may have changed something; please open an issue.`;
  }

  // ---------- notes ----------
  function renderNote(note, streamingOnly) {
    if (!store.notes.includes(note)) return; // closed (an answer may still be arriving)
    let rec = live.get(note.id);
    if (!rec) {
      const card = h("div", "card");
      card.dataset.id = note.id;
      rec = { card, pin: h("div", "pin") };
      live.set(note.id, rec);
      clip.appendChild(card);
      clip.appendChild(rec.pin);
      rec.pin.onclick = () => {
        note.collapsed = !note.collapsed;
        renderNote(note);
        save();
      };
    }
    const { card } = rec;
    card.style.setProperty("--accent", note.color);
    rec.pin.style.background = note.color;
    rec.pin.textContent = String(store.notes.indexOf(note) + 1);
    card.classList.toggle("collapsed", !!note.collapsed);

    const body = note.turns
      .map((t, i) => {
        const last = i === note.turns.length - 1;
        const a = t.a ? renderMd(t.a) : last && note.busy ? '<span class="dots">Thinking</span>' : "";
        return `<div class="q">${esc(t.q)}</div><div class="a">${a}</div>`;
      })
      .join("");
    if (streamingOnly && card.querySelector(".body")) {
      card.querySelector(".body").innerHTML = body;
      schedule();
      return;
    }
    const link = !IS_GPT && store.sideConvId ? `<a class="icon" href="/chat/${store.sideConvId}" target="_blank" title="Open the side chat on claude.ai">↗</a>` : "";
    card.innerHTML = `
      <div class="quote" title="Click to fold or unfold"><b>${esc(note.turns[0].q)}</b> · ${quoteHtml(note.quote)}</div>
      <div class="body">${body}${!note.busy && !note.error && note.turns[note.turns.length - 1].a ? `<div class="more">${MORE.map((m) => `<button data-more="${esc(m)}">${esc(m)}</button>`).join("")}</div>` : ""}${note.error ? `<div class="err">${esc(note.error)} ${viaHelper(note) ? `<button class="link" data-act="peek">Show me the ${site.label} tab</button> · ` : ""}<button class="link" data-act="main">Ask in main chat</button> · <button class="link" data-act="retry">Try again</button></div>` : ""}</div>
      <div class="foot">
        <input placeholder="Follow up…" ${note.busy ? "disabled" : ""}/>
        ${link}
        <button class="icon keep${note.kept ? " on" : ""}" data-act="keep" title="${note.kept ? "Kept: stays here next time you open this chat" : "Keep this bubble on the page"}">${note.kept ? "📌 Kept" : "📌 Keep"}</button>
        <button class="icon" data-act="copy" title="Copy this answer">⧉</button>
        <button class="icon" data-act="del" title="Close">✕</button>
      </div>`;
    card.querySelector(".quote").onclick = () => {
      note.collapsed = !note.collapsed;
      renderNote(note);
      save();
    };
    card.querySelector('[data-act="keep"]').onclick = () => {
      note.kept = !note.kept;
      renderNote(note);
      save();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      store.notes = store.notes.filter((n) => n !== note);
      rec.card.remove();
      rec.pin.remove();
      live.delete(note.id);
      if (viaHelper(note)) window.MarginHelper.forget(note.id);
      save();
      store.notes.forEach((n) => renderNote(n));
      schedule();
    };
    card.querySelector('[data-act="copy"]').onclick = () => {
      const text = [`On: ${note.quote}`, ...note.turns.map((t) => `Q: ${t.q}\nA: ${t.a}`)].join("\n\n");
      navigator.clipboard.writeText(text).then(() => toast("Copied."), () => toast("Couldn't copy."));
    };
    card.querySelectorAll("[data-more]").forEach((b) => (b.onclick = () => !note.busy && followUp(note, b.dataset.more)));
    const peekBtn = card.querySelector('[data-act="peek"]');
    if (peekBtn)
      peekBtn.onclick = async () => {
        if (!(await window.MarginHelper.show())) peekBtn.textContent = "(the ChatGPT tab was closed; Try again opens a new one)";
      };
    const retry = card.querySelector('[data-act="retry"]');
    if (retry)
      retry.onclick = () => {
        const t = note.turns[note.turns.length - 1];
        t.a = "";
        runTurn(note, note.turns.length === 1 ? note.firstPrompt : `${t.q}\n\n(Still about the same part. Keep it short.)`, note.lastUuid);
      };
    const main = card.querySelector('[data-act="main"]');
    if (main) main.onclick = () => askInMainChat(note.quote, note.turns[note.turns.length - 1].q);
    const input = card.querySelector("input");
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && norm(input.value) && !note.busy) followUp(note, norm(input.value));
    });
    ["keypress", "keyup", "input"].forEach((t) => input.addEventListener(t, (e) => e.stopPropagation()));
    const b = card.querySelector(".body");
    b.scrollTop = b.scrollHeight;
    schedule();
  }

  // ---------- layout: notes in the margin, wires back to their line ----------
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

  function layout() {
    raf = 0;
    mount();
    root.classList.toggle("dark", site.isDark());
    const count = store.notes.length;
    pill.style.display = convKey ? "flex" : "none";
    const found = site.assistantMessages().length;
    pill.dataset.debug = !hidden && !count && !found ? "1" : "";
    const upd = update ? ` · <span class="upd" title="Margin ${esc(update.latest)} is out">update ↗</span>` : "";
    pill.innerHTML = (hidden ? `✎ Margin <b>off</b>` : pill.dataset.debug ? `✎ Margin · can't find ${site.label}'s answers · <b>click to copy debug info</b>` : `✎ Margin${count ? ` · <b>${count}</b> note${count > 1 ? "s" : ""}` : " · <b>double-click</b> a line to ask"}`) + upd;

    let wiresSvg = "";
    const items = [];
    for (const note of store.notes) {
      const rec = live.get(note.id);
      if (!rec) continue;
      const el = !hidden && findAnchor(note);
      if (!el) {
        rec.card.style.display = "none";
        rec.pin.style.display = "none";
        continue;
      }
      items.push({ note, rec, el });
    }
    if (composer) {
      if (!composer.lineEl.isConnected) closeComposer();
      else items.push({ composer: true, rec: { card: composer.card }, el: composer.lineEl, note: { color: composer.accent } });
    }

    const firstMsg = site.assistantMessages()[0];
    const vp = firstMsg ? scrollViewport(firstMsg) : { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
    clip.style.clipPath = `inset(${Math.max(0, vp.top)}px 0 ${Math.max(0, innerHeight - vp.bottom)}px 0)`;

    for (const it of items) {
      it.r = it.el.getBoundingClientRect();
      const msg = site.assistantMessages().find((m) => m.contains(it.el)) || it.el;
      it.mr = msg.getBoundingClientRect();
    }
    items.sort((a, b) => a.r.top - b.r.top);

    // Wide window: notes float in the right margin with a wire back to their line.
    // Narrow window (most laptops): open notes sit inline, right under their line,
    // and the answer makes room for them like a note written into the notebook.
    const first = items[0];
    const wide = first ? Math.min(vp.right, innerWidth) - (first.mr.right + 28) - 16 >= 260 : true;
    const groups = new Map(); // anchor -> items, for inline mode
    let lastBottom = -Infinity;
    for (const it of items) {
      const { r, mr, rec, note } = it;
      const card = rec.card;
      const open = it.composer || !note.collapsed;
      if (wide) {
        const gutterX = mr.right + 28;
        const w = Math.min(380, Math.min(vp.right, innerWidth) - gutterX - 16);
        card.style.display = "block";
        card.style.width = `${w}px`;
        card.style.left = `${gutterX}px`;
        const hgt = card.offsetHeight || 80;
        let top = Math.max(r.top - 6, lastBottom + 10);
        if (it.composer) top = Math.min(top, vp.bottom - hgt - 12);
        card.style.top = `${top}px`;
        lastBottom = top + hgt;
        if (rec.pin) rec.pin.style.display = "none";
        const x1 = Math.min(mr.right, r.right) + 6;
        const y1 = r.top + Math.min(r.height, 26) / 2;
        const x2 = gutterX;
        const y2 = top + 16;
        const dx = Math.max(16, (x2 - x1) / 2);
        wiresSvg += `<path d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" stroke="${note.color}"/><circle cx="${x1}" cy="${y1}" r="3" fill="${note.color}"/>`;
      } else {
        card.style.display = open ? "block" : "none";
        if (rec.pin) {
          rec.pin.style.display = "flex";
          rec.pin.style.left = `${Math.min(mr.right + 8, innerWidth - 26)}px`;
          rec.pin.style.top = `${r.top + Math.min(r.height, 26) / 2 - 10}px`;
        }
        if (open) {
          if (!groups.has(it.el)) groups.set(it.el, []);
          groups.get(it.el).push(it);
        }
      }
      wiresSvg += `<rect x="${mr.left - 12}" y="${r.top}" width="3" height="${r.height}" rx="1.5" fill="${note.color}" opacity=".55"/>`;
    }
    // inline mode: one spacer under each line that has open notes
    const used = new Set();
    for (const [el, its] of groups) {
      const sp = spacerFor(el);
      used.add(sp);
      const mr = its[0].mr;
      const w = Math.min(mr.width, 620);
      let total = 0;
      const heights = its.map((it) => {
        it.rec.card.style.width = `${w - 20}px`;
        return it.rec.card.offsetHeight || 80;
      });
      const want = `${heights.reduce((a, b) => a + b + 10, 0) + 6}px`;
      if (sp.style.height !== want) sp.style.height = want;
      const sr = sp.getBoundingClientRect();
      its.forEach((it, i) => {
        it.rec.card.style.left = `${mr.left + 20}px`;
        it.rec.card.style.top = `${sr.top + 6 + total}px`;
        total += heights[i] + 10;
        wiresSvg += `<path d="M${mr.left + 8},${it.r.bottom - 2} L${mr.left + 8},${sr.top + 6 + total - heights[i] - 10 + 16} L${mr.left + 20},${sr.top + 6 + total - heights[i] - 10 + 16}" stroke="${it.note.color}"/>`;
      });
    }
    for (const [el, sp] of spacers) {
      if (!used.has(sp)) {
        sp.remove();
        spacers.delete(el);
      }
    }
    wires.innerHTML = wiresSvg;
  }

  // keep everything glued to the page while it scrolls, resizes or re-renders
  addEventListener("scroll", schedule, { capture: true, passive: true });
  addEventListener("resize", schedule, { passive: true });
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
    const lines = [`Margin ${chrome.runtime.getManifest().version} debug · ${navigator.userAgent.split(") ").pop()}`, `path: ${location.pathname.replace(/[0-9a-f-]{36}/, "<id>")}`];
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
    if (hidden) {
      closeComposer();
      selChip.style.display = "none";
      hoverMark.classList.remove("on");
      hoverLine = null;
    }
    schedule();
  }
  const readEnabled = (enabled) => ({ claude: true, chatgpt: true, ...(enabled || {}) })[site.name];
  chrome.storage.local.get("enabled").then(({ enabled }) => setHidden(!readEnabled(enabled))).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.enabled) setHidden(!readEnabled(ch.enabled.newValue));
  });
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

  pill.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest(".upd")) {
      window.open(update.updateUrl, "_blank", "noopener");
      return;
    }
    if (pill.dataset.debug) {
      navigator.clipboard.writeText(debugReport()).then(
        () => toast("Debug info copied (page structure only, no chat text). Paste it to whoever is helping you."),
        () => toast("Couldn't copy. Try clicking again.")
      );
      return;
    }
    chrome.storage.local
      .get("enabled")
      .then(({ enabled }) => chrome.storage.local.set({ enabled: { claude: true, chatgpt: true, ...(enabled || {}), [site.name]: hidden } }))
      .catch(() => setHidden(!hidden));
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && composer) closeComposer();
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

  // ---------- follow claude.ai's client-side navigation ----------
  async function onRoute() {
    const k = site.convKey();
    if (k === convKey) return;
    convKey = k;
    closeComposer();
    for (const rec of live.values()) {
      rec.card.remove();
      rec.pin && rec.pin.remove();
    }
    live.clear();
    anchorCache.clear();
    spacers.forEach((sp) => sp.remove());
    spacers.clear();
    store = { sideConvId: null, notes: [] };
    if (k) {
      const loaded = await load(k);
      if (site.convKey() !== k) return;
      store = loaded;
      store.notes.forEach((n) => renderNote(n));
    }
    schedule();
  }
  setInterval(() => {
    onRoute();
    schedule();
  }, 700);
  onRoute();
};
// On chatgpt.com, wait to learn whether this tab is Margin's helper tab (then stay out of it).
if (window.__marginRole) window.__marginRole.then((isWorker) => !isWorker && __marginMain());
else __marginMain();
