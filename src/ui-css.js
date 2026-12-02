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
  content: "double-click to ask"; position: absolute; right: 8px; bottom: calc(100% + 2px);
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
  animation: pop .16s ease-out;
}
@keyframes pop { from { opacity: 0; transform: translateY(4px) scale(.98); } to { opacity: 1; transform: none; } }
.quote {
  padding: 8px 12px 6px; font-size: 12px; color: var(--muted); border-bottom: 1px dashed var(--line);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer;
}
.quote b { color: var(--accent); font-weight: 600; }
.body { padding: 8px 12px 10px; max-height: 340px; overflow: auto; }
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

.foot { display: flex; gap: 6px; align-items: center; padding: 6px 8px 8px 12px; border-top: 1px solid var(--line); }
.foot input, .compose textarea {
  flex: 1; min-width: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink);
  font: inherit; font-size: 13px; padding: 6px 8px; outline: none;
}
.foot input:focus, .compose textarea:focus { border-color: var(--focus); }
.icon {
  border: 0; background: none; color: var(--muted); cursor: pointer; font: inherit; font-size: 13px; padding: 4px 6px; border-radius: 6px;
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
.collapsed .body, .collapsed .foot { display: none; }
.collapsed .quote { border-bottom: 0; -webkit-line-clamp: 1; }
.pin {
  position: absolute; pointer-events: auto; cursor: pointer; width: 20px; height: 20px; border-radius: 10px;
  background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center;
  box-shadow: var(--shadow);
}
.pill {
  position: absolute; right: 16px; bottom: 16px; pointer-events: auto; cursor: pointer; user-select: none;
  background: var(--paper); border: 1px solid var(--line); border-radius: 999px; box-shadow: var(--shadow);
  padding: 5px 12px; font-size: 12px; color: var(--muted); display: flex; gap: 6px; align-items: center;
}
.pill b { color: var(--focus); }
.pill:hover { color: var(--ink); }
.pill .upd { color: #fff; background: var(--focus); border-radius: 999px; padding: 0 7px; font-weight: 600; }
.toast {
  position: absolute; left: 50%; bottom: 72px; transform: translateX(-50%); pointer-events: auto;
  background: var(--ink); color: var(--bg); padding: 8px 14px; border-radius: 10px; font-size: 13px; box-shadow: var(--shadow);
}
`;
