// Margin: tap any line of a Claude answer, ask about just that line, and get a
// short answer pinned next to it as a margin note.
(() => {
  if (window.__marginLoaded) return;
  window.__marginLoaded = true;

  const API = window.MarginClaude;
  const COLORS = ["#c96442", "#2f7d6d", "#5b5bd6", "#b5832a", "#b8487a", "#3b7bbf"];
  const LINE_SEL = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, .katex-display, tr";
  const ATOMIC_SEL = "pre, .katex-display, tr, blockquote";
  const QUICK = ["Why?", "Where does this come from?", "Explain more simply", "Show this step in detail"];

  // ---------- claude.ai adapter (the only DOM knowledge about the host site) ----------
  const site = {
    convKey() {
      const m = location.pathname.match(/\/chat\/([0-9a-f-]{36})/i);
      return m ? m[1] : null;
    },
    assistantMessages() {
      const found = document.querySelectorAll(".font-claude-response, .font-claude-message, [data-margin-assistant]");
      // keep outermost only
      return [...found].filter((el) => !el.parentElement || !el.parentElement.closest(".font-claude-response, .font-claude-message, [data-margin-assistant]"));
    },
    userMessages() {
      return [...document.querySelectorAll('[data-testid="user-message"], .font-user-message, [data-margin-user]')];
    },
    isStreaming(msg) {
      return !!msg.closest('[data-is-streaming="true"]');
    },
    title() {
      return (document.title || "").replace(/\s*[-–|]\s*Claude\s*$/i, "").trim() || "Chat";
    },
    composer() {
      return document.querySelector('div.ProseMirror[contenteditable="true"], [contenteditable="true"][role="textbox"], textarea');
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

  const storageKey = (k) => `margin:claude:${k}`;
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
      notes: store.notes.map(({ busy, error, ...n }) => n),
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
      s.textContent = css.replace(/@font-face\{[^}]*\}/g, ""); // fonts are registered on the page by the manifest
      shadow.insertBefore(s, style);
    })
    .catch(() => {});
  const root = h("div", "root");
  const clip = h("div", "clip");
  const wires = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  wires.setAttribute("class", "wires");
  const hoverMark = h("div", "hover-mark");
  const tap = h("div", "tap", "+");
  tap.title = "Ask about this line";
  const selChip = h("div", "sel-chip", "Ask about this ✦");
  const pill = h("div", "pill");
  clip.append(wires, hoverMark);
  root.append(clip, tap, selChip, pill);
  shadow.appendChild(root);
  [tap, selChip, hoverMark].forEach((e) => (e.style.display = "none"));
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
    const msg = target.closest(".font-claude-response, .font-claude-message, [data-margin-assistant]");
    if (!msg || site.isStreaming(msg)) return null;
    let el = target.closest(LINE_SEL);
    if (!el || !msg.contains(el)) return null;
    const atomic = el.parentElement && el.parentElement.closest(ATOMIC_SEL);
    if (atomic && msg.contains(atomic)) el = atomic;
    // climb to the leaf-ish block we track
    const lines = linesOf(msg);
    if (!lines.includes(el)) el = lines.find((l) => l.contains(el) || el.contains(l)) || null;
    return el ? { el, msg } : null;
  }
  function showTap(hit) {
    clearTimeout(hideTimer);
    hoverLine = hit;
    const r = hit.el.getBoundingClientRect();
    const mr = hit.msg.getBoundingClientRect();
    Object.assign(hoverMark.style, { display: "block", left: `${r.left - 6}px`, top: `${r.top - 2}px`, width: `${r.width + 12}px`, height: `${r.height + 4}px` });
    const lineH = Math.min(r.height, 28);
    Object.assign(tap.style, { display: "flex", left: `${Math.max(4, mr.left - 34)}px`, top: `${r.top + lineH / 2 - 12}px` });
  }
  function hideTapSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      tap.style.display = "none";
      hoverMark.style.display = "none";
      hoverLine = null;
    }, 350);
  }
  document.addEventListener(
    "mousemove",
    (e) => {
      if (!convKey || hidden) return;
      const path = e.composedPath();
      if (path.includes(tap)) return clearTimeout(hideTimer);
      const hit = lineAt(e.target);
      if (hit) showTap(hit);
      else if (hoverLine) hideTapSoon();
    },
    { passive: true }
  );
  tap.addEventListener("mousedown", (e) => e.preventDefault());
  tap.addEventListener("click", () => {
    if (hoverLine) openComposer(hoverLine.el, hoverLine.msg, lineText(hoverLine.el));
  });

  let selHit = null;
  document.addEventListener("mouseup", (e) => {
    if (e.composedPath().includes(host)) return;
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
      selHit = { ...hit, quote: text.slice(0, 600) };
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
    tap.style.display = "none";
    hoverMark.style.display = "none";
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
    const prompt = [
      "I'm studying an answer you gave me and have a question about ONE specific part of it.",
      ctx.question && `<my_original_question>\n${ctx.question}\n</my_original_question>`,
      `<your_answer>\n${ctx.answer}\n</your_answer>`,
      `<the_part_i_mean>\n${at.quote}\n</the_part_i_mean>`,
      `My question about that part: ${question}`,
      "Reply like a note in the margin: short and direct, at most about 120 words unless I ask for more, focused only on that part. Use $...$ for math. No preamble and no recap of the whole answer.",
    ]
      .filter(Boolean)
      .join("\n\n");
    await runTurn(note, prompt, null);
  }

  async function followUp(note, question) {
    note.turns.push({ q: question, a: "" });
    note.collapsed = false;
    const prompt = `${question}\n\n(Still about the same part. Keep it short.)`;
    await runTurn(note, prompt, note.lastUuid);
  }

  async function runTurn(note, prompt, parentUuid) {
    const turn = note.turns[note.turns.length - 1];
    note.busy = true;
    note.error = null;
    renderNote(note);
    try {
      const convId = await ensureSideConversation();
      const res = await API.send({
        convId,
        prompt,
        parentUuid,
        onText: (t) => {
          turn.a = t;
          renderNote(note, true);
        },
      });
      turn.a = res.text || turn.a;
      note.lastUuid = res.assistantUuid || note.lastUuid;
    } catch (e) {
      note.error = explain(e);
      if (e.status === 404 && store.sideConvId) {
        store.sideConvId = null; // the side chat was deleted; make a new one next time
        note.lastUuid = null;
      }
    }
    note.busy = false;
    renderNote(note);
    save();
  }

  function explain(e) {
    if (e.status === 401 || e.status === 403) return "You don't seem to be logged in to claude.ai in this tab.";
    if (e.status === 429) return "You've hit your Claude usage limit for now. Try again later, or ask in the main chat.";
    if (e.status >= 500) return "claude.ai had a hiccup. Try again in a moment.";
    return `Couldn't reach Claude (${e.message}). claude.ai may have changed something; please open an issue.`;
  }

  // ---------- notes ----------
  function renderNote(note, streamingOnly) {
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
    const link = store.sideConvId ? `<a class="icon" href="/chat/${store.sideConvId}" target="_blank" title="Open the side chat on claude.ai">↗</a>` : "";
    card.innerHTML = `
      <div class="quote" title="Click to fold or unfold"><b>${esc(note.turns[0].q)}</b> · ${quoteHtml(note.quote)}</div>
      <div class="body">${body}${note.error ? `<div class="err">${esc(note.error)} <button class="link" data-act="main">Ask in main chat</button></div>` : ""}</div>
      <div class="foot">
        <input placeholder="Follow up…" ${note.busy ? "disabled" : ""}/>
        ${link}
        <button class="icon" data-act="fold" title="Fold">▾</button>
        <button class="icon" data-act="del" title="Delete note">✕</button>
      </div>`;
    card.querySelector(".quote").onclick = () => {
      note.collapsed = !note.collapsed;
      renderNote(note);
      save();
    };
    card.querySelector('[data-act="fold"]').onclick = () => {
      note.collapsed = true;
      renderNote(note);
      save();
    };
    card.querySelector('[data-act="del"]').onclick = () => {
      store.notes = store.notes.filter((n) => n !== note);
      rec.card.remove();
      rec.pin.remove();
      live.delete(note.id);
      save();
      store.notes.forEach((n) => renderNote(n));
      schedule();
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
    pill.innerHTML = hidden ? `✎ Margin <b>off</b>` : `✎ Margin${count ? ` · <b>${count}</b> note${count > 1 ? "s" : ""}` : " · hover a line, tap <b>+</b>"}`;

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
      const msg = it.el.closest(".font-claude-response, .font-claude-message, [data-margin-assistant]") || it.el;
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
  pill.addEventListener("click", () => {
    hidden = !hidden;
    if (hidden) closeComposer();
    schedule();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && composer) closeComposer();
  });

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
})();
