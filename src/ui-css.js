// Styles for Margin's UI. They live inside a shadow root, so claude.ai's styles
// can't break them and they can't leak into claude.ai.
window.MarginCSS = `
:host { all: initial; }
.root {
  --bg: #fffdf8; --ink: #23211c; --muted: #6f6a60; --line: #e7e1d4; --shadow: 0 6px 24px rgba(40,30,10,.12), 0 1px 3px rgba(40,30,10,.08);
  --paper: #fffef9; --chip: #f3eee2; --focus: #c96442;
  position: fixed; inset: 0; pointer-events: none; z-index: 2147483000;
  font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink);
}
.root.dark {
  --bg: #2b2a27; --ink: #ece8df; --muted: #a39e93; --line: #45423c; --shadow: 0 6px 24px rgba(0,0,0,.45), 0 1px 3px rgba(0,0,0,.3);
  --paper: #302f2b; --chip: #3a3833; --focus: #e08a67;
}
.clip { position: absolute; inset: 0; }
svg.wires { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
svg.wires path { fill: none; stroke-width: 1.6; stroke-dasharray: 0; opacity: .75; }
svg.wires circle { opacity: .9; }
.mark { position: absolute; border-radius: 4px; pointer-events: none; }
.hover-mark {
  position: absolute; border-radius: 8px; pointer-events: none; opacity: 0;
  background: rgba(201,100,66,.075); box-shadow: inset 3px 0 0 rgba(201,100,66,.45);
  transition: top .14s ease, left .14s ease, width .14s ease, height .14s ease, opacity .18s ease;
}
.hover-mark.on { opacity: 1; }
.dark .hover-mark { background: rgba(224,138,103,.10); box-shadow: inset 3px 0 0 rgba(224,138,103,.5); }
.hover-mark.hint.on::after {
  content: "double-click to ask"; position: absolute; left: calc(100% + 10px); top: 50%; transform: translateY(-50%);
  font-size: 11px; color: var(--muted); background: var(--paper); border: 1px solid var(--line);
  border-radius: 6px; padding: 1px 6px; white-space: nowrap; opacity: 0; animation: hint .2s ease .7s forwards;
}
@keyframes hint { to { opacity: 1; } }
.sel-chip {
  position: absolute; pointer-events: auto; cursor: pointer; padding: 5px 10px; border-radius: 999px;
  background: var(--ink); color: var(--bg); font-size: 12.5px; font-weight: 600; box-shadow: var(--shadow); user-select: none;
}
.sel-chip:hover { background: var(--focus); color: #fff; }

.card {
  position: absolute; pointer-events: auto; background: var(--paper); border: 1px solid var(--line);
  border-radius: 12px; box-shadow: var(--shadow); overflow: hidden; border-top: 3px solid var(--accent);
  animation: pop .16s ease-out; display: flex; flex-direction: column; z-index: 1;
  box-sizing: border-box; /* sizes are measured with getBoundingClientRect and saved as is */
}
@keyframes pop { from { opacity: 0; transform: translateY(4px) scale(.98); } to { opacity: 1; transform: none; } }
.card.free { box-shadow: 0 10px 30px rgba(40,30,10,.16), 0 1px 3px rgba(40,30,10,.08); }
.card.pinned { border-top-width: 4px; box-shadow: 0 12px 34px rgba(40,30,10,.2), 0 1px 3px rgba(40,30,10,.1); }
.dark .card.free, .dark .card.pinned { box-shadow: 0 12px 34px rgba(0,0,0,.55), 0 1px 3px rgba(0,0,0,.3); }
.card.seen { animation: none; }
.card.dragging { cursor: grabbing; box-shadow: 0 18px 44px rgba(40,30,10,.26); opacity: .97; animation: none; }
.card.dragging, .card.resizing { user-select: none; }
.card.flash { animation: flash 1.1s ease-out; }
@keyframes flash { 0%, 60% { box-shadow: 0 0 0 3px var(--accent), var(--shadow); } 100% { box-shadow: var(--shadow); } }
.head {
  display: flex; align-items: center; gap: 2px; padding: 5px 4px 5px 9px; cursor: grab; user-select: none; touch-action: none;
  border-bottom: 1px dashed var(--line); flex: none;
}
.dot { flex: none; width: 13px; height: 13px; border-radius: 50%; border: 2px solid var(--paper); box-shadow: 0 0 0 1px var(--line); background: var(--accent); cursor: pointer; padding: 0; margin-right: 5px; }
.dot:hover { transform: scale(1.15); }
.dot.plain { cursor: inherit; width: 9px; height: 9px; border: 0; box-shadow: none; }
.dot.plain:hover { transform: none; }
.title { flex: 1; min-width: 0; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; color: var(--ink); }
.title b { font-weight: 600; }
.card:not(.folded) .title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.35; }
.turns > .q:first-child { display: none; }
.title .dots { color: var(--muted); }
.hb {
  flex: none; border: 0; background: none; color: var(--muted); width: 22px; height: 22px; border-radius: 6px; cursor: pointer;
  font: inherit; font-size: 12px; line-height: 1; padding: 0; display: inline-flex; align-items: center; justify-content: center; opacity: .85;
}
.card:hover .hb, .hb:focus-visible { opacity: 1; }
/* fewer buttons at rest: bigger/hide show up when you point at the note */
.card:not(:hover) .hb[data-act="expand"]:not(:focus-visible), .card:not(:hover) .hb[data-act="min"]:not(:focus-visible) { opacity: 0; }
.card.inline .quote { display: none; }
.hb:hover { background: var(--chip); color: var(--ink); }
.hb.on { opacity: 1; background: var(--chip); }
.hb[data-act="pin"] { font-size: 11px; filter: grayscale(.6); }
.hb[data-act="pin"].on { filter: none; }
.quote {
  padding: 8px 12px 6px; font-size: 12px; color: var(--muted); border-bottom: 1px dashed var(--line);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer;
}
.quote b { color: var(--accent); font-weight: 600; }
/* no bottom padding on a line-clamped box: the clipped third line would show through it */
.body .quote { padding: 0; margin-bottom: 6px; border-bottom: 0; }
.body .quote + .turns { border-top: 1px dashed var(--line); padding-top: 6px; }
.card.composer > .quote { padding-bottom: 0; margin-bottom: 6px; border-bottom: 0; }
.card.composer > .compose { border-top: 1px dashed var(--line); }
.body .quote:hover { color: var(--ink); }
.grip {
  position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, var(--line) 55% 62%, transparent 62% 72%, var(--line) 72% 79%, transparent 79%);
}
.card.folded .body, .card.folded .foot, .card.folded .grip { display: none; }
.card.folded .head { border-bottom: 0; }
.card.composer { display: block; }
.body { padding: 8px 12px 10px; max-height: 340px; overflow: auto; flex: 1 1 auto; min-height: 0; }
.card.expanded .body { max-height: min(70vh, 720px); }
.card.sized .body { max-height: none; }
.card.expanded .a { font-size: 14.5px; }
.q { font-weight: 600; margin: 2px 0 4px; }
.q + .a { margin-bottom: 8px; }
.a { font-size: 13.5px; }
.a p { margin: 0 0 6px; } .a p:last-child { margin-bottom: 0; }
.a ul, .a ol { margin: 2px 0 6px; padding-left: 18px; }
.a code { background: var(--chip); padding: 1px 4px; border-radius: 4px; font: 12.5px ui-monospace, SFMono-Regular, Menlo, monospace; }
.a pre { background: var(--chip); padding: 8px; border-radius: 6px; overflow: auto; }
.a pre code { background: none; padding: 0; }
.a .katex-display { margin: 6px 0; overflow-x: auto; overflow-y: hidden; }
.a .katex { font-size: 1.05em; }
.more { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.more button {
  border: 1px solid var(--line); background: none; color: var(--muted); border-radius: 999px;
  font: inherit; font-size: 11.5px; padding: 2px 8px; cursor: pointer;
}
.more button:hover { color: var(--ink); border-color: var(--accent); }
.err { color: #b3261e; font-size: 13px; }
.dark .err { color: #ff8a80; }
.dots::after { content: "…"; animation: blink 1s infinite; }
@keyframes blink { 50% { opacity: .2; } }

.foot { flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px 8px 12px; border-top: 1px solid var(--line); }
.foot input, .compose textarea {
  flex: 1; min-width: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink);
  font: inherit; font-size: 13px; padding: 6px 8px; outline: none;
}
.foot input:focus, .compose textarea:focus { border-color: var(--focus); }
.icon {
  text-decoration: none; border: 0; background: none; color: var(--muted); cursor: pointer; font: inherit; font-size: 13px; padding: 4px 6px; border-radius: 6px;
}
.keep { white-space: nowrap; font-size: 12px; }
.keep.on { color: var(--accent); font-weight: 600; }
.icon:hover { background: var(--chip); color: var(--ink); }
.send {
  border: 0; background: var(--focus); color: #fff; font: inherit; font-weight: 600; font-size: 13px;
  border-radius: 8px; padding: 6px 12px; cursor: pointer;
}
.send:disabled { opacity: .5; cursor: default; }
.compose { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.compose textarea { resize: none; min-height: 38px; max-height: 120px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips button {
  border: 1px solid var(--line); background: var(--chip); color: var(--ink); border-radius: 999px;
  font: inherit; font-size: 12px; padding: 3px 9px; cursor: pointer;
}
.chips button:hover { border-color: var(--focus); }
.row { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.hint { font-size: 11.5px; color: var(--muted); }
.hint a, .link { color: var(--muted); text-decoration: underline; cursor: pointer; background: none; border: 0; font: inherit; font-size: 11.5px; padding: 0; }
.pin {
  position: absolute; z-index: 1; transition: transform .12s; pointer-events: auto; cursor: pointer; width: 20px; height: 20px; border-radius: 10px;
  background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center;
  box-shadow: var(--shadow);
}
.pin.min { background: var(--paper); color: var(--accent); border: 2px solid var(--accent); box-shadow: none; opacity: .9; }
.pin:hover { transform: scale(1.1); }
.palette {
  position: absolute; pointer-events: auto; display: grid; grid-template-columns: repeat(4, 22px); gap: 8px; padding: 9px;
  background: var(--paper); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); z-index: 2147483000; animation: pop .12s ease-out;
}
.sw { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--paper); box-shadow: 0 0 0 1px var(--line); cursor: pointer; padding: 0; }
.sw:hover { transform: scale(1.12); }
.sw.on { box-shadow: 0 0 0 2px var(--ink); }
.line-flash {
  position: absolute; border-radius: 8px; pointer-events: none; opacity: 0;
  background: color-mix(in srgb, var(--accent) 16%, transparent); box-shadow: inset 3px 0 0 var(--accent);
}
.line-flash.on { animation: lineflash 1.6s ease-out; }
@keyframes lineflash { 0%, 55% { opacity: 1; } 100% { opacity: 0; } }
.welcome {
  position: absolute; right: 16px; bottom: 60px; width: 300px; pointer-events: auto; background: var(--paper); border: 1px solid var(--line);
  border-top: 3px solid var(--focus); border-radius: 12px; box-shadow: var(--shadow); padding: 12px 14px 10px; font-size: 13px; animation: pop .2s ease-out;
}
.welcome > b { font-size: 14px; }
.welcome p { margin: 6px 0 10px; color: var(--ink); line-height: 1.5; }
.welcome .row { gap: 10px; }
.toast {
  position: absolute; right: 16px; bottom: 60px; pointer-events: auto;
  background: var(--ink); color: var(--bg); padding: 8px 14px; border-radius: 10px; font-size: 13px; box-shadow: var(--shadow);
  display: flex; gap: 12px; align-items: center; z-index: 2147483001; max-width: calc(100vw - 32px);
}
.toast-act { border: 0; background: none; color: var(--focus); font: inherit; font-weight: 700; cursor: pointer; padding: 0; }
.dark .toast-act { color: #b4532f; }
`;
