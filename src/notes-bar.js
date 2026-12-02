// Margin notes bar: a small notebook-style index of every note in this chat.
// Docked bottom-right. Collapsed it's a pill ("✎ Margin · 5 notes"); open it's
// a tray listing the notes in reading order, with a colour filter and a few
// tidy-up tools. It only draws; content.js owns the notes and passes actions in.
// Plain JS, no dependencies. Everything is prefixed mb- so it can't clash.
(() => {
  if (window.MarginBar) return;

  const css = `
:where(.mb-bar) button { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.mb-bar {
  position: absolute; right: 16px; bottom: 16px; display: flex; flex-direction: column; align-items: flex-end;
  pointer-events: none; font-size: 13px; line-height: 1.4; color: var(--ink);
}
.mb-bar[hidden], .mb-bar [hidden] { display: none !important; }
.mb-bar button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.mb-bar svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; display: block; }

/* the round Margin button: one click turns Margin off on this site, and on again */
.mb-row { display: flex; align-items: center; gap: 8px; pointer-events: none; }
.mb-power {
  pointer-events: auto; position: relative; width: 32px; height: 32px; border-radius: 50%; padding: 0; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; font-size: 14px; line-height: 1;
  background: linear-gradient(160deg, color-mix(in srgb, var(--focus) 82%, #fff) 0%, var(--focus) 60%); color: #fff; box-shadow: 0 0 0 .5px rgba(0,0,0,.12), 0 2px 6px color-mix(in srgb, var(--focus) 35%, transparent), 0 8px 20px rgba(0,0,0,.10);
  transition: background .3s ease, color .3s ease, opacity .3s ease, transform .25s var(--spring), box-shadow .3s ease;
}
.mb-bar .mb-power:hover { transform: scale(1.08); }
.mb-bar .mb-power:active { transform: scale(.92); }
.mb-power::after {
  content: ""; position: absolute; right: -1px; bottom: -1px; width: 9px; height: 9px; border-radius: 50%;
  background: #34c759; box-shadow: 0 0 0 2px var(--paper); transition: background .3s ease, transform .3s var(--spring);
}
.mb-off .mb-power { background: var(--glass-strong); color: var(--faint); box-shadow: var(--shadow); opacity: .85; }
.mb-off .mb-power::after { background: var(--faint); transform: scale(.8); }
.mb-off .mb-power:hover { opacity: 1; color: var(--focus); }
.mb-off .mb-pill, .mb-off .mb-tray { display: none !important; }

/* collapsed pill */
.mb-pill {
  pointer-events: auto; position: relative; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px;
  border-radius: 999px; background: var(--glass-strong); box-shadow: var(--shadow);
  font-size: 12.5px; font-weight: 500; color: var(--muted); white-space: nowrap; user-select: none;
  transition: color .2s ease, box-shadow .2s ease, transform .25s var(--spring);
}
.mb-pill:hover { color: var(--ink); }
.mb-bar .mb-pill:active { transform: scale(.96); }
.mb-pill b { color: var(--focus); font-weight: 650; }
.mb-pen { color: var(--focus); font-size: 13px; }
.mb-sep { opacity: .55; }
.mb-caret { display: inline-block; font-size: 10px; margin-left: 1px; transition: transform .2s ease; }
.mb-open .mb-caret { transform: rotate(180deg); }
.mb-badge {
  display: none; align-items: center; height: 18px; padding: 0 7px; border-radius: 999px; margin-left: 2px;
  background: var(--focus); color: #fff; font-size: 11px; font-weight: 600;
}
.mb-has-badge .mb-badge { display: inline-flex; }
.mb-pulse { display: none; width: 6px; height: 6px; border-radius: 50%; background: var(--focus); animation: mb-pulse 1.1s ease-in-out infinite; }
.mb-busy .mb-pulse { display: inline-block; }
@keyframes mb-pulse { 50% { opacity: .25; } }

/* tray */
.mb-tray {
  pointer-events: auto; position: absolute; right: 0; bottom: calc(100% + 8px);
  width: min(340px, calc(100vw - 32px)); max-height: min(60vh, calc(100vh - 80px));
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--glass-strong); backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%); border-radius: 18px; box-shadow: var(--shadow-lift);
  transform-origin: 85% 100%; opacity: 0; transform: translateY(8px) scale(.96); visibility: hidden;
  transition: opacity .16s ease, transform .2s var(--ease), visibility 0s linear .2s;
}
.mb-open .mb-tray { opacity: 1; transform: none; visibility: visible; transition: opacity .2s ease, transform .38s var(--spring), visibility 0s; }

.mb-notice {
  display: flex; align-items: center; gap: 8px; margin: 10px 10px 0; padding: 7px 8px 7px 11px; border-radius: 9px;
  background: color-mix(in srgb, var(--focus) 10%, var(--paper)); font-size: 12px; color: var(--ink);
}
.mb-notice[hidden] { display: none; }
.mb-notice-text { flex: 1; min-width: 0; }
.mb-notice-act { flex: none; color: var(--focus); font-weight: 600; font-size: 12px; padding: 2px 6px; border-radius: 6px; white-space: nowrap; }
.mb-notice-act:hover { background: color-mix(in srgb, var(--focus) 12%, transparent); }

.mb-head { display: flex; align-items: center; gap: 8px; padding: 13px 8px 10px 16px; }
.mb-title { font-weight: 650; font-size: 14px; letter-spacing: -.01em; white-space: nowrap; }
.mb-count { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.mb-gear { margin-left: auto; }
.mb-filters + .mb-gear { margin-left: 0; }
.mb-filters { display: flex; align-items: center; gap: 0; margin-left: auto; flex-wrap: wrap; justify-content: flex-end; }
.mb-fdot { width: 20px; height: 20px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; }
.mb-fdot::before {
  content: ""; width: 10px; height: 10px; border-radius: 50%; background: var(--mb-c);
  box-shadow: 0 0 0 0 var(--paper), 0 0 0 0 var(--mb-c); transition: box-shadow .15s ease, opacity .15s ease, transform .15s ease;
}
.mb-fdot:hover::before { transform: scale(1.15); }
.mb-filtering .mb-fdot::before { opacity: .35; }
.mb-filtering .mb-fdot.mb-on::before { opacity: 1; box-shadow: 0 0 0 2px var(--paper), 0 0 0 3.5px var(--mb-c); }
.mb-close { width: 28px; height: 28px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; color: var(--muted); font-size: 12px; flex: none; }
.mb-close:hover { background: var(--chip); color: var(--ink); }

.mb-tools { display: flex; gap: 6px; padding: 0 12px 12px 14px; border-bottom: .5px solid var(--line); flex-wrap: wrap; }
.mb-tool {
  height: 26px; padding: 0 11px; border-radius: 999px; background: var(--chip); color: var(--muted);
  font-size: 12px; font-weight: 500; white-space: nowrap; transition: color .15s ease, background .15s ease, transform .2s var(--spring);
}
.mb-tool:hover:not(:disabled) { color: var(--focus); background: color-mix(in srgb, var(--focus) 12%, var(--chip)); }
.mb-bar .mb-tool:active:not(:disabled) { transform: scale(.94); }
.mb-tool:disabled { opacity: .45; cursor: default; }
.mb-tool.mb-done { color: var(--focus); border-color: color-mix(in srgb, var(--focus) 45%, var(--line)); }

.mb-list {
  overflow-y: auto; overscroll-behavior: contain; flex: 1 1 auto; min-height: 0; padding: 4px 6px 6px;
  scrollbar-width: thin; scrollbar-color: var(--line) transparent;
}
.mb-list:empty { display: none; }
.mb-item { position: relative; border-radius: 12px; --mb-bg: transparent; }
.mb-item[hidden] { display: none; }
.mb-item + .mb-item { margin-top: 1px; }
.mb-item:hover, .mb-item:focus-within { --mb-bg: var(--chip); }
.mb-item.mb-focused { --mb-bg: color-mix(in srgb, var(--mb-c) 10%, var(--paper)); }
.mb-item.mb-focused:hover, .mb-item.mb-focused:focus-within { --mb-bg: color-mix(in srgb, var(--mb-c) 15%, var(--paper)); }
.mb-main {
  display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; column-gap: 10px; align-items: center;
  width: 100%; text-align: left; padding: 8px 10px 8px 11px; border-radius: 12px;
  background: var(--mb-bg); transition: background-color .15s ease;
}
.mb-bar .mb-main:focus-visible { outline-offset: -2px; }
.mb-focused .mb-main { box-shadow: inset 3px 0 0 var(--mb-c); }
.mb-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mb-c); align-self: start; margin-top: 6px; box-sizing: border-box; }
.mb-text { min-width: 0; display: flex; flex-direction: column; }
.mb-q, .mb-quote { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mb-q { font-weight: 600; font-size: 13px; line-height: 19px; }
.mb-quote { font-size: 12px; line-height: 17px; color: var(--muted); }
.mb-quote::before { content: "“"; }
.mb-quote::after { content: "”"; }
.mb-quote:empty { display: none; }
.mb-status { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--muted); white-space: nowrap; transition: opacity .12s ease; }
.mb-status:empty { display: none; }
.mb-item:hover .mb-status, .mb-item:focus-within .mb-status { opacity: 0; }
.mb-st-busy { display: inline-flex; align-items: center; gap: 5px; }
.mb-spin { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--line); border-top-color: var(--focus); animation: mb-spin .8s linear infinite; }
@keyframes mb-spin { to { transform: rotate(360deg); } }
.mb-st-err {
  width: 16px; height: 16px; border-radius: 50%; background: #c4372c; color: #fff; font-weight: 700; font-size: 11px;
  display: inline-flex; align-items: center; justify-content: center;
}
.mb-st-pin { font-size: 11px; }
.mb-st-hidden { font-style: italic; }
.mb-hidden .mb-dot { background: transparent; border: 1.5px solid var(--mb-c); }
.mb-hidden .mb-q, .mb-hidden .mb-quote { opacity: .6; }

.mb-acts {
  position: absolute; right: 0; top: 0; bottom: 0; display: flex; align-items: center; gap: 2px; padding: 0 6px 0 16px; border-radius: 0 12px 12px 0;
  background: linear-gradient(to right, transparent, var(--mb-bg) 14px); opacity: 0; pointer-events: none; transition: opacity .12s ease;
}
.mb-item:hover .mb-acts, .mb-item:focus-within .mb-acts { opacity: 1; pointer-events: auto; }
.mb-act { width: 26px; height: 26px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; color: var(--muted); }
.mb-act:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 9%, transparent); }
.mb-act.mb-confirm { width: auto; padding: 0 9px; background: #c4372c; color: #fff; font-size: 11.5px; font-weight: 600; }
.mb-act.mb-confirm:hover { background: #a92e24; color: #fff; }

.mb-empty { padding: 22px 26px 26px; text-align: center; }
.mb-empty[hidden] { display: none; }
.mb-empty-icon {
  width: 34px; height: 34px; margin: 0 auto 10px; border-radius: 50%; background: var(--chip); color: var(--focus);
  display: flex; align-items: center; justify-content: center; font-size: 16px;
}
.mb-empty-main { font-size: 13px; font-weight: 600; }
.mb-empty-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }

.dark .mb-st-err, .dark .mb-act.mb-confirm { background: #d9534a; }
.mb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 480px) {
  .mb-bar { right: 12px; bottom: 12px; }
  .mb-tray { width: calc(100vw - 24px); }
}
@media (prefers-reduced-motion: reduce) {
  .mb-tray, .mb-open .mb-tray, .mb-caret, .mb-main, .mb-acts, .mb-status, .mb-fdot::before { transition: none; }
  .mb-tray { transform: none; }
  .mb-spin, .mb-pulse { animation-duration: 2.4s; }
}
`;

  const ICON = {
    eye: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.6 8S4 3.6 8 3.6 14.4 8 14.4 8 12 12.4 8 12.4 1.6 8 1.6 8z"/><circle cx="8" cy="8" r="2"/></svg>',
    eyeOff:
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.3 3.8A6.9 6.9 0 0 1 8 3.6C12 3.6 14.4 8 14.4 8a12 12 0 0 1-1.7 2.3M10.2 11.9a5.9 5.9 0 0 1-2.2.5C4 12.4 1.6 8 1.6 8a12.3 12.3 0 0 1 2.6-3.1"/><path d="M2.5 2.5l11 11"/></svg>',
    x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',
  };

  // Turn light LaTeX into readable plain text for the one-line quote preview.
  // (No KaTeX here: the list should stay cheap.)
  const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(" ");
  const GREEK_CH = "αβγδεζηθικλμνξπρστυφχψω";
  const SYM = { cdot: "·", times: "×", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", infty: "∞", to: "→", rightarrow: "→", Rightarrow: "⇒", pm: "±", partial: "∂", int: "∫", sum: "Σ", prod: "Π", nabla: "∇", Delta: "Δ", Sigma: "Σ", Omega: "Ω", Theta: "Θ", Phi: "Φ", Lambda: "Λ", Gamma: "Γ", Pi: "Π", ldots: "…", dots: "…", circ: "°", quad: " ", qquad: " " };
  GREEK.forEach((g, i) => (SYM[g] = GREEK_CH[i]));
  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹", SUB = "₀₁₂₃₄₅₆₇₈₉";
  function plain(s) {
    s = String(s == null ? "" : s);
    if (!/[$\\]/.test(s)) return s.replace(/\s+/g, " ").trim();
    for (let i = 0; i < 3; i++) {
      s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${a.length > 1 ? `(${a})` : a}/${b.length > 1 ? `(${b})` : b}`);
      s = s.replace(/\\sqrt\{([^{}]*)\}/g, "√($1)");
      s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|boldsymbol)\{([^{}]*)\}/g, "$1");
    }
    s = s
      .replace(/\$\$?/g, "")
      .replace(/\\(left|right|displaystyle|!)/g, "")
      .replace(/\\[,;:]/g, " ")
      .replace(/\\([A-Za-z]+)/g, (m, w) => (w in SYM ? SYM[w] : w))
      .replace(/\^\{([^{}]*)\}/g, "^$1")
      .replace(/_\{([^{}]*)\}/g, "_$1")
      .replace(/[{}]/g, "")
      .replace(/\^(\d+)/g, (_, d) => [...d].map((c) => SUP[c]).join(""))
      .replace(/_(\d+)/g, (_, d) => [...d].map((c) => SUB[c]).join(""));
    return s.replace(/\s+/g, " ").trim();
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(cls, text, title) {
    const b = el("button", cls, text);
    b.type = "button";
    if (title) b.title = title;
    return b;
  }

  function create(opts) {
    const mount = opts.mount;
    const getNotes = opts.getNotes || (() => []);
    const actions = opts.actions || {};
    const label = opts.label || "Claude";
    const call = (name, ...args) => {
      try {
        return actions[name] && actions[name](...args);
      } catch (err) {
        console.warn("[Margin bar]", name, err);
      }
    };

    // ---- state (in memory only) ----
    let isOpen = false;
    let allHidden = false;
    let notice = null;
    let filter = null; // a colour, or null for all
    let lastSig = null;
    let lastFilterSig = null;
    let lastFocusedId = null;
    let notes = [];
    const rows = new Map(); // String(id) -> { row, sig, note }

    // ---- DOM ----
    const bar = el("div", "mb-bar");
    const tray = el("div", "mb-tray");
    tray.setAttribute("role", "dialog");
    tray.setAttribute("aria-label", "Notes in this chat");

    const noticeBox = el("div", "mb-notice");
    noticeBox.setAttribute("role", "status");
    noticeBox.hidden = true;
    const noticeText = el("span", "mb-notice-text");
    const noticeAct = button("mb-notice-act");
    noticeBox.append(noticeText, noticeAct);

    const head = el("div", "mb-head");
    const title = el("span", "mb-title", "Notes in this chat");
    const count = el("span", "mb-count");
    const filters = el("div", "mb-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Filter by colour");
    const gearBtn = button("mb-close mb-gear", "⚙", "Settings: shortcut, sites");
    gearBtn.setAttribute("aria-label", "Settings");
    gearBtn.hidden = !(opts.actions && opts.actions.settings);
    gearBtn.addEventListener("click", () => call("settings"));
    const closeBtn = button("mb-close", "▾", "Close (Esc)");
    closeBtn.setAttribute("aria-label", "Close notes list");
    head.append(title, count, filters, gearBtn, closeBtn);

    const tools = el("div", "mb-tools");
    const tidyBtn = button("mb-tool", "Put all back", "Every note back beside its line, folded except the newest");
    const foldBtn = button("mb-tool", "Fold all", "Fold every note down to its question");
    const hideBtn = button("mb-tool", "Hide all", "Hide every note on the page (they stay listed here)");
    const copyBtn = button("mb-tool", "Copy all", "Copy every note as Markdown");
    tools.append(tidyBtn, foldBtn, hideBtn, copyBtn);

    const list = el("div", "mb-list");
    list.setAttribute("role", "list");

    const empty = el("div", "mb-empty");
    empty.append(
      el("div", "mb-empty-icon", "✎"),
      el("div", "mb-empty-main", "Double-click any line of an answer to ask about just that line."),
      el("div", "mb-empty-sub", `Your notes on this ${label} chat will be listed here.`)
    );

    tray.append(noticeBox, head, tools, list, empty);

    const pill = button("mb-pill");
    pill.setAttribute("aria-expanded", "false");
    pill.setAttribute("aria-haspopup", "dialog");
    pill.title = `Margin notes for this ${label} chat`;
    const pillText = el("span", "mb-pill-text");
    const pulse = el("span", "mb-pulse");
    pulse.title = "Answering…";
    const badge = el("span", "mb-badge");
    const caret = el("span", "mb-caret", "▴");
    pill.append(pillText, pulse, badge, caret);

    const power = button("mb-power", "✎");
    const row = el("div", "mb-row");
    row.append(power, pill);
    bar.append(tray, row);
    let off = false;
    function renderPower() {
      bar.classList.toggle("mb-off", off);
      const t = off ? `Margin is off on ${label}. Click to turn it on` : `Margin is on. Click to turn it off on ${label}`;
      power.title = t;
      power.setAttribute("aria-label", t);
      power.setAttribute("aria-pressed", String(!off));
    }
    renderPower();
    power.addEventListener("click", () => {
      const turnOn = off;
      off = !off; // show it right away; the page catches up in a moment
      if (off) setOpen(false);
      renderPower();
      call("setOn", turnOn);
    });
    mount.appendChild(bar);

    // ---- rendering ----
    const noteSig = (n) =>
      [n.id, n.color, n.title, n.quote, n.busy ? 1 : 0, n.error || "", n.pinned ? 1 : 0, n.hidden ? 1 : 0, n.focused ? 1 : 0].join("\u0001");

    function makeRow(n) {
      const row = el("div", "mb-item");
      row.setAttribute("role", "listitem");
      row.dataset.id = String(n.id);
      const main = button("mb-main");
      const dot = el("span", "mb-dot");
      const text = el("span", "mb-text");
      text.append(el("span", "mb-q"), el("span", "mb-quote"));
      main.append(dot, text, el("span", "mb-status"));
      const acts = el("span", "mb-acts");
      const eye = button("mb-act mb-eye");
      const del = button("mb-act mb-del", null, "Delete note");
      del.setAttribute("aria-label", "Delete note");
      del.innerHTML = ICON.x;
      acts.append(eye, del);
      row.append(main, acts);
      return row;
    }

    function fillRow(row, n) {
      const [main, acts] = row.children;
      const [, text, status] = main.children;
      const titleText = String(n.title || "").replace(/\s+/g, " ").trim() || "Untitled note";
      const quoteText = plain(n.quote);
      row.style.setProperty("--mb-c", n.color || "var(--focus)");
      row.classList.toggle("mb-focused", !!n.focused);
      row.classList.toggle("mb-hidden", !!n.hidden);
      row.classList.toggle("mb-is-busy", !!n.busy);
      row.classList.toggle("mb-is-error", !!n.error);
      row.classList.toggle("mb-is-pinned", !!n.pinned);
      text.children[0].textContent = titleText;
      text.children[1].textContent = quoteText;
      main.title = quoteText ? `${titleText}\n“${quoteText}”` : titleText;
      main.setAttribute("aria-label", `${titleText}${quoteText ? `, on “${quoteText}”` : ""}${n.busy ? ", thinking" : ""}${n.error ? ", error" : ""}${n.hidden ? ", hidden" : ""}. Jump to note`);
      if (n.focused) main.setAttribute("aria-current", "true");
      else main.removeAttribute("aria-current");

      status.textContent = "";
      if (n.busy) {
        const b = el("span", "mb-st-busy");
        b.append(el("span", "mb-spin"), document.createTextNode("thinking…"));
        status.append(b);
      }
      if (n.error) {
        const e = el("span", "mb-st-err", "!");
        e.title = String(n.error);
        status.append(e);
      }
      if (n.pinned) {
        const p = el("span", "mb-st-pin", "📌");
        p.title = "Pinned to the screen";
        status.append(p);
      }
      if (n.hidden) status.append(el("span", "mb-st-hidden", "hidden"));

      const eye = acts.children[0];
      eye.innerHTML = n.hidden ? ICON.eyeOff : ICON.eye;
      const eyeLabel = n.hidden ? "Show note" : "Hide note";
      eye.title = eyeLabel;
      eye.setAttribute("aria-label", eyeLabel);
    }

    function renderFilters(colors) {
      const fsig = colors.join("|") + "#" + (filter || "");
      if (fsig === lastFilterSig) return;
      lastFilterSig = fsig;
      filters.textContent = "";
      filters.hidden = colors.length < 2;
      bar.classList.toggle("mb-filtering", !!filter);
      for (const c of colors) {
        const b = button("mb-fdot" + (c === filter ? " mb-on" : ""));
        b.style.setProperty("--mb-c", c);
        b.dataset.color = c;
        const lbl = c === filter ? "Show all colours again" : "Show only notes in this colour";
        b.title = lbl;
        b.setAttribute("aria-label", lbl);
        b.setAttribute("aria-pressed", c === filter ? "true" : "false");
        filters.append(b);
      }
    }

    function applyFilter() {
      for (const { row, note } of rows.values()) row.hidden = !!filter && note.color !== filter;
    }

    function renderPill() {
      const n = notes.length;
      pillText.innerHTML = "";
      if (n) {
        pillText.append("Margin ", el("span", "mb-sep", "·"), " ", el("b", null, String(n)), ` note${n === 1 ? "" : "s"}`);
      } else {
        pillText.append("Margin ", el("span", "mb-sep", "·"), " double-click a line to ask");
      }
      caret.style.display = n ? "" : "none";
      bar.classList.toggle("mb-busy", notes.some((x) => x.busy));
    }

    function render(force) {
      let list0;
      try {
        list0 = getNotes() || [];
      } catch (err) {
        console.warn("[Margin bar] getNotes", err);
        list0 = [];
      }
      // Cheap change check: one string per note, joined.
      const sigs = new Array(list0.length);
      for (let i = 0; i < list0.length; i++) sigs[i] = noteSig(list0[i]);
      const sig = sigs.join("\u0002");
      if (!force && sig === lastSig) return;
      lastSig = sig;
      notes = list0;

      renderPill();
      count.textContent = notes.length ? `· ${notes.length}` : "";

      const colors = [];
      for (const n of notes) if (n.color && !colors.includes(n.color)) colors.push(n.color);
      if (filter && !colors.includes(filter)) filter = null;
      renderFilters(colors);

      // Update rows in place; create new ones; drop missing ones.
      const seen = new Set();
      let focusedId = null;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const key = String(n.id);
        seen.add(key);
        let rec = rows.get(key);
        if (!rec) {
          rec = { row: makeRow(n), sig: null, note: n };
          rows.set(key, rec);
        }
        rec.note = n;
        if (rec.sig !== sigs[i]) {
          fillRow(rec.row, n);
          rec.sig = sigs[i];
        }
        if (n.focused) focusedId = key;
      }
      for (const [key, rec] of rows) {
        if (!seen.has(key)) {
          rec.row.remove();
          rows.delete(key);
        }
      }
      // Put rows in reading order, moving only the ones out of place.
      let cursor = list.firstElementChild;
      for (const n of notes) {
        const row = rows.get(String(n.id)).row;
        if (row === cursor) cursor = cursor.nextElementSibling;
        else list.insertBefore(row, cursor);
      }
      applyFilter();

      const none = !notes.length;
      empty.hidden = !none;
      for (const b of [tidyBtn, foldBtn, hideBtn, copyBtn]) b.disabled = none;
      tools.hidden = none; // nothing to tidy, fold or copy yet

      if (focusedId !== lastFocusedId) {
        lastFocusedId = focusedId;
        if (focusedId && isOpen) revealRow(focusedId);
      }
    }

    // Scroll the list (only the list, never the page) so a row is visible.
    function revealRow(key, centre) {
      const rec = rows.get(key);
      if (!rec || rec.row.hidden) return;
      const r = rec.row;
      const top = r.offsetTop - list.offsetTop;
      const pad = 6;
      if (centre) list.scrollTop = Math.max(0, top - (list.clientHeight - r.offsetHeight) / 2);
      else if (top < list.scrollTop + pad) list.scrollTop = Math.max(0, top - pad);
      else if (top + r.offsetHeight > list.scrollTop + list.clientHeight - pad) list.scrollTop = top + r.offsetHeight - list.clientHeight + pad;
    }

    function renderNotice() {
      noticeBox.hidden = !notice;
      bar.classList.toggle("mb-has-badge", !!(notice && notice.badge));
      badge.textContent = (notice && notice.badge) || "";
      if (!notice) return;
      noticeText.textContent = notice.text || "";
      const a = notice.action;
      noticeAct.hidden = !a;
      noticeAct.textContent = a ? `${a.label} →` : "";
    }

    function renderHiddenBtn() {
      hideBtn.textContent = allHidden ? "Show all" : "Hide all";
      hideBtn.title = allHidden ? "Show every note on the page again" : "Hide every note on the page (they stay listed here)";
    }

    // ---- open / close ----
    const shadowRoot = () => mount.getRootNode();
    function focusInside() {
      const r = shadowRoot();
      const a = r && r.activeElement;
      return !!(a && bar.contains(a));
    }
    function setOpen(v, how) {
      v = !!v;
      if (v === isOpen) return;
      isOpen = v;
      bar.classList.toggle("mb-open", v);
      pill.setAttribute("aria-expanded", String(v));
      if (v) {
        render(true);
        if (lastFocusedId) revealRow(lastFocusedId, true);
        if (how === "keyboard") {
          const target = (lastFocusedId && rows.get(lastFocusedId) && rows.get(lastFocusedId).row.querySelector(".mb-main")) || list.querySelector(".mb-item:not([hidden]) .mb-main") || closeBtn;
          target.focus({ preventScroll: true });
        }
      } else if (focusInside()) {
        pill.focus({ preventScroll: true });
      }
    }

    // ---- events ----
    pill.addEventListener("click", (e) => setOpen(!isOpen, e.detail === 0 ? "keyboard" : "mouse"));
    closeBtn.addEventListener("click", () => setOpen(false));

    noticeAct.addEventListener("click", () => {
      if (notice && notice.action && notice.action.run) {
        try {
          notice.action.run();
        } catch (err) {
          console.warn("[Margin bar] notice", err);
        }
      }
    });

    filters.addEventListener("click", (e) => {
      const b = e.target.closest(".mb-fdot");
      if (!b) return;
      filter = filter === b.dataset.color ? null : b.dataset.color;
      lastFilterSig = null;
      render(true);
    });

    tidyBtn.addEventListener("click", () => call("tidy"));
    foldBtn.addEventListener("click", () => call("foldAll"));
    hideBtn.addEventListener("click", () => {
      allHidden = !allHidden;
      renderHiddenBtn();
      call("setAllHidden", allHidden);
    });

    let copyTimer = 0;
    copyBtn.addEventListener("click", async () => {
      const md = String(call("exportMarkdown") || "");
      let ok = false;
      try {
        await navigator.clipboard.writeText(md);
        ok = true;
      } catch (_) {
        ok = fallbackCopy(md);
      }
      clearTimeout(copyTimer);
      copyBtn.textContent = ok ? "Copied ✓" : "Couldn't copy";
      copyBtn.classList.toggle("mb-done", ok);
      copyTimer = setTimeout(() => {
        copyBtn.textContent = "Copy all";
        copyBtn.classList.remove("mb-done");
      }, 1600);
    });
    // Old-school copy for pages where the clipboard API is blocked.
    function fallbackCopy(text) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      const prev = document.activeElement;
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (_) {}
      ta.remove();
      if (prev && prev.focus) prev.focus({ preventScroll: true });
      return ok;
    }

    const idOf = (row) => {
      const rec = row && rows.get(row.dataset.id);
      return rec ? rec.note.id : undefined;
    };
    const confirmTimers = new WeakMap();
    function resetConfirm(del) {
      del.classList.remove("mb-confirm");
      del.innerHTML = ICON.x;
      del.title = "Delete note";
      del.setAttribute("aria-label", "Delete note");
    }
    list.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      const row = e.target.closest(".mb-item");
      if (!btn || !row) return;
      const id = idOf(row);
      if (id === undefined) return;
      if (btn.classList.contains("mb-main")) {
        call("jump", id);
        // On smaller screens get out of the way so the bubble is visible.
        if (window.innerWidth < 1100) setOpen(false);
      } else if (btn.classList.contains("mb-eye")) {
        call("toggleHidden", id);
      } else if (btn.classList.contains("mb-del")) {
        // Two steps, so a stray click can't throw away a note.
        if (!btn.classList.contains("mb-confirm")) {
          btn.classList.add("mb-confirm");
          btn.textContent = "Delete";
          btn.title = "Click again to delete";
          btn.setAttribute("aria-label", "Click again to delete this note");
          clearTimeout(confirmTimers.get(btn));
          confirmTimers.set(btn, setTimeout(() => resetConfirm(btn), 2600));
          return;
        }
        clearTimeout(confirmTimers.get(btn));
        resetConfirm(btn);
        // Keep keyboard focus in the list after the row goes away.
        const next = row.nextElementSibling || row.previousElementSibling;
        const hadFocus = focusInside();
        call("remove", id);
        if (hadFocus && next && next.isConnected) next.querySelector(".mb-main").focus({ preventScroll: true });
        else if (hadFocus && !row.isConnected) closeBtn.focus({ preventScroll: true });
      }
    });
    list.addEventListener("mouseleave", () => {
      for (const b of list.querySelectorAll(".mb-del.mb-confirm")) {
        clearTimeout(confirmTimers.get(b));
        confirmTimers.set(b, setTimeout(() => resetConfirm(b), 900));
      }
    });

    // Arrow keys move between notes.
    list.addEventListener("keydown", (e) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const mains = [...list.querySelectorAll(".mb-item:not([hidden]) .mb-main")];
      if (!mains.length) return;
      const cur = mains.indexOf(e.target.closest(".mb-item") && e.target.closest(".mb-item").querySelector(".mb-main"));
      let i = e.key === "Home" ? 0 : e.key === "End" ? mains.length - 1 : cur + (e.key === "ArrowDown" ? 1 : -1);
      i = Math.max(0, Math.min(mains.length - 1, i));
      e.preventDefault();
      mains[i].focus();
    });

    // Esc closes the tray. Leave Esc alone while the user types somewhere else
    // (e.g. a bubble's question box), so it only closes what they're in.
    function onKey(e) {
      if (!isOpen || e.key !== "Escape") return;
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(bar)) {
        e.stopPropagation();
        setOpen(false);
        return;
      }
      const t = path[0] || e.target;
      if (t && t.nodeType === 1 && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      setOpen(false);
    }
    // A click on the page (not on Margin's own UI) closes the tray.
    function onDown(e) {
      if (!isOpen) return;
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(mount)) return;
      setOpen(false);
    }
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);

    renderNotice();
    renderHiddenBtn();
    render(true);

    return {
      update: () => render(false),
      setNotice(n) {
        notice = n && (n.text || n.badge) ? n : null;
        renderNotice();
      },
      setAllHidden(v) {
        allHidden = !!v;
        renderHiddenBtn();
      },
      open: () => setOpen(true),
      close: () => setOpen(false),
      isOpen: () => isOpen,
      setVisible(v) {
        bar.hidden = !v;
        if (!v) setOpen(false);
      },
      setOff(v) {
        off = !!v;
        if (off) setOpen(false);
        renderPower();
      },
      destroy() {
        window.removeEventListener("keydown", onKey, true);
        document.removeEventListener("pointerdown", onDown, true);
        clearTimeout(copyTimer);
        bar.remove();
        rows.clear();
      },
    };
  }

  window.MarginBar = { css, create };
})();
